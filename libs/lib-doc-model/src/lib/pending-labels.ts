/** A stored passage's label waiting to be saved. */
export type PendingLabel = {
  uuid: string;
  label: string;
  /** The label the server had when it was loaded, if known. */
  from?: string;
};

/**
 * The passages whose labels a save has to store as shown, because their
 * series was renumbered: nothing else about such a save tells the server so.
 */
export class PendingLabels {
  /** Labels by uuid. Those of loaded passages may since have moved on. */
  private labels = new Map<string, string>();
  /** Counts the saves sent. */
  private sent = 0;

  /** Changes with every save sent, to tell whether one was in between. */
  get round() {
    return this.sent;
  }

  markSent() {
    this.sent += 1;
  }

  track(rows: { uuid: string; label: string }[]) {
    rows.forEach(({ uuid, label }) => this.labels.set(uuid, label));
  }

  untrack(uuids: string[]) {
    uuids.forEach((uuid) => this.labels.delete(uuid));
  }

  get(uuid: string) {
    return this.labels.get(uuid);
  }

  entries() {
    return [...this.labels];
  }
}
