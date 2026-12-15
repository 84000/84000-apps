/**
 * A work's glossary problems, from its draft snapshot: entries the reader
 * shows with an empty definition, and stored values outside the allowed sets.
 */

import {
  GLOSSARY_DEFINITION_RENDS,
  GLOSSARY_MODES,
} from '@eightyfourthousand/data-access/ops';
import { textOf, type Library } from '../candidates';
import type { StoredEntry } from '../import/entry-diff';
import type { Context } from './contexts';

/** Renders that combine the entry's definition with its authority's. */
const WITH_STANDARD = new Set([
  'overrideWithStandard',
  'appendWithStandard',
  'prependWithStandard',
]);

/** A definition other works show for the entry's authority. */
export interface DefinitionCandidate {
  /** As the first of those works stores it. */
  definition: string;
  text: string;
  tohs: string[];
}

export interface EmptyDefinitionFinding {
  kind: 'empty-definition';
  uuid: string;
  anchor: string | null;
  english: string | null;
  definitionRend: string;
  authority: string;
  /** The entry's own stored definition, when it has text the reader hides. */
  ownDefinition?: string;
  ownDefinitionText?: string;
  /** Null when no library was given. */
  candidates: DefinitionCandidate[] | null;
  contexts: Context[];
}

export interface InvalidValueFinding {
  kind: 'invalid-value';
  uuid: string;
  anchor: string | null;
  english: string | null;
  field: 'definitionRend' | 'glossMode';
  value: unknown;
}

export type Finding = EmptyDefinitionFinding | InvalidValueFinding;

const RENDS: readonly unknown[] = GLOSSARY_DEFINITION_RENDS;
const MODES: readonly unknown[] = GLOSSARY_MODES;

/**
 * Every definition other works show for `authority`, the most widely shown
 * first, without the work's own Tohs. Definitions are the same when their
 * text is, markup removed and whitespace collapsed (`definitionKey`).
 */
export function definitionCandidates(
  library: Library,
  authority: string,
  ownTohs: readonly string[],
): DefinitionCandidate[] {
  const definitions = library.usage.get(authority)?.definitions.values();
  return [...(definitions ?? [])]
    .flatMap((d) => {
      const tohs = d.tohs.filter((t) => !ownTohs.includes(t));
      // One only the work's own Tohs show is the work's own; one a work
      // without a Toh shows stays, with the Tohs left.
      return tohs.length || d.untitled
        ? [{ definition: d.html, text: d.text, tohs }]
        : [];
    })
    .sort((a, b) => b.tohs.length - a.tohs.length);
}

/**
 * One entry's findings. `candidates` gives the definitions for an authority,
 * or null without a library; `contexts` the entry's first instances.
 */
export function entryFindings(
  entry: StoredEntry,
  candidates: (authority: string) => DefinitionCandidate[] | null,
  contexts: (anchor: string) => Context[],
): Finding[] {
  const anchor = entry.anchor ?? null;
  const english = entry.english ?? null;
  const findings: Finding[] = [];
  const invalid = (field: InvalidValueFinding['field'], value: unknown) =>
    findings.push({
      kind: 'invalid-value',
      uuid: entry.uuid,
      anchor,
      english,
      field,
      value,
    });
  const rend = entry.definitionRend ?? null;
  if (rend !== null && !RENDS.includes(rend)) invalid('definitionRend', rend);
  const mode = entry.glossMode ?? null;
  if (mode !== null && !MODES.includes(mode)) invalid('glossMode', mode);
  if (
    rend &&
    WITH_STANDARD.has(rend) &&
    !textOf(entry.readerDefinition ?? '')
  ) {
    const own = textOf(entry.definition ?? '');
    const authority = entry.authority?.uuid ?? entry.authorityUuid;
    findings.unshift({
      kind: 'empty-definition',
      uuid: entry.uuid,
      anchor,
      english,
      definitionRend: rend,
      authority,
      ...(own
        ? { ownDefinition: entry.definition ?? '', ownDefinitionText: own }
        : {}),
      candidates: candidates(authority),
      contexts: anchor ? contexts(anchor) : [],
    });
  }
  return findings;
}
