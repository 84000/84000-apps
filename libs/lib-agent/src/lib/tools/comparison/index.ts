import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { createOpenComparisonTool } from './open-comparison';
import { createReadComparisonFoliosTool } from './read-comparison-folios';

/**
 * The comparison tools: the model-visible open tool and the app-only folio
 * read. A server lists them with {@link createComparisonResource}. Neither
 * writes anything.
 */
export function createComparisonTools(client: DataClient): McpToolDefinition[] {
  return [createOpenComparisonTool(), createReadComparisonFoliosTool(client)];
}

export { createComparisonResource } from './open-comparison';
export { COMPARISON_RESOURCE_URI, COMPARISON_TOOL_NAMES } from './shared';
