import { v4 as uuidv4 } from 'uuid';
import {
  type AnnotationDTO,
  type BodyItemType,
  type DataClient,
  type Passage,
  type PassageDTO,
  annotationFromDTO,
  annotationFromImport,
  annotationRangeFits,
  annotationToDTO,
  annotationsFromDTO,
  type TohokuCatalogEntry,
  passageFromDTO,
  serializeTohList,
} from '../types';
import { readAnnotationsByPassageUuids } from './batch';
import { looksLikeUuid, resolvePassageKeys } from './edit-keys';
import { checkEditTohs } from './edit-tohs';
import { derivedAnnotationUuid } from './derived-uuids';
import {
  REPLAN_AFTER_CONFLICT,
  savePassagesWithDeletions,
  type ExpectedVersions,
  type NewPassageAnchor,
} from './save';
import { stableStringify } from './save/diff';
import { inBatches } from './in-batches';
import type {
  AddAnnotationEdit,
  DeleteTextEdit,
  InsertPassageEdit,
  PassageEdit,
  RemoveAnnotationEdit,
} from './edit-types';

export type {
  AddAnnotationEdit,
  DeleteTextEdit,
  InsertPassageEdit,
  PassageEdit,
  RemoveAnnotationEdit,
} from './edit-types';

export type PassageEditWarning = {
  /** Absent for a warning about the save as a whole. */
  passageUuid?: string;
  message: string;
};

export type ApplyPassageEditsResult = {
  success: boolean;
  dryRun: boolean;
  /**
   * Whether the edits were written. `'unknown'` when the save's response was
   * lost: re-read the passages before issuing anything again.
   */
  applied: boolean | 'unknown';
  passages: Passage[];
  warnings: PassageEditWarning[];
  error?: string;
  /** Passages changed since this call read them; the save was refused. */
  conflict?: { passageUuids: string[] };
};

type Deletion = { start: number; end: number };

/**
 * Map an offset in the original content to its position after `deletions` are
 * removed. A position inside a deleted span collapses to that span's start.
 */
const mapOffset = (offset: number, deletions: Deletion[]): number => {
  let mapped = offset;
  for (const { start, end } of deletions) {
    if (offset >= end) {
      mapped -= end - start;
    } else if (offset > start) {
      mapped -= offset - start;
    }
  }
  return mapped;
};

/**
 * Sort the cuts and merge overlapping or repeated ones into their union, so
 * each character is removed and counted once. Returns an error message for a
 * range that is reversed or outside the content.
 */
const mergeDeletions = (
  deletions: Deletion[],
  length: number,
): Deletion[] | string => {
  const invalid = deletions.find(
    ({ start, end }) =>
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > length,
  );
  if (invalid) {
    return `Cannot delete ${invalid.start}–${invalid.end}: the range must be ordered and within the passage (length ${length}).`;
  }

  const merged: Deletion[] = [];
  for (const cut of [...deletions].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && cut.start <= last.end) {
      last.end = Math.max(last.end, cut.end);
    } else {
      merged.push({ ...cut });
    }
  }
  return merged;
};

/** Cut every deletion out of `content`, working right to left. */
const applyDeletions = (content: string, deletions: Deletion[]): string =>
  [...deletions]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, { start, end }) => text.slice(0, start) + text.slice(end),
      content,
    );

/** A row's content as its domain type would write it back. */
const normalizedContent = (row: AnnotationDTO, length: number) => {
  const dto = annotationToDTO(annotationFromDTO(row, length)) ?? row;
  return stableStringify([dto.content ?? [], dto.toh ?? null]);
};

/**
 * The row in `rows` that `row` duplicates: the same type and range, and the
 * same content once both are normalized, so rows written by older importers
 * with other key sets still match.
 */
const duplicateOf = (
  rows: AnnotationDTO[],
  row: AnnotationDTO,
  length: number,
) =>
  rows.find(
    (other) =>
      other.type === row.type &&
      other.start === row.start &&
      other.end === row.end &&
      normalizedContent(other, length) === normalizedContent(row, length),
  );

/** Whether `text` is exactly what `start`–`end` covers, the range lying inside the content. */
const textAt = (content: string, start: number, end: number, text: string) =>
  start <= end && end <= content.length && content.slice(start, end) === text;

