import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTEXT_CHARS, contextText, readContexts } from './contexts';

describe('contextText', () => {
  const words = (n: number, w: string) => Array(n).fill(w).join(' ');

  it('gives about CONTEXT_CHARS around the instance, cut at words', () => {
    const content = `${words(60, 'before')} MIND ${words(60, 'after')}`;
    const start = content.indexOf('MIND');
    const text = contextText(content, start, start + 4);
    expect(text).toMatch(/^…before .* MIND after .*after…$/);
    expect(text.length).toBeGreaterThan(CONTEXT_CHARS - 20);
    expect(text.length).toBeLessThanOrEqual(CONTEXT_CHARS + 2);
  });

  it('gives a short passage whole, without ellipses, soft hyphens or line breaks', () => {
    expect(contextText('The mi­nd\nis clear.', 4, 9)).toBe(
      'The mind is clear.',
    );
  });
});

describe('readContexts', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'check-contexts-'));
    mkdirSync(join(dir, 'annotations'));
    mkdirSync(join(dir, 'raw'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const instances = (rows: string[][]) =>
    writeFileSync(
      join(dir, 'annotations', 'glossary-instances.tsv'),
      [
        'term\tterm_en\tpassage\tlabel\tstart\tend\ttext\tuuid',
        ...rows.map((r) => r.join('\t')),
      ].join('\n'),
    );

  it('takes the first 3 instances in passage order', () => {
    writeFileSync(
      join(dir, 'raw', 'passages.jsonl'),
      ['p-a', 'p-b', 'p-c']
        .map((anchor) =>
          JSON.stringify({ anchor, content: `mind in ${anchor}` }),
        )
        .join('\n'),
    );
    instances([
      ['g-1', 'mind', 'p-c', '1.3', '0', '4', 'mind', 'i3'],
      ['g-1', 'mind', 'p-a', '1.1', '0', '4', 'mind', 'i1'],
      ['g-2', 'body', 'p-a', '1.1', '0', '4', 'mind', 'x'],
      ['g-1', 'mind', 'p-b', '1.2', '0', '4', 'mind', 'i2'],
      ['g-1', 'mind', 'p-b', '1.2', '5', '7', 'in', 'i2b'],
    ]);
    const index = readContexts(dir);
    expect(index.of('g-1')).toEqual([
      { passage: 'p-a', label: '1.1', text: 'mind in p-a' },
      { passage: 'p-b', label: '1.2', text: 'mind in p-b' },
      { passage: 'p-b', label: '1.2', text: 'mind in p-b' },
    ]);
    expect(index.of('g-9')).toEqual([]);
  });

  it('falls back to the instance text, in file order, without passages', () => {
    instances([
      ['g-1', 'mind', 'p-a', '1.1', '9', '13', 'mind', 'i1'],
      ['g-1', 'mind', 'p-b', '1.2', '0', '4', 'Mind', 'i2'],
    ]);
    const index = readContexts(dir);
    expect(index).toMatchObject({ instances: true, passages: false });
    expect(index.of('g-1')).toEqual([
      { passage: 'p-a', label: '1.1', text: 'mind' },
      { passage: 'p-b', label: '1.2', text: 'Mind' },
    ]);
  });

  it('says when the snapshot has no instances', () => {
    expect(readContexts(dir)).toMatchObject({ instances: false });
  });
});
