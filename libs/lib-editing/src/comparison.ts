/**
 * Next-free entry point for the comparison view: a set's items with their
 * cells side by side, over a `FolioSource` for folio references. Like
 * `policy-editor.ts`, modules exported here import only by file path or from
 * `@eightyfourthousand/design-system/core`, `@eightyfourthousand/lib-utils`
 * and `@eightyfourthousand/lib-tibetan`, never from a barrel.
 */
export * from './lib/components/comparison/comparison-set';
export * from './lib/components/comparison/ComparisonView';
