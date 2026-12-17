/** One Degé folio side, cited as in `F.105.b`. */
export type FolioReference = {
  toh: string;
  volume?: number;
  folio: number;
  side: string;
};

/** One of an options cell's choices. */
export type ComparisonOption = {
  id: string;
  /** Optional; absent or empty shows no label. */
  label?: string;
  text: string;
  note?: string;
};

/** A cell given as text, with phrases to mark in it. */
export type TextCell = { text: string; label?: string; marks?: string[] };

/** A cell whose Tibetan the view loads from a Degé folio side. */
export type FolioCell = { folio: FolioReference; label?: string };

/** A cell offering options to choose between. */
export type OptionsCell = { options: ComparisonOption[]; label?: string };

/** One cell of an item: exactly one of text, folio and options. */
export type ComparisonCell = TextCell | FolioCell | OptionsCell;

/** A column, in display order. */
export type ComparisonColumn = { id: string; label: string };

/** An action the user may take on any item. */
export type ComparisonAction = { id: string; label: string };

/** The agent's suggestion for an item. */
export type ComparisonSuggestion = {
  action?: string;
  option?: string;
  reason?: string;
};

/** One row of the view: its cells by column id, and what goes with them. */
export type ComparisonItem = {
  id: string;
  label?: string;
  note?: string;
  cells: Record<string, ComparisonCell>;
  fields?: { label: string; value: string }[];
  suggestion?: ComparisonSuggestion;
};

/** What the agent sends to the comparison view. */
export type ComparisonSet = {
  title?: string;
  columns: ComparisonColumn[];
  diff?: [string, string];
  editable?: string[];
  actions?: ComparisonAction[];
  items: ComparisonItem[];
};

/** A folio reference's Tibetan, or that the source holds no such folio side. */
export type FolioLookup = { found: true; tibetan: string } | { found: false };

/** Where the view loads the Tibetan of folio references from. */
export interface FolioSource {
  /** One lookup per reference, in order. Rejects when the source is unreachable. */
  loadFolios(refs: FolioReference[]): Promise<FolioLookup[]>;
}

export const isTextCell = (cell?: ComparisonCell): cell is TextCell =>
  cell !== undefined && 'text' in cell;

export const isFolioCell = (cell?: ComparisonCell): cell is FolioCell =>
  cell !== undefined && 'folio' in cell;

export const isOptionsCell = (cell?: ComparisonCell): cell is OptionsCell =>
  cell !== undefined && 'options' in cell;

/** A reference as a reader cites it, e.g. `toh44 F.105.b` or `toh44 vol. 2 F.105.b`. */
export const formatFolioReference = ({
  toh,
  volume,
  folio,
  side,
}: FolioReference) =>
  `${toh}${volume === undefined ? '' : ` vol. ${volume}`} F.${folio}.${side}`;
