import type { GraphQLClient, RequestOptions } from 'graphql-request';
import gql from 'graphql-tag';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = {
  [K in keyof T]: T[K];
};
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]?: Maybe<T[SubKey]>;
};
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]: Maybe<T[SubKey]>;
};
export type MakeEmpty<
  T extends { [key: string]: unknown },
  K extends keyof T,
> = { [_ in K]?: never };
export type Incremental<T> =
  | T
  | {
      [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never;
    };
type GraphQLClientRequestHeaders = RequestOptions['requestHeaders'];
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string };
  String: { input: string; output: string };
  Boolean: { input: boolean; output: boolean };
  Int: { input: number; output: number };
  Float: { input: number; output: number };
  /** JSON scalar for arbitrary JSON data */
  JSON: { input: any; output: any };
};

/** An alignment linking a passage to Tibetan source text */
export type Alignment = {
  __typename?: 'Alignment';
  /** Folio number within the volume */
  folioNumber: Scalars['Int']['output'];
  /** UUID of the folio containing the Tibetan source */
  folioUuid: Scalars['ID']['output'];
  /** Tibetan source text content */
  tibetan: Scalars['String']['output'];
  /** Tohoku catalog reference (e.g., "toh123") */
  toh: Scalars['String']['output'];
  /** Volume number */
  volumeNumber: Scalars['Int']['output'];
};

/** An annotation marking up a range within a passage */
export type Annotation = {
  __typename?: 'Annotation';
  /** End offset within the passage content */
  end: Scalars['Int']['output'];
  /**
   * Type-specific metadata. Contents vary by annotation type:
   * - heading: { level, class }
   * - link: { href, text }
   * - internalLink: { linkType, href, label, entity, isPending }
   * - span/mantra/inlineTitle: { textStyle, lang }
   * - audio: { src, mediaType }
   * - image: { src }
   * - list: { spacing, nesting, itemStyle }
   * - glossaryInstance: { glossary }
   * - comment: { comment }
   * - endNoteLink: { endNote, label }
   * - abbreviation/hasAbbreviation: { abbreviation }
   * - quote/quoted: { quote }
   */
  metadata?: Maybe<Scalars['JSON']['output']>;
  /** Start offset within the passage content */
  start: Scalars['Int']['output'];
  /** Tohoku number associated with this annotation, if applicable */
  toh?: Maybe<Scalars['String']['output']>;
  /** Type of annotation (e.g., heading, span, link, internalLink, glossaryInstance) */
  type: Scalars['String']['output'];
  /** Unique identifier for the annotation */
  uuid: Scalars['ID']['output'];
};

/** Where one comment mark sits in a bibliography entry. */
export type BibliographyCommentAnchor = {
  __typename?: 'BibliographyCommentAnchor';
  /** The thread root the mark points at */
  comment: Scalars['ID']['output'];
  end: Scalars['Int']['output'];
  /** Text offsets into the entry, markup excluded */
  start: Scalars['Int']['output'];
  /** The mark's own identity */
  uuid: Scalars['ID']['output'];
};

/** A bibliography section with heading and entries */
export type BibliographyEntry = {
  __typename?: 'BibliographyEntry';
  /** Bibliography entries in this section */
  entries: Array<BibliographyEntryItem>;
  /** Section heading */
  heading?: Maybe<Scalars['String']['output']>;
  /** Label of the bibliography entry (e.g., 1, 2, etc.) */
  label?: Maybe<Scalars['String']['output']>;
};

/**
 * One bibliography entry's comment threads.
 *
 * A bibliography stores its anchors inline, as marks in the entry's HTML, rather
 * than as annotations; otherwise this reads like `Passage.comments` and
 * `Passage.unanchoredComments`.
 */
export type BibliographyEntryComments = {
  __typename?: 'BibliographyEntryComments';
  /** The entry's comment marks, in document order */
  anchors: Array<BibliographyCommentAnchor>;
  /** Threads the entry's marks point at. Roots only, replies nested. */
  comments: Array<Comment>;
  /** The entry's reference label, such as `1.2` */
  label?: Maybe<Scalars['String']['output']>;
  /**
   * Threads written on this entry that no mark in the work's bibliography points
   * at any more. Roots only, replies nested.
   */
  unanchoredComments: Array<Comment>;
  /** The bibliography row */
  uuid: Scalars['ID']['output'];
};

/** A single bibliography entry item */
export type BibliographyEntryItem = {
  __typename?: 'BibliographyEntryItem';
  /** HTML content of the bibliography entry */
  html: Scalars['String']['output'];
  /** Label of the bibliography entry (e.g., 1.1, 1.2, etc.) */
  label?: Maybe<Scalars['String']['output']>;
  /** Unique identifier */
  uuid: Scalars['ID']['output'];
  /** UUID of the work this entry belongs to */
  workUuid?: Maybe<Scalars['ID']['output']>;
};

/**
 * A comment thread on a passage, bibliography entry or glossary entry, or one
 * reply within it.
 *
 * Carries no text range. The range a comment refers to lives on the mark
 * anchoring it, which is what places a thread: a thread's `entityUuid` records
 * where it was born, not where it currently sits.
 */
export type Comment = {
  __typename?: 'Comment';
  /** Who wrote it */
  author: UserInfo;
  /**
   * The comment body, as a sanitized HTML fragment.
   *
   * Not plain text: render it as markup, not as characters. Every write this API
   * makes is sanitized, and so is every write through `data-access` — which is
   * what the MCP server uses. A client holding a database role that can write the
   * table directly is not covered.
   */
  content: Scalars['String']['output'];
  /** When it was written, ISO 8601 */
  createdAt: Scalars['String']['output'];
  /**
   * Replies to this comment, oldest first, nested as deep as the read went.
   * Empty when this comment has no replies — and also when the read stopped
   * here, which `replyCount` distinguishes.
   */
  replies: Array<Comment>;
  /**
   * How many direct replies this comment has. Compare against the length of
   * `replies` to tell a leaf from a branch the read truncated: threads are not
   * depth-limited in the database, only in any one response.
   */
  replyCount: Scalars['Int']['output'];
  /**
   * When the thread was resolved, ISO 8601. Set on a thread root only; a reply
   * inherits its thread's resolution state rather than carrying its own.
   */
  resolvedAt?: Maybe<Scalars['String']['output']>;
  /** Who resolved the thread. Root-only, like `resolvedAt`. */
  resolvedBy?: Maybe<UserInfo>;
  /**
   * Labels on this comment, root or reply: any value, stored trimmed and
   * lowercased. Independent of resolution.
   */
  tags: Array<Scalars['String']['output']>;
  /** When it was last edited, ISO 8601 */
  updatedAt?: Maybe<Scalars['String']['output']>;
  /** Unique identifier for the comment */
  uuid: Scalars['ID']['output'];
};

/**
 * The outcome of a comment write. `comment` carries the saved row so a client can
 * update a thread without refetching it. Null on failure — and, rarely, on a
 * success whose read-back failed, which a client answers by refetching.
 */
export type CommentResult = {
  __typename?: 'CommentResult';
  comment?: Maybe<Comment>;
  error?: Maybe<Scalars['String']['output']>;
  success: Scalars['Boolean']['output'];
};

/**
 * What a client sends to start a thread. A reply carries no scope of its own —
 * `replyToComment` inherits its parent's, so a reply cannot be filed under an
 * entity its thread does not belong to.
 */
export type CreateCommentInput = {
  /**
   * The comment body, as an HTML fragment.
   *
   * Anything outside what a comment may hold is stripped on write rather than
   * rejected, so a body that is nothing but such markup is refused as empty.
   */
  content: Scalars['String']['input'];
  /** What kind of entity that is: `passage`, `bibliography` or `glossary`. */
  entityType: Scalars['String']['input'];
  /**
   * The entity the thread hangs off: a passage, bibliography row or glossary
   * entry uuid
   */
  entityUuid: Scalars['ID']['input'];
};

/** Currently authenticated user */
export type CurrentUser = {
  __typename?: 'CurrentUser';
  /** User's email address */
  email: Scalars['String']['output'];
  /** User's unique identifier */
  id: Scalars['ID']['output'];
  /** User's role */
  role: UserRole;
};

/**
 * The outcome of a comment delete. `deletedUuids` names the target together with
 * every reply that cascaded with it, so a client can drop them all at once.
 */
export type DeleteCommentResult = {
  __typename?: 'DeleteCommentResult';
  deletedUuids: Array<Scalars['ID']['output']>;
  error?: Maybe<Scalars['String']['output']>;
  success: Scalars['Boolean']['output'];
};

/**
 * A lightweight reference to a searchable entity, used by the editor's mention
 * picker.
 */
export type EntitySearchResult = {
  __typename?: 'EntitySearchResult';
  /**
   * Short identifier (toh, passage/folio label, g.<term_number>, or bibliography
   * entry label).
   */
  label: Scalars['String']['output'];
  /**
   * For a `passage` result scoped to one Tohoku number, that number; null
   * otherwise.
   */
  passageToh?: Maybe<Scalars['String']['output']>;
  /**
   * For a `passage` result, the passage's section type (e.g. "endnotes"); null
   * for other kinds.
   */
  passageType?: Maybe<Scalars['String']['output']>;
  /**
   * Secondary descriptive text (work title, content excerpt, English glossary
   * term, or bibliography excerpt).
   */
  text: Scalars['String']['output'];
  /**
   * Tohoku number of that work, as catalogued. Multi-catalogue works carry a
   * comma-separated list rather than a single number.
   */
  toh?: Maybe<Scalars['String']['output']>;
  /** Entity kind: "work", "passage", "folio", "bibliography", or "glossary". */
  type: Scalars['String']['output'];
  /** UUID of the matched entity. */
  uuid: Scalars['ID']['output'];
  /** Title of that work. */
  workTitle?: Maybe<Scalars['String']['output']>;
  /** UUID of the work the match belongs to. For a `work` result, its own uuid. */
  workUuid?: Maybe<Scalars['ID']['output']>;
};

export type EtextsDataset = 'CATALOG' | 'TEXT';

/**
 * The canon's eText witnesses, from the published build: a catalog archive, and one
 * text archive per collection.
 */
export type EtextsSnapshot = {
  __typename?: 'EtextsSnapshot';
  /** Compressed size in bytes. */
  archiveBytes?: Maybe<Scalars['Float']['output']>;
  buildId?: Maybe<Scalars['String']['output']>;
  builtAt?: Maybe<Scalars['String']['output']>;
  /** Every collection key with a text archive in the published build. */
  collections: Array<Scalars['String']['output']>;
  download?: Maybe<SnapshotDownload>;
  error?: Maybe<Scalars['String']['output']>;
  files?: Maybe<Scalars['Int']['output']>;
  sha256?: Maybe<Scalars['String']['output']>;
  status: EtextsSnapshotStatus;
  unpackedBytes?: Maybe<Scalars['Float']['output']>;
};

export type EtextsSnapshotStatus =
  /** Storage could not be read or signed; worth retrying. */
  'ERROR' | 'NOT_FOUND' | 'READY';

/**
 * Where a validation finding's subject sits, so a view can link to it.
 *
 * Findings report subject uuids without saying what they are — passage rules report passages,
 * annotation rules report annotations, the bibliography rule reports bibliography entries.
 * Resolving that here keeps the SQL rule set, which is the publish gate, free of presentation
 * concerns.
 */
export type FindingLocation = {
  __typename?: 'FindingLocation';
  /** The annotation's type, e.g. `glossary-instance`. Null for other kinds. */
  annotationType?: Maybe<Scalars['String']['output']>;
  /**
   * One of `annotation`, `passage`, `bibliography`, or `unknown`. `unknown` means the subject
   * is not in this work — most often because it has since been deleted.
   */
  kind: Scalars['String']['output'];
  passageLabel?: Maybe<Scalars['String']['output']>;
  /**
   * The passage's `type`, e.g. `endnotes` or `introductionHeader`, which decides the panel
   * and tab it is displayed in. Without it a client can only assume the body, which is wrong
   * for end notes, abbreviations, and front matter.
   */
  passageType?: Maybe<Scalars['String']['output']>;
  /** The passage to navigate to. Null for bibliography entries and unknown subjects. */
  passageUuid?: Maybe<Scalars['ID']['output']>;
  uuid: Scalars['ID']['output'];
};

/** A folio page from a Tibetan work */
export type Folio = {
  __typename?: 'Folio';
  /** Content of the folio */
  content: Scalars['String']['output'];
  /** Folio number within the volume */
  folio: Scalars['Int']['output'];
  /** Side of the folio (a or b) */
  side: FolioSide;
  /** Unique identifier */
  uuid: Scalars['ID']['output'];
  /** Volume number */
  volume: Scalars['Int']['output'];
};