const unknownPassages = (refs: string[]) =>
  `No passage ${refs.map((ref) => JSON.stringify(ref)).join(', ')}: not a passage uuid, nor the key of an insert-passage in this call.`;

const isPassageEditFor = (edit: PassageEdit, uuid: string) =>
  edit.op !== 'insert-passage' && edit.passageUuid === uuid;

/**
 * Compute the edited passages without touching the database.
 *
 * Every offset in `edits` is read in the coordinates of the passage as given,
 * before any edit is applied. Deletions are cut, the stored annotation rows
 * of every type are moved onto the shortened content, and added annotations
 * land at the mapped position of the offset supplied, so a caller describes
 * what it wants changed and never tracks what its own edits moved.
 *
 * Returns each edited passage's full annotation state as stored rows, written
 * back verbatim apart from their offsets, and the same as domain annotations
 * for display.
 */
export const applyEditsToPassages = ({
  workUuid,
  passages,
  annotations,
  edits,
  elsewhere = new Set(),
  newPassageUuids = new Map(),
}: {
  workUuid: string;
  passages: Passage[];
  /** Every stored annotation row of each passage, by passage uuid. */
  annotations: Map<string, AnnotationDTO[]>;
  edits: PassageEdit[];
  /**
   * Annotation uuids stored on a passage other than the one an add derives
   * them for. An add never takes one: the save would move that row.
   */
  elsewhere?: ReadonlySet<string>;
  /** The uuid each insert's passage takes; a new one when absent. */
  newPassageUuids?: ReadonlyMap<InsertPassageEdit, string>;
}): {
  passages: Passage[];
  rawAnnotations: Record<string, AnnotationDTO[]>;
  warnings: PassageEditWarning[];
  /** Each inserted passage's neighbour, for the save to place it by. */
  anchors: Record<string, NewPassageAnchor>;
  error?: string;
} => {
  const warnings: PassageEditWarning[] = [];
  const anchors: Record<string, NewPassageAnchor> = {};
  const rawAnnotations: Record<string, AnnotationDTO[]> = {};
  const stored = new Map(passages.map((passage) => [passage.uuid, passage]));
  const edited: Passage[] = [];
  const fail = (error: string) => ({
    passages: [],
    rawAnnotations: {},
    warnings,
    anchors,
    error,
  });

  // Inserted passages are built first, so adds in the same call can fill them.
  const inserted = new Map<string, Passage>();
  for (const edit of edits) {
    if (edit.op !== 'insert-passage') {
      continue;
    }
    const anchor = stored.get(edit.before);
    if (!anchor) {
      return fail(`Cannot insert before ${edit.before}: no such passage.`);
    }
    // Placed by the passage it goes before: several inserts in one save
    // would otherwise share this sort and tie.
    const uuid = newPassageUuids.get(edit) ?? uuidv4();
    anchors[uuid] = { before: edit.before };
    inserted.set(uuid, {
      uuid,
      workUuid,
      content: edit.content,
      label: edit.label ?? '',
      sort: anchor.sort,
      type: (edit.type ?? anchor.type) as BodyItemType,
      toh: anchor.toh,
      annotations: [],
    });
  }

  for (const [uuid, passage] of [...stored, ...inserted]) {
    const forPassage = edits.filter((edit) => isPassageEditFor(edit, uuid));
    if (forPassage.length === 0) {
      if (inserted.has(uuid)) {
        rawAnnotations[uuid] = [];
        edited.push(passage);
      }
      continue;
    }

    const cuts = forPassage.filter(
      (edit): edit is DeleteTextEdit => edit.op === 'delete-text',
    );
    const deletions = mergeDeletions(
      cuts.map(({ start, end }) => ({ start, end })),
      passage.content.length,
    );
    if (typeof deletions === 'string') {
      return fail(`Passage ${uuid}: ${deletions}`);
    }
    const misread = cuts.find(
      (cut) => passage.content.slice(cut.start, cut.end) !== cut.text,
    );
    if (misread) {
      const found = passage.content.slice(misread.start, misread.end);
      return fail(
        `Passage ${uuid}: expected ${JSON.stringify(misread.text)} at ${misread.start}–${misread.end} but found ${JSON.stringify(found)}. If this edit was already applied, re-read the passage.`,
      );
    }
    const misplaced = forPassage.find(
      (edit): edit is AddAnnotationEdit =>
        edit.op === 'add-annotation' &&
        edit.text !== undefined &&
        !textAt(passage.content, edit.start, edit.end ?? edit.start, edit.text),
    );
    if (misplaced) {
      const end = misplaced.end ?? misplaced.start;
      const length = passage.content.length;
      const found =
        end > length
          ? `the range runs past the passage, ${length} characters`
          : `found ${JSON.stringify(passage.content.slice(misplaced.start, end))}`;
      return fail(
        `Passage ${uuid}: expected ${JSON.stringify(misplaced.text)} at ${misplaced.start}–${end} but ${found}. If the passage has changed since it was read, re-read it.`,
      );
    }

    const removed = new Set(
      forPassage
        .filter(
          (edit): edit is RemoveAnnotationEdit =>
            edit.op === 'remove-annotation',
        )
        .map((edit) => edit.annotationUuid),
    );

    const content = applyDeletions(passage.content, deletions);
    const storedRows = annotations.get(uuid) ?? [];
    const rows: AnnotationDTO[] = [];

    for (const annotationUuid of removed) {
      if (!storedRows.some((row) => row.uuid === annotationUuid)) {
        warnings.push({
          passageUuid: uuid,
          message: `Did not remove annotation ${annotationUuid}: it is not on this passage.`,
        });
      }
    }

    for (const row of storedRows) {
      if (removed.has(row.uuid)) {
        continue;
      }
      // A stored row already out of range cannot be moved meaningfully; it
      // is carried as stored.
      if (
        deletions.length > 0 &&
        !annotationRangeFits(row.start, row.end, passage.content.length)
      ) {
        rows.push(row);
        warnings.push({
          passageUuid: uuid,
          message: `Left ${row.type} annotation ${row.uuid} as stored: its range [${row.start}, ${row.end}) was already outside the passage.`,
        });
        continue;
      }
      const start = mapOffset(row.start, deletions);
      const end = mapOffset(row.end, deletions);
      // A range that collapses marked text that no longer exists; keeping it
      // as a zero-length annotation would change what it means.
      if (row.start !== row.end && start === end) {
        warnings.push({
          passageUuid: uuid,
          message: `Dropped ${row.type} annotation ${row.uuid}: the text it marked was deleted.`,
        });
        continue;
      }
      rows.push({ ...row, start, end });
    }

    for (const edit of forPassage) {
      if (edit.op !== 'add-annotation') {
        continue;
      }
      // A placeholder: the row's uuid is derived once its content is known.
      const annotation = annotationFromImport(edit.kind, {
        uuid: uuidv4(),
        start: mapOffset(edit.start, deletions),
        end: mapOffset(edit.end ?? edit.start, deletions),
        passageUuid: uuid,
        passageText: content,
        data: edit.data,
      });
      const built = annotation && annotationToDTO(annotation);
      if (!built) {
        return fail(
          `Cannot build a "${edit.kind}" annotation for passage ${uuid}. The kind has no importer, or required data is missing.`,
        );
      }
      // Set on the row, not through the importer, which no toh reaches.
      const row = {
        ...built,
        toh: serializeTohList([
          ...new Set(edit.toh as TohokuCatalogEntry[] | undefined),
        ]),
      };
      const existing = duplicateOf(rows, row, content.length);
      if (existing) {
        warnings.push({
          passageUuid: uuid,
          message: `Skipped add-annotation: identical ${edit.kind} ${existing.uuid} already at ${row.start}–${row.end}.`,
        });
        continue;
      }
      // Derived from the content as `duplicateOf` compares it, so a resend
      // matches the row the first send wrote. A stored row can hold that uuid
      // at another range, or on another passage, when an editor has moved it
      // since; the new row then keeps a random one.
      const derived = derivedAnnotationUuid(
        uuid,
        annotationToDTO(annotationFromDTO(row, content.length)) ?? row,
      );
      const taken =
        elsewhere.has(derived) || rows.some((other) => other.uuid === derived);
      rows.push({
        ...row,
        uuid: taken ? row.uuid : derived,
        passage_uuid: uuid,
      });
    }

    rawAnnotations[uuid] = rows;
    edited.push({
      ...passage,
      content,
      annotations: annotationsFromDTO(rows, content.length),
    });
  }

  return { passages: edited, rawAnnotations, warnings, anchors };
};

