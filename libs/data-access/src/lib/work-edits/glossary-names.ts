import { isUuid } from '@eightyfourthousand/lib-utils';

import { sameText } from '../glossary/entry/plan-compare';
import type {
  GlossaryEntry,
  GlossaryEntryChange,
  GlossaryEntryName,
  GlossaryEntryNameInput,
} from '../glossary/entry/types';
import type { GlossaryNameInput, GlossaryOp } from './types';

/** Matching an op's names to the stored names rows of the entry. */

/** A name as the save takes it, the stored values filling what `name` omits. */
const nameInput = (
  name: GlossaryNameInput,
  was: GlossaryEntryName | undefined,
): GlossaryEntryNameInput => ({
  ...(was ? { glossaryUuid: was.glossaryUuid } : {}),
  ...(name.glossaryUuid ? { glossaryUuid: name.glossaryUuid } : {}),
  ...(name.nameUuid !== undefined ? { nameUuid: name.nameUuid } : {}),
  language: name.language,
  content: name.content,
  // The stored script belongs to the stored text: a changed name needs its
  // own, and a linked name is compared with the linked row's.
  contentTransformed:
    name.contentTransformed !== undefined
      ? name.contentTransformed
      : name.nameUuid === undefined &&
          was &&
          was.language === name.language &&
          was.content === name.content
        ? was.contentTransformed
        : null,
  termType:
    name.termType !== undefined ? name.termType : (was?.termType ?? null),
  attestation:
    name.attestation !== undefined
      ? name.attestation
      : (was?.attestation ?? null),
});

/**
 * The entry's name list after the op, each name matched to a stored row: by
 * `glossaryUuid` when given; else the first name to the root, the rest to a
 * stored name with the same language and content, then to one with the same
 * language. Unmatched names are new; unmatched stored names are dropped.
 */
export const matchGlossaryNames = (
  entry: GlossaryEntry | undefined,
  names: readonly GlossaryNameInput[],
): GlossaryEntryNameInput[] => {
  const stored = new Map(
    (entry?.names ?? []).map((name) => [name.glossaryUuid, name]),
  );
  const matched = new Map<number, GlossaryEntryName>();
  const take = (i: number, name: GlossaryEntryName | undefined) => {
    if (!name) return;
    matched.set(i, name);
    stored.delete(name.glossaryUuid);
  };
  const open = () =>
    names.flatMap((name, i) =>
      matched.has(i) || name.glossaryUuid ? [] : [i],
    );

  for (const [i, name] of names.entries()) {
    if (name.glossaryUuid) take(i, stored.get(name.glossaryUuid));
  }
  if (entry && names.length && !names[0].glossaryUuid) {
    take(0, stored.get(entry.uuid));
  }
  const rules: ((a: GlossaryNameInput, b: GlossaryEntryName) => boolean)[] = [
    (a, b) => a.language === b.language && a.content === b.content,
    (a, b) => a.language === b.language,
  ];
  for (const rule of rules) {
    for (const i of open()) {
      take(
        i,
        [...stored.values()].find(
          (was) => was.glossaryUuid !== entry?.uuid && rule(names[i], was),
        ),
      );
    }
  }
  return names.map((name, i) => nameInput(name, matched.get(i)));
};

/** The names an op lists, when it lists any. */
const namesOf = (op: GlossaryOp): readonly GlossaryNameInput[] =>
  op.op === 'upsert-glossary-entry'
    ? op.entry.names
    : op.op === 'patch-glossary-entry'
      ? (op.set.names ?? [])
      : [];

/**
 * Why the ops are refused when a name gives a `nameUuid` that is not a uuid,
 * the empty string included: a link that is asked for is never dropped.
 */
export const invalidNameUuid = (
  ops: readonly GlossaryOp[],
): string | undefined => {
  for (const op of ops) {
    for (const [i, { nameUuid }] of namesOf(op).entries()) {
      if (nameUuid === undefined) continue;
      if (typeof nameUuid !== 'string' || !isUuid(nameUuid.toLowerCase())) {
        return `${JSON.stringify(nameUuid)} is not a uuid (names[${i}].nameUuid)`;
      }
    }
  }
  return undefined;
};

/**
 * Why a link to the names row a stored name already uses is refused: the row
 * belongs to another authority than the entry's after the op, or the name's
 * text is not the row's. Such a link changes nothing, so the save checks only
 * links to other rows.
 */
export const keptLinkFault = (
  entry: GlossaryEntry,
  names: NonNullable<GlossaryEntryChange['names']>,
  authorityUuid: string,
): string | undefined => {
  const stored = new Map(entry.names.map((name) => [name.glossaryUuid, name]));
  for (const [i, name] of names.entries()) {
    const was = name.glossaryUuid ? stored.get(name.glossaryUuid) : undefined;
    if (!was || name.nameUuid !== was.nameUuid) continue;
    const at = `(names[${i}].nameUuid)`;
    if (was.nameAuthorityUuid !== authorityUuid) {
      return `Name ${was.nameUuid} belongs to another authority ${at}`;
    }
    if (!sameText(name, was)) {
      return `Name ${was.nameUuid} has other text ${at}`;
    }
  }
  return undefined;
};
