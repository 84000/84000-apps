import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';

import { createApplyImportTool } from './apply-entity-import';
import { createApplyPassageEditsTool } from './apply-passage-edits';
import { createApplySharedEditsTool } from './apply-shared-edits';
import { createApplyWorkEditsTool } from './apply-work-edits';

/**
 * Write tools mutate studio data. Each handler performs its own permission
 * check (via `requirePermission`) before mutating, so this is defense in depth
 * on top of any role gating applied where the tools are registered.
 */
export function createWriteTools(client: DataClient): McpToolDefinition[] {
  return [
    createApplyWorkEditsTool(client),
    createApplySharedEditsTool(client),
    createApplyImportTool(client),
    createApplyPassageEditsTool(client),
  ];
}

export { createApplyImportTool } from './apply-entity-import';
export { createApplyPassageEditsTool } from './apply-passage-edits';
export { createApplySharedEditsTool } from './apply-shared-edits';
export { createApplyWorkEditsTool } from './apply-work-edits';
