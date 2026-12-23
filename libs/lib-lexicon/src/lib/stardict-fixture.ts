import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const record = (word: string | Uint8Array, ...numbers: number[]) => {
  const tail = Buffer.alloc(1 + numbers.length * 4);
  numbers.forEach((n, i) => tail.writeUInt32BE(n, 1 + i * 4));
  return Buffer.concat([Buffer.from(word as string), tail]);
};

export type Fixture = {
  /** Headword and definition, as text or raw bytes. */
  entries: [string | Uint8Array, string | Uint8Array][];
  keys?: [string, number][];
  /** `null` gives each entry its own type byte. */
  type?: string | null;
  compressed?: boolean;
  /** Replaces header fields, to build a bundle that doesn't add up. */
  header?: Record<string, string | number>;
};

/** Writes a StarDict bundle for a test and returns its `.ifo`. */
export const writeStarDict = (
  dir: string,
  name: string,
  { entries, keys, type = 'm', compressed, header }: Fixture,
): string => {
  mkdirSync(dir, { recursive: true });
  const base = join(dir, name);
  const slices = entries.map(([, text]) =>
    type
      ? Buffer.from(text as string)
      : Buffer.concat([
          Buffer.from('h'),
          Buffer.from(text as string),
          Buffer.from([0]),
        ]),
  );
  let offset = 0;
  const idx = Buffer.concat(
    entries.map(([word], i) => {
      const at = offset;
      offset += slices[i].length;
      return record(word, at, slices[i].length);
    }),
  );
  const dict = Buffer.concat(slices);
  const fields = {
    wordcount: entries.length,
    idxfilesize: idx.length,
    ...(keys && { synwordcount: keys.length }),
    ...(type && { sametypesequence: type }),
    ...header,
  };
  writeFileSync(
    `${base}.ifo`,
    ["StarDict's dict ifo file", 'version=2.4.2']
      .concat(Object.entries(fields).map(([k, v]) => `${k}=${v}`))
      .join('\n'),
  );
  writeFileSync(`${base}.idx`, idx);
  if (compressed) writeFileSync(`${base}.dict.dz`, gzipSync(dict));
  else writeFileSync(`${base}.dict`, dict);
  if (keys) {
    writeFileSync(
      `${base}.syn`,
      Buffer.concat(keys.map(([key, entry]) => record(key, entry))),
    );
  }
  return `${base}.ifo`;
};
