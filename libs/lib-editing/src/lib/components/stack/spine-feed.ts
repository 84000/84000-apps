import type { JSONContent } from '@tiptap/core';
import {
  type GraphQLClient,
  getPassageMetaPage,
  getTranslationBlocks,
} from '@eightyfourthousand/client-graphql';
import type {
  Spine,
  SpineSeed,
  WorkDocument,
} from '@eightyfourthousand/lib-doc-model';
import { FIRST_PAGE } from './stack-seed';
import type { StackRowFeed } from './types';

/** How many to add each time the window nears an end of what is loaded. */
const NEXT_PAGE = 100;
/**
 * How close the visible range may come to an end of the loaded spine before
 * the next page is fetched. Wide enough that a fast scroll reaches loaded rows
 * rather than the end of the list.
 */
const EXTEND_THRESHOLD = 40;

/** A row's metadata as a page reports it. */
export type RowMeta = {
  uuid: string;
  label: string;
  type: string;
  sort?: number;
  toh?: string;
  parent?: string;
  depth?: number;
  contentLength?: number;
};

type Meta = RowMeta;

/** A page of row metadata, read in the entity's order. */
export type RowMetaPage = {
  metas: RowMeta[];
  nextCursor?: string;
  prevCursor?: string;
  hasMoreAfter: boolean;
  hasMoreBefore: boolean;
};

/**
 * Where a feed reads its pages from. Cursors are row uuids: forward reads
 * start after one, backward before it, and `AROUND` centres on it.
 */
export type RowPages = {
  metas(args: {
    cursor?: string;
    limit: number;
    direction?: 'BACKWARD' | 'AROUND';
  }): Promise<RowMetaPage>;
  /** Row content past `cursor`, without metadata. Null when the read failed. */
  content(args: {
    cursor: string;
    limit: number;
    direction: 'before' | 'after';
  }): Promise<BeyondPage | null>;
};

/** A page of passage content read past one end of a run. */
export type BeyondPage = {
  /** In the work's order, whichever way the page was read. */
  passages: { uuid: string; content: JSONContent[] }[];
  /** Where the next page in the same direction starts, if there is one. */
  next?: string;
};

/** What a feed reads, and where its passages sit in the spine. */
export type SpineSection = {
  /** Passage type pattern, e.g. `BODY_MATTER_FILTER`. */
  type: string;
  /** The tab those passages are placed in, which identifies their run. */
  tab: string;
};

/**
 * Grows a work's spine a page at a time, from any entity's rows.
 *
 * The spine is *not* the whole work. Seeding it completely means one request
 * per hundred passages, and production's two largest works are 15,904 and
 * 15,357 passages — 160 and 154 sequential round trips, unparallelisable
 * because each cursor is the previous page's last uuid. Since 90% of works are
 * under 900 passages, paying that cost for every work to serve the tail is the
 * wrong trade.
 *
 * It is a *window*, not a prefix: it usually opens at the first passage and
 * grows downward, but `reveal` rebuilds it around a passage anywhere in the
 * work, after which it grows in both directions. That is what lets a deep link
 * reach passage 15,000 in one request instead of a hundred and fifty.
 *
 * What this costs: the stack knows only about the passages it has loaded, so
 * the scrollbar grows as the reader scrolls rather than being right at open.
 * That is the same behaviour the current editor has, and unlike the current
 * editor it holds no content for the passages it has not reached.
 *
 * The eventual fix is not more of this — it is the local store holding a spine
 * across sessions, so the pages are fetched once per work rather than once per
 * visit. That does not exist yet, which is why this stays deliberately simple.
 */
export class RowFeed implements StackRowFeed {
  /** Read backward from here. Undefined once the spine holds the first passage. */
  private startCursor?: string;
  /** Read forward from here. */
  private endCursor?: string;
  private noneBefore = true;
  private noneAfter = false;
  /** A page came back without rows the feed expected. */
  private broken = false;
  /** Counts the runs replaced, to tell a page meant for an earlier one. */
  private run = 0;
  private forward: Promise<number> | null = null;
  private backward: Promise<number> | null = null;
  /**
   * Character counts by uuid, from the pages this feed has read.
   *
   * View state, not model state — the spine deliberately holds no measure of a
   * passage's size, and a virtualized list needs one to estimate the height of
   * a row it has not hydrated.
   */
  private lengths = new Map<string, number>();

