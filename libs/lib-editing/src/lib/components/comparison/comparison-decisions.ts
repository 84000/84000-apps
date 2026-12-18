import {
  type ComparisonItem,
  type ComparisonSet,
  isOptionsCell,
  isTextCell,
} from './comparison-set';

/** What the user decided and wrote on one item. */
export type ItemDecision = {
  /** The chosen option's id. */
  option?: string;
  /** "None of these". */
  none?: boolean;
  /** The picked action's id. */
  action?: string;
  /** The user's text for a text cell, by column id. */
  textEdits?: Record<string, string>;
  /** The user's text for an option, by option id, kept while the view is open. */
  optionEdits?: Record<string, string>;
  comment?: string;
};

/** Decisions by item id. */
export type ComparisonDecisions = Record<string, ItemDecision>;

/** One decided item, as the conversation receives it. */
export type DecisionEntry = {
  id: string;
  action?: string;
  option?: string;
  none?: true;
  /** The final text of what the user changed, by column id. */
  edits?: Record<string, string>;
  comment?: string;
};

/** The user's text where it differs from the agent's, by column id. */
const editsOf = (
  { cells }: ComparisonItem,
  editable: string[],
  { option, textEdits, optionEdits }: ItemDecision,
) => {
  const edits: Record<string, string> = {};
  for (const columnId of editable) {
    const cell = cells[columnId];
    if (isTextCell(cell)) {
      const text = textEdits?.[columnId];
      if (text !== undefined && text !== cell.text) edits[columnId] = text;
    } else if (isOptionsCell(cell) && option !== undefined) {
      const chosen = cell.options.find(({ id }) => id === option);
      const text = optionEdits?.[option];
      if (chosen && text !== undefined && text !== chosen.text) {
        edits[columnId] = text;
      }
    }
  }
  return edits;
};

/**
 * An item's entry in the decisions message, or `undefined` when the user
 * decided nothing on it. A suggestion alone is not a decision.
 */
export function decisionEntry(
  item: ComparisonItem,
  editable: string[],
  decision: ItemDecision = {},
): DecisionEntry | undefined {
  const edits = editsOf(item, editable, decision);
  const comment = decision.comment?.trim();
  const entry: DecisionEntry = {
    id: item.id,
    ...(decision.action !== undefined ? { action: decision.action } : {}),
    ...(decision.option !== undefined ? { option: decision.option } : {}),
    ...(decision.none ? { none: true as const } : {}),
    ...(Object.keys(edits).length ? { edits } : {}),
    ...(comment ? { comment } : {}),
  };
  return Object.keys(entry).length > 1 ? entry : undefined;
}

/**
 * The decisions as one message: a header with the counts, then a JSON block
 * listing each decided item in set order. Undecided items are only counted.
 * Holds no cell text but the user's edits.
 */
export function formatComparisonDecisions(
  { title, editable = [], items }: ComparisonSet,
  decisions: ComparisonDecisions,
): string {
  const entries = items.flatMap((item) => {
    const entry = decisionEntry(item, editable, decisions[item.id]);
    return entry ? [entry] : [];
  });
  const undecided = items.length - entries.length;
  const header =
    `Comparison decisions${title ? ` for ${JSON.stringify(title)}` : ''}: ` +
    `${entries.length} of ${items.length} items decided, ${undecided} undecided.`;
  const body = JSON.stringify({ decisions: entries, undecided });
  return `${header}\n\`\`\`json\n${body}\n\`\`\``;
}
