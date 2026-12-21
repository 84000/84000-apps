import { planImportPassages } from '../import-preview';
import {
  commitPassageEdits,
  planPassageEdits,
  type PassageEdit,
} from '../passage/edits';
import {
  REPLAN_AFTER_CONFLICT,
  readPassageVersions,
  savePassagesWithDeletions,
  type SavePassagesWithDeletionsResult,
} from '../passage/save';
import { annotationRangeFits, type DataClient } from '../types';
import { annotationListing } from './annotation-listing';
import { resolveGlossaryRoots } from './glossary-roots';
import type {
  GroupCommit,
  GroupPlan,
  PassageChanges,
  PassagesOp,
  UpsertPassageOp,
  WorkEditWarning,
} from './types';

/** Why a call that sends whole passages and edits together is refused. */
export const mixedPassageOpsError = (edit: string) =>
  `Nothing was saved: upsert-passage cannot be sent with ${edit} in one call. Send the whole passages and the edits as separate calls.`;

const empty = (): PassageChanges => ({ group: 'passages', passages: [] });

/** A save's outcome as a group's: a partial or lost save is `'unknown'`. */
const fromSave = (result: SavePassagesWithDeletionsResult): GroupCommit => ({
  applied: result.success
    ? true
    : result.outcomeUnknown || result.savedCount > 0
      ? 'unknown'
      : false,
  warnings: (result.warnings ?? []).map((message) => ({ message })),
  ...(result.success
    ? {}
    : { error: result.error ?? 'Failed to save passages.' }),
  ...(result.conflict
    ? {
        error: `${result.error} ${REPLAN_AFTER_CONFLICT}`,
        conflict: result.conflict,
      }
    : {}),
});

const commitSafely = async (
  save: () => Promise<SavePassagesWithDeletionsResult>,
): Promise<GroupCommit> => {
  try {
    return fromSave(await save());
  } catch (thrown) {
    return {
      applied: 'unknown',
      warnings: [],
      error: `The save may have been applied: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    };
  }
};

const planUpserts = async ({
  client,
  workUuid,
  ops,
}: {
  client: DataClient;
  workUuid: string;
  ops: UpsertPassageOp[];
}): Promise<GroupPlan<PassageChanges, null>> => {
  const changes = empty();
  let planned: Awaited<ReturnType<typeof planImportPassages>>;
  try {
    planned = await planImportPassages({
      client,
      workUuid,
      operations: ops.map(({ passage, annotations }) => ({
        kind: 'upsert_passage',
        passage,
        annotations,
      })),
    });
  } catch (thrown) {
    return {
      ok: false,
      changes,
      warnings: [],
      error: thrown instanceof Error ? thrown.message : String(thrown),
    };
  }
  const warnings: WorkEditWarning[] = planned.warnings.map((message) => ({
    message,
  }));

  // Checked here as well as by the save, so a misfit refuses the whole call
  // before an earlier group commits.
  for (const passage of planned.passages) {
    const length = passage.content.length;
    const misfit = passage.annotations.find(
      ({ start, end }) => !annotationRangeFits(start, end, length),
    );
    if (misfit) {
      return {
        ok: false,
        changes,
        warnings,
        error: `Nothing was saved: annotation ${misfit.uuid} (${misfit.type}) spans [${misfit.start}, ${misfit.end}), outside passage ${passage.uuid} of length ${length}`,
      };
    }
  }

  const stored = await readPassageVersions(
    client,
    planned.passages.map((passage) => passage.uuid),
  );
  if ('error' in stored) {
    return {
      ok: false,
      changes,
      warnings,
      error: `Nothing was saved: ${stored.error}`,
    };
  }
  changes.passages = planned.passages.map((passage) => ({
    uuid: passage.uuid,
    label: passage.label,
    sort: passage.sort,
    action: stored.data[passage.uuid] !== null ? 'update' : 'insert',
    annotations: passage.annotations.length,
    ...(passage.xmlId ? { xmlId: passage.xmlId } : {}),
  }));

  return {
    ok: true,
    changes,
    warnings,
    extra: null,
    // Chunked, so a large import is not all-or-nothing.
    commit: () =>
      commitSafely(() =>
        savePassagesWithDeletions({
          client,
          passages: planned.passages,
          chunked: true,
          expectedVersions: stored.data,
        }),
      ),
  };
};

const planEdits = async ({
  client,
  workUuid,
  ops,
}: {
  client: DataClient;
  workUuid: string;
  ops: PassageEdit[];
}): Promise<GroupPlan<PassageChanges, null>> => {
  const changes = empty();
  const plan = await planPassageEdits({ client, workUuid, edits: ops });
  if ('error' in plan) {
    return { ok: false, changes, warnings: plan.warnings, error: plan.error };
  }
  changes.passages = plan.passages.map((passage) => {
    const anchor = plan.anchors[passage.uuid];
    const key = plan.keys[passage.uuid];
    const named = key ?? passage.uuid;
    const added = (plan.added[passage.uuid] ?? []).map((row) =>
      annotationListing(row, {
        passage: named,
        length: passage.content.length,
        withUuid: false,
      }),
    );
    // As stored: their range was checked against content the plan no longer holds.
    const removed = (plan.removed[passage.uuid] ?? []).map((row) =>
      annotationListing(row, {
        passage: named,
        length: Number.MAX_SAFE_INTEGER,
        withUuid: true,
      }),
    );
    return {
      uuid: passage.uuid,
      label: passage.label,
      sort: passage.sort,
      action: anchor ? 'insert' : 'update',
      annotations: passage.annotations.length,
      content: passage.content,
      ...(key ? { key } : {}),
      ...(anchor && 'before' in anchor ? { before: anchor.before } : {}),
      ...(added.length > 0 ? { added } : {}),
      ...(removed.length > 0 ? { removed } : {}),
    };
  });
  return {
    ok: true,
    changes,
    warnings: plan.warnings,
    extra: null,
    commit: () => commitSafely(() => commitPassageEdits({ client, plan })),
  };
};

/**
 * Plans the passages group through the shared passage save path: whole
 * passages as an import writes them, or edits checked against stored
 * passages. One call holds one kind or the other.
 */
export const planPassages = async ({
  client,
  workUuid,
  ops: sent,
}: {
  client: DataClient;
  workUuid: string;
  ops: PassagesOp[];
}): Promise<GroupPlan<PassageChanges, null>> => {
  const resolved = await resolveGlossaryRoots({ client, workUuid, ops: sent });
  if (!resolved.ok) {
    return { ok: false, changes: empty(), warnings: [], error: resolved.error };
  }
  const plan = await planResolved({ client, workUuid, ops: resolved.ops });
  return { ...plan, warnings: [...resolved.warnings, ...plan.warnings] };
};

const planResolved = async ({
  client,
  workUuid,
  ops,
}: {
  client: DataClient;
  workUuid: string;
  ops: PassagesOp[];
}): Promise<GroupPlan<PassageChanges, null>> => {
  const upserts = ops.filter(
    (op): op is UpsertPassageOp => op.op === 'upsert-passage',
  );
  const edits = ops.filter(
    (op): op is PassageEdit => op.op !== 'upsert-passage',
  );
  if (upserts.length > 0 && edits.length > 0) {
    return {
      ok: false,
      changes: empty(),
      warnings: [],
      error: mixedPassageOpsError(edits[0].op),
    };
  }
  return upserts.length > 0
    ? planUpserts({ client, workUuid, ops: upserts })
    : planEdits({ client, workUuid, ops: edits });
};