/** Folio side (recto/verso) */
export type FolioSide = 'a' | 'b' | 'xa' | 'xb';

/** A window of folios centered on a target folio, with flags for further loading */
export type FoliosAround = {
  __typename?: 'FoliosAround';
  /** The folios in the window, in reading order */
  folios: Array<Folio>;
  /** Whether folios exist after the window */
  hasMoreAfter: Scalars['Boolean']['output'];
  /** Whether folios exist before the window */
  hasMoreBefore: Scalars['Boolean']['output'];
  /** Absolute 0-indexed position of the first folio in the window */
  startIndex: Scalars['Int']['output'];
};

/**
 * One glossary entry's comment threads.
 *
 * An entry has no text for a thread to point at, so every thread written on it
 * belongs to the entry itself.
 */
export type GlossaryEntryComments = {
  __typename?: 'GlossaryEntryComments';
  /** The entry's threads. Roots only, replies nested. */
  comments: Array<Comment>;
  /** The entry's English name */
  label?: Maybe<Scalars['String']['output']>;
  /** The glossary entry */
  uuid: Scalars['ID']['output'];
};

/** A page of the passages that cite a glossary term */
export type GlossaryExcerptsPage = {
  __typename?: 'GlossaryExcerptsPage';
  /** Whether more passages follow this page */
  hasMore: Scalars['Boolean']['output'];
  /** Passages in this page */
  items: Array<GlossaryPassageExcerpt>;
  /** Cursor for the next page, null if there is none */
  nextCursor?: Maybe<Scalars['String']['output']>;
  /** Number of passages listed for the term across every page */
  totalCount: Scalars['Int']['output'];
};

/** A passage whose glossary instances could not be removed */
export type GlossaryInstanceRemovalFailure = {
  __typename?: 'GlossaryInstanceRemovalFailure';
  /** The instances asked for in it, none of which were removed */
  annotationUuids: Array<Scalars['ID']['output']>;
  error: Scalars['String']['output'];
  passageLabel?: Maybe<Scalars['String']['output']>;
  /** The passage, or empty for instances that were not found */
  passageUuid: Scalars['ID']['output'];
};

/** A passage that cites a glossary term, with an excerpt around its first instance */
export type GlossaryPassageExcerpt = {
  __typename?: 'GlossaryPassageExcerpt';
  /** Where the term's instances fall within text, sorted and not overlapping */
  highlights: Array<TextRange>;
  /** Number of instances of the term in the whole passage */
  instanceCount: Scalars['Int']['output'];
  /** Passage label */
  label?: Maybe<Scalars['String']['output']>;
  /** Passage sort order within the work */
  sort: Scalars['Int']['output'];
  /** The excerpt: at most 300 characters of the passage, counting an ellipsis at each cut end */
  text: Scalars['String']['output'];
  /** The Toh the passage belongs to, or null when every Toh shares it */
  toh?: Maybe<Scalars['String']['output']>;
  /** Whether passage text after the excerpt was left out */
  truncatedEnd: Scalars['Boolean']['output'];
  /** Whether passage text before the excerpt was left out */
  truncatedStart: Scalars['Boolean']['output'];
  /** Passage type */
  type: Scalars['String']['output'];
  /** Passage UUID */
  uuid: Scalars['ID']['output'];
};

/** Paginated passage references for a glossary term */
export type GlossaryPassagesPage = {
  __typename?: 'GlossaryPassagesPage';
  /** Whether more passages exist beyond this page */
  hasMore: Scalars['Boolean']['output'];
  /** Passages in this page */
  items: Array<Passage>;
  /** Cursor for fetching the next page (offset encoded as string), null if no more */
  nextCursor?: Maybe<Scalars['String']['output']>;
};

/** Paginated connection of glossary term instances for a work */
export type GlossaryTermConnection = {
  __typename?: 'GlossaryTermConnection';
  /** List of glossary term instances in this page */
  nodes: Array<GlossaryTermInstance>;
  /** Pagination information */
  pageInfo: PageInfo;
  /** Total number of glossary terms in this work */
  totalCount: Scalars['Int']['output'];
};

/** A glossary term instance within a specific work */
export type GlossaryTermInstance = {
  __typename?: 'GlossaryTermInstance';
  /** Authority UUID for the term */
  authority: Scalars['String']['output'];
  /** Definition of the term */
  definition?: Maybe<Scalars['String']['output']>;
  /** Names in different languages */
  names: GlossaryTermNames;
  /**
   * Paginated passage references where this term appears
   * @deprecated Use Query.glossaryTermExcerpts, one term at a time
   */
  passages: GlossaryPassagesPage;
  /** Absolute position of this term in the work's glossary (1-based) */
  termNumber: Scalars['Int']['output'];
  /** Unique identifier */
  uuid: Scalars['ID']['output'];
};

/** A glossary term instance within a specific work */
export type GlossaryTermInstancePassagesArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
};

/** One glossary-instance annotation citing a glossary term, with the text it covers */
export type GlossaryTermInstanceRow = {
  __typename?: 'GlossaryTermInstanceRow';
  /** Up to five words of passage text after the instance */
  after: Scalars['String']['output'];
  /** Up to five words of passage text before the instance */
  before: Scalars['String']['output'];
  /** End offset in the passage text, in UTF-16 code units */
  end: Scalars['Int']['output'];
  /** The offsets fall outside the passage text, so no text could be cut */
  outOfRange: Scalars['Boolean']['output'];
  passageLabel?: Maybe<Scalars['String']['output']>;
  passageSort: Scalars['Int']['output'];
  passageType: Scalars['String']['output'];
  passageUuid: Scalars['ID']['output'];
  /** Start offset in the passage text, in UTF-16 code units */
  start: Scalars['Int']['output'];
  /** The text the instance covers */
  text: Scalars['String']['output'];
  /** Whether passage text after `after` was left out */
  truncatedEnd: Scalars['Boolean']['output'];
  /** Whether passage text before `before` was left out */
  truncatedStart: Scalars['Boolean']['output'];
  /** Annotation UUID */
  uuid: Scalars['ID']['output'];
};

/** A page of the instances that cite a glossary term */
export type GlossaryTermInstancesPage = {
  __typename?: 'GlossaryTermInstancesPage';
  items: Array<GlossaryTermInstanceRow>;
  /** Where this page starts among them */
  offset: Scalars['Int']['output'];
  /** Number of instances listed for the term across every page */
  totalCount: Scalars['Int']['output'];
};

/** Names for a glossary term instance in different languages */
export type GlossaryTermNames = {
  __typename?: 'GlossaryTermNames';
  /** Alternative names to the main English name (e.g. synonyms, variant translations) */
  alternatives?: Maybe<Scalars['String']['output']>;
  /** Chinese name */
  chinese?: Maybe<Scalars['String']['output']>;
  /** English name/translation */
  english?: Maybe<Scalars['String']['output']>;
  /** Pali name */
  pali?: Maybe<Scalars['String']['output']>;
  /** Sanskrit name */
  sanskrit?: Maybe<Scalars['String']['output']>;
  /** Tibetan name */
  tibetan?: Maybe<Scalars['String']['output']>;
  /** Wylie transliteration */
  wylie?: Maybe<Scalars['String']['output']>;
};

/** Health status response */
export type HealthStatus = {
  __typename?: 'HealthStatus';
  /** Current status of the API (e.g., "ok", "degraded") */
  status: Scalars['String']['output'];
  /** ISO 8601 timestamp of the health check */
  timestamp: Scalars['String']['output'];
};

/** Publication imprint information for a work */
export type Imprint = {
  __typename?: 'Imprint';
  /** Whether the authorship is contested */
  isAuthorContested: Scalars['Boolean']['output'];
  /** License information */
  license: License;
  /** Long titles by language */
  longTitles?: Maybe<TitlesByLanguage>;
  /** Main titles by language */
  mainTitles?: Maybe<TitlesByLanguage>;
  /** Year the translation was published */
  publishYear?: Maybe<Scalars['String']['output']>;
  /** Publisher statement */
  publisherStatement?: Maybe<Scalars['String']['output']>;
  /** Whether access to this work is restricted */
  restriction?: Maybe<Scalars['Boolean']['output']>;
  /** Section of the canon (e.g., "Sutra") */
  section?: Maybe<Scalars['String']['output']>;
  /** Description of the source text */
  sourceDescription?: Maybe<Scalars['String']['output']>;
  /** Subtitles by language, shown beneath the title in the same language */
  subtitles?: Maybe<TitlesByLanguage>;
  /** Names of Tibetan authors */
  tibetanAuthors?: Maybe<Array<Scalars['String']['output']>>;
  /** Names of Tibetan translators */
  tibetanTranslators?: Maybe<Scalars['String']['output']>;
  /** Tohoku catalog entry number (e.g., "toh1") */
  toh: Scalars['String']['output'];
  /** Publication version (semantic versioning) */
  version?: Maybe<Scalars['String']['output']>;
};

/** License information for a published work */
export type License = {
  __typename?: 'License';
  /** Human-readable description of the license terms */
  description?: Maybe<Scalars['String']['output']>;
  /** URL to the license text */
  link?: Maybe<Scalars['String']['output']>;
  /** Name of the license (e.g., "CC BY-NC-ND 4.0") */
  name?: Maybe<Scalars['String']['output']>;
};

export type LookupEntityType = 'bibliography' | 'glossary' | 'passage' | 'work';

export type LookupResult = {
  __typename?: 'LookupResult';
  type: LookupEntityType;
  uuid: Scalars['ID']['output'];
};

/** Root Mutation type - extend this in other schema files */
export type Mutation = {
  __typename?: 'Mutation';
  /** Placeholder for schema validation - not used */
  _empty?: Maybe<Scalars['Boolean']['output']>;
  /**
   * Advance an in-progress publish job by one tick. Idempotent and safe to call
   * concurrently: ticks take a short lease, and a caller that loses the claim does nothing.
   *
   * Useful for nudging a job along explicitly; routine continuation is automatic.
   * Requires editor.admin.
   */
  advancePublishJob: PublishJob;
  /**
   * Start a thread on an entity.
   * Requires editor.edit permission.
   */
  createComment: CommentResult;
  /**
   * Delete a comment and every reply below it. The author only.
   *
   * Leaves the `comment` annotation anchoring the thread in place — the editor
   * removes that mark through a normal passage save.
   * Requires editor.edit permission.
   */
  deleteComment: DeleteCommentResult;
  /**
   * The work's draft snapshot, built on first request. A stale one is returned at once
   * while a newer one is built. Requires editor.read.
   */
  ensureWorkSnapshot: WorkSnapshot;
  /**
   * Publish a work: validate, snapshot, write the immutable artifact, then flip the live
   * pointer. The pointer flip is the only commit point, so a failure at any earlier stage
   * leaves the previously published version live and serving.
   *
   * Requires editor.admin. Returns as soon as the tick budget is spent — check `done`. Most
   * works finish before returning; a large one keeps going after the response is sent, so
   * poll `publishJob` until `done`.
   *
   * There is no background scheduler. If that continuation is cut short (function timeout,
   * deploy), the job stays resumable and calling this again for the same work adopts it from
   * its checkpoint rather than being refused. Calling it while a publish is genuinely in
   * flight returns that job instead of erroring, so a double-clicked button is harmless.
   */
  publishWork: PublishJob;
  /**
   * Remove glossary-instance annotations of one glossary term, leaving the
   * passage text as it is. Each passage saves on its own, so one that fails keeps
   * its instances while the others' removals stand.
   * Requires editor.edit permission.
   */
  removeGlossaryTermInstances: RemoveGlossaryTermInstancesResult;
  /**
   * Replace text within one or more targets.
   * Requires editor.edit permission.
   */
  replace: ReplaceResult;
  /**
   * Reply to a comment. Scope is inherited from the parent.
   * Requires editor.edit permission.
   */
  replyToComment: CommentResult;
  /**
   * Resolve or un-resolve a thread, addressed by its root. Any editor may.
   * Requires editor.edit permission.
   */
  resolveComment: CommentResult;
  /**
   * Save one or more passages.
   * Requires editor.edit permission.
   */
  savePassages: SavePassagesResult;
  /**
   * Replace a comment's tags. Any comment, root or reply, and any editor may.
   * Any value is accepted; each is trimmed, lowercased and deduplicated, and one
   * that is empty or over 40 characters is refused. Does not change resolution.
   * Requires editor.edit permission.
   */
  setCommentTags: CommentResult;
  /**
   * A bundle of layers, served from cache when every layer's data is unchanged. Each
   * layer's permission is checked first; if any is missing, nothing is built.
   */
  snapshotBundle: SnapshotBundle;
  /**
   * Edit a comment's body. The author only.
   * Requires editor.edit permission.
   */
  updateComment: CommentResult;
};

