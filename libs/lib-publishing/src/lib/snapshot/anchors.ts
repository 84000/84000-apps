export {
  MIN_ANCHOR_HEX,
  makeAnchors,
} from '@eightyfourthousand/data-access/read';

/** The anchor a snapshot line starts with, e.g. `p-df68f324` from `[p-df68f324 1.2] …`. */
export const anchorOfLine = (line: string): string | null =>
  /^\[([a-z]-[0-9a-f]+)[\s\]]/.exec(line)?.[1] ?? null;
