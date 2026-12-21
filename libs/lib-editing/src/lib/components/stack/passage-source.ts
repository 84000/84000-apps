import {
  type GraphQLClient,
  getPassageMetaPage,
  getTranslationBlocks,
  getTranslationBlocksAround,
} from '@eightyfourthousand/client-graphql';
import { passageFromBlock } from './stack-seed';
import type { PassageExtras } from './types';
import {
  PassageLoader,
  type PassageSnapshot,
  type PassageSource,
  type Spine,
  type SpineSeed,
} from '@eightyfourthousand/lib-doc-model';

/** Where a snapshot came from, for the loader's report. */
export const GRAPHQL_SOURCE_NAME = 'api-graphql';

/** The server caps a passage page at 100. */
const MAX_PAGE = 100;

/**
 * Passages read around a primed one. Few, as only the primed passage is on
 * the reveal's critical path: its window follows through the usual reads.
 */
const PRIME_AROUND = 3;

/** The API's passage source, which can also start a read before it is asked. */
export type PrimablePassageSource = PassageSource & {
  /**
   * Start reading the passages around `uuid` now, for loads that follow.
   *
   * A deep link names a passage the spine has not placed yet, so it can't be
   * read until the spine's own read returns. Read here alongside it, the
   * passage is answered from this read instead of a second round trip. Each
   * primed passage answers one load, and a new prime drops what the last one
   * left unused.
   */
  prime(uuid: string): void;
};

/**
 * The network half of the doc model's loader.
 *
 * `lib-doc-model` declares what a passage source is and knows nothing about
 * where passages live; `lib-persistence` implements the local half. This is the
 * other one, and it lives here rather than in `client-graphql` on purpose:
 * making a thin query client depend on the doc model would pull yjs and
 * ProseMirror into the dependency closure of everything that reads the API, the
 * public reading room included. This package already depends on both, and is
 * where the loader is assembled.
 *
 * Supplies row content rather than encoded documents. A passage that has never
 * been edited has no Yjs document anywhere — the API serves rows — so the doc
 * model seeds one from `content`. Encoded documents come from the local store,
 * and later from the sync path.
 *
 * ## Why this needs the spine
 *
 * `loadPassages` is handed a *set* of uuids, while the server's `passages`
 * connection is positional — a cursor plus a direction. Bridging the two needs
 * the uuid that precedes the requested run, and only the spine knows the order.
 *
 * The alternative was `AROUND` centred on the first wanted passage, which needs
 * no spine but splits its limit half before and half after the cursor: it would
 * fetch roughly twice the window's `json` on every scroll, and `json` is the
 * expensive field. Passing the spine costs nothing here — the caller that
 * builds the loader owns it already — so a source without one falls back to
 * that wider read rather than being the normal path.
 */