/** Edits worked out against stored state, ready to save. */
export type PassageEditsPlan = {
  passages: Passage[];
  rawAnnotations: Record<string, AnnotationDTO[]>;
  anchors: Record<string, NewPassageAnchor>;
  warnings: PassageEditWarning[];
  /** The version each passage was read at; null for the ones the edits add. */
  versions: ExpectedVersions;
  /** Rows the edits add and remove, by passage uuid. */
  added: Record<string, AnnotationDTO[]>;
  removed: Record<string, AnnotationDTO[]>;
  /** The key of each inserted passage that has one, by its uuid. */
  keys: Record<string, string>;
  /** Stored comment anchor uuids read when planning, so concurrent ones survive. */
  knownCommentAnnotationUuids: string[];
};

/**
 * Read the passages an edit set names and apply the edits, without writing
 * anything. Fails, with the reason, when a passage is not in the work, a
 * guard does not match, or a read fails.
 */
export const planPassageEdits = async ({
  client,
  workUuid,
  edits,
}: {
  client: DataClient;
  workUuid: string;
  edits: PassageEdit[];
}): Promise<
  PassageEditsPlan | { error: string; warnings: PassageEditWarning[] }
> => {
  const failed = (error: string, warnings: PassageEditWarning[] = []) => ({
    error,
    warnings,
  });
  const keyed = resolvePassageKeys(edits);
  if ('error' in keyed) {
    return failed(keyed.error);
  }
  const tohError = await checkEditTohs({ client, workUuid, edits });
  if (tohError) {
    return failed(tohError);
  }
  const newUuids = new Set(keyed.newPassageUuids.values());
  const targetUuids = [
    ...new Set(
      keyed.edits.flatMap((edit) =>
        edit.op === 'insert-passage' ? [edit.before] : [edit.passageUuid],
      ),
    ),
  ].filter((uuid) => !newUuids.has(uuid));
  // Most likely a mistyped key, which the database cannot read as a uuid.
  const unknownRefs = targetUuids.filter((ref) => !looksLikeUuid(ref));

  const rows: (PassageDTO & { version: number })[] = [];
  for (const batch of inBatches(targetUuids)) {
    const { data, error } = await client
      .from('passages')
      .select(
        'uuid, content, label, sort, type, work_uuid, xmlId, parent, toh, version',
      )
      .eq('work_uuid', workUuid)
      .in('uuid', batch);

    if (error) {
      return failed(
        unknownRefs.length > 0
          ? unknownPassages(unknownRefs)
          : `Failed to read passages: ${error.message}`,
      );
    }
    rows.push(...((data ?? []) as (PassageDTO & { version: number })[]));
  }
  const missing = targetUuids.filter(
    (uuid) => !rows.some((row) => row.uuid === uuid),
  );
  if (missing.length > 0) {
    const unknown = missing.filter((ref) => !looksLikeUuid(ref));
    return failed(
      unknown.length > 0
        ? unknownPassages(unknown)
        : `Not in work ${workUuid}: ${missing.join(', ')}`,
    );
  }

  // Every row of every type in the draft copy: the full state the save
  // writes, so a row left out of it is one an edit removed.
  const annotationsRead = await readAnnotationsByPassageUuids({
    client,
    passageUuids: targetUuids,
    source: 'draft',
    includeDeprecated: true,
  });
  if ('error' in annotationsRead) {
    return failed(`Failed to read annotations: ${annotationsRead.error}`);
  }

  const apply = (elsewhere?: ReadonlySet<string>) =>
    applyEditsToPassages({
      workUuid,
      passages: rows.map((row) => passageFromDTO(row, [])),
      annotations: annotationsRead.data,
      edits: keyed.edits,
      elsewhere,
      newPassageUuids: keyed.newPassageUuids,
    });
  let applied = apply();
  if (applied.error) {
    return failed(applied.error, applied.warnings);
  }

  // A derived uuid can already be stored on another passage, when an edit
  // moved the row an earlier add wrote. Saving it would move that row back,
  // so the adds are worked out again without those uuids.
  const derived = new Map(
    Object.entries(applied.rawAnnotations).flatMap(([passageUuid, list]) => {
      const stored = new Set(
        (annotationsRead.data.get(passageUuid) ?? []).map((row) => row.uuid),
      );
      return list
        .filter((row) => !stored.has(row.uuid))
        .map((row) => [row.uuid, passageUuid] as const);
    }),
  );
  const elsewhere = new Set<string>();
  for (const batch of inBatches([...derived.keys()])) {
    const { data, error } = await client
      .from('passage_annotations')
      .select('uuid, passage_uuid')
      .in('uuid', batch);
    if (error) {
      return failed(
        `Failed to read annotations: ${error.message}`,
        applied.warnings,
      );
    }
    for (const row of (data ?? []) as {
      uuid: string;
      passage_uuid: string;
    }[]) {
      if (row.passage_uuid !== derived.get(row.uuid)) {
        elsewhere.add(row.uuid);
      }
    }
  }
  if (elsewhere.size > 0) {
    applied = apply(elsewhere);
    if (applied.error) {
      return failed(applied.error, applied.warnings);
    }
  }
  const { passages, rawAnnotations, warnings, anchors } = applied;
  const versions: ExpectedVersions = {
    ...Object.fromEntries(rows.map((row) => [row.uuid, row.version])),
    ...Object.fromEntries(Object.keys(anchors).map((uuid) => [uuid, null])),
  };
  const added: Record<string, AnnotationDTO[]> = {};
  const removed: Record<string, AnnotationDTO[]> = {};
  for (const [uuid, list] of Object.entries(rawAnnotations)) {
    const before = annotationsRead.data.get(uuid) ?? [];
    const kept = new Set(list.map((row) => row.uuid));
    const had = new Set(before.map((row) => row.uuid));
    added[uuid] = list.filter((row) => !had.has(row.uuid));
    removed[uuid] = before.filter((row) => !kept.has(row.uuid));
  }
  const knownCommentAnnotationUuids = [...annotationsRead.data.values()]
    .flat()
    .filter((row) => row.type === 'comment')
    .map((row) => row.uuid);
  return {
    passages,
    rawAnnotations,
    warnings,
    anchors,
    versions,
    added,
    removed,
    keys: keyed.keys,
    knownCommentAnnotationUuids,
  };
};

