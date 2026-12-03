import { isUuid } from '@eightyfourthousand/lib-utils';

import { same } from '../../work-edits/expect';
import { storedGlossaryDefinition } from '../entry/definition';
import {
  authorityFields,
  nameFields,
  usageKey,
  type SharedState,
} from './read';
import type {
  SharedAffected,
  SharedEditFailure,
  SharedEditOp,
  SharedEditReport,
} from './types';

/** Planning a shared edit: refusals, or the rows to write and the reports. */

type Fields = Record<string, string | null>;

/** Each op's fields, by the column it writes. */
const COLUMNS = {
  'update-authority': {
    headword: 'headword',
    headwordLanguage: 'headword_language',
    definition: 'definition',
  },
  'update-name': {
    language: 'language',
    content: 'content',
    contentTransformed: 'content_transformed',
  },
} as const satisfies Record<SharedEditOp['op'], Record<string, string>>;

/** Fields that hold text and may not be empty or null. */
const REQUIRED = new Set([
  'headword',
  'headwordLanguage',
  'language',
  'content',
]);

/** One row's update, as `apply_shared_save` takes it. */
export type SharedRowUpdate = {
  uuid: string;
  set: Fields;
  expected: Fields;
  affected: { entries: string[]; creators: string[] };
};

/** The arguments of `apply_shared_save`. */
export type SharedPlan = {
  p_authorities_update: SharedRowUpdate[];
  p_names_update: SharedRowUpdate[];
};

export type SharedPlanFailure = {
  reason: SharedEditFailure;
  error: string;
  field?: string;
};

export type PlannedShared = {
  plan: SharedPlan;
  reports: SharedEditReport[];
  /** Whether the plan writes anything. */
  writes: boolean;
};

const fail = (
  reason: SharedEditFailure,
  error: string,
  field?: string,
): SharedPlanFailure => ({ reason, error, ...(field ? { field } : {}) });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const opLabel = (op: SharedEditOp, at: number) =>
  `ops[${at}] (${op.op} ${op.uuid})`;

/** A list of uuid strings, lowercased, or null when it is not one. */
const uuidList = (list: unknown): string[] | null =>
  Array.isArray(list) && list.every((u) => typeof u === 'string')
    ? list.map((u: string) => u.toLowerCase())
    : null;

/**
 * The entry and creator uuids of an `affected` list, as a dry run returned it
 * or as its uuids alone; null when malformed.
 */
const affectedUuids = (
  affected: unknown,
): { entries: Set<string>; creators: Set<string> } | null => {
  if (!isObject(affected)) return null;
  if (!Object.hasOwn(affected, 'works')) {
    const entries = uuidList(affected['entries'] ?? []);
    const creators = uuidList(affected['creators'] ?? []);
    return entries && creators
      ? { entries: new Set(entries), creators: new Set(creators) }
      : null;
  }
  if (!Array.isArray(affected['works'])) return null;
  const entries = new Set<string>();
  const creators = new Set<string>();
  for (const work of affected['works'] as unknown[]) {
    if (!isObject(work)) return null;
    for (const [list, into] of [
      [work['entries'], entries],
      [work['creators'], creators],
    ] as const) {
      if (list === undefined) continue;
      if (!Array.isArray(list)) return null;
      for (const user of list) {
        if (!isObject(user) || typeof user['uuid'] !== 'string') return null;
        into.add(user['uuid'].toLowerCase());
      }
    }
  }
  return { entries, creators };
};

/** Checks one op's fields of `set` or `expect`. */
const checkFields = (
  op: SharedEditOp,
  at: number,
  what: 'set' | 'expect',
): SharedPlanFailure | null => {
  const fields = op[what];
  if (fields === undefined && what === 'expect') return null;
  if (!isObject(fields)) {
    return fail(
      'invalid',
      `${opLabel(op, at)}: ${what} must be an object`,
      what,
    );
  }
  if (what === 'set' && !Object.keys(fields).length) {
    return fail('invalid', `${opLabel(op, at)}: set names no field`, 'set');
  }
  const columns: Record<string, string> = COLUMNS[op.op];
  for (const [field, value] of Object.entries(fields)) {
    if (!Object.hasOwn(columns, field)) {
      return fail(
        'invalid',
        `${opLabel(op, at)}: ${field} is not a field of ${op.op}`,
        field,
      );
    }
    if (value !== null && typeof value !== 'string') {
      return fail(
        'invalid',
        `${opLabel(op, at)}: ${field} must be text or null`,
        field,
      );
    }
    if (what === 'set' && REQUIRED.has(field) && !value?.trim()) {
      return fail(
        'invalid',
        `${opLabel(op, at)}: ${field} cannot be empty`,
        field,
      );
    }
  }
  return null;
};

