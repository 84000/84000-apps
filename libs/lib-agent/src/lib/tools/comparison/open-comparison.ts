import type { McpResourceDefinition, McpToolDefinition } from '../../types';
import { MCP_APP_MIME_TYPE } from '../harness/shared';
import { jsonResult } from '../read/util';
import { checkComparisonSet, comparisonSetShape } from './comparison-set';
import {
  COMPARISON_MAX_ACTIONS,
  COMPARISON_MAX_COLUMNS,
  COMPARISON_MAX_FIELDS,
  COMPARISON_MAX_ITEMS,
  COMPARISON_MAX_OPTIONS,
  COMPARISON_MIN_OPTIONS,
  COMPARISON_RESOURCE_URI,
  COMPARISON_TOOL_NAMES,
} from './shared';

/** Model-visible only: the view takes the set from the host, not by calling this. */
const OPEN_TOOL_META = Object.freeze({
  ui: Object.freeze({
    resourceUri: COMPARISON_RESOURCE_URI,
    visibility: Object.freeze(['model'] as const),
  }),
  'ui/resourceUri': COMPARISON_RESOURCE_URI,
});

/** At most 1,800 characters; a spec holds it to that. */
export const OPEN_COMPARISON_DESCRIPTION = [
  'Open a view for the user that shows content side by side, one row per item, and lets them decide on each row. It saves nothing to the studio.',
  'Use it to show one text beside another (Tibetan beside a translation), options to choose between, two texts with their differences marked, or rows to approve.',
  `Send a set: an optional title; 1–${COMPARISON_MAX_COLUMNS} columns ({ id, label }); optional diff, two column ids whose texts are compared word by word (Tibetan by syllable); optional editable, column ids the user may edit; up to ${COMPARISON_MAX_ACTIONS} actions ({ id, label }) offered on every item; and 1–${COMPARISON_MAX_ITEMS} items.`,
  `An item has your unique id, an optional label and note, cells keyed by column id, up to ${COMPARISON_MAX_FIELDS} fields ({ label, value }) and an optional suggestion ({ action, option, reason }).`,
  `A cell is one of: { text, label?, marks? } (marks: phrases to highlight); { folio, label? }; or { options: [{ id, label?, text, note? }] }, ${COMPARISON_MIN_OPTIONS}–${COMPARISON_MAX_OPTIONS} options, at most one options cell per item.`,
  'Give Tibetan as text, or as folio, a Degé folio side the studio holds ({ toh, folio, side, volume? }, as get-translation-folios cites F.105.b), whose Tibetan the view loads itself so you need not send it.',
  'If a set is too long to send in one call, open the view in parts.',
  "The user's decisions come back as a message in the conversation.",
].join(' ');

const openedMessage = (items: number) =>
  `The comparison view is open for the user with ${items} item${items === 1 ? '' : 's'}. ` +
  'Their decisions come back as a message headed "Comparison decisions", with a JSON block of { id, action?, option?, none?, edits?, comment? } per decided item (edits maps a column id to the text the user changed) and a count of undecided ones. ' +
  "If the user says nothing appeared, this client cannot show MCP Apps (Claude Code in a terminal, for one), so the view can't be shown here: say so, suggest Claude Desktop, and carry on in the conversation instead.";

/**
 * The comparison MCP App, as the `ui://` resource the open tool links to.
 * `html` is the app's single-file bundle.
 */
export function createComparisonResource(html: string): McpResourceDefinition {
  return {
    name: 'comparison',
    uri: COMPARISON_RESOURCE_URI,
    title: 'Comparison',
    description:
      'Shows content side by side and sends the decisions back to the conversation.',
    mimeType: MCP_APP_MIME_TYPE,
    text: html,
    _meta: { ui: { prefersBorder: true } },
  };
}

/**
 * Model-visible tool opening the comparison view on a set. Validates the set
 * and returns `{ ok: true, items, message }`; it reads nothing, so the result
 * holds no Tibetan the agent did not send. A refused set returns
 * `{ ok: false, problems, message }` with `isError` set.
 */
export function createOpenComparisonTool(): McpToolDefinition {
  return {
    name: COMPARISON_TOOL_NAMES.open,
    description: OPEN_COMPARISON_DESCRIPTION,
    inputSchema: comparisonSetShape,
    annotations: {
      title: 'Open Comparison',
      readOnlyHint: true,
      openWorldHint: false,
    },
    _meta: OPEN_TOOL_META,
    handler: async (input) => {
      const checked = checkComparisonSet(input);
      if (!checked.ok) {
        return {
          ...jsonResult({
            ok: false,
            problems: checked.problems,
            message: `The comparison set was refused and nothing was shown: ${checked.problems.join(' ')}`,
          }),
          isError: true,
        };
      }
      const items = checked.set.items.length;
      return jsonResult({ ok: true, items, message: openedMessage(items) });
    },
  };
}
