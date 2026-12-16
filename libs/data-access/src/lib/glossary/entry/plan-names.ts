import { v4 as uuidv4 } from 'uuid';

import { nameKey } from './name-match';
import type { diffNames } from './plan-compare';
import { must, pick } from './plan-util';
import type {
  ElementInput,
  GlossaryPlan,
  NameCols,
  NameRow,
  StoredState,
} from './plan-types';
import type {
  GlossaryEntry,
  GlossaryEntryName,
  GlossaryNameRowChange,
} from './types';

/**
 * Planning the `names` rows of a save: which row each of an entry's names
 * ends up using, and the links, edits, moves and copies that takes.
 */

/** The names row a name ends up using. */
export type NamePlan = {
  nameUuid: string;
  authorityUuid: string;
  text: Pick<GlossaryEntryName, 'language' | 'content' | 'contentTransformed'>;
};

/** A name's text, from the input, the entry or a `names` row. */
export const nameText = (name: ElementInput | NameRow) =>
  'glossaryUuid' in name || !('uuid' in name)
    ? {
        language: (name as ElementInput).language ?? null,
        content: (name as ElementInput).content,
        contentTransformed: (name as ElementInput).contentTransformed ?? null,
      }
    : {
        language: (name as NameRow).language,
        content: (name as NameRow).content,
        contentTransformed: (name as NameRow).content_transformed,
      };

const textCols = (text: NamePlan['text']): NameCols => ({
  language: text.language,
  content: text.content,
  content_transformed: text.contentTransformed,
});

/** The names rows of one call: links, in-place edits, moves and copies. */
export class NameOps {
  readonly insert: GlossaryPlan['p_names_insert'] = [];
  readonly update = new Map<string, GlossaryPlan['p_names_update'][number]>();
  readonly link = new Map<string, GlossaryPlan['p_names_link'][number]>();
  /** Copies made by a relink, `names uuid > copy uuid`, once per names row. */
  readonly copies = new Map<string, string>();
  /** Rows inserted for new names, by `nameKey`: later names with that text reuse them. */
  readonly added = new Map<string, NamePlan>();
  /** The names rows the saves copy or move, once per entry. */
  readonly changes: GlossaryNameRowChange[] = [];

  /** Whether `uuid` already has an operation in this call. */
  has(uuid: string) {
    return this.update.has(uuid) || this.link.has(uuid);
  }

  addLink(row: NameRow) {
    if (this.link.has(row.uuid)) return;
    this.link.set(row.uuid, {
      uuid: row.uuid,
      expected: pick(row, [
        'authority_uuid',
        'language',
        'content',
        'content_transformed',
      ]),
    });
  }

  addUpdate(row: NameRow, set: NameCols) {
    this.update.set(row.uuid, {
      uuid: row.uuid,
      set,
      expected: pick(row, Object.keys(set) as (keyof NameCols)[]),
    });
  }

  addInsert(
    authorityUuid: string,
    text: NamePlan['text'],
    internal: boolean | null,
  ): string {
    const uuid = uuidv4();
    this.insert.push({
      uuid,
      authority_uuid: authorityUuid,
      language: text.language,
      content: text.content,
      content_transformed: text.contentTransformed,
      internal,
    });
    return uuid;
  }

  /** Reports that an entry copies or moves the names row of `name`. */
  report(
    entryUuid: string,
    { nameUuid, language, content }: GlossaryEntryName,
    action: GlossaryNameRowChange['action'],
  ) {
    if (
      !this.changes.some(
        (r) => r.entryUuid === entryUuid && r.nameUuid === nameUuid,
      )
    ) {
      this.changes.push({ entryUuid, nameUuid, language, content, action });
    }
  }
}

/** One save's names, planned together. */
export type EntryNames = {
  stored: StoredState;
  names: NameOps;
  /** Names rows any save of this call links: never edited or moved in place. */
  linkedInCall: ReadonlySet<string>;
  /** The saved entry's uuid. */
  uuid: string;
  /** The saved entry as stored; absent for a create. */
  entry: GlossaryEntry | undefined;
  /** The entry's authority after the save. */
  authorityUuid: string;
  /** Whether the save changes the entry's authority. */
  relink: boolean;
  /** Names rows this save moves to its new authority. */
  moved: Set<string>;
};

type NameDiff = ReturnType<typeof diffNames>[number];

/** Whether a names row has users this save must not change under them. */
const usedElsewhere = (at: EntryNames, nameUuid: string) =>
  at.stored.usedOutside.has(`${at.uuid}>${nameUuid}`) ||
  at.stored.creatorNames.has(nameUuid) ||
  at.linkedInCall.has(nameUuid) ||
  at.names.has(nameUuid);

/**
 * A name whose text changes: link the authority's names row that already has
 * the new text, else edit its own names row in place, or copy a shared one.
 * The other users of a shared row keep it.
 */