  constructor(
    private readonly work: WorkDocument,
    private readonly pages: RowPages,
    /**
     * The tab whose run this feed fills, when a work is loaded a tab at a time.
     *
     * Omitted, it reads the whole work into one run — what the sandbox does.
     * Supplied, its pages join that tab's run and leave the other runs alone,
     * so the panels can load independently of each other.
     */
    private readonly tab?: string,
  ) {}

  /** Characters of text in a passage, when a page has reported it. */
  contentLength = (uuid: string): number | undefined => this.lengths.get(uuid);

  /**
   * Let go of a row deleted on the server, before it leaves the spine. A page
   * read from a cursor the server no longer has comes back empty, which would
   * end the feed, so a cursor on the row moves to its neighbour.
   */
  forget(uuid: string) {
    const run = this.runEntries().map((entry) => entry.uuid);
    const index = run.indexOf(uuid);
    if (index < 0) return;
    if (this.endCursor === uuid) this.endCursor = run[index - 1];
    if (this.startCursor === uuid) this.startCursor = run[index + 1];
    this.lengths.delete(uuid);
  }

  /** Whether the work has passages after the ones this spine holds. */
  get hasMore(): boolean {
    return !this.noneAfter;
  }

  /** Whether it has passages before them — only after a `reveal`. */
  get hasMoreBefore(): boolean {
    return !this.noneBefore;
  }

  /**
   * Whether the run may stop short of the work's: a page could not be read,
   * or its rows were gone, and the feed gave up there.
   */
  get incomplete(): boolean {
    return this.broken;
  }

  /**
   * Load the first page, if the spine is empty.
   *
   * A spine restored from elsewhere is left alone — this only fills one that
   * has nothing in it, and reports how many passages it now holds.
   */
  async seed(): Promise<number> {
    // Its own run, not the whole spine: another section may have seeded first.
    if (this.runLength() > 0) {
      // Somebody else populated it; assume they know where it ends.
      this.noneAfter = true;
      return this.work.spine.length;
    }
    return this.extend(FIRST_PAGE);
  }

  /**
   * `seed`, from a first page already read — on the server, say — so the run
   * is filled without a request and later pages continue from its cursor.
   */
  seedFrom(page: RowMetaPage): number {
    if (this.runLength() > 0) {
      this.noneAfter = true;
      return this.work.spine.length;
    }
    return this.appendPage(page);
  }

  private record(metas: Meta[]) {
    for (const meta of metas) {
      if (meta.contentLength !== undefined) {
        this.lengths.set(meta.uuid, meta.contentLength);
      }
    }
  }

  /** How many passages this feed's section holds. */
  private runLength(): number {
    const tab = this.tab;
    return tab ? this.work.spine.tab(tab).length : this.work.spine.length;
  }

  /**
   * Append the next page. Concurrent calls share one request, so a burst of
   * scroll events cannot append the same page twice.
   */
  extend(limit = NEXT_PAGE): Promise<number> {
    if (this.noneAfter) return Promise.resolve(this.work.spine.length);
    if (this.forward) return this.forward;

    this.forward = this.fetchAfter(limit).finally(() => {
      this.forward = null;
    });
    return this.forward;
  }

  /** Prepend the previous page. Only ever needed after a `reveal`. */
  extendBefore(limit = NEXT_PAGE): Promise<number> {
    if (this.noneBefore) return Promise.resolve(this.work.spine.length);
    if (this.backward) return this.backward;

    this.backward = this.fetchBefore(limit).finally(() => {
      this.backward = null;
    });
    return this.backward;
  }

  /**
   * Extend if the visible range is running out of loaded spine.
   *
   * Returns whether a fetch was started, so a caller can avoid re-rendering
   * for a no-op.
   */
  maybeExtend(visibleEnd: number): boolean {
    if (this.noneAfter || this.forward) return false;
    if (visibleEnd < this.runLength() - EXTEND_THRESHOLD) return false;
    void this.extend();
    return true;
  }

