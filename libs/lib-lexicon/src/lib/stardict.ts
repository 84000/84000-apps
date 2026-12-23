import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { DefinitionType } from './plain-text';

export type StarDictEntry = {
  headword: string;
  definition: string;
  type: DefinitionType;
};
/** A `.syn` record: another headword for the entry at `entry`. */
export type StarDictKey = { key: string; entry: number };
export type StarDict = {
  entries: StarDictEntry[];
  keys: StarDictKey[];
  /** SHA-256 of each file, by file name. */
  checksums: Record<string, string>;
};

const MAGIC = "StarDict's dict ifo file";
const NUL = 0;

/** Fails on bytes that aren't UTF-8, and keeps a byte order mark as text. */
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const decode = (bytes: Uint8Array, what: string): string => {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new Error(`${what} is not valid UTF-8`);
  }
};

const isType = (type: string): type is DefinitionType =>
  type === 'h' || type === 'm';

const readHeader = (bytes: Uint8Array, name: string) => {
  const [magic, ...lines] = decode(bytes, name)
    .replace(/^\ufeff/, '')
    .split(/\r?\n/);
  if (magic.trim() !== MAGIC) throw new Error(`${name} is not a StarDict .ifo`);
  const fields = new Map(
    lines.map((line) => {
      const [field, ...value] = line.split('=');
      return [field.trim(), value.join('=').trim()];
    }),
  );
  const count = (field: string): number | undefined => {
    const value = fields.get(field);
    if (value === undefined) return undefined;
    if (!/^\d+$/.test(value)) throw new Error(`${name}: ${field} is ${value}`);
    return Number(value);
  };
  if ((count('idxoffsetbits') ?? 32) !== 32) {
    throw new Error(`${name}: 64-bit offsets are not supported`);
  }
  return {
    type: fields.get('sametypesequence'),
    wordcount: count('wordcount'),
    idxfilesize: count('idxfilesize'),
    synwordcount: count('synwordcount') ?? 0,
  };
};

/** Records of a NUL-terminated word followed by big-endian 32-bit numbers. */
const readRecords = (bytes: Buffer, numbers: number, name: string) => {
  const records: { word: string; values: number[] }[] = [];
  let at = 0;
  while (at < bytes.length) {
    const end = bytes.indexOf(NUL, at);
    const next = end + 1 + numbers * 4;
    if (end < 0 || next > bytes.length) {
      throw new Error(`${name} ends inside record ${records.length}`);
    }
    records.push({
      word: decode(bytes.subarray(at, end), `${name} record ${records.length}`),
      values: Array.from({ length: numbers }, (_, i) =>
        bytes.readUInt32BE(end + 1 + i * 4),
      ),
    });
    at = next;
  }
  return records;
};

const expectCount = (what: string, found: number, expected?: number) => {
  if (found !== expected) {
    throw new Error(
      `${what}: the .ifo says ${expected}, the file has ${found}`,
    );
  }
};

/**
 * One entry's text. Without `sametypesequence`, each slice of the `.dict`
 * opens with its own type byte. A trailing NUL ends the text and isn't in it.
 */
const readDefinition = (
  slice: Buffer,
  sharedType: string | undefined,
  what: string,
): Pick<StarDictEntry, 'definition' | 'type'> => {
  const type = sharedType ?? String.fromCharCode(slice[0] ?? NUL);
  if (!isType(type)) {
    throw new Error(`${what} has unsupported type ${JSON.stringify(type)}`);
  }
  const start = sharedType ? 0 : 1;
  const end = slice.at(-1) === NUL ? slice.length - 1 : slice.length;
  const text = slice.subarray(start, Math.max(start, end));
  if (text.includes(NUL)) throw new Error(`${what} holds more than one field`);
  return { definition: decode(text, what), type };
};

/**
 * Reads a StarDict bundle from its `.ifo` and the files beside it. Anything
 * that doesn't add up throws: a wrong offset would otherwise store the wrong
 * text without a sign.
 */
export const readStarDict = (ifoPath: string): StarDict => {
  if (!ifoPath.endsWith('.ifo')) throw new Error(`${ifoPath} is not an .ifo`);
  const base = ifoPath.slice(0, -'.ifo'.length);
  const checksums: Record<string, string> = {};
  const read = (extension: string): Buffer => {
    const bytes = readFileSync(base + extension);
    checksums[basename(base) + extension] = createHash('sha256')
      .update(bytes)
      .digest('hex');
    return bytes;
  };

  const header = readHeader(read('.ifo'), basename(ifoPath));
  if (header.type !== undefined && !isType(header.type)) {
    throw new Error(`unsupported sametypesequence ${header.type}`);
  }

  const idx = read('.idx');
  expectCount('idxfilesize', idx.length, header.idxfilesize);
  const index = readRecords(idx, 2, '.idx');
  expectCount('wordcount', index.length, header.wordcount);

  const compressed = existsSync(`${base}.dict.dz`);
  if (compressed && existsSync(`${base}.dict`)) {
    throw new Error('found both a .dict and a .dict.dz');
  }
  const dict = compressed ? gunzipSync(read('.dict.dz')) : read('.dict');
  const entries = index.map(({ word, values: [offset, size] }, position) => {
    if (offset + size > dict.length) {
      throw new Error(`entry ${position} points outside the .dict`);
    }
    const slice = dict.subarray(offset, offset + size);
    return {
      headword: word,
      ...readDefinition(slice, header.type, `entry ${position}`),
    };
  });

  const syn = existsSync(`${base}.syn`)
    ? readRecords(read('.syn'), 1, '.syn')
    : [];
  expectCount('synwordcount', syn.length, header.synwordcount);
  const keys = syn.map(({ word, values: [entry] }, position) => {
    if (entry >= entries.length) {
      throw new Error(
        `.syn record ${position} names entry ${entry}, which is missing`,
      );
    }
    return { key: word, entry };
  });

  return { entries, keys, checksums };
};