/**
 * Persist planned edits in one commit, refused if a passage changed since it
 * was planned. Never retries: after an outcome that is unknown, the caller
 * re-reads first.
 */
export const commitPassageEdits = async ({
  client,
  plan,
}: {
  client: DataClient;
  plan: PassageEditsPlan;
}) =>
  savePassagesWithDeletions({
    client,
    passages: plan.passages.map((passage) => ({ ...passage, annotations: [] })),
    anchors: plan.anchors,
    rawAnnotations: plan.rawAnnotations,
    knownCommentAnnotationUuids: plan.knownCommentAnnotationUuids,
    expectedVersions: plan.versions,
  });

/**
 * Read the passages an edit set names, apply the edits, and persist the result
 * in one commit. `dryRun` returns what would be written without writing it.
 * Never retries: after `applied: 'unknown'`, the caller re-reads first.
 */
export const applyPassageEdits = async ({
  client,
  workUuid,
  edits,
  dryRun = false,
}: {
  client: DataClient;
  workUuid: string;
  edits: PassageEdit[];
  dryRun?: boolean;
}): Promise<ApplyPassageEditsResult> => {
  const plan = await planPassageEdits({ client, workUuid, edits });
  if ('error' in plan) {
    return {
      success: false,
      dryRun,
      applied: false,
      passages: [],
      warnings: plan.warnings,
      error: plan.error,
    };
  }
  const { passages, warnings } = plan;

  if (dryRun) {
    return { success: true, dryRun, applied: false, passages, warnings };
  }

  const result = await commitPassageEdits({ client, plan });
  (result.warnings ?? []).forEach((message) => warnings.push({ message }));
  // As saved, so an open editor that takes them in can save them again.
  const saved = new Map(
    (result.versions ?? []).map(({ uuid, after }) => [uuid, after]),
  );

  return {
    success: result.success,
    dryRun,
    applied: result.success ? true : result.outcomeUnknown ? 'unknown' : false,
    passages: passages.map((passage) => {
      const version = saved.get(passage.uuid);
      return typeof version === 'number' ? { ...passage, version } : passage;
    }),
    warnings,
    ...(result.conflict
      ? {
          error: `${result.error} ${REPLAN_AFTER_CONFLICT}`,
          conflict: result.conflict,
        }
      : { error: result.error ?? undefined }),
  };
};