  /**
   * The same at the top of a spine that starts mid-work — but only once the
   * reader has actually reached it.
   *
   * Downward has a wide threshold because a fast scroll must land on loaded
   * rows. Upward cannot: prepending moves every row below it, so doing it
   * speculatively would shift the page under a reader who never asked to go
   * up — including right after a deep link, which lands mid-window.
   */
  maybeExtendBefore(visibleStart: number): boolean {
    if (this.noneBefore || this.backward) return false;
    if (visibleStart > 0) return false;
    void this.extendBefore();
    return true;
  }

  /**
   * The index of a passage, loading it into the spine if it is not there.
   *
   * A deep link names a passage, not a position, and the target is usually
   * outside a spine that has only ever grown from the top. Rather than paging
   * to it — a hundred and fifty requests, for the largest works — the spine is
   * rebuilt around it in one, and grows from there in both directions.
   *
   * Returns -1 when the work has no such passage.
   */
  async reveal(uuid: string): Promise<number> {
    const loaded = this.work.spine.indexOf(uuid);
    if (loaded >= 0) return loaded;

    const page = await this.pages.metas({
      cursor: uuid,
      limit: FIRST_PAGE,
      direction: 'AROUND',
    });
    // The server centres a filtered page on the cursor's *position*, so a
    // passage from another section still comes back with a page of this one
    // around it. Taking that would re-window this run for a passage it does
    // not hold — and with two stacks in one panel, that is a run on show.
    if (
      !withoutDeleted(this.work.spine, page.metas).some((m) => m.uuid === uuid)
    ) {
      return -1;
    }

    this.record(page.metas);
    if (this.holdsUnsaved()) {
      await this.bridgeTo(uuid, page.metas);
      return this.work.spine.indexOf(uuid);
    }
    this.startCursor = page.prevCursor;
    this.endCursor = page.nextCursor;
    this.noneBefore = !page.hasMoreBefore || !page.prevCursor;
    this.noneAfter = !page.hasMoreAfter || !page.nextCursor;
    this.replaceRun(page.metas);

    return this.work.spine.indexOf(uuid);
  }

  /**
   * Whether this run holds a passage with changes the server does not have:
   * an edited document, a renumbered label, or a passage created here and not
   * saved yet.
   *
   * Replacing such a run would take those passages out of the spine, and a
   * passage out of the spine is out of the save — its edits stay in the store
   * with nothing left to say where it goes, what it is labelled, or what sort
   * it takes. A new passage's sort comes from its neighbours, so even keeping
   * its own entry would not be enough without them.
   */
  private holdsUnsaved(): boolean {
    const dirty = new Set(this.work.store.dirty());
    const entries = this.runEntries();
    return (
      entries.some(
        (entry) => entry.sort === undefined || dirty.has(entry.uuid),
      ) || this.work.spine.holdsLabels(entries.map(({ uuid }) => uuid))
    );
  }

  private runEntries() {
    const tab = this.tab;
    return tab ? this.work.spine.tab(tab) : this.work.spine.entries();
  }

  /**
   * Reach a passage by growing the window toward it rather than replacing it,
   * so unsaved passages keep their place, their neighbours and their sorts.
   *
   * Costs a page per hundred passages between the window and the target,
   * which replacing exists to avoid. Paid only while there is something
   * unsaved to keep, and the alternative is losing it from the save. Stops
   * where the feed stops — at the run's end, or a failed page — so a target
   * it cannot reach is not found rather than guessed at.
   */
  private async bridgeTo(uuid: string, around: Meta[]) {
    const target = around.find((meta) => meta.uuid === uuid);
    const first = this.runEntries().find((entry) => entry.sort !== undefined);
    const backward =
      target?.sort !== undefined &&
      first?.sort !== undefined &&
      target.sort < first.sort;
    while (this.work.spine.indexOf(uuid) < 0) {
      if (backward ? this.noneBefore : this.noneAfter) return;
      await (backward ? this.extendBefore() : this.extend());
    }
  }