/** Root Mutation type - extend this in other schema files */
export type MutationAdvancePublishJobArgs = {
  uuid: Scalars['ID']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationCreateCommentArgs = {
  input: CreateCommentInput;
};

/** Root Mutation type - extend this in other schema files */
export type MutationDeleteCommentArgs = {
  uuid: Scalars['ID']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationEnsureWorkSnapshotArgs = {
  work: Scalars['String']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationPublishWorkArgs = {
  notes?: InputMaybe<Scalars['String']['input']>;
  version?: InputMaybe<Scalars['String']['input']>;
  work: Scalars['String']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationRemoveGlossaryTermInstancesArgs = {
  annotationUuids: Array<Scalars['ID']['input']>;
  termUuid: Scalars['ID']['input'];
  workUuid: Scalars['ID']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationReplaceArgs = {
  cursorPassageUuid?: InputMaybe<Scalars['ID']['input']>;
  cursorStart?: InputMaybe<Scalars['Int']['input']>;
  occurrenceIndex?: InputMaybe<Scalars['Int']['input']>;
  replaceText: Scalars['String']['input'];
  searchText: Scalars['String']['input'];
  targetUuids: Array<Scalars['ID']['input']>;
  type?: InputMaybe<ReplaceType>;
  useRegex?: InputMaybe<Scalars['Boolean']['input']>;
};

/** Root Mutation type - extend this in other schema files */
export type MutationReplyToCommentArgs = {
  content: Scalars['String']['input'];
  parentUuid: Scalars['ID']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationResolveCommentArgs = {
  resolved: Scalars['Boolean']['input'];
  uuid: Scalars['ID']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationSavePassagesArgs = {
  deletedUuids?: InputMaybe<Array<Scalars['ID']['input']>>;
  passages: Array<PassageInput>;
};

/** Root Mutation type - extend this in other schema files */
export type MutationSetCommentTagsArgs = {
  tags: Array<Scalars['String']['input']>;
  uuid: Scalars['ID']['input'];
};

/** Root Mutation type - extend this in other schema files */
export type MutationSnapshotBundleArgs = {
  input: SnapshotBundleInput;
};

/** Root Mutation type - extend this in other schema files */
export type MutationUpdateCommentArgs = {
  content: Scalars['String']['input'];
  uuid: Scalars['ID']['input'];
};

/**
 * Pagination information for connections.
 * Used consistently across all paginated queries.
 */
export type PageInfo = {
  __typename?: 'PageInfo';
  /** Whether there are more items after the current page */
  hasMoreAfter: Scalars['Boolean']['output'];
  /** Whether there are more items before the current page */
  hasMoreBefore: Scalars['Boolean']['output'];
  /** Cursor for fetching the next page */
  nextCursor?: Maybe<Scalars['String']['output']>;
  /** Cursor for fetching the previous page */
  prevCursor?: Maybe<Scalars['String']['output']>;
};

/** Direction for pagination */
export type PaginationDirection =
  /** Fetch passages around the cursor (both before and after) */
  | 'AROUND'
  /** Fetch passages before the cursor */
  | 'BACKWARD'
  /** Fetch passages after the cursor (default) */
  | 'FORWARD';

/** A passage of text from a work */
export type Passage = {
  __typename?: 'Passage';
  /** Alignments linking this passage to Tibetan source text */
  alignments: Array<Alignment>;
  /** Annotations marking up ranges within this passage */
  annotations: Array<Annotation>;
  /**
   * Comment threads anchored in this passage, oldest first. Roots only, with
   * replies nested under `replies`; a flat list plus a parent id would push tree
   * assembly into every client.
   *
   * Found through the passage's `comment` annotations rather than through
   * `comments.entity_uuid`, so a thread appears where its anchor currently is
   * rather than where the thread was first written. A thread whose anchor was
   * deleted is absent here and reachable only by work scope.
   *
   * Always empty for a `published` content source: comments are draft-only, so
   * there is nothing to find and no query is issued.
   */
  comments: Array<Comment>;
  /** Text content of the passage */
  content: Scalars['String']['output'];
  /**
   * Length of `content` in characters, for callers that need a passage's size
   * but not its text — a virtualized reader estimating unloaded row heights.
   */
  contentLength: Scalars['Int']['output'];
  /**
   * TipTap editor JSON representation of this passage.
   * Transforms content and annotations into nested JSON structure.
   */
  json?: Maybe<Scalars['JSON']['output']>;
  /** Display label for the passage (e.g., "1.1") */
  label?: Maybe<Scalars['String']['output']>;
  /**
   * Passages that reference this endnote passage via end-note-link annotations.
   * Only populated for endnotes type passages; empty for all other types.
   */
  references: Array<Passage>;
  /** Sort order within the work */
  sort: Scalars['Int']['output'];
  /** Tohoku number associated with this passage, if applicable */
  toh?: Maybe<Scalars['String']['output']>;
  /** Type of passage content (e.g., translation, introduction, colophon) */
  type: Scalars['String']['output'];
  /**
   * Comment threads in this passage's scope that no `comment` annotation points
   * at any more, oldest first. Roots only, replies nested as in `comments`.
   *
   * The complement of `comments`, and disjoint from it: a thread with no anchor
   * has no position, so nothing that resolves position can reach it. Removing a
   * mark deletes only the anchor, and a client serialization gap can drop one as
   * easily as a deliberate unmark, so these stay readable and replyable rather
   * than disappearing.
   *
   * Scope is where a thread was born. An anchor that moved to another passage
   * still counts, so a thread is reported here only when no annotation anywhere
   * names it.
   *
   * Always empty for a `published` content source.
   */
  unanchoredComments: Array<Comment>;
  /** Unique identifier for the passage */
  uuid: Scalars['ID']['output'];
  /** UUID of the work this passage belongs to */
  workUuid: Scalars['ID']['output'];
  /** The Legacy XML ID from the source document */
  xmlId?: Maybe<Scalars['String']['output']>;
};

/** Paginated connection of passages */
export type PassageConnection = {
  __typename?: 'PassageConnection';
  /**
   * Whether there are more passages after the current page
   * @deprecated Use pageInfo.hasMoreAfter instead
   */
  hasMoreAfter: Scalars['Boolean']['output'];
  /**
   * Whether there are more passages before the current page
   * @deprecated Use pageInfo.hasMoreBefore instead
   */
  hasMoreBefore: Scalars['Boolean']['output'];
  /**
   * Cursor for fetching the next page
   * @deprecated Use pageInfo.nextCursor instead
   */
  nextCursor?: Maybe<Scalars['String']['output']>;
  /** List of passages */
  nodes: Array<Passage>;
  /** Pagination information */
  pageInfo: PageInfo;
  /**
   * Cursor for fetching the previous page
   * @deprecated Use pageInfo.prevCursor instead
   */
  prevCursor?: Maybe<Scalars['String']['output']>;
};

/** Filter options for passages */
export type PassageFilter = {
  /** Filter by label pattern using ILIKE (e.g., "n.5%") */
  label?: InputMaybe<Scalars['String']['input']>;
  /**
   * Filter by passage type (e.g., translation, introduction, colophon).
   * Can be a single type or use LIKE pattern with %.
   */
  type?: InputMaybe<Scalars['String']['input']>;
  /**
   * Filter by multiple passage types (OR logic).
   * Use this instead of type when filtering by multiple types.
   */
  types?: InputMaybe<Array<Scalars['String']['input']>>;
  /**
   * Restrict the page to these passages, still in the work's own order. For a
   * caller that already knows which passages it wants — the studio's comments
   * panel reads the ones it is showing — rather than paging to reach them.
   */
  uuids?: InputMaybe<Array<Scalars['ID']['input']>>;
};

/** Input type for saving a passage */
export type PassageInput = {
  /** Annotations as JSON array */
  annotations: Scalars['JSON']['input'];
  /**
   * True when the client could not serialize every annotation on this passage.
   * The server must not delete stored annotations missing from an incomplete
   * set — the omission is a serialization gap, not an editor deletion.
   */
  annotationsIncomplete?: InputMaybe<Scalars['Boolean']['input']>;
  /** Text content of the passage */
  content: Scalars['String']['input'];
  /** Display label for the passage */
  label: Scalars['String']['input'];
  /** Sort order within the work */
  sort: Scalars['Int']['input'];
  /** Type of passage content */
  type: Scalars['String']['input'];
  /** Unique identifier for the passage */
  uuid: Scalars['ID']['input'];
  /** UUID of the work this passage belongs to */
  workUuid: Scalars['ID']['input'];
  /** The Legacy XML ID from the source document */
  xmlId?: InputMaybe<Scalars['String']['input']>;
};

/** Permission types that can be checked */
export type Permission =
  | 'EDITOR_ADMIN'
  | 'EDITOR_EDIT'
  | 'EDITOR_READ'
  | 'PROJECTS_ADMIN'
  | 'PROJECTS_EDIT'
  | 'PROJECTS_READ';

/** A work's publish history, plus the label a new publish would take. */
export type PublishHistory = {
  __typename?: 'PublishHistory';
  /**
   * Whether the draft has moved on since the live version was published, so publishing again
   * would produce different content.
   *
   * Null when there is nothing to compare — never published, or no draft write recorded. Do
   * not render null as "up to date". Note this tracks draft WRITES, not a content diff: a save
   * that changed nothing still counts as a change.
   */
  draftChangedSincePublish?: Maybe<Scalars['Boolean']['output']>;
  /**
   * Last write to any draft table this work's snapshot draws from. Null when the work has
   * never been written to, which is not the same as "unchanged".
   */
  draftTouchedAt?: Maybe<Scalars['String']['output']>;
  /**
   * What `publishWork` would label the next version if given no explicit one — the same
   * computation the pipeline makes, so a dialog can pre-fill it truthfully.
   */
  suggestedVersion?: Maybe<Scalars['String']['output']>;
  /**
   * Why no label could be suggested, chiefly a legacy label that is not SemVer. Present
   * instead of `suggestedVersion`, never alongside it; ask for an explicit label.
   */
  suggestedVersionError?: Maybe<Scalars['String']['output']>;
  /** Published versions, newest first. */
  versions: Array<WorkVersion>;
  workUuid: Scalars['ID']['output'];
};

/**
 * A publish attempt.
 *
 * Publishing is a resumable job rather than a single call: it has to fit inside serverless
 * invocations, and the largest work snapshots ~390k rows. Most works finish during the
 * `publishWork` mutation itself, so `done` is already true when it returns. Large works
 * return `done: false` and are advanced by later ticks; poll `publishJob` for progress.
 */
export type PublishJob = {
  __typename?: 'PublishJob';
  /** Rows captured per artifact section. Populated from the snapshot phase onward. */
  counts?: Maybe<Scalars['JSON']['output']>;
  createdAt: Scalars['String']['output'];
  /** Whether the job has reached a terminal state. False means another tick is needed. */
  done: Scalars['Boolean']['output'];
  /** Failure message, including any cleanup problem that needs human attention. */
  error?: Maybe<Scalars['String']['output']>;
  /**
   * Blocking findings. Non-empty only when the job failed validation, in which case
   * nothing was written: no artifact, no rows, and the previous version is still live.
   */
  errors: Array<ValidationFinding>;
  finishedAt?: Maybe<Scalars['String']['output']>;
  phase: PublishPhase;
  status: PublishJobStatus;
  updatedAt: Scalars['String']['output'];
  uuid: Scalars['ID']['output'];
  /** SemVer label, patch-bumped from the work's history unless one was given. */
  version?: Maybe<Scalars['String']['output']>;
  /** The version this attempt created. Null until the snapshot phase runs. */
  versionUuid?: Maybe<Scalars['ID']['output']>;
  /** Non-blocking findings, also recorded in the artifact manifest as the audit trail. */
  warnings: Array<ValidationFinding>;
  workUuid: Scalars['ID']['output'];
};

export type PublishJobStatus = 'FAILED' | 'QUEUED' | 'RUNNING' | 'SUCCEEDED';

export type PublishPhase =
  | 'ARTIFACT'
  | 'DONE'
  | 'FLIP'
  | 'INDEX'
  | 'MANIFEST'
  | 'SNAPSHOT'
  | 'VALIDATE';

/**
 * Whether a work can currently be published, without publishing it.
 *
 * Runs the same SQL rule set the pipeline uses, so it is a trustworthy pre-check.
 */
export type PublishReadiness = {
  __typename?: 'PublishReadiness';
  errors: Array<ValidationFinding>;
  ok: Scalars['Boolean']['output'];
  warnings: Array<ValidationFinding>;
};

/** Root Query type - extend this in other schema files */
export type Query = {
  __typename?: 'Query';
  /** Get a single bibliography entry by UUID */
  bibliographyEntry?: Maybe<BibliographyEntryItem>;
  /**
   * One thread addressed by any comment in it, with replies nested from that
   * comment down. How a client opens a branch that a shallower read truncated.
   *
   * Null for a `published` content source, and for a uuid that names no comment.
   */
  comment?: Maybe<Comment>;
  /**
   * A signed download for one archive of the published eText build. `collection` is
   * required for TEXT. Requires editor.read.
   */
  etextsSnapshot: EtextsSnapshot;
  /**
   * Resolve finding subject uuids to the passages they sit in, scoped to one work.
   * Requires editor.admin.
   */
  findingLocations: Array<FindingLocation>;
  /** Get a single glossary instance by UUID */
  glossaryInstance?: Maybe<GlossaryTermInstance>;
  /**
   * The passages that cite a glossary term, one per passage in passage order, each
   * with an excerpt around the term's first instance. Null when the read fails.
   */
  glossaryTermExcerpts?: Maybe<GlossaryExcerptsPage>;
  /**
   * The glossary-instance annotations that cite a glossary term, one per
   * instance, in passage order and then by offset. Draft content only: null for
   * a published-content request, or when the read fails.
   */
  glossaryTermInstances?: Maybe<GlossaryTermInstancesPage>;
  /**
   * Get paginated passage references for a glossary term (per-term, on-demand)
   * @deprecated Use glossaryTermExcerpts
   */
  glossaryTermPassages: GlossaryPassagesPage;
  /**
   * Check if the current user has a specific permission.
   * Returns false if not authenticated.
   */
  hasPermission: Scalars['Boolean']['output'];
  /** Health check query */
  health: HealthStatus;
  /**
   * Resolve a known entity identifier to its canonical UUID and type.
   * Identifier precedence is toh, uuid, then xmlId.
   */
  lookup?: Maybe<LookupResult>;
  /** Get the currently authenticated user (null if not authenticated) */
  me?: Maybe<CurrentUser>;
  /**
   * Fetch a single passage by UUID or XML ID.
   * At least one of uuid or legacy xmlId must be provided. Prefers uuid if both are present.
   */
  passage?: Maybe<Passage>;
  /**
   * A work's published version history and next suggested version label.
   *
   * Null means the work does not exist. A work that has never been published is not null:
   * it returns an empty `versions` list. Requires editor.admin.
   */
  publishHistory?: Maybe<PublishHistory>;
  /** A publish job by uuid, for polling progress. Requires editor.admin. */
  publishJob?: Maybe<PublishJob>;
  /**
   * Validate a work against the publish rules without publishing it, and cache the result
   * for `publishStatuses`. Requires editor.admin.
   */
  publishReadiness?: Maybe<PublishReadiness>;
  /**
   * One work's cached readiness, including its findings, without validating.
   *
   * This is what the editor's publishing view reads on open, so that looking at a tab does
   * not trigger a validation costing seconds on a large work. Null means the work has never
   * been written to; a row whose `stale` is true has a verdict that predates the latest edit
   * and must be presented as unchecked. Requires editor.admin.
   */
  publishStatus?: Maybe<WorkPublishStatus>;
  /**
   * Cached readiness for every work that has one, for the corpus diagnostics view.
   *
   * Works absent from this list have never been checked. Requires editor.admin.
   */
  publishStatuses: Array<WorkPublishStatus>;
  /**
   * Generic entity search for mention authoring. Accent- and case-insensitive.
   *
   * `work` results are always global. `workUuid` and `toh` are optional scoping
   * filters for the work-internal types (passage, folio, bibliography, glossary):
   * when provided they scope the search, when omitted those types are searched
   * globally. `types` restricts the search to specific entity kinds.
   *
   * Passages come back ranked by relevance when the search spans the corpus, and
   * in document order when it is scoped to a single work.
   *
   * Which copy is searched follows the request's `x-84000-content-source` header,
   * as every other read does: published unless the calling app declares draft.
   * Draft requires `editor.read`.
   */
  search: Array<EntitySearchResult>;
  /**
   * Every layer a bundle can hold, with its options and whether the caller may have it.
   * Requires sign-in.
   */
  snapshotLayers: SnapshotLayerCatalog;
  /**
   * How many comments carry `tag` in each work, newest activity first, across
   * the library. Reads no threads, anchors or bodies. Empty for a `published`
   * content source.
   */
  taggedCommentWorks: Array<TaggedCommentWork>;
  /**
   * Comments carrying `tag` in one work, oldest first, each placed in its
   * thread. Empty for a `published` content source. For the whole library, use
   * `taggedCommentWorks`, which counts rather than places.
   */
  taggedComments: Array<TaggedComment>;
  /** Get the current API version */
  version: Scalars['String']['output'];
  /**
   * Get a single work by UUID or Tohoku catalog number.
   * When both uuid and toh are provided, toh acts as a composite key
   * and will be used as the default for nested resolvers (like imprint).
   */
  work?: Maybe<Work>;
  /** Get paginated published translation works */
  works: WorkConnection;
};

/** Root Query type - extend this in other schema files */
export type QueryBibliographyEntryArgs = {
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryCommentArgs = {
  depth?: InputMaybe<Scalars['Int']['input']>;
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryEtextsSnapshotArgs = {
  collection?: InputMaybe<Scalars['String']['input']>;
  dataset: EtextsDataset;
};

/** Root Query type - extend this in other schema files */
export type QueryFindingLocationsArgs = {
  uuids: Array<Scalars['ID']['input']>;
  work: Scalars['String']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryGlossaryInstanceArgs = {
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryGlossaryTermExcerptsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  toh?: InputMaybe<Scalars['String']['input']>;
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryGlossaryTermInstancesArgs = {
  first?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  toh?: InputMaybe<Scalars['String']['input']>;
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryGlossaryTermPassagesArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryHasPermissionArgs = {
  permission: Permission;
};

/** Root Query type - extend this in other schema files */
export type QueryLookupArgs = {
  toh?: InputMaybe<Scalars['String']['input']>;
  type?: InputMaybe<LookupEntityType>;
  uuid?: InputMaybe<Scalars['ID']['input']>;
  xmlId?: InputMaybe<Scalars['String']['input']>;
};

/** Root Query type - extend this in other schema files */
export type QueryPassageArgs = {
  uuid?: InputMaybe<Scalars['ID']['input']>;
  xmlId?: InputMaybe<Scalars['String']['input']>;
};

/** Root Query type - extend this in other schema files */
export type QueryPublishHistoryArgs = {
  work: Scalars['String']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryPublishJobArgs = {
  uuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryPublishReadinessArgs = {
  work: Scalars['String']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryPublishStatusArgs = {
  work: Scalars['String']['input'];
};

/** Root Query type - extend this in other schema files */
export type QuerySearchArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
  query: Scalars['String']['input'];
  toh?: InputMaybe<Scalars['String']['input']>;
  types?: InputMaybe<Array<Scalars['String']['input']>>;
  workUuid?: InputMaybe<Scalars['ID']['input']>;
};

/** Root Query type - extend this in other schema files */
export type QueryTaggedCommentWorksArgs = {
  tag: Scalars['String']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryTaggedCommentsArgs = {
  tag: Scalars['String']['input'];
  workUuid: Scalars['ID']['input'];
};

/** Root Query type - extend this in other schema files */
export type QueryWorkArgs = {
  toh?: InputMaybe<Scalars['String']['input']>;
  uuid?: InputMaybe<Scalars['ID']['input']>;
};

/** Root Query type - extend this in other schema files */
export type QueryWorksArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<WorkFilter>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};

/** Result of removing glossary instances */
export type RemoveGlossaryTermInstancesResult = {
  __typename?: 'RemoveGlossaryTermInstancesResult';
  /** Set when nothing was attempted, such as without permission */
  error?: Maybe<Scalars['String']['output']>;
  /** Passages whose instances stay, with the reason */
  failed: Array<GlossaryInstanceRemovalFailure>;
  /** The passages as saved, for an open editor to take in */
  passages: Array<Passage>;
  /** Instances removed */
  removed: Array<Scalars['ID']['output']>;
};

/** A passage renumbered by the server during a save */
export type RenumberedPassage = {
  __typename?: 'RenumberedPassage';
  label: Scalars['String']['output'];
  uuid: Scalars['ID']['output'];
};

/** Result of a replace mutation */
export type ReplaceResult = {
  __typename?: 'ReplaceResult';
  /** Number of annotations deleted because the replacement removed them */
  deletedAnnotationCount: Scalars['Int']['output'];
  /** Error message if the replace failed */
  error?: Maybe<Scalars['String']['output']>;
  /** Character offset within nextPassageUuid where the next single replace should continue */
  nextOccurrenceStart?: Maybe<Scalars['Int']['output']>;
  /** Passage UUID after which the next single replace should continue */
  nextPassageUuid?: Maybe<Scalars['ID']['output']>;
  /** Updated target passages for client-side refresh */
  passages: Array<Passage>;
  /** Number of occurrences replaced */
  replacedOccurrenceCount: Scalars['Int']['output'];
  /** Whether the replace was successful */
  success: Scalars['Boolean']['output'];
  /** Number of annotations whose ranges changed */
  updatedAnnotationCount: Scalars['Int']['output'];
  /** Number of target records updated */
  updatedCount: Scalars['Int']['output'];
};

/** Supported target types for search-and-replace operations */
export type ReplaceType = 'PASSAGE';

/** Result of saving passages */
export type SavePassagesResult = {
  __typename?: 'SavePassagesResult';
  /** Number of passages deleted */
  deletedCount?: Maybe<Scalars['Int']['output']>;
  /** Error message if the save failed */
  error?: Maybe<Scalars['String']['output']>;
  /**
   * Set when the save failed but may have been applied anyway: the database's
   * answer was lost after the write was sent. The passages the client sent may
   * now be stored, with the labels the server planned for them, so resending the
   * same passages can revert those labels. Re-read the passages before saving
   * again.
   */
  outcomeUnknown?: Maybe<Scalars['Boolean']['output']>;
  /** Saved passages (after server-side normalization), used for client-side refresh. */
  passages: Array<Passage>;
  /**
   * Passages whose label the server changed while renumbering a series, excluding
   * those returned in `passages`. Mostly passages the editor never loaded — it
   * uses these to refresh the labels cached in endnote links without a reload.
   */
  renumberedPassages: Array<RenumberedPassage>;
  /** Number of passages saved */
  savedCount: Scalars['Int']['output'];
  /** Whether the save was successful */
  success: Scalars['Boolean']['output'];
  /** Problems after the content was saved. The save still succeeded. */
  warnings?: Maybe<Array<Scalars['String']['output']>>;
};

/**
 * A bundle of snapshot layers: one root directory holding a README, a manifest.json
 * and each layer's files. Prebuilt layers (a work's draft, the eText archives) are
 * signed from storage as their own parts and unpack into the same root.
 */
export type SnapshotBundle = {
  __typename?: 'SnapshotBundle';
  /**
   * The cache key: a hash of the layers, their options, their data versions and the
   * format. Null unless READY.
   */
  bundleId?: Maybe<Scalars['String']['output']>;
  /** The bundle's own archive was already stored for this key. */
  cached?: Maybe<Scalars['Boolean']['output']>;
  createdAt?: Maybe<Scalars['String']['output']>;
  error?: Maybe<Scalars['String']['output']>;
  /** Expected download size of every part, compressed. */
  estimatedBytes?: Maybe<Scalars['Float']['output']>;
  layers: Array<SnapshotBundleLayer>;
  /** The largest estimated download a bundle may have. */
  maxBytes: Scalars['Float']['output'];
  /** Download in order: the first creates the root, the rest unpack into it. */
  parts: Array<SnapshotBundlePart>;
  /** When REFUSED: the requested layers the caller lacks permission for. */
  refusedLayers: Array<Scalars['String']['output']>;
  /** When PENDING: seconds to wait before asking again. */
  retryAfterSeconds?: Maybe<Scalars['Int']['output']>;
  /** The directory every part unpacks into. */
  root?: Maybe<Scalars['String']['output']>;
  status: SnapshotBundleStatus;
};

export type SnapshotBundleInput = {
  format?: InputMaybe<SnapshotFormatInput>;
  /** Each item is { layer: "<name>", ...that layer's options }, as snapshotLayers lists. */
  layers: Array<Scalars['JSON']['input']>;
};

export type SnapshotBundleLayer = {
  __typename?: 'SnapshotBundleLayer';
  /** Identifies the data the layer read: a snapshot id, a build id, a draft timestamp. */
  dataVersion: Scalars['String']['output'];
  /** The directory under the root this layer writes. */
  dir: Scalars['String']['output'];
  estimatedBytes: Scalars['Float']['output'];
  layer: Scalars['String']['output'];
  note?: Maybe<Scalars['String']['output']>;
  /** The layer's options after validation, defaults included. */
  options: Scalars['JSON']['output'];
  prebuilt: Scalars['Boolean']['output'];
};

export type SnapshotBundlePart = {
  __typename?: 'SnapshotBundlePart';
  /** Compressed size. */
  bytes: Scalars['Float']['output'];
  expiresAt: Scalars['String']['output'];
  filename: Scalars['String']['output'];
  /**
   * Where to run `tar xzf`: "." for the bundle's own archive, which creates the root;
   * the root for a prebuilt part.
   */
  into: Scalars['String']['output'];
  /** The layers this part holds; empty for the bundle's own archive with none generated. */
  layers: Array<Scalars['String']['output']>;
  sha256?: Maybe<Scalars['String']['output']>;
  url: Scalars['String']['output'];
};

export type SnapshotBundleStatus =
  /** Storage or the database failed; worth retrying. */
  | 'ERROR'
  /** The layers or format are not valid; error says why. */
  | 'INVALID'
  | 'NOT_FOUND'
  /** A layer's data is being prepared; ask again after retryAfterSeconds. */
  | 'PENDING'
  | 'READY'
  /** The caller lacks a permission some layers require. Nothing was built. */
  | 'REFUSED'
  /** The estimated download exceeds maxBytes; request fewer or narrower layers. */
  | 'TOO_LARGE';

export type SnapshotDownload = {
  __typename?: 'SnapshotDownload';
  expiresAt: Scalars['String']['output'];
  filename: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type SnapshotFormatInput = {
  /**
   * unicode | ewts | both. A generated layer refuses a value outside its
   * tibetanFormats; prebuilt layers keep their own format.
   */
  tibetan?: InputMaybe<Scalars['String']['input']>;
};

/** A bundle-wide format option. */
export type SnapshotFormatOption = {
  __typename?: 'SnapshotFormatOption';
  default: Scalars['String']['output'];
  description: Scalars['String']['output'];
  name: Scalars['String']['output'];
  /** The values at least one layer writes; see each layer's tibetanFormats. */
  supported: Array<Scalars['String']['output']>;
  values: Array<Scalars['String']['output']>;
};

export type SnapshotLayerCatalog = {
  __typename?: 'SnapshotLayerCatalog';
  formats: Array<SnapshotFormatOption>;
  layers: Array<SnapshotLayerInfo>;
  maxBundleBytes: Scalars['Float']['output'];
  presets: Array<SnapshotPreset>;
};

/** A layer that can go in a bundle. */
export type SnapshotLayerInfo = {
  __typename?: 'SnapshotLayerInfo';
  description: Scalars['String']['output'];
  /** The caller holds that permission. */
  granted: Scalars['Boolean']['output'];
  /** Dotted: work.* layers take a work, etexts.* layers are canon-wide. */
  name: Scalars['String']['output'];
  /** JSON Schema of the layer's options. */
  options: Scalars['JSON']['output'];
  /** The editor.* permission the layer requires. */
  permission: Scalars['String']['output'];
  prebuilt: Scalars['Boolean']['output'];
  /** work or canon. */
  scope: Scalars['String']['output'];
  /** draft, published, or both; with both, `source` is an option. */
  sources: Array<Scalars['String']['output']>;
  /**
   * The format.tibetan values the layer writes. A prebuilt layer lists the one its
   * archive holds and keeps it whatever is asked.
   */
  tibetanFormats: Array<Scalars['String']['output']>;
  typicalSize: Scalars['String']['output'];
};

/** A named list of layers: the dataset forms of download-snapshot. */
export type SnapshotPreset = {
  __typename?: 'SnapshotPreset';
  description: Scalars['String']['output'];
  /** Layer requests; a "{param}" value is filled from the call's field of that name. */
  layers: Array<Scalars['JSON']['output']>;
  name: Scalars['String']['output'];
};

/** A tagged comment, placed in its work and thread. */
export type TaggedComment = {
  __typename?: 'TaggedComment';
  comment: Comment;
  /**
   * Where the thread sits: the passages anchoring it, or the passage it was
   * written on when nothing anchors it. Empty for a thread on a bibliography
   * entry, which `Work.bibliographyComments` places.
   */
  passageUuids: Array<Scalars['ID']['output']>;
  /** The root of the comment's thread. Null when its parent chain is broken. */
  threadUuid?: Maybe<Scalars['ID']['output']>;
  workUuid: Scalars['ID']['output'];
};

/** One work's comments carrying a tag. */
export type TaggedCommentWork = {
  __typename?: 'TaggedCommentWork';
  count: Scalars['Int']['output'];
  /** When the newest of them was written. */
  latestAt: Scalars['String']['output'];
  workUuid: Scalars['ID']['output'];
};

/** A range of a string, from start up to but not including end, in UTF-16 code units */
export type TextRange = {
  __typename?: 'TextRange';
  end: Scalars['Int']['output'];
  start: Scalars['Int']['output'];
};

/** A title of a work in a specific language */
export type Title = {
  __typename?: 'Title';
  /**
   * How the wording is attested ("reconstructedPhonetic" or
   * "reconstructedSemantic"). Null when the title is directly attested.
   */
  attestation?: Maybe<Scalars['String']['output']>;
  /** The title text content */
  content: Scalars['String']['output'];
  /** Language code (e.g., "en", "bo", "Sa-Ltn", "Bo-Ltn") */
  language: Scalars['String']['output'];
  /** Type of title (e.g., "mainTitle", "longTitle", "subtitle", "otherTitle", "toh", "shortcode") */
  type: Scalars['String']['output'];
  /** Unique identifier for the title */
  uuid: Scalars['ID']['output'];
};

/** Titles grouped by language */
export type TitlesByLanguage = {
  __typename?: 'TitlesByLanguage';
  /** English title */
  english?: Maybe<Scalars['String']['output']>;
  /** Sanskrit title */
  sanskrit?: Maybe<Scalars['String']['output']>;
  /** Tibetan title */
  tibetan?: Maybe<Scalars['String']['output']>;
  /** Wylie transliteration of Tibetan title */
  wylie?: Maybe<Scalars['String']['output']>;
};

/** Table of contents for a work, organized by major sections */
export type Toc = {
  __typename?: 'Toc';
  /** Back matter entries (endnotes, abbreviations) */
  backMatter: Array<TocEntry>;
  /** Body entries (homage, translation, colophon, etc.) */
  body: Array<TocEntry>;
  /** Front matter entries (acknowledgment, introduction, summary) */
  frontMatter: Array<TocEntry>;
};

/**
 * A hierarchical entry in a work's table of contents.
 *
 * This is a recursive type - each entry can contain nested children entries.
 * Due to GraphQL's explicit nesting requirement, queries must specify the
 * desired depth using fragments.
 *
 * Example query for 3 levels deep:
 *   fragment TocFields on TocEntry {
 *     uuid
 *     content
 *     label
 *     level
 *   }
 *
 *   query {
 *     work(uuid: "...") {
 *       toc {
 *         frontMatter {
 *           ...TocFields
 *           children {
 *             ...TocFields
 *             children {
 *               ...TocFields
 *             }
 *           }
 *         }
 *       }
 *     }
 *   }
 *
 * Maximum query depth is limited to 12 levels.
 */
export type TocEntry = {
  __typename?: 'TocEntry';
  /**
   * Child entries nested under this entry.
   * Must be explicitly queried to desired depth using fragments.
   */
  children: Array<TocEntry>;
  /** Content of the TOC entry (title/heading) */
  content: Scalars['String']['output'];
  /** Optional label for the entry */
  label?: Maybe<Scalars['String']['output']>;
  /** Nesting level (1 for top level, 2+ for nested) */
  level: Scalars['Int']['output'];
  /** Section type (e.g., "introduction", "translation", "colophon") */
  section: Scalars['String']['output'];
  /** Sort order within the section */
  sort: Scalars['Int']['output'];
  /** Unique identifier for the passage */
  uuid: Scalars['ID']['output'];
};

/**
 * Enough of a user to name them on screen — a comment's author, a mention's
 * target. Identity only: never an email address, and never unrelated profile
 * data. Distinct from `CurrentUser`, which is the session rather than an
 * arbitrary person.
 */
export type UserInfo = {
  __typename?: 'UserInfo';
  /** URL of their avatar image, if their profile has one */
  avatarUrl?: Maybe<Scalars['String']['output']>;
  /**
   * Their full name, falling back to their username and then to a generic label.
   * Never empty: a blank where a person should be reads as a rendering bug.
   */
  displayName: Scalars['String']['output'];
  /** The user's auth id */
  id: Scalars['ID']['output'];
};

/** User role levels */
export type UserRole = 'ADMIN' | 'EDITOR' | 'READER' | 'SCHOLAR' | 'TRANSLATOR';

/** One validation finding. Rules live in SQL so this and the publish gate cannot disagree. */
export type ValidationFinding = {
  __typename?: 'ValidationFinding';
  count: Scalars['Int']['output'];
  message: Scalars['String']['output'];
  /** Stable machine-readable rule id, e.g. `glossary-instance-unresolved`. */
  rule: Scalars['String']['output'];
  severity: Scalars['String']['output'];
  /** Offending entity uuids, capped at 20. Use `count` for the true total. */
  subjects: Array<Scalars['ID']['output']>;
};

/** A published translation work from the 84000 canon */
export type Work = {
  __typename?: 'Work';
  /** Bibliography entries for this work, grouped by section */
  bibliography: Array<BibliographyEntry>;
  /**
   * The bibliography entries that carry comment threads, in bibliography order.
   * Empty for a `published` content source.
   */
  bibliographyComments: Array<BibliographyEntryComments>;
  /** Folios for this work, filtered by toh and paginated */
  folios: Array<Folio>;
  /** A window of folios centered on a target folio, for deep-linking */
  foliosAround?: Maybe<FoliosAround>;
  /**
   * Glossary term instances for this work
   * @deprecated Use glossaryTerms for paginated access
   */
  glossary: Array<GlossaryTermInstance>;
  /**
   * The glossary entries that carry comment threads. Empty for a `published`
   * content source.
   */
  glossaryComments: Array<GlossaryEntryComments>;
  /** Paginated glossary term instances for this work */
  glossaryTerms: GlossaryTermConnection;
  /**
   * Publication imprint information.
   * If the work query specified a toh argument, that value will be used.
   * Otherwise, imprint for the first toh in the work is returned.
   */
  imprint?: Maybe<Imprint>;
  /** Number of source pages */
  pages: Scalars['Int']['output'];
  /** Paginated passages from this work */
  passages: PassageConnection;
  /** Date the work was published */
  publicationDate?: Maybe<Scalars['String']['output']>;
  /**
   * Editorial publication status code, e.g. "1", "1.a", "2.h", "3".
   *
   * A major segment of "1" means published. This is the authority on publication status —
   * not the version number, and not the presence of a published snapshot, which a public
   * work can lack if it has never been through the versioning pipeline.
   */
  publicationStatus?: Maybe<Scalars['String']['output']>;
  /**
   * Semantic version of the publication (e.g., "1.0.0")
   * @deprecated Reads works.publicationVersion, which the publish pipeline never writes, so it does not identify the version being served. Use publishedVersion.
   */
  publicationVersion: Scalars['String']['output'];
  /**
   * The version currently published, from work_versions via works.published_version_uuid.
   *
   * Null for a work that has never been published — which is the difference from
   * publicationVersion, a text column that carries a value regardless.
   */
  publishedVersion?: Maybe<Scalars['String']['output']>;
  /** Whether access to this work is restricted */
  restriction: Scalars['Boolean']['output'];
  /** Search glossary term instances for this work by English term. Results are ordered by term_number. */
  searchGlossaryTerms: Array<GlossaryTermInstance>;
  /** Section of the canon this work belongs to */
  section: Scalars['String']['output'];
  /** Title of the work */
  title: Scalars['String']['output'];
  /** All titles associated with this work, in various languages and types */
  titles: Array<Title>;
  /**
   * Table of contents for the work, organized by major sections.
   * Returns a recursive tree structure up to 12 levels deep.
   * See the TocEntry type documentation for query examples.
   */
  toc?: Maybe<Toc>;
  /** Tohoku catalog entry numbers (e.g., ["toh1", "toh2"]) */
  toh: Array<Scalars['String']['output']>;
  /** Unique identifier for the work */
  uuid: Scalars['ID']['output'];
};

/** A published translation work from the 84000 canon */
export type WorkFoliosArgs = {
  offset?: InputMaybe<Scalars['Int']['input']>;
  page?: InputMaybe<Scalars['Int']['input']>;
  size?: InputMaybe<Scalars['Int']['input']>;
  toh: Scalars['String']['input'];
};

/** A published translation work from the 84000 canon */
export type WorkFoliosAroundArgs = {
  after?: InputMaybe<Scalars['Int']['input']>;
  before?: InputMaybe<Scalars['Int']['input']>;
  folioUuid: Scalars['ID']['input'];
  toh: Scalars['String']['input'];
};

/** A published translation work from the 84000 canon */
export type WorkGlossaryArgs = {
  withAttestations?: InputMaybe<Scalars['Boolean']['input']>;
};

/** A published translation work from the 84000 canon */
export type WorkGlossaryTermsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  direction?: InputMaybe<PaginationDirection>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  withAttestations?: InputMaybe<Scalars['Boolean']['input']>;
};

/** A published translation work from the 84000 canon */
export type WorkPassagesArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  direction?: InputMaybe<PaginationDirection>;
  filter?: InputMaybe<PassageFilter>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};

/** A published translation work from the 84000 canon */
export type WorkSearchGlossaryTermsArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
  query: Scalars['String']['input'];
  withAttestations?: InputMaybe<Scalars['Boolean']['input']>;
};

/** Connection type for paginated works */
export type WorkConnection = {
  __typename?: 'WorkConnection';
  /** List of works in this page */
  items: Array<Work>;
  /** Pagination information */
  pageInfo: PageInfo;
  /** Total count of works matching the query */
  totalCount: Scalars['Int']['output'];
};

/** Filter criteria for works query */
export type WorkFilter = {
  /** Maximum number of source pages (exclusive). Only return works with fewer pages than this value. */
  maxPages?: InputMaybe<Scalars['Int']['input']>;
};

/**
 * A work's cached publish readiness.
 *
 * Exists because validating is not free — roughly 0.8 ms per passage, so checking the whole
 * corpus on demand is minutes of database time. Reading cached verdicts makes a corpus-wide
 * view possible; it does not make them authoritative. The publish pipeline revalidates.
 */
export type WorkPublishStatus = {
  __typename?: 'WorkPublishStatus';
  /** When the validation behind this verdict started. Null when never checked. */
  checkedAt?: Maybe<Scalars['String']['output']>;
  /** Last write to any draft table this work's snapshot draws from. */
  draftTouchedAt: Scalars['String']['output'];
  /** Number of error findings, i.e. distinct rules that fired. */
  errorCount: Scalars['Int']['output'];
  /**
   * Total error occurrences. Exceeds the summed length of `subjects`, which is capped at 20
   * per finding.
   */
  errorOccurrences: Scalars['Int']['output'];
  errors: Array<ValidationFinding>;
  /**
   * Whether the work passed when last checked. Null means never checked, which is NOT the
   * same as publishable and must not be rendered as such.
   */
  ok?: Maybe<Scalars['Boolean']['output']>;
  /**
   * The draft changed after the verdict was recorded, so it describes a state of the work
   * that no longer exists. Present it as unchecked, not as the old answer.
   */
  stale: Scalars['Boolean']['output'];
  warningCount: Scalars['Int']['output'];
  warningOccurrences: Scalars['Int']['output'];
  warnings: Array<ValidationFinding>;
  workUuid: Scalars['ID']['output'];
};

/** A work's draft as a file tree, packed as a tar.gz, cached until the draft changes. */
export type WorkSnapshot = {
  __typename?: 'WorkSnapshot';
  ageMinutes?: Maybe<Scalars['Int']['output']>;
  /** Compressed size in bytes. */
  archiveBytes?: Maybe<Scalars['Float']['output']>;
  /** Built from the current draft (as tracked) and not older than a day. */
  current?: Maybe<Scalars['Boolean']['output']>;
  /** A short-lived download URL for this exact archive. Signed only when selected. */
  download?: Maybe<SnapshotDownload>;
  /** The draft has been edited since this snapshot was built. */
  draftChangedSince?: Maybe<Scalars['Boolean']['output']>;
  error?: Maybe<Scalars['String']['output']>;
  generatedAt?: Maybe<Scalars['String']['output']>;
  /** Per-file bytes, lines and sha256, and row counts. */
  manifest?: Maybe<Scalars['JSON']['output']>;
  /** A newer snapshot is being built. */
  refreshing?: Maybe<Scalars['Boolean']['output']>;
  /** When GENERATING or FAILED: seconds to wait before asking again. */
  retryAfterSeconds?: Maybe<Scalars['Int']['output']>;
  /** The archive's top-level directory: the work's first Toh, else its uuid. */
  root?: Maybe<Scalars['String']['output']>;
  /** Identifies one stored archive; it never changes content. Null unless READY. */
  snapshotId?: Maybe<Scalars['String']['output']>;
  status: WorkSnapshotStatus;
  workUuid?: Maybe<Scalars['ID']['output']>;
};

export type WorkSnapshotStatus =
  | 'FAILED'
  | 'GENERATING'
  | 'NOT_FOUND'
  | 'READY';

/**
 * One published version of a work.
 *
 * Sourced from `work_versions`, which holds one row per publish event and is only ever
 * appended to — a failed publish removes its own row, so every version listed here was
 * actually served.
 */
export type WorkVersion = {
  __typename?: 'WorkVersion';
  /**
   * Whether this is the version `works.published_version_uuid` points at — the one the
   * published_* snapshot tables hold.
   *
   * Not yet the same as "what readers see": the public reader still serves draft content until
   * DEV-558 switches it to the snapshot tables.
   */
  isLive: Scalars['Boolean']['output'];
  notes?: Maybe<Scalars['String']['output']>;
  publishedAt: Scalars['String']['output'];
  /** Auth user id of the publisher. Null for a service-account or pipeline publish. */
  publishedBy?: Maybe<Scalars['ID']['output']>;
  /**
   * The publisher's display name. Null when there is no name to show — a service-account
   * publish, a publisher with no profile, or an account since deleted. Render an
   * unattributed publish rather than falling back to the uuid.
   */
  publisher?: Maybe<Scalars['String']['output']>;
  uuid: Scalars['ID']['output'];
  /** Version label, SemVer by convention and unique per work. */
  version: Scalars['String']['output'];
  /**
   * Non-blocking findings recorded when this version was published.
   *
   * Null and `[]` are different: `[]` is a publish that recorded no warnings, null is no
   * surviving job row to read. Do not present null as a clean publish.
   */
  warnings?: Maybe<Array<ValidationFinding>>;
};

export type AlignmentFieldsFragment = {
  __typename?: 'Alignment';
  folioUuid: string;
  toh: string;
  tibetan: string;
  folioNumber: number;
  volumeNumber: number;
};

export type AnnotationFieldsFragment = {
  __typename?: 'Annotation';
  uuid: string;
  type: string;
  start: number;
  end: number;
  metadata?: any | null;
};

export type CommentFieldsFragment = {
  __typename?: 'Comment';
  uuid: string;
  content: string;
  createdAt: string;
  updatedAt?: string | null;
  resolvedAt?: string | null;
  tags: Array<string>;
  replyCount: number;
  author: { __typename?: 'UserInfo' } & UserInfoFieldsFragment;
  resolvedBy?: ({ __typename?: 'UserInfo' } & UserInfoFieldsFragment) | null;
};

export type CommentThreadFieldsFragment = {
  __typename?: 'Comment';
  replies: Array<
    {
      __typename?: 'Comment';
      replies: Array<{ __typename?: 'Comment' } & CommentFieldsFragment>;
    } & CommentFieldsFragment
  >;
} & CommentFieldsFragment;

export type LicenseFieldsFragment = {
  __typename?: 'License';
  name?: string | null;
  link?: string | null;
  description?: string | null;
};

export type TitlesByLanguageFieldsFragment = {
  __typename?: 'TitlesByLanguage';
  tibetan?: string | null;
  english?: string | null;
  wylie?: string | null;
  sanskrit?: string | null;
};

export type ImprintFieldsFragment = {
  __typename?: 'Imprint';
  toh: string;
  section?: string | null;
  version?: string | null;
  restriction?: boolean | null;
  publishYear?: string | null;
  tibetanAuthors?: Array<string> | null;
  isAuthorContested: boolean;
  sourceDescription?: string | null;
  publisherStatement?: string | null;
  tibetanTranslators?: string | null;
  license: { __typename?: 'License' } & LicenseFieldsFragment;
  mainTitles?:
    | ({ __typename?: 'TitlesByLanguage' } & TitlesByLanguageFieldsFragment)
    | null;
  longTitles?:
    | ({ __typename?: 'TitlesByLanguage' } & TitlesByLanguageFieldsFragment)
    | null;
  subtitles?:
    | ({ __typename?: 'TitlesByLanguage' } & TitlesByLanguageFieldsFragment)
    | null;
};

export type PassageFieldsFragment = {
  __typename?: 'Passage';
  uuid: string;
  workUuid: string;
  content: string;
  label?: string | null;
  sort: number;
  type: string;
  xmlId?: string | null;
};

export type PassageWithAnnotationsFragment = {
  __typename?: 'Passage';
  annotations: Array<{ __typename?: 'Annotation' } & AnnotationFieldsFragment>;
  alignments: Array<{ __typename?: 'Alignment' } & AlignmentFieldsFragment>;
} & PassageFieldsFragment;

export type PassageWithJsonFragment = {
  __typename?: 'Passage';
  uuid: string;
  workUuid: string;
  label?: string | null;
  sort: number;
  type: string;
  xmlId?: string | null;
  json?: any | null;
};

export type PassageWithCommentsFragment = {
  __typename?: 'Passage';
  comments: Array<{ __typename?: 'Comment' } & CommentThreadFieldsFragment>;
} & PassageWithAnnotationsFragment;

export type TitleFieldsFragment = {
  __typename?: 'Title';
  uuid: string;
  content: string;
  language: string;
  type: string;
  attestation?: string | null;
};

export type TocEntryFieldsFragment = {
  __typename?: 'TocEntry';
  uuid: string;
  content: string;
  label?: string | null;
  sort: number;
  level: number;
  section: string;
};

export type TocEntryNestedFragment = {
  __typename?: 'TocEntry';
  children: Array<
    {
      __typename?: 'TocEntry';
      children: Array<
        {
          __typename?: 'TocEntry';
          children: Array<
            {
              __typename?: 'TocEntry';
              children: Array<
                {
                  __typename?: 'TocEntry';
                  children: Array<
                    { __typename?: 'TocEntry' } & TocEntryFieldsFragment
                  >;
                } & TocEntryFieldsFragment
              >;
            } & TocEntryFieldsFragment
          >;
        } & TocEntryFieldsFragment
      >;
    } & TocEntryFieldsFragment
  >;
} & TocEntryFieldsFragment;

export type TocFieldsFragment = {
  __typename?: 'Toc';
  frontMatter: Array<{ __typename?: 'TocEntry' } & TocEntryNestedFragment>;
  body: Array<{ __typename?: 'TocEntry' } & TocEntryNestedFragment>;
  backMatter: Array<{ __typename?: 'TocEntry' } & TocEntryNestedFragment>;
};

export type UserInfoFieldsFragment = {
  __typename?: 'UserInfo';
  id: string;
  displayName: string;
  avatarUrl?: string | null;
};

export type WorkFieldsFragment = {
  __typename?: 'Work';
  uuid: string;
  title: string;
  toh: Array<string>;
  publicationDate?: string | null;
  publicationVersion: string;
  publishedVersion?: string | null;
  publicationStatus?: string | null;
  pages: number;
  restriction: boolean;
  section: string;
  imprint?: {
    __typename?: 'Imprint';
    mainTitles?: {
      __typename?: 'TitlesByLanguage';
      tibetan?: string | null;
      wylie?: string | null;
      sanskrit?: string | null;
    } | null;
  } | null;
};

export type LookupQueryVariables = Exact<{
  toh?: InputMaybe<Scalars['String']['input']>;
  uuid?: InputMaybe<Scalars['ID']['input']>;
  xmlId?: InputMaybe<Scalars['String']['input']>;
  type?: InputMaybe<LookupEntityType>;
}>;

export type LookupQuery = {
  __typename?: 'Query';
  lookup?: {
    __typename?: 'LookupResult';
    uuid: string;
    type: LookupEntityType;
  } | null;
};

export type GetPassagesQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  direction?: InputMaybe<PaginationDirection>;
  filter?: InputMaybe<PassageFilter>;
}>;

export type GetPassagesQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    passages: {
      __typename?: 'PassageConnection';
      nodes: Array<{ __typename?: 'Passage' } & PassageWithAnnotationsFragment>;
      pageInfo: {
        __typename?: 'PageInfo';
        nextCursor?: string | null;
        prevCursor?: string | null;
        hasMoreAfter: boolean;
        hasMoreBefore: boolean;
      };
    };
  } | null;
};

export type GetPassagesBasicQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  direction?: InputMaybe<PaginationDirection>;
  filter?: InputMaybe<PassageFilter>;
}>;

export type GetPassagesBasicQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    passages: {
      __typename?: 'PassageConnection';
      nodes: Array<{ __typename?: 'Passage' } & PassageFieldsFragment>;
      pageInfo: {
        __typename?: 'PageInfo';
        nextCursor?: string | null;
        prevCursor?: string | null;
        hasMoreAfter: boolean;
        hasMoreBefore: boolean;
      };
    };
  } | null;
};

export type GetPassagesWithJsonQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  direction?: InputMaybe<PaginationDirection>;
  filter?: InputMaybe<PassageFilter>;
}>;

export type GetPassagesWithJsonQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    passages: {
      __typename?: 'PassageConnection';
      nodes: Array<{ __typename?: 'Passage' } & PassageWithJsonFragment>;
      pageInfo: {
        __typename?: 'PageInfo';
        nextCursor?: string | null;
        prevCursor?: string | null;
        hasMoreAfter: boolean;
        hasMoreBefore: boolean;
      };
    };
  } | null;
};

export type GetPassagesAroundWithJsonQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  cursor: Scalars['String']['input'];
  limit?: InputMaybe<Scalars['Int']['input']>;
  filter?: InputMaybe<PassageFilter>;
}>;

export type GetPassagesAroundWithJsonQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    passages: {
      __typename?: 'PassageConnection';
      nodes: Array<{ __typename?: 'Passage' } & PassageWithJsonFragment>;
      pageInfo: {
        __typename?: 'PageInfo';
        nextCursor?: string | null;
        prevCursor?: string | null;
        hasMoreAfter: boolean;
        hasMoreBefore: boolean;
      };
    };
  } | null;
};

