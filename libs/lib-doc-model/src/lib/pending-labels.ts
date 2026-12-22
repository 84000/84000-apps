import type { SpineEntry } from './types';

/** A stored passage's label for a save to store as shown. */
export type PendingLabel = {
  uuid: string;
  label: string;
  /**
   * The labels the server may have for it, as far as is known here: more than
   * one after a save whose answer was lost.
   */
  from?: string[];
  /** Whether the passage itself is yet to be saved. */
  created?: boolean;
};

/** The prefixes a label starts with: `''`, `1.` and `1.5.` for `1.5.2`. */
const prefixesOf = (label: string) => [
  '',
  ...[...label.matchAll(/\./g)].map(({ index }) => label.slice(0, index + 1)),
];

/**
 * The series renumbered since the last save, which has to store their labels
 * as shown: the server cannot tell from the rest of the save what they are.
 */
export class PendingLabels {
  /**
   * The passages renumbering went over, with a label only for those that
   * were not loaded then.
   */
  private passages = new Map<string, string | undefined>();
  /** Labels a save sent that may have been stored, its answer being lost. */
  private doubts = new Map<string, Set<string>>();
  /** Counts the saves sent. */
  private sent = 0;
  private sending = false;

  /** Changes with every save sent, to tell whether one was in between. */
  get round() {
    return this.sent;
  }

  /** Whether a save is on its way. */
  get isSending() {
    return this.sending;
  }

  saveSent() {
    this.sent += 1;
    this.sending = true;
  }

  saveAnswered() {
    this.sending = false;
  }

  track(uuid: string, unloadedLabel?: string) {
    this.passages.set(uuid, unloadedLabel);
  }

  untrack(uuids: string[]) {
    uuids.forEach((uuid) => this.passages.delete(uuid));
  }

  has(uuid: string) {
    return this.passages.has(uuid);
  }

  get uuids() {
    return [...this.passages.keys()];
  }

  /** Returns whether this label was not in doubt already. */
  doubt(uuid: string, label: string): boolean {
    const labels = this.doubts.get(uuid) ?? new Set();
    if (labels.has(label)) return false;
    this.doubts.set(uuid, labels.add(label));
    return true;
  }

  /** The label was not stored after all. */
  dismiss(uuid: string, label: string) {
    const labels = this.doubts.get(uuid);
    labels?.delete(label);
    if (!labels?.size) this.doubts.delete(uuid);
  }

  /** The server has said what label it has. */
  settle(uuid: string) {
    this.doubts.delete(uuid);
  }

  isDoubted(uuid: string) {
    return this.doubts.has(uuid);
  }

  /** What the server may have, given the label it last confirmed. */
  mayBeStored(uuid: string, confirmed?: string): string[] | undefined {
    if (confirmed === undefined) return undefined;
    return [...new Set([confirmed, ...(this.doubts.get(uuid) ?? [])])];
  }

  /** The label waiting for a passage that is not loaded. */
  unloadedLabel(uuid: string) {
    return this.passages.get(uuid);
  }

  /** The labels waiting for passages that are not loaded. */
  get unloaded(): { uuid: string; label: string }[] {
    return [...this.passages].flatMap(([uuid, label]) =>
      label === undefined ? [] : [{ uuid, label }],
    );
  }

  /**
   * Tells whether a passage is in a renumbered series, whichever passages
   * have joined or left it since. `entries` are the loaded ones.
   */
  membership(entries: SpineEntry[]): (entry: SpineEntry) => boolean {
    const key = ({ tab }: SpineEntry, prefix: string) => `${tab} ${prefix}`;
    const series = new Set(
      entries
        .filter(({ uuid, label }) => label && this.passages.has(uuid))
        .map((entry) => key(entry, prefixesOf(entry.label).slice(-1)[0])),
    );
    return (entry) =>
      !!entry.label &&
      prefixesOf(entry.label).some((prefix) => series.has(key(entry, prefix)));
  }
}