/**
 * Checks the ops before anything is read. A real call needs `expect` with
 * every field of `set`, and the dry run's `affected` list.
 */
export const checkSharedOps = (
  ops: readonly SharedEditOp[],
  dryRun: boolean,
): SharedPlanFailure | null => {
  if (!Array.isArray(ops) || !ops.length) {
    return fail('invalid', 'Send at least one op', 'ops');
  }
  const seen = new Set<string>();
  for (const [at, op] of ops.entries()) {
    if (
      typeof op !== 'object' ||
      op === null ||
      !Object.hasOwn(COLUMNS, op.op)
    ) {
      return fail('invalid', `ops[${at}]: unknown op`, 'op');
    }
    if (!isUuid(op.uuid)) {
      return fail('invalid', `ops[${at}]: ${op.uuid} is not a uuid`, 'uuid');
    }
    const key = `${op.op}:${op.uuid.toLowerCase()}`;
    if (seen.has(key)) {
      return fail(
        'invalid',
        `${opLabel(op, at)}: the row is named by more than one op; send one op per row`,
        'uuid',
      );
    }
    seen.add(key);
    const fault = checkFields(op, at, 'set') ?? checkFields(op, at, 'expect');
    if (fault) return fault;
    if (op.affected !== undefined && !affectedUuids(op.affected)) {
      return fail(
        'invalid',
        `${opLabel(op, at)}: affected must be the list a dry run returned`,
        'affected',
      );
    }
    if (dryRun) continue;
    const missing = Object.keys(op.set).find(
      (f) => !Object.hasOwn(op.expect ?? {}, f),
    );
    if (missing) {
      return fail(
        'invalid',
        `${opLabel(op, at)}: a real call needs expect.${missing}, the stored value you last read`,
        missing,
      );
    }
    if (op.affected === undefined) {
      return fail(
        'invalid',
        `${opLabel(op, at)}: a real call needs the affected list its dry run returned`,
        'affected',
      );
    }
  }
  return null;
};

/** Whether a field's value equals the stored one; definitions also as written. */
const sameValue = (field: string, a: unknown, b: unknown) =>
  same(a, b) ||
  (field === 'definition' &&
    same(
      storedGlossaryDefinition((a as string | null) ?? null),
      storedGlossaryDefinition((b as string | null) ?? null),
    ));

/** A value of `set` as it is written. */
const written = (field: string, value: string | null) =>
  field === 'definition'
    ? storedGlossaryDefinition(value)
    : REQUIRED.has(field)
      ? (value as string).trim()
      : value;

/** The name's values after the op, or a refusal for its Tibetan script. */
const nameAfter = (
  before: Fields,
  set: Fields,
  label: string,
): Fields | SharedPlanFailure => {
  const after = { ...before, ...set };
  // The stored script belongs to the stored text: changed text needs its own.
  if (
    set['contentTransformed'] === undefined &&
    (after['content'] !== before['content'] ||
      after['language'] !== before['language'])
  ) {
    after['contentTransformed'] = null;
  }
  if (after['language'] !== 'Bo-Ltn') {
    return set['contentTransformed']
      ? fail(
          'invalid',
          `${label}: only a Bo-Ltn name has Tibetan script`,
          'contentTransformed',
        )
      : after;
  }
  return after['contentTransformed']?.trim()
    ? after
    : fail(
        'invalid',
        `${label}: a Bo-Ltn name whose text changes needs its Tibetan script in set.contentTransformed`,
        'contentTransformed',
      );
};