export const graphqlPassageSource = ({
  client,
  workUuid,
  spine,
  extras,
}: {
  client: GraphQLClient;
  /**
   * The work this source answers for. Checked against every call: a source
   * wired to one work silently answering for another would fill a spine with
   * another text's passages.
   */
  workUuid: string;
  /**
   * The work's spine, read to turn a uuid set into a cursor and a span.
   *
   * A function rather than the object, because the loader is constructed before
   * the `WorkDocument` that owns the spine exists.
   */
  spine?: () => Spine | undefined;
  /**
   * Filled with each loaded passage's row data beyond its content: its
   * back-references and alignments. They are not document content, so they
   * don't go in the snapshot.
   */
  extras?: Map<string, PassageExtras>;
}): PrimablePassageSource => {
  type Block = { attrs?: Record<string, unknown>; content?: unknown[] };

  /** A block's snapshot, with its row data kept apart. */
  const readBlock = (block: Block) => {
    const passage = passageFromBlock(block);
    if (!passage) return null;
    return {
      snapshot: {
        uuid: passage.uuid,
        content: passage.content,
        ...(passage.version !== undefined ? { version: passage.version } : {}),
      },
      extras: passage.extras ?? {},
    };
  };

  /** A block's snapshot, noting its row data on the way. */
  const snapshotOf = (block: Block): PassageSnapshot | null => {
    const read = readBlock(block);
    if (!read) return null;
    extras?.set(read.snapshot.uuid, read.extras);
    return read.snapshot;
  };

  const wrongWork = (requested: string) => {
    if (requested === workUuid) return false;
    console.error(
      `passage source is wired to work ${workUuid} but was asked for ${requested}`,
    );
    return true;
  };

  /**
   * The runs covering `uuids`, from the spine's ordering.
   *
   * A run is widened to everything between its first and last wanted passage —
   * one contiguous read beats several for the exact set when the caller
   * already holds some of the middle.
   *
   * Usually one run, but not always: a work hydrates the union of its open
   * windows, so one call can carry the translation tab's passages and the
   * endnotes tab's, which sit in different parts of the spine with the rest of
   * the work missing between them. Reading that as a single span starts in one
   * section and never reaches the other.
   */
  const runsFor = (uuids: string[]) => {
    const current = spine?.();
    if (!current) return null;

    const indices = uuids
      .map((uuid) => current.indexOf(uuid))
      .filter((index) => index >= 0)
      .sort((a, b) => a - b);
    if (!indices.length) return null;

    const tabAt = (index: number) => {
      const uuid = current.uuidAt(index);
      return uuid ? current.meta(uuid)?.tab : undefined;
    };
    const sortAt = (index: number) => {
      const uuid = current.uuidAt(index);
      return uuid ? current.meta(uuid)?.sort : undefined;
    };

    // A passage moved and not yet saved sits in the spine where the server
    // does not have it. Reading forward from a spine neighbour is right only
    // where the two orders agree: no stored passage of the tab sorts between
    // them. Passages not yet saved are not in the server's order at all.
    const sortsByTab = new Map<string | undefined, number[]>();
    current.entries().forEach((entry) => {
      if (entry.sort === undefined) return;
      const list = sortsByTab.get(entry.tab) ?? [];
      list.push(entry.sort);
      sortsByTab.set(entry.tab, list);
    });
    sortsByTab.forEach((list) => list.sort((a, b) => a - b));
    /** The first position in `list` whose value is at least (or above) `sort`. */
    const bound = (list: number[], sort: number, above: boolean) => {
      let [low, high] = [0, list.length];
      while (low < high) {
        const mid = (low + high) >> 1;
        if (above ? list[mid] <= sort : list[mid] < sort) low = mid + 1;
        else high = mid;
      }
      return low;
    };
    /** The last stored sort at or before `index` in its tab's run. */
    const storedBefore = (index: number) => {
      for (let at = index; at >= 0 && tabAt(at) === tabAt(index); at--) {
        const sort = sortAt(at);
        if (sort !== undefined) return sort;
      }
      return undefined;
    };
    /** Whether the server reads `index` right after spine entry `index - 1`. */
    const followsInStore = (index: number) => {
      const sort = sortAt(index);
      const previous = storedBefore(index - 1);
      if (sort === undefined || previous === undefined) return true;
      if (previous > sort) return false;
      const list = sortsByTab.get(tabAt(index)) ?? [];
      return bound(list, sort, false) - bound(list, previous, true) <= 0;
    };

    const runs: { first: string; count: number; after?: string }[] = [];
    let start = indices[0];
    let previous = indices[0];

    const close = () => {
      const first = current.uuidAt(start);
      if (!first) return;
      // The spine entry before the run, when it is in the same section, *is*
      // the passage before it in the work — so it can be used as an exclusive
      // cursor and the run read forward. That matters because the `AROUND`
      // alternative below splits its limit either side of its cursor and
      // throws the leading half away.
      const before =
        start > 0 && tabAt(start - 1) === tabAt(start) && followsInStore(start)
          ? current.uuidAt(start - 1)
          : undefined;
      runs.push({
        first,
        count: previous - start + 1,
        ...(before ? { after: before } : {}),
      });
    };

    indices.slice(1).forEach((index) => {
      // The section is the boundary, not a distance: two passages are adjacent
      // in the work only if they are in the same one, and the runs meet in the
      // spine with everything between them missing. A distance cannot see that
      // — the last body passage and the first endnote sit side by side.
      //
      // A run also breaks where the spine and the server disagree on what
      // comes next, so each run reads as one span.
      const broken =
        tabAt(index) !== tabAt(previous) ||
        Array.from(
          { length: index - previous },
          (_, i) => previous + 1 + i,
        ).some((at) => !followsInStore(at));
      if (broken) {
        close();
        start = index;
      }
      previous = index;
    });
    close();

    return runs;
  };

  /**
   * Read a run of passages, paging until the whole span is covered.
   *
   * `getTranslationBlocks` is the reader's own fetch, and its blocks already
   * carry what a snapshot needs: identity in `attrs`, children in `content`.
   * Only the children are kept — a passage's identity lives in the spine, so
   * holding it in the document too would be a second copy free to drift.
   */
  const readSpan = async (cursor: string | undefined, count: number) => {
    const found: PassageSnapshot[] = [];
    let next = cursor;
    let remaining = count;

    while (remaining > 0) {
      const page = await getTranslationBlocks({
        client,
        uuid: workUuid,
        cursor: next,
        maxPassages: Math.min(remaining, MAX_PAGE),
      });
      const blocks = Array.isArray(page.blocks)
        ? page.blocks
        : [page.blocks].filter(Boolean);
      if (!blocks.length) break;

      blocks.forEach((block) => {
        const snapshot = snapshotOf(block);
        if (snapshot) found.push(snapshot);
      });
      remaining -= blocks.length;
      if (!page.hasMoreAfter || !page.nextCursor) break;
      next = page.nextCursor;
    }

    return found;
  };

  /** The `AROUND` page for `uuid`, its blocks as an array. */
  const pageAround = async (uuid: string, limit: number) => {
    const page = await getTranslationBlocksAround({
      client,
      uuid: workUuid,
      passageUuid: uuid,
      maxPassages: limit,
    });
    const blocks: Block[] = Array.isArray(page.blocks)
      ? page.blocks
      : [page.blocks].filter(Boolean);
    return { blocks, page };
  };

  /** The passages around `uuid`, it included, in the work's order. */
  const readAround = async (uuid: string, limit: number) => {
    const { blocks, page } = await pageAround(uuid, limit);
    const found: PassageSnapshot[] = [];
    blocks.forEach((block) => {
      const snapshot = snapshotOf(block);
      if (snapshot) found.push(snapshot);
    });
    return { found, page };
  };

  type Primed = {
    snapshot: PassageSnapshot;
    extras: PassageExtras;
  };

  /**
   * What the last prime read, until its target is taken or a new prime starts.
   *
   * A passage an ordinary read returns while the prime is out is `superseded`:
   * the prime may have been answered before it, so it is never handed out.
   */
  let primed: {
    target: string;
    read: Promise<Map<string, Primed>>;
    held?: Map<string, Primed>;
    superseded: Set<string>;
  } | null = null;

  /**
   * The primed snapshots among `uuids`, each handed out once, with their row
   * data noted as they are.
   *
   * Only a load that wants the primed passage itself waits for the read; any
   * other takes what has arrived, rather than queueing behind a read it may
   * have no part in. Once the target is taken the rest is dropped: the
   * target's own load is the one the prime is for, and anything left would
   * only age.
   */
  const takePrimed = async (uuids: string[]) => {
    const current = primed;
    if (!current) return [];
    const wantsTarget = uuids.includes(current.target);
    const held = current.held ?? (wantsTarget ? await current.read : undefined);
    // A newer prime, or the target's own load, may have replaced this one
    // while it was out; only the current one is told what reads superseded.
    if (!held || primed !== current) return [];
    const taken: PassageSnapshot[] = [];
    uuids.forEach((uuid) => {
      const entry = held.get(uuid);
      held.delete(uuid);
      if (!entry || current.superseded.has(uuid)) return;
      extras?.set(uuid, entry.extras);
      taken.push(entry.snapshot);
    });
    if ((wantsTarget || !held.size) && primed === current) primed = null;
    return taken;
  };

  /** Marks what an ordinary read returned as newer than the prime's. */
  const supersede = (snapshots: PassageSnapshot[]) => {
    const current = primed;
    if (!current) return;
    snapshots.forEach(({ uuid }) => {
      current.superseded.add(uuid);
      current.held?.delete(uuid);
    });
  };

  /**
   * Read a run, starting from its first passage.
   *
   * `AROUND` rather than a cursor taken from the spine, because the connection's
   * cursor is exclusive and the entry before a run in the spine is not the
   * passage before it in the work: a spine can open mid-work after a deep link,
   * and it holds a separate run per section with the rest of the work missing
   * between them. `AROUND` includes its own cursor and needs no neighbour; the
   * rest of the run continues forward from where it stopped.
   */
  const readFrom = async (run: {
    first: string;
    count: number;
    after?: string;
  }) => {
    const { first, count } = run;
    // A known predecessor makes this an ordinary forward read of exactly the
    // wanted passages. `AROUND` below is the fallback for a run that starts a
    // section, or a spine that opens mid-work, where no predecessor is held.
    if (run.after) {
      const forward = await readSpan(run.after, count);
      // The spine can hold a gap the server does not — a passage removed
      // locally is still there to be read — so the page may start earlier in
      // the work than the run does and stop short of it.
      const from = forward.findIndex((snapshot) => snapshot.uuid === first);
      const have = from >= 0 ? forward.length - from : 0;
      if (have < count && forward.length) {
        const last = forward[forward.length - 1].uuid;
        forward.push(...(await readSpan(last, count - have)));
      }
      return forward;
    }

    const { found, page } = await readAround(
      first,
      Math.min(MAX_PAGE, Math.max(count * 2, 2)),
    );

    // `AROUND` splits its limit either side of the cursor, so a long run needs
    // the remainder read forward from where it stopped.
    const covered = found.findIndex((snapshot) => snapshot.uuid === first);
    const after = covered >= 0 ? found.length - covered : 0;
    if (after < count && page.hasMoreAfter && page.nextCursor) {
      found.push(...(await readSpan(page.nextCursor, count - after)));
    }
    return found;
  };

  return {
    name: GRAPHQL_SOURCE_NAME,

    async loadPassages(
      requestedWorkUuid: string,
      uuids: string[],
    ): Promise<PassageSnapshot[]> {
      if (wrongWork(requestedWorkUuid) || !uuids.length) return [];

      const fromPrime = await takePrimed(uuids);
      const answered = new Set(fromPrime.map((snapshot) => snapshot.uuid));
      const rest = uuids.filter((uuid) => !answered.has(uuid));
      if (!rest.length) return fromPrime;

      const runs = runsFor(rest);
      const wanted = new Set(rest);

      // Without a spine there is no cursor to derive, so fall back to reading
      // from the start of the work in pages until the wanted set is covered.
      // Correct but wasteful; the assembled loader always supplies a spine.
      const found = runs?.length
        ? (await Promise.all(runs.map((run) => readFrom(run)))).flat()
        : await readSpan(undefined, MAX_PAGE);
      supersede(found);

      // Passages pulled in because they sat inside the run are dropped: the
      // loader treats anything returned as answered, and a passage the caller
      // did not ask for is one it already holds.
      return [
        ...fromPrime,
        ...found.filter((snapshot) => wanted.has(snapshot.uuid)),
      ];
    },

    prime(uuid: string) {
      const next: NonNullable<typeof primed> = {
        target: uuid,
        // Row data is held with each snapshot and noted only when it is taken,
        // so a prime nobody takes never replaces what a newer read noted.
        read: pageAround(uuid, PRIME_AROUND).then(
          ({ blocks }) => {
            const held = new Map<string, Primed>();
            blocks.forEach((block) => {
              const read = readBlock(block);
              if (read) held.set(read.snapshot.uuid, read);
            });
            return held;
          },
          // A failed prime answers nothing; the loads read for themselves.
          () => new Map(),
        ),
        superseded: new Set(),
      };
      void next.read.then((held) => {
        next.held = held;
      });
      primed = next;
    },

    /**
     * The *first* page of the work's passages, not all of them.
     *
     * `PassageSource` declares this as the work's metadata, and for a short
     * work that is what comes back. For a long one it is a prefix: seeding a
     * complete spine costs one request per hundred passages, and production's
     * largest works are 15,904 and 15,357. `SpineFeed` appends the rest as the
     * reader reaches them.
     */
    async loadSpineMetas(requestedWorkUuid: string): Promise<SpineSeed[]> {
      if (wrongWork(requestedWorkUuid)) return [];

      const page = await getPassageMetaPage({ client, uuid: workUuid });
      // Server order is the spine's order. `sort` is sparse and not an index,
      // but it is what a saved row must keep.
      return page.metas.map(({ uuid, label, type, toh, sort }) => ({
        uuid,
        label,
        type,
        toh,
        sort,
      }));
    },
  };
};

