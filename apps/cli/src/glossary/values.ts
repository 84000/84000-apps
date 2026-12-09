/**
 * The values apply-work-edits accepts for a glossary entry's definition rend
 * and matching mode: data-access's GLOSSARY_DEFINITION_RENDS and
 * GLOSSARY_MODES (libs/data-access/src/lib/glossary/entry/types.ts). Copied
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
