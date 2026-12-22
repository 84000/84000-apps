import type {
  CommandLog,
  MoveChange,
  SpineChange,
  StructuralCommand,
} from './command-log';
import type { PassageDocStore } from './doc-store';
import type { EndNoteLinkUpkeep } from './end-note-link-upkeep';
import type { Spine } from './spine';
import type { FocusTarget } from './types';

/** Records a work's commands and replays them for undo and redo. */
export class WorkHistory {
  private spine: Spine;
  private store: PassageDocStore;
  private log: CommandLog;
  private links: EndNoteLinkUpkeep;
  private notify: () => void;

  constructor(options: {
    spine: Spine;
    store: PassageDocStore;
    log: CommandLog;
    links: EndNoteLinkUpkeep;
    notify: () => void;
  }) {
    this.spine = options.spine;
    this.store = options.store;
    this.log = options.log;
    this.links = options.links;
    this.notify = options.notify;
  }

  /** Push a structural command onto the log. */
  record(command: StructuralCommand) {
    this.log.push(command);
    // Typing next follows the command in the log, so it mustn't join the
    // stack item of typing before it.
    command.content.forEach(({ uuid }) =>
      this.store.peek(uuid)?.undoManager.stopCapturing(),
    );
  }

  /** See `WorkDocument.undo`. */
  undo(): FocusTarget | null | undefined {
    while (this.log.depth) {
      const command = this.log.popUndo();
      if (!command) return null;

      if (command.kind !== 'text') {
        this.log.suppress(() => this.applyInverse(command));
        this.log.pushRedo(command);
        this.notify();
        return command.focusAfterUndo;
      }

      const doc = this.store.peek(command.uuid);
      if (doc?.undo()) {
        this.log.pushRedo(command);
        this.notify();
        return { uuid: command.uuid, where: 'end' };
      }
      // The passage was released, taking its text history with it. Drop the
      // entry and try the one before it rather than swallowing the undo.
    }
    return null;
  }

  /** See `WorkDocument.redo`. */
  redo(): FocusTarget | null | undefined {
    while (this.log.redoDepth) {
      const command = this.log.popRedo();
      if (!command) return null;

      if (command.kind !== 'text') {
        this.log.suppress(() => this.applyForward(command));
        this.log.pushUndo(command);
        this.notify();
        return command.focusAfterRedo;
      }

      const doc = this.store.peek(command.uuid);
      // Yjs reports the redone edit as a new one, which isn't one to log.
      if (doc && this.log.suppress(() => doc.redo())) {
        this.log.pushUndo(command);
        this.notify();
        return { uuid: command.uuid, where: 'end' };
      }
    }
    return null;
  }

  /**
   * Replay a command in the direction it was originally applied.
   *
   * Order is load bearing: passages leave the spine before the surviving
   * passages take their merged content, and join it before theirs is written,
   * so no intermediate state has content without a position or the reverse.
   */
  private applyForward(command: StructuralCommand) {
    const storedLeft = this.anyStored([...command.removed, ...command.moved]);
    this.spine.remove(
      command.removed.map((change) => change.meta.uuid),
      { renumber: false, deleted: true },
    );
    [...command.inserted]
      .sort((a, b) => a.index - b.index)
      .forEach((change) =>
        this.spine.insert(change.meta, change.index, { renumber: false }),
      );
    command.moved.forEach((move) =>
      this.spine.move(move.uuid, move.to, { renumber: false }),
    );
    this.applyParents(command, 'to');
    command.content.forEach((change) => {
      if (change.after === null) return;
      this.store.ensure(change.uuid).replaceContent(change.after);
    });
    this.spine.replayLabels(command.labels, 'to', storedLeft);
    this.applyTypes(command, 'to');
    if (command.kind === 'label') this.markRelabeledDirty(command);
    if (command.kind === 'reorder') this.markMovedDirty(command);
    this.links.numberLinks(command.content.map(({ uuid }) => uuid));
    this.markRestoredDirty();
  }

  /** Replay a command backwards. The mirror of `applyForward`. */
  private applyInverse(command: StructuralCommand) {
    const storedLeft = this.anyStored([...command.inserted, ...command.moved]);
    this.spine.remove(
      command.inserted.map((change) => change.meta.uuid),
      { renumber: false, deleted: true },
    );
    [...command.removed]
      .sort((a, b) => a.index - b.index)
      .forEach((change) =>
        this.spine.insert(change.meta, change.index, { renumber: false }),
      );
    [...command.moved]
      .reverse()
      .forEach((move) =>
        this.spine.move(move.uuid, move.from, { renumber: false }),
      );
    this.applyParents(command, 'from');
    command.content.forEach((change) => {
      if (change.before === null) return;
      this.store.ensure(change.uuid).replaceContent(change.before);
    });
    this.spine.replayLabels(command.labels, 'from', storedLeft);
    this.applyTypes(command, 'from');
    if (command.kind === 'label') this.markRelabeledDirty(command);
    if (command.kind === 'reorder') this.markMovedDirty(command);
    this.links.numberLinks(command.content.map(({ uuid }) => uuid));
    this.markRestoredDirty();
  }

  /** Whether any of the passages a replay takes from its place is stored. */
  private anyStored(changes: (SpineChange | MoveChange)[]): boolean {
    return changes.some(
      (change) =>
        this.spine.meta('meta' in change ? change.meta.uuid : change.uuid)
          ?.sort !== undefined,
    );
  }

  /**
   * A passage put back after a save deleted it may hold exactly the content
   * it had, so nothing marks it edited, yet the server no longer has it.
   */
  private markRestoredDirty() {
    this.spine
      .restoredSinceSave()
      .forEach((uuid) => this.store.peek(uuid)?.markDirty());
  }

  /** A moved passage is saved by moving it. */
  private markMovedDirty(command: StructuralCommand) {
    command.moved.forEach(({ uuid }) => this.store.markDirty(uuid));
  }

  /** A renamed passage is saved with its label. */
  private markRelabeledDirty(command: StructuralCommand) {
    command.labels.forEach(({ uuid }) => this.store.markDirty(uuid));
  }

  private applyParents(command: StructuralCommand, side: 'from' | 'to') {
    this.spine.setParents(
      (command.parents ?? []).map((change) => ({
        uuid: change.uuid,
        parent: change[side],
      })),
    );
  }

  /** A passage's type is saved with it, so a changed one is marked to save. */
  private applyTypes(command: StructuralCommand, side: 'from' | 'to') {
    (command.types ?? []).forEach((change) => {
      this.spine.setType(change.uuid, change[side]);
      this.store.markDirty(change.uuid);
    });
  }
}