const editedText = (
  at: EntryNames,
  name: ElementInput,
  was: GlossaryEntryName,
): NamePlan => {
  const { authorityUuid, names } = at;
  const text = nameText(name);
  const row = must(at.stored.names, was.nameUuid);
  // A script-only change to a Tibetan name keeps its key, so it edits.
  const newKey = row.language !== text.language || row.content !== text.content;
  if (newKey) {
    const reused = reuseName(at, text);
    if (reused && reused.nameUuid !== row.uuid) return reused;
  }
  const shared =
    usedElsewhere(at, was.nameUuid) ||
    (at.entry as GlossaryEntry).names.some(
      (n) => n.nameUuid === was.nameUuid && n.glossaryUuid !== was.glossaryUuid,
    );
  if (shared) {
    names.report(at.uuid, was, 'copied');
    const plan = {
      nameUuid: names.addInsert(authorityUuid, text, row.internal),
      authorityUuid,
      text,
    };
    // Later names of the call with this text reuse the copy, as for an add.
    if (newKey && row.internal !== true) {
      names.added.set(nameKey({ authorityUuid, ...text }), plan);
    }
    return plan;
  }
  const set: NameCols = {};
  const want = textCols(text);
  for (const key of ['language', 'content', 'content_transformed'] as const) {
    if (want[key] !== row[key])
      (set as Record<string, unknown>)[key] = want[key];
  }
  if (row.authority_uuid !== authorityUuid) {
    set.authority_uuid = authorityUuid;
    names.report(at.uuid, was, 'moved');
  }
  // Never empty: the read checked the names row against the entry.
  names.addUpdate(row, set);
  return { nameUuid: row.uuid, authorityUuid, text };
};

/** A kept name on a relink: move a names row only this entry uses, once; copy any other, once. */
const relinked = (at: EntryNames, was: GlossaryEntryName): NamePlan => {
  const { authorityUuid, names } = at;
  const copy = names.copies.get(was.nameUuid);
  if (at.moved.has(was.nameUuid)) {
    return { nameUuid: was.nameUuid, authorityUuid, text: nameText(was) };
  }
  if (copy) {
    names.report(at.uuid, was, 'copied');
    return { nameUuid: copy, authorityUuid, text: nameText(was) };
  }
  const row = must(at.stored.names, was.nameUuid);
  if (usedElsewhere(at, was.nameUuid)) {
    const uuid = names.addInsert(authorityUuid, nameText(row), row.internal);
    names.copies.set(was.nameUuid, uuid);
    names.report(at.uuid, was, 'copied');
    return { nameUuid: uuid, authorityUuid, text: nameText(row) };
  }
  names.addUpdate(row, { authority_uuid: authorityUuid });
  at.moved.add(was.nameUuid);
  names.report(at.uuid, was, 'moved');
  return { nameUuid: row.uuid, authorityUuid, text: nameText(row) };
};

/** A name that links the stored names row `row`, unchanged. */
const linked = (at: EntryNames, row: NameRow): NamePlan => {
  at.names.addLink(row);
  return {
    nameUuid: row.uuid,
    authorityUuid: row.authority_uuid,
    text: nameText(row),
  };
};

/**
 * The names row a name with this text uses, for an entry of `at`'s
 * authority, when one exists: the oldest public row with the same language
 * and content (Tibetan by its Wylie), or a row this call already adds for
 * that text. Adds the link it takes. `undefined` when there is none, or the
 * call edits that row.
 */
export const reuseName = (
  at: EntryNames,
  text: NamePlan['text'],
): NamePlan | undefined => {
  const key = nameKey({ authorityUuid: at.authorityUuid, ...text });
  const added = at.names.added.get(key);
  if (added) return added;
  const row = at.stored.reusable.get(key);
  return row && !at.names.update.has(row.uuid) ? linked(at, row) : undefined;
};

/** A name with no row yet: reuse a names row with its text, or add one. */
const added = (at: EntryNames, name: ElementInput): NamePlan => {
  const text = nameText(name);
  const reused = reuseName(at, text);
  if (reused) return reused;
  const plan = {
    nameUuid: at.names.addInsert(at.authorityUuid, text, null),
    authorityUuid: at.authorityUuid,
    text,
  };
  at.names.added.set(
    nameKey({ authorityUuid: at.authorityUuid, ...text }),
    plan,
  );
  return plan;
};

/**
 * The names row a name of the save ends up using, adding the operations that
 * takes. Its input has been checked against the stored state.
 */
export const planName = (
  at: EntryNames,
  { name, was, link, textChanged }: NameDiff,
): NamePlan => {
  if (link) {
    return linked(at, at.stored.names.get(name.nameUuid as string) as NameRow);
  }
  if (!was) return added(at, name);
  if (textChanged) return editedText(at, name, was);
  if (at.relink && was.nameAuthorityUuid !== at.authorityUuid) {
    return relinked(at, was);
  }
  return {
    nameUuid: was.nameUuid,
    authorityUuid: was.nameAuthorityUuid,
    text: nameText(was),
  };
};
