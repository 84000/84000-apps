import { Array as YArray, Doc, Map as YMap, transact } from 'yjs';
import { renumberLabelsFrom } from './labels';
import { LabelBases } from './label-bases';
import { labelsWithoutUnsaved } from './restore-labels';
import {
  METAS_KEY,
  ORDER_KEY,
  metaMap,
  placementFor,
  type MutateOptions,
  type SpineSeed,
} from './spine-meta';
import type {
  LabelBase,
  LabelChange,
  PassageMeta,
  RowPlace,
  SpineEntry,
  SpineRange,
  StackRowType,
} from './types';

export type { MutateOptions, SpineSeed } from './spine-meta';

/** Transaction origin for every write this class makes. */
export const SPINE_ORIGIN = 'spine';

/**
 * The work-level document: which passages a work has, in what order, and
 * everything about them except their content.
 *
 * One spine is held for the whole session — it is small enough to, holding a
 * handful of short strings per passage rather than a document. That is the
 * point of the split: the spine answers "what is passage 4,812 called and
 * where does it sit" without hydrating anything, so ordering, labelling and
 * navigation stay O(1) in the size of the work's text.
 *
 * The order lives in a `Y.Array` so concurrent inserts from two editors
 * interleave rather than clobber; the metadata lives in a `Y.Map` of `Y.Map`s
 * so two editors relabelling different passages never conflict.
 */
export class Spine {
  readonly workUuid: string;
  readonly doc: Doc;

  private order: YArray<string>;
  private metas: YMap<YMap<unknown>>;
  private bases: LabelBases;
  /**
   * Saved passages deleted since the last save, which it has to delete, with
   * what the server has of each, for one that is put back.
   */
  private removedSaved = new Map<
    string,
    Pick<PassageMeta, 'sort' | 'labelBase'>
  >();
  /** Passages a save deleted, so putting one back makes it new again. */
  private deletedOnServer = new Set<string>();
  /** Passages put back after a save deleted them; the next save inserts them. */
  private restored = new Set<string>();

  constructor(workUuid: string, doc: Doc = new Doc()) {
    this.workUuid = workUuid;
    this.doc = doc;
    this.order = doc.getArray<string>(ORDER_KEY);
    this.metas = doc.getMap<YMap<unknown>>(METAS_KEY);
    this.bases = new LabelBases(this.metas);
  }

  /**
   * Replace the spine's contents with `passages`.
   *
   * Used when seeding a work from the server for the first time. It is a
   * single transaction so observers see one change, not one per passage.
   */
  seed(passages: SpineSeed[]) {
    transact(
      this.doc,
      () => {
        this.order.delete(0, this.order.length);
        [...this.metas.keys()].forEach((key) => this.metas.delete(key));
        this.deletedOnServer.clear();
        this.restored.clear();
        // Deletions not saved yet are kept: the server still has those rows.
        passages.forEach((passage) => this.appendUnsafe(passage));
      },
      SPINE_ORIGIN,
    );
  }

  // ------------------------------------------------------------- reading

  /** Number of passages in the work. */
  get length() {
    return this.order.length;
  }

  /** Passage uuids in order. */
  uuids(): string[] {
    return this.order.toArray();
  }

  /** Position of a passage, or -1 if the spine does not have it. */
  indexOf(uuid: string): number {
    return this.order.toArray().indexOf(uuid);
  }

  /** The uuid at a position, or undefined when out of range. */
  uuidAt(index: number): string | undefined {
    if (index < 0 || index >= this.order.length) return undefined;
    return this.order.get(index);
  }

  /** Metadata for one passage, or null when the spine does not have it. */
  meta(uuid: string): PassageMeta | null {
    const entry = this.metas.get(uuid);
    if (!entry) return null;
    return {
      uuid,
      label: (entry.get('label') as string) ?? '',
      type: (entry.get('type') as StackRowType) ?? 'unknown',
      panel: (entry.get('panel') as string) ?? 'main',
      tab: (entry.get('tab') as string) ?? 'translation',
      toh: entry.get('toh') as PassageMeta['toh'],
      ...(typeof entry.get('sort') === 'number'
        ? { sort: entry.get('sort') as number }
        : {}),
      ...(entry.get('labelBase')
        ? { labelBase: entry.get('labelBase') as LabelBase }
        : {}),
      ...(entry.get('parent') ? { parent: entry.get('parent') as string } : {}),
      ...(entry.get('depth') ? { depth: entry.get('depth') as number } : {}),
    };
  }

