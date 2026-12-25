export { getPassage } from './get-passage';
export { findWorkPassages } from './find-work-passages';
export { searchEndnotes, type EndnoteSearchResult } from './search-endnotes';
export { lookup, type LookupEntityType, type LookupResult } from './lookup';
export {
  getTranslationBlocks,
  type TranslationBlocksPage,
} from './get-translation-blocks';
export { getTranslationBlocksAround } from './get-translation-blocks-around';
export {
  getPassageMetaPage,
  type PassageMeta,
  type PassageMetaPage,
} from './get-passage-metas';
export { getTranslationTitles } from './get-translation-titles';
export {
  getTranslationMetadataByUuid,
  getTranslationMetadataByToh,
} from './get-translation-metadata';
export { getTranslationsMetadata } from './get-translations-metadata';
export { getTranslationUuids } from './get-translation-uuids';
export { getTranslationToc } from './get-translation-toc';
export { getTranslationImprint } from './get-translation-imprint';
export { getGlossaryInstance } from './get-glossary-instance';
export {
  getWorkGlossaryTerms,
  type GlossaryTermsPage,
} from './get-work-glossary-terms';
export { getWorkGlossaryTermsAround } from './get-work-glossary-terms-around';
export {
  searchWorkGlossaryTerms,
  type GlossaryTermSearchResult,
} from './search-work-glossary-terms';
export {
  searchEntities,
  type EntitySearchResult,
  type EntitySearchResultType,
} from './search-entities';
export {
  getGlossaryTermExcerpts,
  type GlossaryExcerptsPage,
  type GlossaryPassageExcerpt,
} from './get-glossary-term-excerpts';
export {
  getGlossaryTermInstances,
  type GlossaryTermInstanceRow,
  type GlossaryTermInstancesPage,
} from './get-glossary-term-instances';
export {
  removeGlossaryTermInstances,
  type GlossaryInstanceRemovalFailure,
  type RemoveGlossaryTermInstancesResult,
} from './remove-glossary-term-instances';
export {
  getGlossaryDefinitions,
  replaceInGlossaryDefinitions,
  type ReplacedGlossaryDefinition,
  type ReplaceInGlossaryDefinitionsResult,
} from './glossary-definitions';
export { getBibliographyEntry } from './get-bibliography-entry';
export { getWorkBibliography } from './get-work-bibliography';
export { getWorkFolios } from './get-work-folios';
export { getWorkFoliosAround } from './get-work-folios-around';
export { hasPermission, type Permission } from './has-permission';
export { replace, type ReplaceType, type ReplacedPassage } from './replace';
export { savePassages, type RenumberedPassage } from './save-passages';
export {
  getPublishReadiness,
  type PublishFinding,
  type PublishReadiness,
} from './get-publish-readiness';
export {
  getPublishStatus,
  getPublishStatuses,
  publishStatusKind,
  type PublishStatusKind,
  type WorkPublishStatus,
} from './get-publish-statuses';
export {
  getFindingLocations,
  type FindingLocation,
} from './get-finding-locations';
export {
  getPublishHistory,
  type PublishHistory,
  type WorkVersion,
} from './get-publish-history';
export {
  advancePublishJob,
  getPublishJob,
  publishWork,
  type PublishJob,
  type PublishJobStatus,
  type PublishPhase,
  type PublishWorkResult,
} from './publish-work';
export { createComment } from './create-comment';
export {
  createCommentAnchor,
  type CreateCommentAnchorResult,
} from './create-comment-anchor';
export {
  deleteCommentAnchor,
  type DeleteCommentAnchorResult,
} from './delete-comment-anchor';
export { replyToComment } from './reply-to-comment';
export { updateComment } from './update-comment';
export { resolveComment } from './resolve-comment';
export { setCommentTags } from './set-comment-tags';
export { deleteComment, type DeleteCommentResult } from './delete-comment';
export type { CommentMutationResult } from './comment-fields';
export { getCommentThread } from './get-comment-thread';
export {
  getTaggedCommentWorks,
  type TaggedCommentWorkEntry,
} from './get-tagged-comment-works';
export {
  getInvalidLinkReport,
  getTargetPublishedCounts,
  type InvalidLinksResult,
} from './get-mention-links';
export {
  getWorkCommentThreads,
  type WorkCommentThreadEntry,
} from './get-work-comment-threads';
export { WORK_COMMENTS_TYPE, getWorkComments } from './get-work-comments';
export {
  getPassageComments,
  type AnchoredCommentThread,
  type CommentAnchor,
  type PassageComments,
} from './get-passage-comments';
export {
  BIBLIOGRAPHY_COMMENTS_TYPE,
  getBibliographyComments,
} from './get-bibliography-comments';
export {
  GLOSSARY_COMMENTS_TYPE,
  getGlossaryComments,
} from './get-glossary-comments';
export {
  ensureWorkSnapshot,
  type EnsureWorkSnapshotResult,
  type SnapshotDownload,
  type WorkSnapshot,
} from './ensure-work-snapshot';
export {
  getEtextsSnapshot,
  type EtextsDataset,
  type EtextsSnapshot,
  type GetEtextsSnapshotResult,
} from './get-etexts-snapshot';
export {
  requestSnapshotBundle,
  type RequestSnapshotBundleResult,
  type SnapshotBundle,
  type SnapshotBundleLayer,
  type SnapshotBundlePart,
  type SnapshotFormatInput,
} from './request-snapshot-bundle';
export {
  getSnapshotLayers,
  type GetSnapshotLayersResult,
  type SnapshotFormatOption,
  type SnapshotLayerCatalog,
  type SnapshotLayerInfo,
  type SnapshotPreset,
} from './get-snapshot-layers';
export {
  getDictionaries,
  getDictionaryEntry,
  searchDictionaries,
  type DictionaryAnswer,
} from './dictionaries';
