/**
 * Names of the MCP tools the comparison view meets. A mirror of lib-agent's
 * `COMPARISON_TOOL_NAMES`: the bundle must not import
 * `@eightyfourthousand/lib-agent`, which pulls in server code.
 * `tool-names.spec.ts` keeps the two equal.
 */
export const COMPARISON_TOOL_NAMES = {
  open: 'open-comparison',
  readFolios: 'read-comparison-folios',
} as const;
