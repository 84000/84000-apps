import {
  AnnotationDTO,
  BodyItemType,
  DataClient,
  Passage,
  TohokuCatalogEntry,
  passagesToRowDTO,
} from '../../types';
import { commitSave } from './commit';
import { folioAnnotationBlock, planEndNoteCleanup } from './deletion';
import { planSaveLabels } from './labels';
import { checkMoveShape, checkMoves } from './moves';
import { makeRoomForPassages, sortsAfterShift } from './placement';
import { findOutOfRange, planAnnotations, planPassages } from './plan';
import { inBatches } from '../in-batches';
import { readPassageReferences } from '../references';
import {
  readDeletedPassages,
  readExistingAnnotations,
  readExistingPassages,
  readRelabelled,
  readStaleVersions,
  type DeletedPassageRow,
} from './reads';
import {
  failure,
  type ExpectedVersions,
  type NewPassageAnchor,
  type PassageAnchor,
  type PassageRelabel,
  type SavePassagesWithDeletionsResult,
  type SavedPassageRow,
} from './types';
import { validateSave } from './validate';

/**
 * Persists edited passages and their annotations, and removes deleted
 * passages.
 *
 * The input is validated, every row the save depends on is read, and every
 * write is planned, labels and endnote cleanup included, before anything is
 * written. Room is then made for new passages (sort shifts, which only open
 * gaps), and the rest is committed in one transaction by
 * `apply_passage_save`: all of it lands, or none of it. With `chunked`, a
 * large save that only writes rows is committed in chunks instead, and a
 * failure leaves the chunks before it written; see `commitSave`.
 *
 * A failure that may have been applied, because the commit's response was
 * lost, sets `outcomeUnknown`. Every write is an upsert or delete keyed by
 * uuid, so retrying the same save converges on content. Labels the server
 * gave the saved passages may not survive: once those passages exist, a
 * retry writes back the labels the client sent.
 *
 * A save places new passages, and moves existing ones only by `moves`: a
 * changed `sort` on an existing passage is ignored. A moved passage keeps
 * its uuid, and with it everything that refers to it.
 *
 * With `expectedVersions`, a save planned from an old view is refused: if
 * any of those passages has changed since, nothing is written and the result
 * names them in `conflict`. Without, the save writes over whatever is stored.
 */
