/** Delimiters a translator's text table may use, in the order they win a tie. */
const DELIMITERS = [',', '\t', ';'] as const;

/** Count `delimiter` outside quotes in the first record of `text`. */
function countInFirstRecord(text: string, delimiter: string): number {
  let count = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c === delimiter) count++;
  }
  return count;
}

/** The delimiter the header line uses most: comma, tab or semicolon. */
export function detectDelimiter(text: string): string {
  let best: string = DELIMITERS[0];
  let most = 0;
  for (const d of DELIMITERS) {
    const n = countInFirstRecord(text, d);
    if (n > most) {
      best = d;
      most = n;
    }
  }
  return best;
}

/**
 * Rows of a delimited text table (RFC 4180): quoted fields may hold the
 * delimiter, line breaks and doubled quotes. A byte-order mark is dropped.
 */
export function parseDelimited(source: string, delimiter?: string): string[][] {
  const text = source.replace(/^\uFEFF/, '');
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (c === '"') quoted = false;
      else field += c;
      i++;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === d) endField();
    else if (c === '\r' && text[i + 1] === '\n') {
      endRow();
      i++;
    } else if (c === '\n' || c === '\r') endRow();
    else field += c;
    i++;
  }
  if (quoted) throw new Error('Malformed table: a quoted field is not closed.');
  if (field !== '' || row.length > 0) endRow();
  return rows;
}
