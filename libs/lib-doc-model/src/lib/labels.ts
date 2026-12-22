/**
 * Passage labels.
 *
 * A label is a dotted numeric path — `"1"`, `"1.5"`, `"2.3.1"`. These are pure
 * string functions with no editor dependency, which is why they live here
 * rather than beside the TipTap Passage extension they used to sit in: the
 * per-passage document model and the server-side write path both renumber
 * labels, and neither can import an editor.
 */

/**
 * Increment the numeric component of a passage label at the given depth.
 * If depth is -1 (default), increments the last component.
 *
 * Examples:
 *   incrementLabel("1.5")      → "1.6"
 *   incrementLabel("3")        → "4"
 *   incrementLabel("1.5", 0)   → "2.5"
 */
export const incrementLabel = (label: string, depth = -1) => {
  const labelParts: (string | number)[] = ((label as string) || '').split('.');
  const index = depth === -1 ? labelParts.length - 1 : depth;
  const toIncrement = `${labelParts[index]}` || '0';
  const newVal = Number.parseInt(toIncrement, 10) + 1;
  labelParts[index] = newVal;

  return labelParts.join('.');
};

/**
 * Decrement the numeric component of a passage label at the given depth.
 * If depth is -1 (default), decrements the last component.
 * Guards against going below 0.
 *
 * Examples:
 *   decrementLabel("1.5")      → "1.4"
 *   decrementLabel("3")        → "2"
 *   decrementLabel("1.0")      → "1.0"  (clamped at 0)
 *   decrementLabel("1.5", 0)   → "0.5"
 */
export const decrementLabel = (label: string, depth = -1) => {
  const labelParts: (string | number)[] = ((label as string) || '').split('.');
  const index = depth === -1 ? labelParts.length - 1 : depth;
  const toDecrement = `${labelParts[index]}` || '0';
  const newVal = Math.max(0, Number.parseInt(toDecrement, 10) - 1);
  labelParts[index] = newVal;

  return labelParts.join('.');
};

/**
 * Renumber the run of labels that follows `anchorIndex`, returning only the
 * ones that changed.
 *
 * The run is the sequence of labels at the anchor's own depth sharing the
 * anchor's parent prefix. Deeper labels are skipped over (a sub-numbered
 * passage keeps its number while its siblings shift around it); a shallower
 * label, or one under a different parent, ends the run — the anchor's sequence
 * does not reach past it.
 *
 * A label is a slot, not a passage: a work covering several Tohoku texts
 * holds per-text variants of one passage, which share its label and each
 * carry a `toh`. Given `tohs`, a passage with the same label and a `toh`, next
 * to one with a `toh`, takes that passage's number, as the server does.
 *
 * Renumbering also stops as soon as a label already holds the value it would
 * be given, because from there on the rest of the run is already consistent.
 * That early exit is what keeps a split near the top of a thousand-passage
 * work from rewriting every label below it.
 *
 * Child passages follow their parent's new number, as the save numbers them:
 * what moves with a passage is found by its label. `anchorFrom` is the
 * anchor's label before it was set, when the caller set it.
 *
 * With `anchorTo`, the anchor takes that label, and the run is numbered to its
 * end rather than to the first label already right, closing later gaps. A
 * second passage for the same `toh` is then a duplicate, not a variant.
 *
 * Returns a sparse map of index → new label rather than a whole list, so the
 * caller writes only the entries that moved.
 */
export const renumberLabelsFrom = (
  labels: string[],
  anchorIndex: number,
  tohs?: (unknown | undefined)[],
  anchorFrom?: string,
  { anchorTo }: { anchorTo?: string } = {},
): Map<number, string> => {
  const changed = new Map<number, string>();
  if (!labels[anchorIndex]) return changed;
  const anchor = anchorTo ?? labels[anchorIndex];
  if (anchorTo) changed.set(anchorIndex, anchorTo);

  const parts = anchor.split('.');
  const depth = parts.length;
  const prefix = depth > 1 ? `${parts.slice(0, -1).join('.')}.` : '';
  const hasToh = (index: number) => {
    const toh = tohs?.[index];
    return Array.isArray(toh) ? toh.length > 0 : !!toh;
  };

  let expected = incrementLabel(anchor);
  // The slot the last passage in the run was given, for its variants.
  let previous = { index: anchorIndex, label: anchor };
  // The texts that slot has a passage for.
  let slotTohs = new Set([tohs?.[anchorIndex]]);
  // The last passage of the run, renamed from `from` to `to`.
  let head = { from: anchorFrom ?? labels[anchorIndex], to: anchor };
  for (let i = anchorIndex + 1; i < labels.length; i++) {
    const label = labels[i];
    if (!label) continue;

    const labelDepth = label.split('.').length;
    // Shallower means we have left the anchor's sequence entirely.
    if (labelDepth < depth) break;
    // Deeper means a child of the passage above: it takes its parent's number.
    if (labelDepth > depth) {
      if (head.from !== head.to && label.startsWith(`${head.from}.`)) {
        changed.set(i, `${head.to}${label.slice(head.from.length)}`);
      }
      continue;
    }
    if (prefix && !label.startsWith(prefix)) break;

    const variant =
      label === labels[previous.index] &&
      hasToh(i) &&
      hasToh(previous.index) &&
      !(anchorTo && slotTohs.has(tohs?.[i]));
    if (variant) {
      if (label !== previous.label) changed.set(i, previous.label);
      previous = { index: i, label: previous.label };
      slotTohs.add(tohs?.[i]);
      continue;
    }

    if (label === expected && !anchorTo) break;

    changed.set(i, expected);
    head = { from: label, to: expected };
    previous = { index: i, label: expected };
    slotTohs = new Set([tohs?.[i]]);
    expected = incrementLabel(expected);
  }

  return changed;
};

/** How many levels a label has: `1.2` has two, an empty label none. */
export const labelDepth = (label: string) =>
  label ? label.split('.').length : 0;
