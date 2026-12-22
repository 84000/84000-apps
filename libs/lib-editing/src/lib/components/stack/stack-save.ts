import {
  createBrowserClient,
  getPassageSorts,
  savePassagesWithDeletions,
  type ExpectedVersions,
  type NewPassageAnchor,
  type Passage,
  type PassageVersionChange,
} from '@eightyfourthousand/data-access';
import type { JSONContent } from '@tiptap/core';
import type { WorkDocument } from '@eightyfourthousand/lib-doc-model';
import type { SaveReport } from '../editor/editor-context';
import { placementsFor } from './stack-placement';

/**
 * The rows a work's edited passages currently materialize to.
 *
 * The per-passage replacement for `passagesFromNodes`, which reads a whole
 * tab's editor: a passage knows it is dirty because its own document was
 * written to, so this costs the number of edits rather than the size of the
 * work. `sort` comes from the spine: stored for a saved passage, derived from
 * its neighbours for a new one.
 */
export const dirtyPassages = (work: WorkDocument): Passage[] =>
  work.store
    .dirty()
    // In reading order, which is the order the save places new passages in.
    .sort((a, b) => work.spine.indexOf(a) - work.spine.indexOf(b))
    .map((uuid) => {
      const meta = work.spine.meta(uuid);
      const doc = work.store.peek(uuid);
      if (!meta || !doc) return null;
      // As `ensureUuids()` does before the paginated editor's save: a split
      // annotation would otherwise export two rows under one uuid.
      doc.ensureUniqueMarkUuids();
      return doc.toPassage({
        label: meta.label,
        sort: work.spine.sortOf(uuid),
        type: meta.type,
        toh: meta.toh,
      });
    })
    .filter((passage): passage is Passage => passage !== null);

/**
 * The lowest sort the save's shifts can start from: a placed passage's own
 * sort, or where its anchor puts it. The two differ when the passage is first
 * in its tab: its own sort follows the nearest saved passage in any tab, which
 * in a spine whose tabs are not in sort order can sit above the anchor.
 */
const shiftedFrom = (
  work: WorkDocument,
  placed: Passage[],
  anchors: Record<string, NewPassageAnchor>,
): number =>
  Math.min(
    ...placed.map((passage) => {
      const anchor = anchors[passage.uuid];
      const uuid = anchor && ('after' in anchor ? anchor.after : anchor.before);
      const sort = uuid ? work.spine.meta(uuid)?.sort : undefined;
      if (sort === undefined || !anchor) return passage.sort;
      return Math.min(passage.sort, 'after' in anchor ? sort + 1 : sort);
    }),
  );

/**
 * Sorts that may be stale because reading them back after a save failed:
 * held sorts from `from` on, and the passages in `also`, which the save may
 * have inserted. The next save refreshes them before it builds its payload,
 * or it would write them.
 */
const staleSorts = new WeakMap<
  WorkDocument,
  { from: number; also: Set<string> }
>();

/** Read back the stored sorts from `from` on, plus `also`. False on failure. */
const refreshSorts = async (
  work: WorkDocument,
  client: ReturnType<typeof createBrowserClient>,
  from: number,
  also: Set<string> = new Set(),
): Promise<boolean> => {
  const uuids = work.spine
    .entries()
    .filter((entry) =>
      entry.sort === undefined ? also.has(entry.uuid) : entry.sort >= from,
    )
    .map((entry) => entry.uuid);
  const sorts = await getPassageSorts({ client, uuids });
  const stale = staleSorts.get(work);
  if (!sorts) {
    staleSorts.set(work, {
      from: Math.min(from, stale?.from ?? from),
      also: new Set([...also, ...(stale?.also ?? [])]),
    });
    return false;
  }
  work.spine.adoptSorts(sorts);
  if (
    stale &&
    from <= stale.from &&
    [...stale.also].every((u) => also.has(u))
  ) {
    staleSorts.delete(work);
  }
  return true;
};

// A dirty document whose passage has left the spine has nothing to save:
// counting it would hold the Save button on for good.
const editedPassages = (work: WorkDocument): string[] =>
  work.store.dirty().filter((uuid) => work.spine.meta(uuid));