  /** Every passage in order, with its position. */
  entries(): SpineEntry[] {
    return this.order.toArray().flatMap((uuid, index) => {
      const meta = this.meta(uuid);
      return meta ? [{ ...meta, index }] : [];
    });
  }

  /** The passages in a half-open range of positions, clamped to the spine. */
  slice(range: SpineRange): SpineEntry[] {
    const start = Math.max(0, Math.min(range.start, this.order.length));
    const end = Math.max(start, Math.min(range.end, this.order.length));
    const uuids = this.order.slice(start, end);
    return uuids.flatMap((uuid, offset) => {
      const meta = this.meta(uuid);
      return meta ? [{ ...meta, index: start + offset }] : [];
    });
  }

  /**
   * A window of `radius` passages either side of `index`, clamped to the
   * spine. This is the shape a virtualized view asks for.
   */
  window(index: number, radius: number): SpineRange {
    const start = Math.max(0, index - radius);
    const end = Math.min(this.order.length, index + radius + 1);
    return { start, end };
  }

  /**
   * The passages shown in one tab, in order — everything that tab renders.
   *
   * This is the grouping the UI actually draws, and the one worth asking the
   * spine for. Section headers come with their tab, because
   * `panelAndTabForContentType` folds `endnotesHeader` into `endnotes`.
   */
  tab(tab: string): SpineEntry[] {
    return this.entries().filter((entry) => entry.tab === tab);
  }

  /** The passages shown in one panel — `'main'` or `'right'`. */
  panel(panel: string): SpineEntry[] {
    return this.entries().filter((entry) => entry.panel === panel);
  }

  /**
   * The passages of one type, in order.
   *
   * Narrower than `tab`: a type excludes its section header, where the tab
   * includes it. The reader fetches by type (`getTranslationBlocks({ type })`),
   * so the spine answers that question too.
   */
  ofType(type: StackRowType): SpineEntry[] {
    return this.entries().filter((entry) => entry.type === type);
  }

  /**
   * The `sort` value a passage's materialized row should carry.
   *
   * A saved passage keeps its stored sort. One created locally sits after the
   * nearest saved passage before it, as a paginated split does; the save makes
   * room for it. With no stored sorts at all, position is the only answer.
   */
  sortOf(uuid: string): number {
    const order = this.order.toArray();
    const index = order.indexOf(uuid);
    if (index < 0) return -1;
    const stored = this.storedSort(uuid);
    if (stored !== undefined) return stored;

    for (let i = index - 1; i >= 0; i--) {
      const before = this.storedSort(order[i]);
      if (before !== undefined) return before + (index - i);
    }
    for (let i = index + 1; i < order.length; i++) {
      const after = this.storedSort(order[i]);
      if (after !== undefined) return after;
    }
    return index;
  }

  /** Saved passages deleted since the last save, for it to delete. */
  removedSinceSave(): string[] {
    return [...this.removedSaved.keys()];
  }

  /** Passages put back after a save deleted them, for the next to insert. */
  restoredSinceSave(): string[] {
    return [...this.restored];
  }

  /**
   * Reconcile with a save that succeeded, including what changed while it
   * ran: a deleted passage put back meanwhile is new again, and a passage it
   * created that was deleted meanwhile now has to be deleted.
   */
  settleSave({ deleted, created }: { deleted: string[]; created: string[] }) {
    transact(
      this.doc,
      () => {
        this.bases.settle();
        deleted.forEach((uuid) => {
          this.removedSaved.delete(uuid);
          const entry = this.metas.get(uuid);
          if (entry) {
            entry.delete('sort');
            entry.delete('labelBase');
            this.restored.add(uuid);
          } else {
            this.deletedOnServer.add(uuid);
          }
        });
        created.forEach((uuid) => {
          this.restored.delete(uuid);
          if (!this.metas.has(uuid)) this.removedSaved.set(uuid, {});
        });
      },
      SPINE_ORIGIN,
    );
  }