export type GetPassageQueryVariables = Exact<{
  uuid?: InputMaybe<Scalars['ID']['input']>;
  xmlId?: InputMaybe<Scalars['String']['input']>;
}>;

export type GetPassageQuery = {
  __typename?: 'Query';
  passage?:
    | ({ __typename?: 'Passage' } & PassageWithAnnotationsFragment)
    | null;
};

export type GetPassagesWithCommentsQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  direction?: InputMaybe<PaginationDirection>;
  filter?: InputMaybe<PassageFilter>;
}>;

export type GetPassagesWithCommentsQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    passages: {
      __typename?: 'PassageConnection';
      nodes: Array<{ __typename?: 'Passage' } & PassageWithCommentsFragment>;
      pageInfo: {
        __typename?: 'PageInfo';
        nextCursor?: string | null;
        prevCursor?: string | null;
        hasMoreAfter: boolean;
        hasMoreBefore: boolean;
      };
    };
  } | null;
};

export type GetCommentThreadQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  depth?: InputMaybe<Scalars['Int']['input']>;
}>;

export type GetCommentThreadQuery = {
  __typename?: 'Query';
  comment?: ({ __typename?: 'Comment' } & CommentThreadFieldsFragment) | null;
};

export type GetPassageCommentsQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  uuids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;

