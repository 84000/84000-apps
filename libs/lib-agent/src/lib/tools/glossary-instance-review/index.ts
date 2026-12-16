import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { createOpenGlossaryInstanceReviewTool } from './open';
import {
  createReadGlossaryInstanceReviewTool,
  createSaveGlossaryInstanceReviewTool,
} from './read-save';
import { createSuggestGlossaryInstancesTool } from './suggest';

/**
 * The glossary-instance review tools. `open-glossary-instance-review` and
 * `suggest-glossary-instances` are for the model; read and save are app-only.
 * Only the editor decides: no model-visible tool takes a decision or a note.
 * A server listing these also serves
 * {@link createGlossaryInstanceReviewResource}.
 */
export function createGlossaryInstanceReviewTools(
  client: DataClient,
  // The verified account, for the studio route's uniform signature; the
  // decisions in a saved document are the app's record of who decided.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  userId: string,
): McpToolDefinition[] {
  return [
    createOpenGlossaryInstanceReviewTool(client),
    createSuggestGlossaryInstancesTool(client),
    createReadGlossaryInstanceReviewTool(client),
    createSaveGlossaryInstanceReviewTool(client),
  ];
}

export {
  GLOSSARY_INSTANCE_REVIEW_APP_TOOL_META,
  GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI,
  GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES,
  createGlossaryInstanceReviewResource,
} from './shared';