/** How many passages a save would write, relabel or delete. */
export const unsavedStackChanges = (work: WorkDocument): number =>
  new Set([
    ...editedPassages(work),
    ...work.spine.labelsToStore().map(({ uuid }) => uuid),
  ]).size + work.spine.removedSinceSave().length;

/** Whether a save has anything to write or delete. */
export const hasUnsavedStackChanges = (work: WorkDocument): boolean =>
  work.spine.labelsToStore().length > 0 ||
  editedPassages(work).length > 0 ||
  work.spine.removedSinceSave().length > 0;

/**
 * Follow the local edits to some works, until `stop`. `revision` changes with
 * every one, however few passages it leaves changed: a document's version
 * rises with each change to it, and each change to the spine is counted.
 * Hydrating or releasing a clean passage leaves it as it was.
 */
export const trackEdits = (works: WorkDocument[]) => {
  let structural = 0;
  const stops = works.map((work) =>
    work.spine.observe(() => {
      structural += 1;
    }),
  );
  return {
    // A list, not a sum, so distinct edits do not cancel out.
    revision: () =>
      [
        structural,
        ...works.flatMap((work) =>
          work.store
            .dirty()
            .map((uuid) => `${uuid}:${work.store.peek(uuid)?.version}`),
        ),
      ].join(),
    stop: () => stops.forEach((stop) => stop()),
  };
};

/**
 * How many passages changed since a save was sent with these versions,
 * deletions and labels: edited again, newly edited, relabelled, or newly
 * removed or put back.
 */
const changesSince = (
  work: WorkDocument,
  versions: Map<string, number | undefined>,
  deleted: string[],
  labels: Map<string, string>,
): number => {
  const relabelled = work.spine
    .labelsToStore()
    .filter(({ uuid, label }) => labels.get(uuid) !== label)
    .map(({ uuid }) => uuid);
  // Renumbering changes a sent passage's label without editing the passage.
  const renamed = [...versions.keys()].filter((uuid) => {
    const meta = work.spine.meta(uuid);
    return meta && meta.label !== labels.get(uuid);
  });
  const edited = work.store
    .dirty()
    .filter(
      (uuid) =>
        work.spine.meta(uuid) &&
        (!versions.has(uuid) ||
          work.store.peek(uuid)?.version !== versions.get(uuid)),
    );
  const removed = new Set(work.spine.removedSinceSave());
  const sentDeleted = new Set(deleted);
  // Sent, then removed before it was ever stored: the spine records no
  // removal for it.
  const dropped = [...versions.keys()].filter(
    (uuid) => !work.spine.meta(uuid) && !removed.has(uuid),
  );
  return (
    new Set([...edited, ...relabelled, ...renamed]).size +
    dropped.length +
    [...removed].filter((uuid) => !sentDeleted.has(uuid)).length +
    deleted.filter((uuid) => !removed.has(uuid)).length
  );
};

/**
 * The version each passage was loaded at, for the save to be refused if one
 * has changed since; a new passage is expected not to exist. A passage whose
 * source gave no version is not checked.
 */
const expectedVersions = (
  work: WorkDocument,
  created: Passage[],
  passages: Passage[],
  deletedUuids: string[],
): ExpectedVersions => {
  const isNew = new Set(created.map((passage) => passage.uuid));
  return Object.fromEntries(
    [...passages.map((passage) => passage.uuid), ...deletedUuids].flatMap(
      (uuid): [string, number | null][] => {
        if (isNew.has(uuid)) return [[uuid, null]];
        const version = work.store.peek(uuid)?.storedVersion;
        return version === undefined ? [] : [[uuid, version]];
      },
    ),
  );
};

/**
 * Take in the versions a save left its passages at. A passage it touched
 * without writing, such as one it renumbered, keeps the version it was
 * loaded at unless that is the one the save started from: otherwise a change
 * made elsewhere would go unnoticed. One it wrote that was loaded without a
 * version takes the version of what it wrote, so later saves are checked.
 */
