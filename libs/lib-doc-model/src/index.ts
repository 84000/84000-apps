/**
 * `@eightyfourthousand/lib-doc-model`
 *
 * The per-passage document model: one small Yjs document per passage, a
 * work-level spine holding order and identity, structural operations over the
 * two, and the exporters that turn a passage document back into a row.
 *
 * Nothing here touches a browser API, and nothing here imports an editor. That
 * is the constraint the package exists to hold: the same model backs the
 * browser editor stack, `@eightyfourthousand/lib-persistence` (which depends on
 * this package, not the other way round), and the server-side write path in
 * Next.js route handlers.
 *
 * See `README.md` for the shape of the model and why it is sharded.
 */

export { blockFromPassage, blocksFromTranslationBody } from './lib/block';

export { CommandLog } from './lib/command-log';
export type {
  Command,
  ContentChange,
  MoveChange,
  SpineChange,
  StructuralCommand,
  TextCommand,
} from './lib/command-log';

export { PassageDocStore, windowUuids } from './lib/doc-store';
export type { PassageDocStoreOptions } from './lib/doc-store';

export {
  decrementLabel,
  incrementLabel,
  labelDepth,
  renumberLabelsFrom,
} from './lib/labels';
export type { MoveUnit } from './lib/move-units';

export type { PendingLabel } from './lib/pending-labels';

export { isNumbered, seriesReachesPast } from './lib/series';
export type { SeriesRenumbering } from './lib/series';

export { PassageLoader } from './lib/loader';
export type {
  LoadReport,
  PassageLoaderOptions,
  PassageSnapshot,
  PassageSource,
} from './lib/loader';

export {
  PassageDoc,
  REMOTE_ORIGIN,
  STRUCTURAL_ORIGIN,
} from './lib/passage-doc';
export type { PassageDocOptions } from './lib/passage-doc';

export { internalLinkPath } from './lib/internal-link-path';

export { passageFromNode } from './lib/passage';

export {
  isPlainParagraph,
  isStructuralParagraph,
  takesWrapperUuid,
} from './lib/structural';

export { mapMarks } from './lib/marks';

export { Spine, SPINE_ORIGIN } from './lib/spine';
export type { MutateOptions, SpineSeed } from './lib/spine';

export { WorkDocument } from './lib/work-document';
export type {
  InsertPassageInput,
  WorkDocumentOptions,
} from './lib/work-document';

export {
  BIBLIOGRAPHY_ROW_TYPES,
  GLOSSARY_ROW_TYPE,
  rowKindOf,
} from './lib/types';
export type {
  BibliographyRowType,
  FocusTarget,
  GlossaryRowType,
  LabelChange,
  ParentChange,
  PassagePlacement,
  PassageMeta,
  RowOutline,
  RowPlace,
  SpineEntry,
  SpineRange,
  StackRowKind,
  StackRowType,
  StructuralOpKind,
} from './lib/types';

export { MARK_TYPES } from './lib/mark-types';
export type { SpanMarkType } from './lib/mark-types';

export {
  ANNOTATION_TOH_TYPES,
  IDENTITY_ATTRS,
  PARAMETER_ANNOTATIONS,
  PARAMETER_ANNOTATION_ATTRS,
  TOH_ATTR,
  parameterAnnotationValue,
  tohAttrs,
  tohFromAttrs,
  withToh,
} from './lib/annotation-attrs';
export type {
  ParameterAnnotationSpec,
  ParameterAnnotationValue,
} from './lib/annotation-attrs';

export * from './lib/exporters';
