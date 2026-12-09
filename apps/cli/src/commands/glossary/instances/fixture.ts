import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run as eft } from '../../../cli';

export type Term = {
  uuid: string;
  anchor: string;
  english: string;
  alternatives?: string;
  glossMode?: string | null;
};
export type Passage = {
  uuid: string;
  anchor: string;
  content: string;
  /** What anchors.tsv records for it: `1.1` and `translation` unless given. */
  label?: string;
  type?: string;
};

export const nature: Term = {
  uuid: 'u-nat',
  anchor: 'g-nat',
  english: 'nature',
};
export const mind: Term = { uuid: 'u-min', anchor: 'g-min', english: 'mind' };
export const death: Term = { uuid: 'u-dea', anchor: 'g-dea', english: 'death' };
export const lord: Term = {
  uuid: 'u-lor',
  anchor: 'g-lor',
  english: 'lord of death',
};

export const p1: Passage = {
  uuid: 'p-uuid-1',
  anchor: 'p-1',
  content: 'The nature of mind is clear.',
};
export const p2: Passage = {
  uuid: 'p-uuid-2',
  anchor: 'p-2',
  content: 'The lord of death came, and mind and nature stayed.',
};

/** Run `eft glossary instances <args>` in-process. */
export const call = (args: string[]) => {
  let stdout = '';
  let stderr = '';
  const status = eft(['glossary', 'instances', ...args], {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    now: () => Date.UTC(2026, 11, 8, 10, 0, 0),
  });
  return { status, stdout, stderr };
};

const lines = (rows: unknown[]) =>
  rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

/**
 * Write an unpacked snapshot into `snap`, which the layout puts at
 * `<root>/cache/work/toh1/<generated>/toh1`. `instances` are rows of
 * `annotations/glossary-instances.tsv` and `annotations` of
 * `annotations/annotations.jsonl`.
 */
export const writeSnapshot = (
  snap: string,
  terms: Term[],
  passages: Passage[],
  instances: string[] = [],
  annotations: object[] = [],
) => {
  mkdirSync(join(snap, 'raw'), { recursive: true });
  mkdirSync(join(snap, 'annotations'), { recursive: true });
  writeFileSync(join(snap, 'raw/glossary.jsonl'), lines(terms));
  writeFileSync(
    join(snap, 'raw/passages.jsonl'),
    lines(
      passages.map(({ uuid, anchor, content }) => ({ uuid, anchor, content })),
    ),
  );
  writeFileSync(
    join(snap, 'anchors.tsv'),
    'anchor\tuuid\tkind\tlabel\ttype\n' +
      passages
        .map(
          (p) =>
            `${p.anchor}\t${p.uuid}\tpassage\t${p.label ?? '1.1'}\t${p.type ?? 'translation'}`,
        )
        .join('\n') +
      '\n',
  );
  writeFileSync(
    join(snap, 'annotations/glossary-instances.tsv'),
    ['term\tterm_en\tpassage\tlabel\tstart\tend\ttext\tuuid', ...instances]
      .join('\n')
      .concat('\n'),
  );
  writeFileSync(
    join(snap, 'annotations/annotations.jsonl'),
    annotations.length ? lines(annotations) : '',
  );
};

export type Summary = {
  skipped: {
    rejected: number;
    terms: { term: string; english: string; reason: string }[];
  };
  glossMode: { available: boolean; marked: number };
  rejections: {
    file: string;
    remembered: number;
    applied: number;
    lapsed: number;
  };
  byTerm: { term: string; found: number }[];
};
export type Candidate = {
  id: string;
  term: string;
  text: string;
  start: number;
};

export const readText = (...p: string[]) => readFileSync(join(...p), 'utf8');

/** What `find` wrote into `out`. */
export const read = (out: string) => ({
  summary: JSON.parse(readText(out, 'summary.json')) as Summary,
  candidates: readText(out, 'candidates.jsonl')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Candidate),
});

export const ids = (candidates: Candidate[]) => candidates.map((c) => c.id);

/** Run `find` on `snap` into `out`, and read what it wrote. */
export const find = (snap: string, out: string, ...extra: string[]) => {
  const result = call(['find', snap, out, ...extra]);
  if (result.status !== 0) throw new Error(result.stderr);
  return { out, ...read(out) };
};

/** Write `decisions.json` into a run folder and run `ops` on it. */
export const decide = (out: string, decisions: object, ...extra: string[]) => {
  writeFileSync(join(out, 'decisions.json'), JSON.stringify(decisions));
  const result = call(['ops', out, ...extra]);
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
};
