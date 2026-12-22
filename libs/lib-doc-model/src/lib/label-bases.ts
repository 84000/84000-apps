import type { Map as YMap } from 'yjs';
import type { LabelBase, LabelChange } from './types';

/** A label's number in its series: `43` in `1.1.43`. */
export const numberOf = (label: string) =>
  label.slice(label.lastIndexOf('.') + 1);

/**
 * What each passage's label is apart from the unsaved passages around it, kept
 * in the spine's metadata beside the label shown. See `LabelBase`.
 *
 * Every write here belongs in one of the spine's transactions.
 */
export class LabelBases {
  /** Counts saves sent, to tell a change made before one from one after. */
  private round = 0;
  /** The first round whose changes are not in a save that succeeded. */
  private settled = 0;
  /** The labels as the save in flight was sent. */
  private sent: Map<string, string> | null = null;
  /** Passages released, or named, since then. */
  private released = new Set<string>();
  private named = new Set<string>();

  constructor(private metas: YMap<YMap<unknown>>) {}

  /**
   * Take passages a save will renumber off their stored numbers: from here they
   * follow the passage before them. Returns the changes with that recorded,
   * for undo.
   */
  release(changes: LabelChange[]): LabelChange[] {
    return changes.map((change) => {
      const from = this.get(change.uuid);
      if (!from || numberOf(change.from) === numberOf(change.to)) return change;
      // Only a name to forget, for a passage with no number yet.
      const to = from.stored === undefined ? undefined : { stored: '' };
      this.set(change.uuid, to);
      if (to) this.released.add(change.uuid);
      return { ...change, own: { from, to, round: this.round } };
    });
  }

  /** Label a passage by hand. */
  name(uuid: string, label: string): LabelChange | null {
    const entry = this.metas.get(uuid);
    if (!entry) return null;
    const current = (entry.get('label') as string) ?? '';
    const from = this.get(uuid);
    const to = {
      stored: from?.stored,
      given: label,
      slot: from?.slot ?? current,
    };
    entry.set('label', label);
    this.set(uuid, to);
    this.named.add(uuid);
    return {
      uuid,
      from: current,
      to: label,
      own: { from, to, round: this.round, byHand: true },
    };
  }

  /**
   * Set labels to one side of the changes given, as undo and redo do.
   *
   * A change from before the last save says nothing of the numbers stored
   * since, so those stay, unless `storedLeft`: a stored passage left its place
   * in the replay, and the next save renumbers for it.
   */
  replay(changes: LabelChange[], side: 'from' | 'to', storedLeft: boolean) {
    changes.forEach((change) => {
      const { uuid, own } = change;
      const entry = this.metas.get(uuid);
      if (!entry) return;
      const label = change[side];
      const earlier = !!own && own.round < this.round;
      if (own?.byHand && earlier && (this.sent || own.round < this.settled)) {
        this.name(uuid, label);
        return;
      }
      entry.set('label', label);
      if (own && own.round >= this.settled) {
        this.set(uuid, own[side]);
        if (!earlier && own[side]?.stored === '') this.released.add(uuid);
        else this.released.delete(uuid);
        return;
      }
      const base = this.get(uuid);
      if (storedLeft) {
        if (!base?.stored || numberOf(base.stored) === numberOf(label)) return;
        this.set(uuid, { stored: '', was: base.stored });
        this.released.add(uuid);
      } else if (base?.was && numberOf(base.was) === numberOf(label)) {
        // Redone: the stored passage is back in its place.
        this.set(uuid, { stored: base.was });
        this.released.delete(uuid);
      }
    });
  }

  /** Note the labels a save is sent with. */
  beginSave() {
    this.round += 1;
    this.sent = new Map(
      [...this.metas].map(([uuid, entry]) => [
        uuid,
        (entry.get('label') as string) ?? '',
      ]),
    );
    this.released.clear();
    this.named.clear();
  }

  /** The save succeeded: what it was sent with is what is stored. */
  settle() {
    this.sent?.forEach((label, uuid) => {
      if (!this.metas.has(uuid) || this.released.has(uuid)) return;
      const base = this.get(uuid);
      this.set(uuid, {
        stored: label,
        ...(this.named.has(uuid)
          ? { given: base?.given, slot: base?.slot }
          : {}),
      });
    });
    this.sent = null;
    this.settled = this.round;
  }

  /** Take a label the server gave a passage. */
  adopt(uuid: string, label: string) {
    const entry = this.metas.get(uuid);
    if (!entry) return;
    entry.set('label', label);
    this.set(uuid, { stored: label });
  }

  private get(uuid: string) {
    return this.metas.get(uuid)?.get('labelBase') as LabelBase | undefined;
  }

  private set(uuid: string, base: LabelBase | undefined) {
    const entry = this.metas.get(uuid);
    if (base) entry?.set('labelBase', base);
    else entry?.delete('labelBase');
  }
}