const adoptVersions = (
  work: WorkDocument,
  versions: PassageVersionChange[],
  created: Set<string>,
  written: Set<string>,
) =>
  versions.forEach(({ uuid, before, after }) => {
    const doc = work.store.peek(uuid);
    if (!doc || after === null) return;
    const held = created.has(uuid) ? null : doc.storedVersion;
    if (held === before || (held === undefined && written.has(uuid)))
      doc.storedVersion = after;
  });

const writeStackWork = async (work: WorkDocument): Promise<SaveReport> => {
  const client = createBrowserClient();
  const stale = staleSorts.get(work);
  if (stale && !(await refreshSorts(work, client, stale.from, stale.also))) {
    console.error('Failed to save passages: stored sorts could not be read');
    return { outcome: 'failed' };
  }

  // A label or type changed after its passage was released, such as by an
  // undo, needs the passage's content to be saved with it.
  const unheld = work.store
    .dirtyUnheld()
    .filter((uuid) => work.spine.meta(uuid));
  if (unheld.length) await work.store.hydrateMany(unheld);
  // Sent without them, the save would report nothing to write.
  const unloaded = unheld.filter((uuid) => !work.store.has(uuid));
  if (unloaded.length) {
    console.error('Failed to save passages: could not load', unloaded);
    return { outcome: 'failed' };
  }

  const passages = dirtyPassages(work);
  const deletedUuids = work.spine.removedSinceSave();
  if (!hasUnsavedStackChanges(work)) return { outcome: 'none' };
  // Read with the payload: an edit made while the request is in flight is
  // not in it, and must leave its passage dirty.
  const versions = new Map(
    passages.map((passage) => [
      passage.uuid,
      work.store.peek(passage.uuid)?.version,
    ]),
  );
  // Read before the write: once saved, these carry a stored sort.
  const created = passages.filter(
    (passage) => work.spine.meta(passage.uuid)?.sort === undefined,
  );

  const { anchors, moves } = placementsFor(work, passages);
  const placed = passages.filter(
    (passage) => passage.uuid in anchors || passage.uuid in moves,
  );
  // A save that changes which passages there are, or their order, needs the
  // whole of a renumbered series, which the server would renumber itself.
  const relabels = (
    placed.length > 0 || deletedUuids.length > 0
      ? work.spine.renumberedLabels()
      : work.spine.labelsToStore()
  ).map(({ uuid, label, from }) => ({ uuid, label, from }));
  const sentLabels = new Map(
    [...passages, ...relabels].map((row) => [row.uuid, row.label]),
  );
  // Before the save, which moves the anchors' sorts.
  const placedFrom = shiftedFrom(work, placed, { ...anchors, ...moves });
  const knownCommentAnnotationUuids = [
    ...new Set(
      passages.flatMap(
        (passage) =>
          work.store.peek(passage.uuid)?.loadedCommentAnnotations() ?? [],
      ),
    ),
  ];
  work.spine.noteSaveSent();
  const result = await savePassagesWithDeletions({
    client,
    passages,
    deletedUuids,
    anchors,
    moves,
    knownCommentAnnotationUuids,
    expectedVersions: expectedVersions(work, created, passages, deletedUuids),
    ...(relabels.length ? { relabels } : {}),
  }).catch((error: unknown) => {
    // A commit whose answer was lost comes back as `outcomeUnknown`, so a
    // throw is a failure before it.
    console.error('Failed to save passages:', error);
    return null;
  });
  const createdUuids = new Set(created.map((passage) => passage.uuid));
  // The save may have shifted sorts before it failed, and written the rows
  // if only its response was lost; a retry must send the sorts the server
  // holds, not the ones sent here.
  const resetSorts = async () => {
    if (placed.length)
      await refreshSorts(work, client, placedFrom, createdUuids);
  };
  if (result?.outcomeUnknown) {
    console.error('Save may have been applied:', result.error);
    const notStored = work.spine.doubtStoredLabels(relabels);
    return {
      outcome: 'unknown',
      unconfirmed: {
        sent: passages.map((passage) => passage.uuid),
        inserted: [...createdUuids],
        deleted: deletedUuids,
        newerChanges: () =>
          changesSince(work, versions, deletedUuids, sentLabels),
        // Nothing was settled, so the passages are still dirty.
        restore: async () => {
          notStored();
          await resetSorts();
        },
        replayable: !placed.length && !deletedUuids.length,
      },
    };
  }
  if (result?.conflict) {
    console.error('Save refused:', result.error);
    await resetSorts();
    return {
      outcome: 'conflict',
      conflict: {
        passages: result.conflict.passageUuids.map(
          (uuid) => work.spine.meta(uuid)?.label || uuid,
        ),
      },
    };
  }
  if (!result?.success) {
    console.error('Failed to save passages:', result?.error ?? 'unknown error');
    await resetSorts();
    return { outcome: 'failed' };
  }

  result.warnings?.forEach((warning) => console.warn(warning));

  adoptVersions(
    work,
    result.versions ?? [],
    createdUuids,
    new Set(passages.map((passage) => passage.uuid)),
  );
  // Only after the server has it: a document marked synced on a failed write
  // would drop the edit from the next save.
  passages.forEach((passage) => {
    const doc = work.store.peek(passage.uuid);
    doc?.recordSyncedCommentAnnotations(
      passage.annotations
        .filter((annotation) => annotation.type === 'comment')
        .map((annotation) => annotation.uuid),
    );
    doc?.markSynced(versions.get(passage.uuid));
  });
  work.spine.settleSave({
    deleted: deletedUuids,
    created: [...createdUuids],
  });
  // Put back while the save deleted them: they are new again.
  work.spine
    .restoredSinceSave()
    .forEach((uuid) => work.store.peek(uuid)?.markDirty());
  work.spine.adoptSorts(
    new Map((result.passages ?? []).map((row) => [row.uuid, row.sort])),
  );
  // Before the labels shown: these hold whatever was edited meanwhile.
  work.spine.noteStoredLabels([
    ...passages,
    ...relabels,
    ...(result.passages ?? []).filter((row) => typeof row.label === 'string'),
    ...(result.renumberedPassages ?? []),
  ]);
  // The labels the server settled on for what it saved, unless changed since.
  work.spine.applyLabels(
    (result.passages ?? []).filter(
      (row) =>
        typeof row.label === 'string' &&
        row.label !== sentLabels.get(row.uuid) &&
        work.spine.meta(row.uuid)?.label === sentLabels.get(row.uuid),
    ),
  );
  // Inserting or deleting renumbers the rest of a series server-side.
  if (result.renumberedPassages?.length) {
    // Except those renumbered or put back while it ran.
    const waiting = new Set(work.spine.labelsToStore().map(({ uuid }) => uuid));
    work.spine.applyLabels(
      result.renumberedPassages.filter(({ uuid }) => !waiting.has(uuid)),
    );
  }

  // Placing shifted the sorts from the first placed passage on, including
  // passages this spine does not hold, so read them back rather than guess.
  if (placed.length) {
    await refreshSorts(work, client, placedFrom, createdUuids);
  }
  return { outcome: 'saved' };
};