  /**
   * Adopt stored sorts read back from the server, e.g. after a save that
   * inserted passages and shifted the sorts after them. Passages the spine
   * does not hold are ignored.
   */
  adoptSorts(sorts: Map<string, number>) {
    if (!sorts.size) return;
    transact(
      this.doc,
      () =>
        sorts.forEach((sort, uuid) => this.metas.get(uuid)?.set('sort', sort)),
      SPINE_ORIGIN,
    );
  }

  // ------------------------------------------------------------- writing

  /**
   * Insert a passage at `index`, renumbering the labels below it.
   *
   * Returns the entry as inserted. Out-of-range indices are clamped, so
   * `insert(meta, spine.length)` appends.
   */
  insert(
    passage: SpineSeed,
    index: number,
    options: MutateOptions = {},
  ): { entry: SpineEntry; labelChanges: LabelChange[] } {
    const at = Math.max(0, Math.min(index, this.order.length));
    let labelChanges: LabelChange[] = [];
    transact(
      this.doc,
      () => {
        // Put back after a save deleted it: the server no longer has the row,
        // so its stored sort describes nothing and it is saved as new.
        const gone = this.deletedOnServer.delete(passage.uuid);
        this.order.insert(at, [passage.uuid]);
        this.metas.set(
          passage.uuid,
          metaMap(
            gone
              ? { ...passage, sort: undefined, labelBase: undefined }
              : { ...passage, ...this.removedSaved.get(passage.uuid) },
          ),
        );
        if (gone) this.restored.add(passage.uuid);
        // Put back, e.g. by undo: nothing to delete after all.
        this.removedSaved.delete(passage.uuid);
        // No anchor label: the caller chose the new passage's own label.
        if (options.renumber !== false) labelChanges = this.renumberRun(at);
      },
      SPINE_ORIGIN,
    );
    return {
      entry: { ...(this.meta(passage.uuid) as PassageMeta), index: at },
      labelChanges,
    };
  }

  /**
   * Remove passages, renumbering from the position the first removal left.
   *
   * Passages that were never saved are the exception: the save has nothing to
   * delete, so nothing after them is renumbered in the store, and here the
   * labels go back to what they were without them. See `labelsWithoutUnsaved`.
   *
   * Takes a set rather than one uuid because a cross-passage delete removes a
   * contiguous run, and doing that as one transaction keeps the intermediate
   * states — where the order and the metadata disagree — off the wire.
   */
  remove(uuids: string[], options: MutateOptions = {}): LabelChange[] {
    const targets = new Set(uuids);
    if (!targets.size) return [];
    let labelChanges: LabelChange[] = [];
    transact(
      this.doc,
      () => {
        const current = this.order.toArray();
        const firstIndex = current.findIndex((uuid) => targets.has(uuid));
        if (firstIndex < 0) return;

        const unsaved = current.every(
          (uuid) => !targets.has(uuid) || this.storedSort(uuid) === undefined,
        );
        if (unsaved && options.renumber !== false) {
          labelChanges = this.removeUnsaved(current, targets);
          return;
        }

        const anchorIndex = Math.max(0, firstIndex - 1);
        const anchorLabel = this.meta(current[anchorIndex])?.label;

        // Walk backwards so each deletion's index stays valid.
        for (let i = current.length - 1; i >= 0; i--) {
          if (!targets.has(current[i])) continue;
          if (options.deleted && this.storedSort(current[i]) !== undefined) {
            const { sort, labelBase } = this.meta(current[i]) ?? {};
            this.removedSaved.set(current[i], { sort, labelBase });
          }
          this.order.delete(i, 1);
          this.metas.delete(current[i]);
        }
        if (options.renumber !== false) {
          labelChanges = this.bases.release(
            this.renumberRun(anchorIndex, anchorLabel),
          );
        }
      },
      SPINE_ORIGIN,
    );
    return labelChanges;
  }

  /** Remove passages the server never had, undoing what adding them did. */
  private removeUnsaved(order: string[], targets: Set<string>): LabelChange[] {
    const entries = this.entries();
    const staying = entries.filter(({ uuid }) => !targets.has(uuid));
    let removed = 0;
    const left = entries.flatMap((row, index) =>
      targets.has(row.uuid) ? [{ at: index - removed++, row }] : [],
    );
    for (let i = order.length - 1; i >= 0; i--) {
      if (!targets.has(order[i])) continue;
      this.order.delete(i, 1);
      this.metas.delete(order[i]);
    }
    return [...labelsWithoutUnsaved(staying, left)].map(([at, to]) => {
      const { uuid, label: from } = staying[at];
      this.metas.get(uuid)?.set('label', to);
      return { uuid, from, to };
    });
  }