/** Describes the users added to or gone from an `affected` list. */
const affectedChange = (
  sent: { entries: Set<string>; creators: Set<string> },
  stored: SharedAffected,
): string | null => {
  const lines: string[] = [];
  const now = { entries: new Set<string>(), creators: new Set<string>() };
  for (const work of stored.works) {
    const where = `${work.toh ?? 'no toh'}${work.title ? ` (${work.title})` : ''}`;
    for (const entry of work.entries) {
      now.entries.add(entry.uuid);
      if (!sent.entries.has(entry.uuid)) {
        lines.push(
          `entry ${entry.uuid}${entry.name ? ` "${entry.name}"` : ''} in ${where} uses it now`,
        );
      }
    }
    for (const creator of work.creators) {
      now.creators.add(creator.uuid);
      if (!sent.creators.has(creator.uuid)) {
        lines.push(`creator ${creator.uuid} in ${where} uses it now`);
      }
    }
  }
  for (const uuid of sent.entries) {
    if (!now.entries.has(uuid)) lines.push(`entry ${uuid} no longer uses it`);
  }
  for (const uuid of sent.creators) {
    if (!now.creators.has(uuid)) {
      lines.push(`creator ${uuid} no longer uses it`);
    }
  }
  return lines.length ? lines.join('; ') : null;
};

const toColumns = (op: SharedEditOp['op'], fields: Fields) => {
  const columns: Record<string, string> = COLUMNS[op];
  return Object.fromEntries(
    Object.entries(fields).map(([field, value]) => [columns[field], value]),
  );
};

/**
 * Plans checked ops against what is stored: refuses a missing row, a stale
 * `expect` or `affected`, and returns each op's report and the rows to write.
 */
export const planSharedEdits = (
  ops: readonly SharedEditOp[],
  state: SharedState,
): PlannedShared | SharedPlanFailure => {
  const plan: SharedPlan = { p_authorities_update: [], p_names_update: [] };
  const reports: SharedEditReport[] = [];
  for (const [at, op] of ops.entries()) {
    const label = opLabel(op, at);
    const authority = op.op === 'update-authority';
    const row = authority
      ? state.authorities.get(op.uuid)
      : state.names.get(op.uuid);
    if (!row) {
      return fail(
        'not-found',
        `${label}: no ${authority ? 'authority' : 'name'} has this uuid`,
        'uuid',
      );
    }
    const before: Fields = authority
      ? authorityFields(row as Parameters<typeof authorityFields>[0])
      : nameFields(row as Parameters<typeof nameFields>[0]);

    for (const [field, expected] of Object.entries(op.expect ?? {})) {
      if (!sameValue(field, before[field], expected)) {
        return fail(
          'stale',
          `${label}: expected ${field} to be ${JSON.stringify(expected)} but found ${JSON.stringify(before[field])}. Re-read before retrying.`,
          field,
        );
      }
    }

    const set: Fields = Object.fromEntries(
      Object.entries(op.set as Fields).map(([f, v]) => [f, written(f, v)]),
    );
    const after = authority
      ? { ...before, ...set }
      : nameAfter(before, set, label);
    if ('reason' in after) return after as SharedPlanFailure;

    const affected = state.affected.get(
      usageKey(authority ? 'authority' : 'name', op.uuid),
    ) as SharedAffected;
    const sent = op.affected === undefined ? null : affectedUuids(op.affected);
    const change = sent && affectedChange(sent, affected);
    if (change) {
      return fail(
        'stale',
        `${label}: who uses it has changed since the dry run: ${change}. Run a dry run again and review the new list.`,
        'affected',
      );
    }

    const changed = Object.keys(after).filter(
      (field) => !same(after[field], before[field]),
    );
    if (changed.length) {
      (authority ? plan.p_authorities_update : plan.p_names_update).push({
        uuid: op.uuid,
        set: toColumns(
          op.op,
          Object.fromEntries(changed.map((f) => [f, after[f]])),
        ),
        // Every field read, so what the planner checked still holds when written.
        expected: toColumns(op.op, before),
        affected: {
          entries: affected.works.flatMap((w) => w.entries.map((e) => e.uuid)),
          creators: affected.works.flatMap((w) =>
            w.creators.map((c) => c.uuid),
          ),
        },
      });
    }
    reports.push({
      op: op.op,
      uuid: op.uuid,
      before,
      after,
      affected,
    } as SharedEditReport);
  }
  return {
    plan,
    reports,
    writes: plan.p_authorities_update.length + plan.p_names_update.length > 0,
  };
};
