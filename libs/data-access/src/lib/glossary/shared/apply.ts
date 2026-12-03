import { rolledBack } from '../../passage/save/commit';
import type { DataClient } from '../../types';
import {
  checkSharedOps,
  planSharedEdits,
  type PlannedShared,
  type SharedPlanFailure,
} from './plan';
import {
  authorityFields,
  nameFields,
  readSharedState,
  type SharedAuthorityRow,
  type SharedNameRow,
} from './read';
import {
  SHARED_EDIT_NOTICE,
  type SharedEditOp,
  type SharedEditReport,
  type SharedEditResult,
} from './types';

const refused = (
  { reason, error, field }: SharedPlanFailure,
  outcomeUnknown = false,
): SharedEditResult => ({
  success: false,
  reason,
  error: error.startsWith('Nothing was saved')
    ? error
    : `Nothing was saved: ${error}`,
  ...(field ? { field } : {}),
  outcomeUnknown,
});

const message = (thrown: unknown) =>
  thrown instanceof Error ? thrown.message : String(thrown);

type SavedRows = { authorities: SharedAuthorityRow[]; names: SharedNameRow[] };

/** The reports with `after` as the database wrote it. */
const withWritten = (
  reports: SharedEditReport[],
  saved: SavedRows,
): SharedEditReport[] => {
  const authorities = new Map(saved.authorities.map((r) => [r.uuid, r]));
  const names = new Map(saved.names.map((r) => [r.uuid, r]));
  return reports.map((report) => {
    if (report.op === 'update-authority') {
      const row = authorities.get(report.uuid);
      return row ? { ...report, after: authorityFields(row) } : report;
    }
    const row = names.get(report.uuid);
    return row ? { ...report, after: nameFields(row) } : report;
  });
};

/** Applies a plan through `apply_shared_save`, in one transaction. */
const commit = async (
  client: DataClient,
  planned: PlannedShared,
): Promise<SharedEditResult> => {
  let answer: {
    data: unknown;
    error: { message: string; code?: string } | null;
  };
  try {
    answer = await client.rpc('apply_shared_save', planned.plan);
  } catch (thrown) {
    // Sent, but with no answer to say whether it committed.
    answer = { data: null, error: { message: message(thrown) } };
  }
  const { error } = answer;
  if (error) {
    console.error('Error applying shared edits:', error);
    if (error.code === '42501') {
      return refused({
        reason: 'forbidden',
        error: `this needs the editor.admin permission (${error.message})`,
      });
    }
    if (error.code === '40P01' || error.code === '40001') {
      return refused({
        reason: 'stale',
        error: `another save held the same rows at the same time (${error.message}). Retry the call.`,
      });
    }
    if (error.code === 'PT409') {
      return refused({
        reason: 'stale',
        error: `${error.message}. Run a dry run again and review it before retrying.`,
      });
    }
    if (!rolledBack(error.code)) {
      return {
        success: false,
        reason: 'failed',
        error: `The save may have been applied: ${error.message}. Re-read the rows before anything else.`,
        outcomeUnknown: true,
      };
    }
    return refused({ reason: 'failed', error: error.message });
  }
  // The rows as written; the plan's values if the result cannot be read.
  const saved = answer.data as SavedRows | null;
  const readable =
    Array.isArray(saved?.authorities) && Array.isArray(saved?.names);
  if (!readable) console.error('Unexpected shared edits result:', answer.data);
  return {
    success: true,
    dryRun: false,
    notice: SHARED_EDIT_NOTICE,
    ops: readable
      ? withWritten(planned.reports, saved as SavedRows)
      : planned.reports,
  };
};

/**
 * Edits authorities and names in place, for every work that uses them. A dry
 * run returns each row's before and after values and who uses it; the real
 * call must send back each op's `affected` list and an `expect` for every
 * field it sets, and is refused if either no longer holds. All ops are
 * written in one transaction, or none is.
 */
export const applySharedEdits = async ({
  client,
  ops,
  dryRun = false,
}: {
  client: DataClient;
  ops: SharedEditOp[];
  dryRun?: boolean;
}): Promise<SharedEditResult> => {
  const fault = checkSharedOps(ops, dryRun);
  if (fault) return refused(fault);
  ops = ops.map((op) => ({ ...op, uuid: op.uuid.toLowerCase() }));

  let planned: PlannedShared | SharedPlanFailure;
  try {
    const state = await readSharedState(
      client,
      ops.filter((op) => op.op === 'update-authority').map((op) => op.uuid),
      ops.filter((op) => op.op === 'update-name').map((op) => op.uuid),
    );
    planned = planSharedEdits(ops, state);
  } catch (thrown) {
    console.error('Error planning shared edits:', thrown);
    return refused({ reason: 'failed', error: message(thrown) });
  }
  if ('reason' in planned) return refused(planned);
  if (dryRun || !planned.writes) {
    return {
      success: true,
      dryRun,
      notice: SHARED_EDIT_NOTICE,
      ops: planned.reports,
    };
  }
  return commit(client, planned);
};