  /**
   * A page of this section's content past `cursor`, read without moving the
   * window — for a caller that needs what lies outside it, such as the link
   * an endnote follows. Null when the read failed.
   */
  readBeyond(
    direction: 'before' | 'after',
    cursor: string,
  ): Promise<BeyondPage | null> {
    return this.pages.content({ cursor, limit: NEXT_PAGE, direction });
  }

  /**
   * Rebuild the run from its first passage, when a reveal opened it part way.
   *
   * What a link to something above the run needs — the titles and imprint
   * over the front matter are drawn only once it starts at the top.
   */
  async revealStart(): Promise<void> {
    if (this.noneBefore) return;
    // Grown back to the start instead, for the same reason `reveal` is.
    if (this.holdsUnsaved()) {
      while (!this.noneBefore) await this.extendBefore();
      return;
    }
    const page = await this.pages.metas({ limit: FIRST_PAGE });
    if (!page.metas.length) return;

    this.record(page.metas);
    // Edited while the page was on its way.
    if (this.holdsUnsaved()) {
      while (!this.noneBefore) await this.extendBefore();
      return;
    }
    this.startCursor = undefined;
    this.endCursor = page.nextCursor;
    this.noneBefore = true;
    this.noneAfter = !page.hasMoreAfter || !page.nextCursor;
    this.replaceRun(page.metas);
  }

  /**
   * Swap this feed's passages for a window around the target.
   *
   * A sectioned feed replaces only its own run: the other panels are showing
   * theirs, and seeding the spine would take those with it.
   */
  private replaceRun(page: Meta[]) {
    this.broken = false;
    this.run += 1;
    const spine = this.work.spine;
    const metas = withoutDeleted(spine, page);
    const tab = this.tab;
    if (!tab) {
      spine.seed(metas as SpineSeed[]);
      return;
    }

    const existing = spine.tab(tab).map((entry) => entry.uuid);
    const at = runStart(spine, tab);
    spine.doc.transact(() => {
      if (existing.length) spine.remove(existing, { renumber: false });
      metas.forEach((meta, offset) => {
        spine.insert(meta as Parameters<Spine['insert']>[0], at + offset, {
          renumber: false,
        });
      });
    });
  }

  private async fetchAfter(limit: number): Promise<number> {
    const run = this.run;
    const page = await this.pages.metas({ cursor: this.endCursor, limit });
    return run === this.run ? this.appendPage(page) : this.work.spine.length;
  }

  private appendPage(page: RowMetaPage): number {
    if (!page.metas.length) {
      // Either the work ended or the read failed. Both mean stop: appending
      // after a hole would put the spine out of order, and order is the one
      // thing it cannot be wrong about.
      this.noneAfter = true;
      this.broken = true;
      return this.work.spine.length;
    }

    this.record(page.metas);
    appendToSpine(this.work.spine, page.metas, this.tab);
    this.endCursor = page.nextCursor;
    if (!page.hasMoreAfter || !page.nextCursor) this.noneAfter = true;

    return this.work.spine.length;
  }

  private async fetchBefore(limit: number): Promise<number> {
    const run = this.run;
    const page = await this.pages.metas({
      cursor: this.startCursor,
      limit,
      direction: 'BACKWARD',
    });
    if (run !== this.run) return this.work.spine.length;

    if (!page.metas.length) {
      this.noneBefore = true;
      this.broken = true;
      return this.work.spine.length;
    }

    this.record(page.metas);
    // Before the write: the spine notifies synchronously, and a view reading
    // `hasMoreBefore` then must see the page it just got.
    this.startCursor = page.prevCursor;
    // Synchronously after the prepend: the stack drops its placeholders in
    // the render the prepend causes, and re-anchors against that layout.
    if (!page.hasMoreBefore || !page.prevCursor) this.noneBefore = true;
    prependToSpine(this.work.spine, page.metas, this.tab);

    return this.work.spine.length;
  }
}