  /**
   * Move a passage to a new position, renumbering both the run it left and
   * the run it joined.
   *
   * `Y.Array` has no move primitive, so this is a delete plus an insert. Two
   * editors reordering the same passage concurrently therefore end with it in
   * one of the two places rather than duplicated — but a passage moved by one
   * editor while another edits it keeps its document either way, because the
   * document is not stored here.
   */
  move(
    uuid: string,
    toIndex: number,
    options: MutateOptions = {},
  ): { moved: boolean; from: number; to: number; labelChanges: LabelChange[] } {
    const from = this.indexOf(uuid);
    if (from < 0) return { moved: false, from: -1, to: -1, labelChanges: [] };
    const to = Math.max(0, Math.min(toIndex, this.order.length - 1));
    if (from === to) return { moved: true, from, to, labelChanges: [] };

    const anchorIndex = Math.min(from, to);
    const anchorLabel = this.meta(this.order.get(anchorIndex))?.label;

    let labelChanges: LabelChange[] = [];
    transact(
      this.doc,
      () => {
        this.order.delete(from, 1);
        this.order.insert(to, [uuid]);
        if (options.renumber !== false) {
          labelChanges = this.bases.release(
            this.renumberRun(anchorIndex, anchorLabel),
          );
        }
      },
      SPINE_ORIGIN,
    );
    return { moved: true, from, to, labelChanges };
  }

  /**
   * Set one passage's label by hand, leaving the rest of the run alone. It
   * keeps it whatever unsaved passages come and go.
   */
  setLabel(uuid: string, label: string): LabelChange | null {
    return transact(this.doc, () => this.bases.name(uuid, label), SPINE_ORIGIN);
  }

  /** Set what rows nest under. An absent parent is the top level. */
  setParents(changes: { uuid: string; parent?: string }[]) {
    if (!changes.length) return;
    transact(
      this.doc,
      () =>
        changes.forEach(({ uuid, parent }) => {
          const entry = this.metas.get(uuid);
          if (!entry) return;
          if (parent) entry.set('parent', parent);
          else entry.delete('parent');
        }),
      SPINE_ORIGIN,
    );
  }

  /** Write rows' labels and nesting where they differ, as one change. */
  applyPlaces(places: Map<string, RowPlace>) {
    const changed = [...places].filter(([uuid, place]) => {
      const meta = this.meta(uuid);
      return (
        meta &&
        (meta.label !== place.label ||
          meta.parent !== place.parent ||
          (meta.depth ?? 0) !== (place.depth ?? 0))
      );
    });
    if (!changed.length) return;
    transact(
      this.doc,
      () =>
        changed.forEach(([uuid, { label, parent, depth }]) => {
          const entry = this.metas.get(uuid);
          if (!entry) return;
          entry.set('label', label);
          if (parent) entry.set('parent', parent);
          else entry.delete('parent');
          if (depth) entry.set('depth', depth);
          else entry.delete('depth');
        }),
      SPINE_ORIGIN,
    );
  }

  /** Set one passage's type, re-deriving where it is surfaced. */
  setType(uuid: string, type: StackRowType) {
    const entry = this.metas.get(uuid);
    if (!entry) return;
    const { panel, tab } = placementFor(type);
    transact(
      this.doc,
      () => {
        entry.set('type', type);
        entry.set('panel', panel);
        entry.set('tab', tab);
      },
      SPINE_ORIGIN,
    );
  }

  /**
   * Renumber the labels following `anchorIndex`.
   *
   * This is the whole of what `normalizeLabelsAfter` used to do by walking the
   * editor document: read the labels, compute the run, write back the ones
   * that moved. No passage document is opened.
   */
  renumberFrom(anchorIndex: number, anchorFrom?: string): LabelChange[] {
    const uuids = this.order.toArray();
    const labels = uuids.map((uuid) => this.meta(uuid)?.label ?? '');
    const tohs = uuids.map((uuid) => this.meta(uuid)?.toh);
    const changes = renumberLabelsFrom(labels, anchorIndex, tohs, anchorFrom);
    if (!changes.size) return [];

    const applied: LabelChange[] = [];
    transact(
      this.doc,
      () => {
        changes.forEach((label, index) => {
          const uuid = uuids[index];
          const entry = this.metas.get(uuid);
          if (!entry) return;
          applied.push({ uuid, from: labels[index], to: label });
          entry.set('label', label);
        });
      },
      SPINE_ORIGIN,
    );
    return applied;
  }