export type GetPassageCommentsQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    passages: {
      __typename?: 'PassageConnection';
      nodes: Array<{
        __typename?: 'Passage';
        uuid: string;
        label?: string | null;
        sort: number;
        type: string;
        annotations: Array<
          { __typename?: 'Annotation' } & AnnotationFieldsFragment
        >;
        comments: Array<
          { __typename?: 'Comment' } & CommentThreadFieldsFragment
        >;
        unanchoredComments: Array<
          { __typename?: 'Comment' } & CommentThreadFieldsFragment
        >;
      }>;
    };
  } | null;
};

export type GetBibliographyCommentsQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
}>;

export type GetBibliographyCommentsQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    bibliographyComments: Array<{
      __typename?: 'BibliographyEntryComments';
      uuid: string;
      label?: string | null;
      anchors: Array<{
        __typename?: 'BibliographyCommentAnchor';
        uuid: string;
        comment: string;
        start: number;
        end: number;
      }>;
      comments: Array<{ __typename?: 'Comment' } & CommentThreadFieldsFragment>;
      unanchoredComments: Array<
        { __typename?: 'Comment' } & CommentThreadFieldsFragment
      >;
    }>;
  } | null;
};

export type GetGlossaryCommentsQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
}>;

export type GetGlossaryCommentsQuery = {
  __typename?: 'Query';
  work?: {
    __typename?: 'Work';
    uuid: string;
    glossaryComments: Array<{
      __typename?: 'GlossaryEntryComments';
      uuid: string;
      label?: string | null;
      comments: Array<{ __typename?: 'Comment' } & CommentThreadFieldsFragment>;
    }>;
  } | null;
};

