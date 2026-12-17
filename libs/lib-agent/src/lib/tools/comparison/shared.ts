/**
 * The MCP App resource that renders the comparison view. A contract with the
 * server that serves it: the comparison tools name it in `_meta.ui`.
 */
export const COMPARISON_RESOURCE_URI = 'ui://comparison/app.html';

/** Names of the comparison tools, for clients that call them by name. */
export const COMPARISON_TOOL_NAMES = {
  /** Model-visible; opens the view on a comparison set. */
  open: 'open-comparison',
  /** App-only; loads the Tibetan of the set's Degé folio references. */
  readFolios: 'read-comparison-folios',
} as const;

/** The most items one comparison set may hold. */
export const COMPARISON_MAX_ITEMS = 50;

/** The most columns one comparison set may declare. */
export const COMPARISON_MAX_COLUMNS = 4;

/** The most actions one comparison set may offer. */
export const COMPARISON_MAX_ACTIONS = 6;

/** The fewest and most options one options cell may hold. */
export const COMPARISON_MIN_OPTIONS = 2;
export const COMPARISON_MAX_OPTIONS = 5;

/** The most fields one item may list. */
export const COMPARISON_MAX_FIELDS = 20;

/** The most folio references one set can hold: one per cell. */
export const COMPARISON_MAX_FOLIOS =
  COMPARISON_MAX_ITEMS * COMPARISON_MAX_COLUMNS;
