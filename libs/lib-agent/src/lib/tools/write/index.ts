import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';

import { createApplySharedEditsTool } from './apply-shared-edits';
import { createApplyWorkEditsTool } from './apply-work-edits';

/**
 * Write tools mutate studio data. Each handler performs its own permission
 * check (via `requirePermission`) before mutating, so this is defense in depth
 * on top of any role gating applied where the tools are registered.
 */
export function createWriteTools(client: DataClient): McpToolDefinition[] {
  return [createApplyWorkEditsTool(client), createApplySharedEditsTool(client)];
}

export { createApplySharedEditsTool } from './apply-shared-edits';
export { createApplyWorkEditsTool } from './apply-work-edits';