/**
 * Write a work's edited passages and delete the ones it removed, and mark
 * them synced once the server agrees.
 *
 * When the outcome is unknown nothing is settled, and the report says what
 * to read back to learn whether the save was applied. A passage changed
 * elsewhere since it was loaded refuses the save, which writes nothing and
 * settles nothing.
 */
export const saveStackWork = async (
  work: WorkDocument,
): Promise<SaveReport> => {
  try {
    return await writeStackWork(work);
  } finally {
    work.spine.noteSaveAnswered();
  }
};

/**
 * Take in passages the server rewrote, such as by a replace, so the stack's
 * copies don't write the old text back on the next save.
 *
 * Only held passages need it: the rest load fresh. One with unsaved edits is
 * left alone rather than overwritten.
 */
export const applyServerPassages = (
  work: WorkDocument,
  passages: {
    uuid: string;
    json?: {
      attrs?: Record<string, unknown>;
      content?: unknown[];
    } | null;
  }[],
) =>
  work.adoptServerContent(
    passages.flatMap(({ uuid, json }) => {
      if (!json) return [];
      const version = json.attrs?.version;
      return [
        {
          uuid,
          content: (json.content ?? []) as JSONContent[],
          ...(typeof version === 'number' ? { version } : {}),
        },
      ];
    }),
  );