export type GetWorkByUuidQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
}>;

export type GetWorkByUuidQuery = {
  __typename?: 'Query';
  work?: ({ __typename?: 'Work' } & WorkFieldsFragment) | null;
};

export type GetWorkByTohQueryVariables = Exact<{
  toh: Scalars['String']['input'];
}>;

export type GetWorkByTohQuery = {
  __typename?: 'Query';
  work?: ({ __typename?: 'Work' } & WorkFieldsFragment) | null;
};

export type GetWorkWithTitlesQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
}>;

export type GetWorkWithTitlesQuery = {
  __typename?: 'Query';
  work?:
    | ({
        __typename?: 'Work';
        titles: Array<{ __typename?: 'Title' } & TitleFieldsFragment>;
      } & WorkFieldsFragment)
    | null;
};

export type GetWorkWithImprintQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
  toh?: InputMaybe<Scalars['String']['input']>;
}>;

export type GetWorkWithImprintQuery = {
  __typename?: 'Query';
  work?:
    | ({
        __typename?: 'Work';
        imprint?: ({ __typename?: 'Imprint' } & ImprintFieldsFragment) | null;
      } & WorkFieldsFragment)
    | null;
};

export type GetWorkWithTocQueryVariables = Exact<{
  uuid: Scalars['ID']['input'];
}>;

