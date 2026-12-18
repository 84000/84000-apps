import type { JSONContent } from '@tiptap/core';
import { Node as PMNode, Schema } from '@tiptap/pm/model';
// Seed through y-prosemirror, not y-tiptap: as of y-tiptap 3.3.2, fragments it
// seeds mis-merge concurrent edits in line groups of three or more.
import {
  prosemirrorToYXmlFragment,
  updateYFragment,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror';
import {
  Doc,
  UndoManager,
  XmlFragment,
  applyUpdate,
  encodeStateAsUpdate,
  transact,
} from 'yjs';
import { v4 as uuidv4 } from 'uuid';
import type { Passage } from '@eightyfourthousand/data-access';
import { passageFromNode } from './passage';
import { withUniqueMarkUuids } from './unique-mark-uuids';

/** Yjs key for a passage's content fragment. */
const CONTENT_KEY = 'content';

/**
 * Transaction origin for structural operations and their replay.
 *
 * Structural work is undone through the command log, atomically across the
 * documents and the spine it touched, so it must stay out of any single
 * passage's text history. Keeping it on its own origin is how: the
 * `UndoManager` tracks the text origins and ignores this one.
 */
export const STRUCTURAL_ORIGIN = 'doc-model-structural';

/**
 * Transaction origin for updates arriving from the server or another client.
 *
 * Remote updates are neither undoable locally nor dirty — they are already on
 * the server by definition — so both the undo manager and the dirty flag
 * exclude them.
 */
export const REMOTE_ORIGIN = 'doc-model-remote';

const EMPTY_PARAGRAPH: JSONContent = { type: 'paragraph' };

export type PassageDocOptions = {
  uuid: string;
  workUuid: string;
  /**
   * The ProseMirror schema this passage's content conforms to.
   *
   * Injected rather than built here: the browser binds these documents to
   * TipTap editors with node views, and a route handler renders them
   * headlessly, and the two extension sets differ. The doc model only needs
   * *a* schema, so it takes one.
   */
  schema: Schema;
  /** An existing Yjs doc to adopt, e.g. one restored from local storage. */
  doc?: Doc;
  /**
   * Transaction origins that count as user text edits — tracked by the undo
   * manager and marked dirty.
   *
   * Defaults to `null`, the origin Yjs gives a transaction with none, which is
   * what a direct write produces. A TipTap consumer passes `ySyncPluginKey` so
   * that edits made through the editor binding are tracked.
   */
  textOrigins?: Set<unknown>;
};

/**
 * One passage's document: its content, and the annotations carried on that
 * content as marks and node attributes.
 *
 * There is no separate annotation store. Annotations *are* the marks and
 * attributes in the content — that is how the exporters read them, and giving
 * them a second home would mean two things to keep in step across a merge.
 * `toPassage()` is where they become rows again.
 *
 * A document is created on demand and released when it leaves the visible
 * window, so a work's memory cost is bounded by the window rather than by the
 * work. Nothing here reaches for a browser API: the same class backs the
 * editor stack and the server-side write path.
 */
export class PassageDoc {
  readonly uuid: string;
  readonly workUuid: string;
  readonly doc: Doc;
  readonly content: XmlFragment;
  readonly undoManager: UndoManager;

  /**
   * The stored version this document's server state was read at, sent with
   * a save so the save is refused if the passage has changed since. Undefined
   * when the source did not say, or for a passage not yet saved.
   */
  storedVersion?: number;

  private schema: Schema;
  private dirty = false;
  private revision = 0;
  private seeding = false;
  private textOrigins: Set<unknown>;
  private listeners = new Set<() => void>();
  private nodeCache: PMNode | null = null;
  private knownCommentAnnotations = new Set<string>();

  constructor(options: PassageDocOptions) {
    this.uuid = options.uuid;
    this.workUuid = options.workUuid;
    this.schema = options.schema;
    this.doc = options.doc ?? new Doc();
    this.content = this.doc.getXmlFragment(CONTENT_KEY);
    this.textOrigins = options.textOrigins ?? new Set([null]);

    this.undoManager = new UndoManager(this.content, {
      trackedOrigins: this.textOrigins,
    });

    this.doc.on('update', this.onUpdate);
    this.content.observeDeep(this.onContentChanged);
  }

  // ------------------------------------------------------------- content

  /**
   * Fill an empty document from row content.
   *
   * Seeding happens outside the undo manager's history — created before it,
   * so the initial state is not something the user can undo their way behind.
   */
  seed(content: JSONContent[]) {
    if (this.content.length > 0) return;
    const node = this.parse(
      this.withNodeUuids({
        type: 'doc',
        content: content.length ? content : [EMPTY_PARAGRAPH],
      }),
    );
    // The content came from the server, so writing it is not a local edit:
    // an observer that saw the passage go dirty on the way past would offer
    // a save with nothing to write.
    this.seeding = true;
    try {
      transact(
        this.doc,
        () => prosemirrorToYXmlFragment(node, this.content),
        STRUCTURAL_ORIGIN,
      );
    } finally {
      this.seeding = false;
    }
    this.undoManager.clear();
    this.dirty = false;
    this.knownCommentAnnotations = commentMarkUuids(this.toNode());
    this.notify();
  }

  /**
   * Replace the content with the server's, as a new starting point.
   *
   * For a passage the server rewrote, such as by a replace. Like a seed it is
   * not a local edit, and the text history is cleared, since undoing into the
   * old text would write it back. Applied as a diff, so a bound editor keeps
   * its place.
   */
  reseed(content: JSONContent[]) {
    const node = this.parse(
      this.withNodeUuids({
        type: 'doc',
        content: content.length ? content : [EMPTY_PARAGRAPH],
      }),
    );
    this.seeding = true;
    try {
      transact(
        this.doc,
        () =>
          updateYFragment(this.doc, this.content, node, {
            mapping: new Map(),
            isOMark: new Map(),
          }),
        STRUCTURAL_ORIGIN,
      );
    } finally {
      this.seeding = false;
    }
    this.undoManager.clear();
    this.dirty = false;
    this.knownCommentAnnotations = commentMarkUuids(this.toNode());
    this.notify();
  }

  /**
   * Apply a change that follows from elsewhere rather than an edit to this
   * passage, such as an endnote it links to being renumbered. The passage
   * doesn't go dirty and the change isn't in its text history.
   */
  adjust(json: JSONContent) {
    const node = this.parse(json);
    transact(
      this.doc,
      () =>
        updateYFragment(this.doc, this.content, node, {
          mapping: new Map(),
          isOMark: new Map(),
        }),
      REMOTE_ORIGIN,
    );
  }

  /** The content as a ProseMirror node. Cached until the fragment changes. */
  toNode(): PMNode {
    if (!this.nodeCache) {
      this.nodeCache = yXmlFragmentToProseMirrorRootNode(
        this.content,
        this.schema,
      );
    }
    return this.nodeCache;
  }

  /** The content as ProseMirror JSON. */
  toJSON(): JSONContent {
    return this.toNode().toJSON();
  }

  /** The passage's plain text — what the full-text index and rows store. */
  get text(): string {
    return this.toNode().textContent;
  }

  /**
   * Replace the content, as a structural change.
   *
   * Used by split, merge and cross-passage delete, which compute new content
   * for a passage rather than editing it in place, and by the command log
   * replaying them. The write carries `STRUCTURAL_ORIGIN`, so it does not
   * enter this passage's text history.
   *
   * The replacement is applied as a *diff* rather than a clear-and-rebuild,
   * and that is load bearing rather than an optimization. Deleting the whole
   * fragment destroys every Yjs item in it, including the ones this passage's
   * `UndoManager` still holds in its stack — so a text edit made before a
   * structural op could not be undone after that op was undone. Worse, it did
   * not fail loudly: the stack item applied to items that no longer existed,
   * Yjs reported success, and the user's keystroke was silently swallowed.
   * Matching prefixes and suffixes keeps their identity, so the text history
   * underneath a structural undo stays applicable.
   *
   * `updateYFragment` is y-prosemirror's own reconciler — the one its sync
   * plugin runs on every editor transaction — and is marked unstable there.
   * It is used deliberately: hand-rolling a second ProseMirror-aware diff over
   * Yjs to sit beside the one the editor already uses would be the worse risk.
   */
  replaceContent(json: JSONContent) {
    const node = this.parse(json);
    transact(
      this.doc,
      () => {
        updateYFragment(this.doc, this.content, node, {
          mapping: new Map(),
          isOMark: new Map(),
        });
      },
      STRUCTURAL_ORIGIN,
    );
  }

  /**
   * Give each segment of a split annotation mark its own uuid, before an
   * export. Written back, so every later save sends the same uuids.
   */
  ensureUniqueMarkUuids() {
    const json = withUniqueMarkUuids(this.toNode().toJSON());
    if (json) this.replaceContent(json);
  }

  /** Materialize this passage's row, given the identity held in the spine. */
  toPassage(identity: {
    label: string;
    sort: number;
    type: Passage['type'];
    toh?: Passage['toh'];
  }): Passage {
    return passageFromNode(this.toNode(), this.workUuid, {
      uuid: this.uuid,
      ...identity,
    });
  }

  // ---------------------------------------------------------------- sync

  /** The document's full state, for persisting a snapshot. */
  encode(): Uint8Array {
    return encodeStateAsUpdate(this.doc);
  }

  /**
   * Apply an update from the server or another client.
   *
   * Applied under `REMOTE_ORIGIN` so it neither dirties this document nor
   * lands in the local undo history.
   */
  applyRemote(update: Uint8Array) {
    applyUpdate(this.doc, update, REMOTE_ORIGIN);
  }

  /**
   * Whether this document holds local edits not yet sent to the server.
   *
   * This is the per-passage replacement for scanning a whole work's fragment
   * for changed passages: a passage knows it is dirty because its own document
   * was written to, and a work with ten thousand passages costs nothing to ask.
   */
  get isDirty(): boolean {
    return this.dirty;
  }

  /** Increases with every local change; compare before and after an await. */
  get version(): number {
    return this.revision;
  }

  /**
   * Mark the document as needing a save, without changing it, such as for a
   * change to its label. It counts as a change: `version` rises.
   */
  markDirty() {
    this.revision++;
    if (this.dirty) return;
    this.dirty = true;
    this.notify();
  }

  /**
   * Comment anchor uuids known to have been loaded from or persisted to the
   * server for this passage. Sent on save so deliberate mark removals delete
   * their anchors while concurrently-added anchors survive.
   */
  loadedCommentAnnotations(): string[] {
    return [...this.knownCommentAnnotations];
  }

  /**
   * Replace the tracked set of server-known comment anchor uuids after a save
   * succeeds, so newly-saved marks can be deleted on a later save.
   */
  recordSyncedCommentAnnotations(uuids: Iterable<string>) {
    this.knownCommentAnnotations = new Set(uuids);
  }

  /** Record a comment anchor persisted outside the passage save (e.g. static commenting). */
  addKnownCommentAnnotation(uuid: string) {
    this.knownCommentAnnotations.add(uuid);
  }

  /** Forget a comment anchor removed outside the passage save. */
  removeKnownCommentAnnotation(uuid: string) {
    this.knownCommentAnnotations.delete(uuid);
  }

  /**
   * Clear the dirty flag, after the caller has sent this document's state and
   * had it acknowledged. Given the `version` read when the state was sent, a
   * document changed since stays dirty.
   */
  markSynced(version?: number) {
    if (!this.dirty) return;
    // Changed since the caller read it: the save did not include the change.
    if (version !== undefined && version !== this.revision) return;
    this.dirty = false;
    this.notify();
  }

  // ------------------------------------------------------------- history

  /** Undo the last text edit in this passage. Structural ops are not here. */
  undo(): boolean {
    if (!this.undoManager.undoStack.length) return false;
    this.undoManager.undo();
    return true;
  }

  /** Redo the last undone text edit in this passage. */
  redo(): boolean {
    if (!this.undoManager.redoStack.length) return false;
    this.undoManager.redo();
    return true;
  }

  // --------------------------------------------------------- observation

  /** Observe content or dirty-state changes. Returns an unsubscribe. */
  observe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Release the document.
   *
   * The undo manager is destroyed with it: a released passage's text history
   * is gone, which is the trade the windowed model makes. Structural history
   * survives in the command log, which does not hold documents.
   */
  destroy() {
    this.doc.off('update', this.onUpdate);
    this.content.unobserveDeep(this.onContentChanged);
    this.undoManager.destroy();
    this.listeners.clear();
    this.doc.destroy();
  }

  // ------------------------------------------------------------- private

  private onUpdate = (_update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE_ORIGIN || this.seeding) return;
    this.revision++;
    if (this.dirty) return;
    this.dirty = true;
    this.notify();
  };

  private onContentChanged = () => {
    this.nodeCache = null;
    this.notify();
  };

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Stamp a uuid on every node whose type declares one but was stored
   * without it, such as a mention, whose identity is in its items. A mounted
   * editor's `EnsureUniqueUuids` would otherwise stamp it, which reads as an
   * edit, and the exporters skip a node that has none.
   */
  private withNodeUuids(json: JSONContent): JSONContent {
    const declares = (type?: string) =>
      !!type &&
      Object.prototype.hasOwnProperty.call(
        this.schema.nodes[type]?.spec.attrs ?? {},
        'uuid',
      );
    const visit = (item: JSONContent): JSONContent => ({
      ...item,
      ...(declares(item.type) && !item.attrs?.uuid
        ? { attrs: { ...item.attrs, uuid: uuidv4() } }
        : {}),
      ...(item.content ? { content: item.content.map(visit) } : {}),
    });
    return visit(json);
  }

  private parse(json: JSONContent): PMNode {
    try {
      return PMNode.fromJSON(this.schema, json);
    } catch (error) {
      console.error(`failed to parse content for passage ${this.uuid}`, error);
      return PMNode.fromJSON(this.schema, {
        type: 'doc',
        content: [EMPTY_PARAGRAPH],
      });
    }
  }
}

const commentMarkUuids = (root: PMNode): Set<string> => {
  const uuids = new Set<string>();
  root.descendants((node) => {
    for (const mark of node.marks) {
      if (mark.type.name === 'comment' && typeof mark.attrs?.uuid === 'string' && mark.attrs.uuid) {
        uuids.add(mark.attrs.uuid);
      }
    }
  });
  return uuids;
};
