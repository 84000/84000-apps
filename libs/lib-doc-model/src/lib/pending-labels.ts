import type { SpineEntry } from './types';

/** A stored passage's label for a save to store as shown. */
export type PendingLabel = {
  uuid: string;
  label: string;
  /** The label the server had when it was loaded, if known. */
  from?: string;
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
  /** Counts the saves sent. */
  private sent = 0;

  /** Changes with every save sent, to tell whether one was in between. */
  get round() {
    return this.sent;
  }

  markSent() {
    this.sent += 1;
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

  /** The label waiting for a passage that is not loaded. */
  unloadedLabel(uuid: string) {
    return this.passages.get(uuid);
  }

  /** The labels waiting for passages that are not loaded. */
  get unloaded(): PendingLabel[] {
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