export type GetWorkWithTocQuery = {
  __typename?: 'Query';
  work?:
    | ({
        __typename?: 'Work';
        toc?: ({ __typename?: 'Toc' } & TocFieldsFragment) | null;
      } & WorkFieldsFragment)
    | null;
};

export type GetAllWorksQueryVariables = Exact<{
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;

export type GetAllWorksQuery = {
  __typename?: 'Query';
  works: {
    __typename?: 'WorkConnection';
    items: Array<{ __typename?: 'Work' } & WorkFieldsFragment>;
    pageInfo: {
      __typename?: 'PageInfo';
      nextCursor?: string | null;
      hasMoreAfter: boolean;
    };
  };
};

export type GetWorkUuidsQueryVariables = Exact<{
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;

export type GetWorkUuidsQuery = {
  __typename?: 'Query';
  works: {
    __typename?: 'WorkConnection';
    items: Array<{ __typename?: 'Work'; uuid: string }>;
    pageInfo: {
      __typename?: 'PageInfo';
      nextCursor?: string | null;
      hasMoreAfter: boolean;
    };
  };
};

export const LicenseFieldsFragmentDoc = gql`
  fragment LicenseFields on License {
    name
    link
    description
  }
`;
export const TitlesByLanguageFieldsFragmentDoc = gql`
  fragment TitlesByLanguageFields on TitlesByLanguage {
    tibetan
    english
    wylie
    sanskrit
  }
`;
export const ImprintFieldsFragmentDoc = gql`
  fragment ImprintFields on Imprint {
    toh
    section
    version
    restriction
    publishYear
    tibetanAuthors
    isAuthorContested
    sourceDescription
    publisherStatement
    tibetanTranslators
    license {
      ...LicenseFields
    }
    mainTitles {
      ...TitlesByLanguageFields
    }
    longTitles {
      ...TitlesByLanguageFields
    }
    subtitles {
      ...TitlesByLanguageFields
    }
  }
`;
export const PassageWithJsonFragmentDoc = gql`
  fragment PassageWithJson on Passage {
    uuid
    workUuid
    label
    sort
    type
    xmlId
    json
  }
`;
export const PassageFieldsFragmentDoc = gql`
  fragment PassageFields on Passage {
    uuid
    workUuid
    content
    label
    sort
    type
    xmlId
  }
`;
export const AnnotationFieldsFragmentDoc = gql`
  fragment AnnotationFields on Annotation {
    uuid
    type
    start
    end
    metadata
  }
`;
export const AlignmentFieldsFragmentDoc = gql`
  fragment AlignmentFields on Alignment {
    folioUuid
    toh
    tibetan
    folioNumber
    volumeNumber
  }
`;
export const PassageWithAnnotationsFragmentDoc = gql`
  fragment PassageWithAnnotations on Passage {
    ...PassageFields
    annotations {
      ...AnnotationFields
    }
    alignments {
      ...AlignmentFields
    }
  }
`;
export const UserInfoFieldsFragmentDoc = gql`
  fragment UserInfoFields on UserInfo {
    id
    displayName
    avatarUrl
  }
`;
export const CommentFieldsFragmentDoc = gql`
  fragment CommentFields on Comment {
    uuid
    content
    createdAt
    updatedAt
    resolvedAt
    tags
    replyCount
    author {
      ...UserInfoFields
    }
    resolvedBy {
      ...UserInfoFields
    }
  }
`;
export const CommentThreadFieldsFragmentDoc = gql`
  fragment CommentThreadFields on Comment {
    ...CommentFields
    replies {
      ...CommentFields
      replies {
        ...CommentFields
      }
    }
  }
`;
export const PassageWithCommentsFragmentDoc = gql`
  fragment PassageWithComments on Passage {
    ...PassageWithAnnotations
    comments {
      ...CommentThreadFields
    }
  }
`;
export const TitleFieldsFragmentDoc = gql`
  fragment TitleFields on Title {
    uuid
    content
    language
    type
    attestation
  }
`;
export const TocEntryFieldsFragmentDoc = gql`
  fragment TocEntryFields on TocEntry {
    uuid
    content
    label
    sort
    level
    section
  }
`;
export const TocEntryNestedFragmentDoc = gql`
  fragment TocEntryNested on TocEntry {
    ...TocEntryFields
    children {
      ...TocEntryFields
      children {
        ...TocEntryFields
        children {
          ...TocEntryFields
          children {
            ...TocEntryFields
            children {
              ...TocEntryFields
            }
          }
        }
      }
    }
  }
`;
export const TocFieldsFragmentDoc = gql`
  fragment TocFields on Toc {
    frontMatter {
      ...TocEntryNested
    }
    body {
      ...TocEntryNested
    }
    backMatter {
      ...TocEntryNested
    }
  }
`;
export const WorkFieldsFragmentDoc = gql`
  fragment WorkFields on Work {
    uuid
    title
    toh
    publicationDate
    publicationVersion
    publishedVersion
    publicationStatus
    pages
    restriction
    section
    imprint {
      mainTitles {
        tibetan
        wylie
        sanskrit
      }
    }
  }
`;
export const LookupDocument = gql`
  query Lookup(
    $toh: String
    $uuid: ID
    $xmlId: String
    $type: LookupEntityType
  ) {
    lookup(toh: $toh, uuid: $uuid, xmlId: $xmlId, type: $type) {
      uuid
      type
    }
  }
`;
export const GetPassagesDocument = gql`
  query GetPassages(
    $uuid: ID!
    $cursor: String
    $limit: Int
    $direction: PaginationDirection
    $filter: PassageFilter
  ) {
    work(uuid: $uuid) {
      uuid
      passages(
        cursor: $cursor
        limit: $limit
        direction: $direction
        filter: $filter
      ) {
        nodes {
          ...PassageWithAnnotations
        }
        pageInfo {
          nextCursor
          prevCursor
          hasMoreAfter
          hasMoreBefore
        }
      }
    }
  }
  ${PassageWithAnnotationsFragmentDoc}
  ${PassageFieldsFragmentDoc}
  ${AnnotationFieldsFragmentDoc}
  ${AlignmentFieldsFragmentDoc}
`;
export const GetPassagesBasicDocument = gql`
  query GetPassagesBasic(
    $uuid: ID!
    $cursor: String
    $limit: Int
    $direction: PaginationDirection
    $filter: PassageFilter
  ) {
    work(uuid: $uuid) {
      uuid
      passages(
        cursor: $cursor
        limit: $limit
        direction: $direction
        filter: $filter
      ) {
        nodes {
          ...PassageFields
        }
        pageInfo {
          nextCursor
          prevCursor
          hasMoreAfter
          hasMoreBefore
        }
      }
    }
  }
  ${PassageFieldsFragmentDoc}
`;
export const GetPassagesWithJsonDocument = gql`
  query GetPassagesWithJson(
    $uuid: ID!
    $cursor: String
    $limit: Int
    $direction: PaginationDirection
    $filter: PassageFilter
  ) {
    work(uuid: $uuid) {
      uuid
      passages(
        cursor: $cursor
        limit: $limit
        direction: $direction
        filter: $filter
      ) {
        nodes {
          ...PassageWithJson
        }
        pageInfo {
          nextCursor
          prevCursor
          hasMoreAfter
          hasMoreBefore
        }
      }
    }
  }
  ${PassageWithJsonFragmentDoc}
`;
export const GetPassagesAroundWithJsonDocument = gql`
  query GetPassagesAroundWithJson(
    $uuid: ID!
    $cursor: String!
    $limit: Int
    $filter: PassageFilter
  ) {
    work(uuid: $uuid) {
      uuid
      passages(
        cursor: $cursor
        limit: $limit
        direction: AROUND
        filter: $filter
      ) {
        nodes {
          ...PassageWithJson
        }
        pageInfo {
          nextCursor
          prevCursor
          hasMoreAfter
          hasMoreBefore
        }
      }
    }
  }
  ${PassageWithJsonFragmentDoc}
`;
export const GetPassageDocument = gql`
  query GetPassage($uuid: ID, $xmlId: String) {
    passage(uuid: $uuid, xmlId: $xmlId) {
      ...PassageWithAnnotations
    }
  }
  ${PassageWithAnnotationsFragmentDoc}
  ${PassageFieldsFragmentDoc}
  ${AnnotationFieldsFragmentDoc}
  ${AlignmentFieldsFragmentDoc}
`;
export const GetPassagesWithCommentsDocument = gql`
  query GetPassagesWithComments(
    $uuid: ID!
    $cursor: String
    $limit: Int
    $direction: PaginationDirection
    $filter: PassageFilter
  ) {
    work(uuid: $uuid) {
      uuid
      passages(
        cursor: $cursor
        limit: $limit
        direction: $direction
        filter: $filter
      ) {
        nodes {
          ...PassageWithComments
        }
        pageInfo {
          nextCursor
          prevCursor
          hasMoreAfter
          hasMoreBefore
        }
      }
    }
  }
  ${PassageWithCommentsFragmentDoc}
  ${PassageWithAnnotationsFragmentDoc}
  ${PassageFieldsFragmentDoc}
  ${AnnotationFieldsFragmentDoc}
  ${AlignmentFieldsFragmentDoc}
  ${CommentThreadFieldsFragmentDoc}
  ${CommentFieldsFragmentDoc}
  ${UserInfoFieldsFragmentDoc}
`;
export const GetCommentThreadDocument = gql`
  query GetCommentThread($uuid: ID!, $depth: Int) {
    comment(uuid: $uuid, depth: $depth) {
      ...CommentThreadFields
    }
  }
  ${CommentThreadFieldsFragmentDoc}
  ${CommentFieldsFragmentDoc}
  ${UserInfoFieldsFragmentDoc}
`;
export const GetPassageCommentsDocument = gql`
  query GetPassageComments($uuid: ID!, $uuids: [ID!]!, $limit: Int) {
    work(uuid: $uuid) {
      uuid
      passages(filter: { uuids: $uuids }, limit: $limit) {
        nodes {
          uuid
          label
          sort
          type
          annotations {
            ...AnnotationFields
          }
          comments {
            ...CommentThreadFields
          }
          unanchoredComments {
            ...CommentThreadFields
          }
        }
      }
    }
  }
  ${AnnotationFieldsFragmentDoc}
  ${CommentThreadFieldsFragmentDoc}
  ${CommentFieldsFragmentDoc}
  ${UserInfoFieldsFragmentDoc}
`;
export const GetBibliographyCommentsDocument = gql`
  query GetBibliographyComments($uuid: ID!) {
    work(uuid: $uuid) {
      uuid
      bibliographyComments {
        uuid
        label
        anchors {
          uuid
          comment
          start
          end
        }
        comments {
          ...CommentThreadFields
        }
        unanchoredComments {
          ...CommentThreadFields
        }
      }
    }
  }
  ${CommentThreadFieldsFragmentDoc}
  ${CommentFieldsFragmentDoc}
  ${UserInfoFieldsFragmentDoc}
`;
export const GetGlossaryCommentsDocument = gql`
  query GetGlossaryComments($uuid: ID!) {
    work(uuid: $uuid) {
      uuid
      glossaryComments {
        uuid
        label
        comments {
          ...CommentThreadFields
        }
      }
    }
  }
  ${CommentThreadFieldsFragmentDoc}
  ${CommentFieldsFragmentDoc}
  ${UserInfoFieldsFragmentDoc}
`;
export const GetWorkByUuidDocument = gql`
  query GetWorkByUuid($uuid: ID!) {
    work(uuid: $uuid) {
      ...WorkFields
    }
  }
  ${WorkFieldsFragmentDoc}
`;
export const GetWorkByTohDocument = gql`
  query GetWorkByToh($toh: String!) {
    work(toh: $toh) {
      ...WorkFields
    }
  }
  ${WorkFieldsFragmentDoc}
`;
export const GetWorkWithTitlesDocument = gql`
  query GetWorkWithTitles($uuid: ID!) {
    work(uuid: $uuid) {
      ...WorkFields
      titles {
        ...TitleFields
      }
    }
  }
  ${WorkFieldsFragmentDoc}
  ${TitleFieldsFragmentDoc}
`;
export const GetWorkWithImprintDocument = gql`
  query GetWorkWithImprint($uuid: ID!, $toh: String) {
    work(uuid: $uuid, toh: $toh) {
      ...WorkFields
      imprint {
        ...ImprintFields
      }
    }
  }
  ${WorkFieldsFragmentDoc}
  ${ImprintFieldsFragmentDoc}
  ${LicenseFieldsFragmentDoc}
  ${TitlesByLanguageFieldsFragmentDoc}
`;
export const GetWorkWithTocDocument = gql`
  query GetWorkWithToc($uuid: ID!) {
    work(uuid: $uuid) {
      ...WorkFields
      toc {
        ...TocFields
      }
    }
  }
  ${WorkFieldsFragmentDoc}
  ${TocFieldsFragmentDoc}
  ${TocEntryNestedFragmentDoc}
  ${TocEntryFieldsFragmentDoc}
`;
export const GetAllWorksDocument = gql`
  query GetAllWorks($cursor: String, $limit: Int) {
    works(cursor: $cursor, limit: $limit) {
      items {
        ...WorkFields
      }
      pageInfo {
        nextCursor
        hasMoreAfter
      }
    }
  }
  ${WorkFieldsFragmentDoc}
`;
export const GetWorkUuidsDocument = gql`
  query GetWorkUuids($cursor: String, $limit: Int) {
    works(cursor: $cursor, limit: $limit) {
      items {
        uuid
      }
      pageInfo {
        nextCursor
        hasMoreAfter
      }
    }
  }
`;

export type SdkFunctionWrapper = <T>(
  action: (requestHeaders?: Record<string, string>) => Promise<T>,
  operationName: string,
  operationType?: string,
  variables?: any,
) => Promise<T>;

const defaultWrapper: SdkFunctionWrapper = (
  action,
  _operationName,
  _operationType,
  _variables,
) => action();

export function getSdk(
  client: GraphQLClient,
  withWrapper: SdkFunctionWrapper = defaultWrapper,
) {
  return {
    Lookup(
      variables?: LookupQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<LookupQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<LookupQuery>({
            document: LookupDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'Lookup',
        'query',
        variables,
      );
    },
    GetPassages(
      variables: GetPassagesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassagesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassagesQuery>({
            document: GetPassagesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassages',
        'query',
        variables,
      );
    },
    GetPassagesBasic(
      variables: GetPassagesBasicQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassagesBasicQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassagesBasicQuery>({
            document: GetPassagesBasicDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassagesBasic',
        'query',
        variables,
      );
    },
    GetPassagesWithJson(
      variables: GetPassagesWithJsonQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassagesWithJsonQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassagesWithJsonQuery>({
            document: GetPassagesWithJsonDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassagesWithJson',
        'query',
        variables,
      );
    },
    GetPassagesAroundWithJson(
      variables: GetPassagesAroundWithJsonQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassagesAroundWithJsonQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassagesAroundWithJsonQuery>({
            document: GetPassagesAroundWithJsonDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassagesAroundWithJson',
        'query',
        variables,
      );
    },
    GetPassage(
      variables?: GetPassageQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassageQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassageQuery>({
            document: GetPassageDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassage',
        'query',
        variables,
      );
    },
    GetPassagesWithComments(
      variables: GetPassagesWithCommentsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassagesWithCommentsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassagesWithCommentsQuery>({
            document: GetPassagesWithCommentsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassagesWithComments',
        'query',
        variables,
      );
    },
    GetCommentThread(
      variables: GetCommentThreadQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetCommentThreadQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetCommentThreadQuery>({
            document: GetCommentThreadDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetCommentThread',
        'query',
        variables,
      );
    },
    GetPassageComments(
      variables: GetPassageCommentsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetPassageCommentsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetPassageCommentsQuery>({
            document: GetPassageCommentsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetPassageComments',
        'query',
        variables,
      );
    },
    GetBibliographyComments(
      variables: GetBibliographyCommentsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetBibliographyCommentsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetBibliographyCommentsQuery>({
            document: GetBibliographyCommentsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetBibliographyComments',
        'query',
        variables,
      );
    },
    GetGlossaryComments(
      variables: GetGlossaryCommentsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetGlossaryCommentsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetGlossaryCommentsQuery>({
            document: GetGlossaryCommentsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetGlossaryComments',
        'query',
        variables,
      );
    },
    GetWorkByUuid(
      variables: GetWorkByUuidQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetWorkByUuidQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetWorkByUuidQuery>({
            document: GetWorkByUuidDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetWorkByUuid',
        'query',
        variables,
      );
    },
    GetWorkByToh(
      variables: GetWorkByTohQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetWorkByTohQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetWorkByTohQuery>({
            document: GetWorkByTohDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetWorkByToh',
        'query',
        variables,
      );
    },
    GetWorkWithTitles(
      variables: GetWorkWithTitlesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetWorkWithTitlesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetWorkWithTitlesQuery>({
            document: GetWorkWithTitlesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetWorkWithTitles',
        'query',
        variables,
      );
    },
    GetWorkWithImprint(
      variables: GetWorkWithImprintQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetWorkWithImprintQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetWorkWithImprintQuery>({
            document: GetWorkWithImprintDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetWorkWithImprint',
        'query',
        variables,
      );
    },
    GetWorkWithToc(
      variables: GetWorkWithTocQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetWorkWithTocQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetWorkWithTocQuery>({
            document: GetWorkWithTocDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetWorkWithToc',
        'query',
        variables,
      );
    },
    GetAllWorks(
      variables?: GetAllWorksQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetAllWorksQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetAllWorksQuery>({
            document: GetAllWorksDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetAllWorks',
        'query',
        variables,
      );
    },
    GetWorkUuids(
      variables?: GetWorkUuidsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit['signal'],
    ): Promise<GetWorkUuidsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetWorkUuidsQuery>({
            document: GetWorkUuidsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        'GetWorkUuids',
        'query',
        variables,
      );
    },
  };
}
export type Sdk = ReturnType<typeof getSdk>;