/** A work's passages as pages, optionally one section of them. */
export const graphqlPassagePages = (
  client: GraphQLClient,
  workUuid: string,
  type?: string,
): RowPages => ({
  metas: ({ cursor, limit, direction }) =>
    getPassageMetaPage({
      client,
      uuid: workUuid,
      cursor,
      limit,
      direction,
      type,
    }),
  async content({ cursor, limit, direction }) {
    const page = await getTranslationBlocks({
      client,
      uuid: workUuid,
      type,
      cursor,
      maxPassages: limit,
      direction: direction === 'before' ? 'backward' : 'forward',
    });
    if (page.failed) return null;
    const blocks = Array.isArray(page.blocks) ? page.blocks : [];
    const passages = blocks.flatMap((block) => {
      const uuid = block.attrs?.uuid;
      return uuid ? [{ uuid, content: block.content ?? [] }] : [];
    });
    const more =
      direction === 'before' ? page.hasMoreBefore : page.hasMoreAfter;
    const next = direction === 'before' ? page.prevCursor : page.nextCursor;
    return { passages, ...(more && next ? { next } : {}) };
  },
});

/** A feed over a work's passages through the API. */
export class SpineFeed extends RowFeed {
  constructor(
    work: WorkDocument,
    client: GraphQLClient,
    /** The section this feed reads; omitted, the whole work. */
    section?: SpineSection,
  ) {
    super(
      work,
      graphqlPassagePages(client, work.workUuid, section?.type),
      section?.tab,
    );
  }
}

/**
 * Where a section's run ends, as an insertion index.
 *
 * Sections do not interleave — `panelAndTabForContentType` puts a passage in
 * exactly one tab, and the tabs follow the work's order — so a run is
 * contiguous and grows at its own end. A run with nothing in it yet goes at
 * the end of the spine, which is why sections must be seeded in the order the
 * work reads.
 */
const runEnd = (spine: Spine, tab?: string): number => {
  if (!tab) return spine.length;
  const uuids = spine.uuids();
  for (let i = uuids.length - 1; i >= 0; i--) {
    if (spine.meta(uuids[i])?.tab === tab) return i + 1;
  }
  return spine.length;
};

/** Where it begins. */
const runStart = (spine: Spine, tab?: string): number => {
  if (!tab) return 0;
  const uuids = spine.uuids();
  for (let i = 0; i < uuids.length; i++) {
    if (spine.meta(uuids[i])?.tab === tab) return i;
  }
  return spine.length;
};

/**
 * Server metadata less the passages deleted here but not saved yet. The
 * server still has them, and putting one back would cancel its deletion:
 * after a merge, its text would then be saved twice.
 */
const withoutDeleted = (spine: Spine, metas: Meta[]): Meta[] => {
  const deleted = new Set(spine.removedSinceSave());
  return deleted.size ? metas.filter((meta) => !deleted.has(meta.uuid)) : metas;
};

/**
 * Append server metadata to the end of a spine — or of one section's run.
 *
 * Renumbering is off: these labels *are* the server's, so recomputing them
 * would overwrite the truth with a guess derived from a partial spine.
 */
export const appendToSpine = (spine: Spine, metas: Meta[], tab?: string) => {
  // `doc.transact` rather than yjs's free `transact`: a runtime yjs import in
  // this package risks a second copy of the library alongside the one
  // `lib-doc-model` loads, and a dual-loaded yjs breaks its constructor checks.
  spine.doc.transact(() => {
    let at = runEnd(spine, tab);
    withoutDeleted(spine, metas).forEach((meta) => {
      if (spine.indexOf(meta.uuid) >= 0) return;
      spine.insert(meta as Parameters<Spine['insert']>[0], at, {
        renumber: false,
      });
      at += 1;
    });
  });
};

/** The same, at the front of the run, keeping the page's own order. */
export const prependToSpine = (spine: Spine, metas: Meta[], tab?: string) => {
  spine.doc.transact(() => {
    let at = runStart(spine, tab);
    withoutDeleted(spine, metas).forEach((meta) => {
      if (spine.indexOf(meta.uuid) >= 0) return;
      spine.insert(meta as Parameters<Spine['insert']>[0], at, {
        renumber: false,
      });
      at += 1;
    });
  });
};