  /**
   * Renumber a run, first forcing the label at its anchor.
   *
   * A removal or a move can leave a *different* passage sitting at the anchor
   * position, carrying the label it had somewhere else — deleting the first
   * passage of a work promotes the second, which still reads "2".
   * `renumberLabelsFrom` never touches its own anchor, so without this the run
   * is renumbered consistently from a wrong starting point and the whole work
   * is off by one. The label a position holds survives a reshuffle of the
   * passages under it, so restoring it is what makes the rest fall into place.
   */
  private renumberRun(
    anchorIndex: number,
    anchorLabel?: string,
  ): LabelChange[] {
    const changes: LabelChange[] = [];
    const anchorUuid = this.order.get(anchorIndex);
    const current = anchorUuid ? this.meta(anchorUuid)?.label : undefined;

    if (
      anchorUuid &&
      anchorLabel &&
      current !== undefined &&
      current !== anchorLabel
    ) {
      changes.push({ uuid: anchorUuid, from: current, to: anchorLabel });
      this.metas.get(anchorUuid)?.set('label', anchorLabel);
    }
    return [...changes, ...this.renumberFrom(anchorIndex, current)];
  }

  /**
   * Set labels to one side of the changes given, without renumbering.
   *
   * The command log's route back to a previous labelling: it holds the exact
   * before/after pairs the original renumber produced, so restoring them is a
   * write, not a recomputation. `storedLeft` says the replay took a stored
   * passage from its place, which the next save renumbers for.
   */
  replayLabels(
    changes: LabelChange[],
    side: 'from' | 'to',
    storedLeft = false,
  ) {
    if (!changes.length) return;
    transact(
      this.doc,
      () => this.bases.replay(changes, side, storedLeft),
      SPINE_ORIGIN,
    );
  }

  /**
   * Relabel passages after a move. The save renumbers for the passages named
   * in `released`, so they no longer hold their stored numbers. Returns the
   * changes to record.
   */
  relabel(
    changes: LabelChange[],
    released: (uuid: string) => boolean,
  ): LabelChange[] {
    if (!changes.length) return changes;
    return transact(
      this.doc,
      () => {
        changes.forEach(({ uuid, to }) =>
          this.metas.get(uuid)?.set('label', to),
        );
        return changes.flatMap((change) =>
          released(change.uuid) ? this.bases.release([change]) : [change],
        );
      },
      SPINE_ORIGIN,
    );
  }

  /** Note the labels a save is about to be sent with. */
  beginSave() {
    this.bases.beginSave();
  }

  /** Adopt labels the server gave passages in a save. */
  adoptLabels(rows: { uuid: string; label: string }[]) {
    if (!rows.length) return;
    transact(
      this.doc,
      () => rows.forEach(({ uuid, label }) => this.bases.adopt(uuid, label)),
      SPINE_ORIGIN,
    );
  }

  // ------------------------------------------------------- observation

  /**
   * Observe any change to the order or the metadata.
   *
   * Returns an unsubscribe function; `deep` because the metadata is a map of
   * maps and a relabel changes only the inner one.
   */
  observe(listener: () => void): () => void {
    const handler = () => listener();
    this.order.observeDeep(handler);
    this.metas.observeDeep(handler);
    return () => {
      this.order.unobserveDeep(handler);
      this.metas.unobserveDeep(handler);
    };
  }

  // ------------------------------------------------------------ private

  /** Insert at the end without a transaction of its own. Callers wrap. */
  private appendUnsafe(passage: SpineSeed) {
    this.order.push([passage.uuid]);
    this.metas.set(passage.uuid, metaMap(passage));
  }

  private storedSort(uuid: string): number | undefined {
    const sort = this.metas.get(uuid)?.get('sort');
    return typeof sort === 'number' ? sort : undefined;
  }
}
