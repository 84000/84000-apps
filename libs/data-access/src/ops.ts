// Pure helpers that build and check work edits: no client, React, DOM or
// Node, so the browser, the server and the eft command line can all load
// them. entry-points.spec.ts keeps this module graph that way.
export * from './lib/glossary/instances';
export {
  AUTHORITY_CLASSIFICATIONS,
  GLOSSARY_DEFINITION_RENDS,
  GLOSSARY_MODES,
} from './lib/glossary/entry/types';
export type { AddAnnotationEdit } from './lib/passage/edit-types';