/**
 * The loader a stack reads through: local store first, API behind it.
 *
 * Order is the point — the local source answers from disk and whatever it
 * cannot answer falls through to the network, whose snapshots are written back
 * so the next visit does not need it. Passing no local source is valid and
 * means every window comes from the API; that is the sandbox's configuration,
 * and the studio's until `lib-persistence` is wired in.
 */
export const createStackLoader = ({
  client,
  workUuid,
  spine,
  local,
  source,
  cache,
  buffer,
  extras,
}: {
  client: GraphQLClient;
  workUuid: string;
  spine?: () => Spine | undefined;
  /** Filled with loaded passages' row data beyond their content. */
  extras?: Map<string, PassageExtras>;
  /** `localPassageSource(storage)` from `lib-persistence`, when available. */
  local?: PassageSource;
  /** The network source for rows that are not passages. Defaults to the API's passages. */
  source?: PassageSource;
  /** `cachePassageSnapshots(storage)` from `lib-persistence`. */
  cache?: (workUuid: string, snapshots: PassageSnapshot[]) => Promise<void>;
  /** Passages either side of the visible range to hydrate. */
  buffer?: number;
}): PassageLoader =>
  new PassageLoader({
    sources: [
      ...(local ? [local] : []),
      source ?? graphqlPassageSource({ client, workUuid, spine, extras }),
    ],
    cache,
    buffer,
  });
