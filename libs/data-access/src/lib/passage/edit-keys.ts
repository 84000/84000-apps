import { v4 as uuidv4 } from 'uuid';
import { isUuid } from '@eightyfourthousand/lib-utils';
import type { InsertPassageEdit, PassageEdit } from './edits';

/** Edits whose keys are replaced by the uuids their passages will get. */
export type KeyedEdits = {
  edits: PassageEdit[];
  /** Each insert's new passage uuid, fixed once for the call. */
  newPassageUuids: Map<InsertPassageEdit, string>;
  /** The key of each new passage that has one, by its uuid. */
  keys: Record<string, string>;
};

/** Whether `value` reads as a uuid, in either case. */
export const looksLikeUuid = (value: string) => isUuid(value.toLowerCase());

/** The passage an edit names, or the anchor an insert goes before. */
const passageRef = (edit: PassageEdit) =>
  edit.op === 'insert-passage' ? edit.before : edit.passageUuid;

/**
 * Give each inserted passage its uuid and point every `add-annotation` that
 * names an insert's key at it. Refuses a key used twice or shaped like a uuid,
 * and a key named by any op but `add-annotation`. Any other reference is left
 * for the read to find, or to refuse.
 */
export const resolvePassageKeys = (
  edits: PassageEdit[],
): KeyedEdits | { error: string } => {
  const byKey = new Map<string, string>();
  const newPassageUuids = new Map<InsertPassageEdit, string>();
  const keys: Record<string, string> = {};

  for (const edit of edits) {
    if (edit.op !== 'insert-passage') {
      continue;
    }
    const uuid = uuidv4();
    newPassageUuids.set(edit, uuid);
    if (edit.key === undefined) {
      continue;
    }
    if (!edit.key) {
      return { error: 'insert-passage key cannot be empty.' };
    }
    if (looksLikeUuid(edit.key)) {
      return {
        error: `insert-passage key "${edit.key}" looks like a uuid; choose a key that cannot be mistaken for a passage.`,
      };
    }
    if (byKey.has(edit.key)) {
      return {
        error: `insert-passage key "${edit.key}" is used more than once in this call.`,
      };
    }
    byKey.set(edit.key, uuid);
    keys[uuid] = edit.key;
  }

  const resolved: PassageEdit[] = [];
  for (const edit of edits) {
    const ref = passageRef(edit);
    const keyed = byKey.get(ref);
    if (edit.op === 'add-annotation' && keyed) {
      resolved.push({ ...edit, passageUuid: keyed });
      continue;
    }
    if (keyed) {
      return {
        error: `${edit.op} names "${ref}", a key of an inserted passage: only add-annotation can name one.`,
      };
    }
    resolved.push(edit);
  }

  return { edits: resolved, newPassageUuids, keys };
};