export const savePassagesWithDeletions = async ({
  client,
  passages: inputPassages,
  deletedUuids: inputDeletedUuids = [],
  anchors,
  moves = {},
  rawAnnotations,
  keepAnnotationUuids: inputKeepAnnotationUuids,
  knownCommentAnnotationUuids,
  chunked = false,
  expectedVersions = {},
  relabels,
}: {
  client: DataClient;
  passages: Passage[];
  deletedUuids?: string[];
  /**
   * For each new passage, the saved passage it sits next to. When given for
   * every new passage, the save places them by it and assigns their sorts;
   * see `makeRoomForPassages`.
   */
  anchors?: Record<string, NewPassageAnchor>;
  /**
   * Saved passages to move, each by a passage of the same work and editor
   * tab that stays where it is: it lands directly after or before it, with
   * any new or moved passages on the same anchor in the order `passages`
   * lists them. A moved passage must be in `passages`, with the label it is
   * to have where it lands; the rest of the series is renumbered where it
   * left and where it lands. Every new passage must then have an anchor.
   */
  moves?: Record<string, PassageAnchor>;
  /**
   * Passages' full annotation state as stored rows, every type included, by
   * passage uuid. Rows are written as given, and a stored row absent from its
   * passage's list is deleted. Such a passage sends `annotations: []`.
   */
  rawAnnotations?: Record<string, AnnotationDTO[]>;
  /**
   * Stored annotations to leave exactly as stored: not deleted, moved or
   * checked. For rows a caller could not load, such as ones out of range.
   * Does not apply to passages sent as `rawAnnotations`.
   */
  keepAnnotationUuids?: readonly string[];
  /**
   * Stored `comment` annotation uuids the caller loaded. A stored comment
   * anchor absent from the save is deleted only if listed here; any anchor
   * added concurrently outside the save is preserved and remapped.
   */
  knownCommentAnnotationUuids?: readonly string[];
  /**
   * Commit a large save that only writes rows, such as an import, in chunks
   * small enough to finish within the statement timeout. Such a save is not
   * all-or-nothing.
   */
  chunked?: boolean;
  /**
   * The version each passage was read at, or null for one expected not to
   * exist yet. Checked again under lock when the save commits.
   */
  expectedVersions?: ExpectedVersions;
  /**
   * Labels to store as given, for a caller that has numbered a series itself.
   * Its own passages may be among them. When given, even empty, the labels
   * `passages` are sent with are stored as they are too, rather than
   * renumbered. Refused as a conflict if one of these has been relabelled or
   * deleted since it was loaded.
   */
  relabels?: readonly PassageRelabel[];
}): Promise<SavePassagesWithDeletionsResult> => {
  const valid = validateSave({
    passages: inputPassages,
    deletedUuids: inputDeletedUuids,
    rawAnnotations,
    keepAnnotationUuids: inputKeepAnnotationUuids,
    relabels,
  });
  if ('error' in valid) {
    return failure(valid.error);
  }
  const {
    passages,
    deletedUuids,
    annotationRows,
    rawPassageUuids,
    keepAnnotationUuids,
  } = valid;
  const inputUuids = passages.map((p) => p.uuid);
  const moving = Object.keys(moves).length > 0;
  if (moving) {
    const shape = chunked
      ? 'a save that moves passages is never chunked'
      : checkMoveShape({ passages, deletedUuids, moves, anchors });
    if (shape) return failure(`Invalid save, nothing was saved: ${shape}`);
  }

  const notSaved = (error: string) => failure(`${error}; nothing was saved`);
  const conflicted = (passageUuids: string[], error: string, saved = 0) => ({
    ...failure(error, saved),
    conflict: { passageUuids },
  });

  // Checked before anything is shifted, then again by the commit.
  if (Object.keys(expectedVersions).length > 0) {
    const stale = await readStaleVersions(client, expectedVersions);
    if ('error' in stale) {
      return notSaved(stale.error);
    }
    if (stale.data.length > 0) {
      return conflicted(
        stale.data,
        `Nothing was saved: passages changed since they were read: ${stale.data.join(', ')}`,
      );
    }
  }
  const relabelled = await readRelabelled(client, relabels ?? []);
  if ('error' in relabelled) {
    return notSaved(relabelled.error);
  }
  const {
    stale: staleLabels,
    same: sameLabels,
    versions: relabelledVersions,
  } = relabelled.data;
  if (staleLabels.length > 0) {
    return conflicted(
      staleLabels,
      `Nothing was saved: passages were relabelled or deleted since they were read: ${staleLabels.join(', ')}`,
    );
  }
  const existingRead = await readExistingPassages(client, inputUuids);
  if ('error' in existingRead) {
    return notSaved(existingRead.error);
  }
  const existingRows = existingRead.data;
  const existingUuidSet = new Set(existingRows.map((r) => r.uuid));
  const newPassages = passages.filter((p) => !existingUuidSet.has(p.uuid));
  if (moving) {
    const checked = await checkMoves({
      client,
      moves,
      passages,
      existingRows,
      deletedUuids,
    });
    if ('conflict' in checked) {
      return conflicted(
        checked.conflict,
        `Nothing was saved: ${checked.error}`,
      );
    }
    if ('error' in checked) {
      return failure(`Invalid save, nothing was saved: ${checked.error}`);
    }
  }

  // New passages have no stored annotations.
  const annotationsRead = await readExistingAnnotations(client, [
    ...existingUuidSet,
  ]);
  if ('error' in annotationsRead) {
    return notSaved(annotationsRead.error);
  }

  let deletedPassages: DeletedPassageRow[] = [];
  if (deletedUuids.length > 0) {
    const deletedRead = await readDeletedPassages(client, deletedUuids);
    if ('error' in deletedRead) {
      return notSaved(deletedRead.error);
    }
    deletedPassages = deletedRead.data;
  }
  const deletedPassageUuids = deletedPassages.map((row) => row.uuid);
  const references = await readPassageReferences({
    client,
    passageUuids: deletedPassageUuids,
  });
  if ('error' in references) {
    return notSaved(references.error);
  }
  const blocked = folioAnnotationBlock(references.data, deletedPassages);
  if (blocked) {
    return notSaved(blocked);
  }

  const storedContent = new Map(
    existingRows.map((row) => [row.uuid, row.content]),
  );
  const {
    upserts: plannedUpserts,
    unchanged: annotationsUnchanged,
    deletes: staleAnnotations,
    warnings: planWarnings,
  } = planAnnotations({
    passages,
    annotationRows,
    existing: annotationsRead.data,
    storedContent,
    keep: keepAnnotationUuids,
    knownCommentAnnotationUuids,
    rawPassageUuids,
  });
  const endNotes = planEndNoteCleanup({
    storedReferences: references.data.links
      .filter((link) => link.kind === 'end-note-link')
      .map((link) => link.annotationUuid),
    upserts: plannedUpserts,
    unchanged: annotationsUnchanged,
    stored: new Set(annotationsRead.data.map((row) => row.uuid)),
    deletedPassageUuids,
  });
  const annotationsToUpsert = endNotes.upserts;
  const annotationsToDelete = [
    ...new Set([...staleAnnotations, ...endNotes.deletes]),
  ];
  const goes = new Set(endNotes.deletes);
  const outOfRange = findOutOfRange({
    upserts: annotationsToUpsert,
    unchanged: annotationsUnchanged.filter((row) => !goes.has(row.uuid)),
    contentByPassage: new Map(passages.map((p) => [p.uuid, p.content])),
    storedContentByPassage: storedContent,
  });
  if (outOfRange) {
    return failure(`Invalid save, nothing was saved: ${outOfRange}`);
  }

  // Make room for new and moved passages before their rows are written; a
  // sort collision here would corrupt ordering, so abort on failure. Shifts
  // only open gaps, so a save that fails after them has moved nothing.
  const room = await makeRoomForPassages({
    client,
    passages,
    newUuids: new Set(newPassages.map((p) => p.uuid)),
    anchors,
    moves,
  });
  if ('error' in room) {
    return failure(room.error);
  }
  const { placedSorts } = room;

  const sorted = await sortsAfterShift({
    client,
    passages,
    existingRows,
    placedSorts,
    shifted: newPassages.length > 0 || moving,
  });
  if ('error' in sorted) {
    return failure(sorted.error);
  }
  const { shiftedSorts } = sorted;

  const plannedLabels = await planSaveLabels({
    client,
    toSave: sorted.toSave,
    newUuids: new Set(newPassages.map((p) => p.uuid)),
    movedUuids: new Set(Object.keys(moves)),
    deleted: deletedPassages,
  });
  if ('error' in plannedLabels) {
    return failure(plannedLabels.error);
  }
  const labels = plannedLabels.data.final;
  if (relabels) {
    inputUuids.forEach((uuid) => labels.delete(uuid));
    relabels.forEach(({ uuid, label }) =>
      sameLabels.has(uuid) ? labels.delete(uuid) : labels.set(uuid, label),
    );
  }
  const toSave = sorted.toSave.map((passage) => {
    const label = labels.get(passage.uuid);
    return label === undefined ? passage : { ...passage, label };
  });
  const payloadUuids = new Set(inputUuids);

  const committed = await commitSave(
    client,
    {
      passages: planPassages(
        passagesToRowDTO(toSave),
        new Map(
          existingRows.map((row) => [
            row.uuid,
            { ...row, sort: shiftedSorts.get(row.uuid) ?? row.sort },
          ]),
        ),
      ),
      // Saved passages carry theirs.
      labels: [...labels]
        .filter(([uuid]) => !payloadUuids.has(uuid))
        .map(([uuid, label]) => ({ uuid, label })),
      annotations: annotationsToUpsert,
      deleteAnnotations: annotationsToDelete,
      deletePassages: deletedPassageUuids,
      expected: { ...relabelledVersions, ...expectedVersions },
    },
    { chunked },
  );
  if ('error' in committed) {
    if (committed.conflict) {
      return conflicted(
        committed.conflict,
        committed.error,
        committed.savedPassages,
      );
    }
    return {
      ...failure(committed.error, committed.savedPassages),
      ...(committed.outcomeUnknown ? { outcomeUnknown: true } : {}),
    };
  }
  const deletedCount = deletedPassageUuids.length;

  const warnings = [...planWarnings];
  const savedPassages: SavedPassageRow[] = [];
  for (const batch of inBatches(inputUuids)) {
    const { data, error } = await client
      .from('passages')
      .select('uuid, work_uuid, content, label, sort, type, xmlId, toh')
      .in('uuid', batch);
    if (error) {
      console.error('Error reading saved passages:', error);
      warnings.push(
        `Saved, but the saved passages could not be read back: ${error.message}`,
      );
      savedPassages.length = 0;
      break;
    }
    (data ?? []).forEach((row) =>
      savedPassages.push({
        uuid: row.uuid,
        workUuid: row.work_uuid,
        content: row.content,
        label: row.label ?? '',
        sort: row.sort,
        type: row.type as BodyItemType,
        xmlId: row.xmlId ?? null,
        toh: (row.toh as TohokuCatalogEntry) ?? null,
      }),
    );
  }

  // Rows returned in `passages` already carry their final label, so reporting
  // them again as renumbered would be redundant.
  const savedUuidSet = new Set(savedPassages.map((row) => row.uuid));
  const renumberedPassages = [...labels]
    .filter(([uuid]) => !savedUuidSet.has(uuid))
    .map(([uuid, label]) => ({ uuid, label }));

  return {
    success: true,
    savedCount: passages.length,
    deletedCount,
    passages: savedPassages,
    renumberedPassages,
    versions: committed.versions,
    ...(deletedUuids.length ? { references: references.data } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
};
