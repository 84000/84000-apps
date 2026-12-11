/**
 * The values apply-work-edits accepts for a glossary entry's definition rend
 * and matching mode, and a new authority's classification: data-access's
 * GLOSSARY_DEFINITION_RENDS, GLOSSARY_MODES and AUTHORITY_CLASSIFICATIONS
 * (libs/data-access/src/lib/glossary/entry/types.ts). Copied
 * because data-access has no entry the CLI can load: its barrel pulls in
 * JSX and DOM code that breaks the CLI's jest and typecheck. values.spec.ts
 * fails when they drift.
 */
export const GLOSSARY_DEFINITION_RENDS = [
  'appendWithStandard',
  'incompatibleWithStandard',
  'overrideWithStandard',
  'prependWithStandard',
] as const;

export const GLOSSARY_MODES = ['match', 'marked'] as const;

export const AUTHORITY_CLASSIFICATIONS = [
  'term',
  'person',
  'place',
  'thing',
  'text',
] as const;
