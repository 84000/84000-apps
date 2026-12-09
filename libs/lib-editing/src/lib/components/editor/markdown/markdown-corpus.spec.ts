import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  checkMarkdownRoundTrip,
  hasMarkdownChanges,
  saveMarkdown,
  type MarkdownFallbackReason,
} from './markdown-codec';
import { formatMarkdown } from './markdown-format';
import { editTextNodes, mountMarkdown } from './markdown-editing.fixture';

/**
 * Round-trips a corpus of policies through the markdown subset.
 *
 * By default the corpus is the vendored fixtures and every file's outcome is
 * pinned, so a change to the extension set that changes which policies
 * open rich fails here. With POLICY_CORPUS_DIR set, it walks that directory
 * instead and reports, without failing on fallbacks -- see
 * src/fixtures/policies/README.md for the local run against a mirror of the
 * production policies.
 */

/** `round-trips`, or why the source falls back to raw markdown. */
type Outcome = 'round-trips' | MarkdownFallbackReason;

const FIXTURES = join(__dirname, '../../../../fixtures/policies');

const EXPECTED: Record<string, Outcome> = {
  'seed/shared-policies/uncertainty.md': 'round-trips',
  'seed/text-critical-guidelines/III.i-consult-other-versions.md':
    'round-trips',
  'seed/translator-guidelines/IV.A-spelling.md': 'round-trips',
  'seed/translator-guidelines/IV.G-mantras-and-dharanis.md': 'round-trips',
  'synthetic/rich.md': 'round-trips',
  'synthetic/nested-ordered.md': 'round-trips',
  'synthetic/task-list.md': 'round-trips',
  'synthetic/code-emphasis.md': 'round-trips',
  // Brackets that are not a task marker stay text in a bullet.
  'synthetic/bracket-bullets.md': 'round-trips',
  // Respelled by Prettier: padded, and written with _ and **.
  'synthetic/table-unpadded.md': 'round-trips',
  'synthetic/underscore-emphasis.md': 'round-trips',
  'synthetic/asterisk-emphasis.md': 'round-trips',
  // Prettier keeps an escape the markdown needs.
  'synthetic/escaped-character.md': 'round-trips',
  // Its two-space hard break is saved as a backslash.
  'synthetic/soft-wraps.md': 'not-identical',
  // A GFM autolink is written back as [url](url).
  'synthetic/bare-url.md': 'not-identical',
  // Raw HTML is dropped by the parser.
  'synthetic/html.md': 'not-identical',
  // Images have no node in the subset: unsupported.
  'synthetic/image.md': 'unsupported',
};

const markdownFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .filter((path) => path !== 'README.md')
    .sort();

/** The first line that differs, to show why a policy falls back. */
const firstDifference = (source: string, serialized: string) => {
  const a = source.split('\n');
  const b = serialized.split('\n');
  const line = a.findIndex((text, index) => text !== b[index]);
  const at = line === -1 ? a.length : line;
  return `line ${at + 1}: ${JSON.stringify(a[at])} -> ${JSON.stringify(b[at])}`;
};

const run = (dir: string) =>
  Promise.all(
    markdownFiles(dir).map(async (path) => {
      const source = readFileSync(join(dir, path), 'utf8');
      return { path, source, ...(await checkMarkdownRoundTrip(source)) };
    }),
  );

type Results = Awaited<ReturnType<typeof run>>;

/** The guard's invariants, which hold for every source in any corpus. */
const expectGuardInvariants = async (results: Results) => {
  for (const { path, source, ok, serialized } of results) {
    // Rich editing only when the save is the source as Prettier formats it.
    const formatted = await formatMarkdown(source);
    if (ok) {
      expect({ path, serialized }).toEqual({ path, serialized: formatted });
    }
    // An untouched document in Prettier's form is never written.
    if (ok && source === formatted) {
      expect({ path, write: hasMarkdownChanges(serialized, source) }).toEqual({
        path,
        write: false,
      });
    }
  }
};

const EDIT = ' edited';

/**
 * Edits every wrapped line of every policy that opens in the rich editor, the
 * way typing does, and returns how many lines it edited. Each edit must change
 * only its own line: a soft break must not come back as a hard break, or move.
 */
const expectEditsKeepLines = async (results: Results) => {
  let edits = 0;
  for (const { path, source, ok, serialized } of results) {
    if (!ok) {
      continue;
    }
    const editor = mountMarkdown(source);
    edits += editTextNodes(editor, (text) =>
      text.includes('\n') ? text.replace('\n', `${EDIT}\n`) : null,
    );
    const { markdown, exact } = await saveMarkdown(editor.getJSON());
    editor.destroy();

    const before = serialized.split('\n');
    const after = markdown.split('\n');
    const changed = after.flatMap((line, index) =>
      line === before[index] ? [] : [{ line: index + 1, text: line }],
    );
    expect({ path, exact, lines: after.length }).toEqual({
      path,
      exact: true,
      lines: before.length,
    });
    for (const { line, text } of changed) {
      expect({ path, line, text: text.replace(EDIT, '') }).toEqual({
        path,
        line,
        text: before[line - 1],
      });
    }
  }
  return edits;
};

const corpusDir = process.env['POLICY_CORPUS_DIR'];

(corpusDir ? describe.skip : describe)('markdown fixture corpus', () => {
  let results: Results = [];
  beforeAll(async () => {
    results = await run(FIXTURES);
  });

  it('has an expected outcome for every fixture', () => {
    expect(results.map(({ path }) => path)).toEqual(
      Object.keys(EXPECTED).sort(),
    );
  });

  it('round-trips or falls back, for the reason pinned', () => {
    const outcomes = Object.fromEntries(
      results.map((result) => [
        result.path,
        result.ok ? 'round-trips' : result.reason,
      ]),
    );
    expect(outcomes).toEqual(EXPECTED);
  });

  it('holds the guard invariants', () => expectGuardInvariants(results));

  it('keeps soft and hard breaks where they are through an edit', async () => {
    expect(await expectEditsKeepLines(results)).toBeGreaterThan(0);
  });
});

(corpusDir ? describe : describe.skip)('markdown corpus report', () => {
  it('reports how many policies fall back', async () => {
    const results = await run(corpusDir as string);
    const fallbacks = results.flatMap((result) =>
      result.ok
        ? []
        : [
            `${result.path}\n      ${result.reason}` +
              (result.serialized === null
                ? ''
                : `: ${firstDifference(result.source, result.serialized)}`),
          ],
    );
    console.log(
      [
        `Policy corpus: ${corpusDir}`,
        `  total:       ${results.length}`,
        `  round-trip:  ${results.length - fallbacks.length}`,
        `  fall back:   ${fallbacks.length}`,
        ...fallbacks.map((path) => `    ${path}`),
      ].join('\n'),
    );
    expect(results.length).toBeGreaterThan(0);
    await expectGuardInvariants(results);
    await expectEditsKeepLines(results);
  });
});
