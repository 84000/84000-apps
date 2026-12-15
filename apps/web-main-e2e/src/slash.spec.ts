import type { Page } from '@playwright/test';
import {
  annotationsOf,
  coveredText,
  passageByLabel,
  passageByUuid,
  type StoredPassage,
  workPassages,
} from './support/db';
import {
  caretAtEnd,
  openEditor,
  row,
  save,
  slashCommand,
  slashMenuItems,
} from './support/editor';
import { expect, test } from './support/fixtures';
import { restoreTestWork } from './support/local-stack';

/** The entries every tab offers, in order. */
const ENTRIES = [
  'Text',
  'Passage',
  'Heading 1',
  'Heading 2',
  'Heading 3',
  'Mention',
  'Bullet List',
  'Numbered List',
  'Quote',
];

/**
 * A passage's top-level blocks on screen. Checked in the editor: the save
 * drops an empty paragraph, so stored rows can't show one left behind.
 */
const blocks = (page: Page, uuid: string) =>
  row(page, uuid).locator('.ProseMirror > *');

/** The rows of the right panel's open tab, in order. */
const rightRows = (page: Page) =>
  page.locator('[data-panel="right"] [data-stack-passage]:visible');

/** Every entry, with a tab's typed passage entries after Passage. */
const withTypes = (types: string[]) => [
  ...ENTRIES.slice(0, 2),
  ...types,
  ...ENTRIES.slice(2),
];
const FRONT_TYPES = ['Acknowledgment', 'Introduction', 'Summary'];
const TRANSLATION_TYPES = [
  'Appendix',
  'Colophon',
  'Homage',
  'Prelude',
  'Prologue',
  'Translation',
];

/** Opens a tab with the caret on a new empty paragraph at the end of a passage. */
const freshIn = async (
  page: Page,
  open: Parameters<typeof openEditor>[1],
  uuid: string,
) => {
  await openEditor(page, open);
  await caretAtEnd(page, uuid);
  await page.keyboard.press('Enter');
};

/** Opens 1.12 with the caret on a new empty paragraph at its end. */
const fresh = async (page: Page, uuid: string) => {
  await openEditor(page, { main: { tab: 'translation', hash: uuid } });
  await caretAtEnd(page, uuid);
  await page.keyboard.press('Enter');
};

/** Picks a slash item, types into the block, saves, and checks the rows. */
const insertAndCheck = async (
  page: Page,
  twelve: StoredPassage,
  [query, item, expected]: readonly [string, string, readonly string[]],
) => {
  await fresh(page, twelve.uuid);
  await slashCommand(page, query, item);
  await page.keyboard.type('Slash entry.');
  await save(page);
  const stored = await passageByUuid(twelve.uuid);
  expect(stored?.content).toBe(`${twelve.content}Slash entry.`);
  const blocks = (await annotationsOf(twelve.uuid))
    .filter((a) => coveredText(stored ?? twelve, a) === 'Slash entry.')
    .map((a) => {
      const level = JSON.stringify(a.content).match(/"(h\d)"/);
      return level ? `${a.type}:${level[1]}` : a.type;
    })
    .sort();
  expect(blocks).toEqual(expected);
};

test.describe('Slash menu', () => {
  test('ED-SLH-01 Slash menu entries', async ({ page }) => {
    test.setTimeout(240_000);
    const twelve = await passageByLabel('1.12');

    await fresh(page, twelve.uuid);
    await page.keyboard.type('/');
    await expect(slashMenuItems(page)).toHaveText(withTypes(TRANSLATION_TYPES));
    await page.keyboard.type('head');
    await expect(slashMenuItems(page)).toHaveText([
      'Heading 1',
      'Heading 2',
      'Heading 3',
    ]);

    // Passage and Mention are checked by ED-STR-01 and ED-ANN-03, and by the
    // tests below in Endnotes and Abbreviations.
    for (const entry of [
      ['heading', 'Heading 1', ['heading:h1']],
      ['heading', 'Heading 2', ['heading:h2']],
      ['heading', 'Heading 3', ['heading:h3']],
      ['quote', 'Quote', ['blockquote', 'paragraph']],
    ] as const) {
      await test.step(entry[1], async () => {
        restoreTestWork();
        await insertAndCheck(page, twelve, entry);
      });
    }
  });

  test('ED-SLH-01 Entries by tab', async ({ page }) => {
    const summary = await passageByLabel('s.1');
    const note = await passageByLabel('n.9');
    const abbreviation = (await workPassages()).find(
      (p) => p.type === 'abbreviations',
    );
    expect(abbreviation).toBeDefined();

    for (const [name, open, uuid, expected] of [
      [
        'Front',
        { main: { tab: 'front' } },
        summary.uuid,
        withTypes(FRONT_TYPES),
      ],
      ['Endnotes', { right: { tab: 'endnotes' } }, note.uuid, ENTRIES],
      [
        'Abbreviations',
        { right: { tab: 'abbreviations' } },
        abbreviation?.uuid ?? '',
        ENTRIES,
      ],
    ] as const) {
      await test.step(name, async () => {
        await freshIn(page, open, uuid);
        await page.keyboard.type('/');
        await expect(slashMenuItems(page)).toHaveText(expected);
      });
    }
  });

  test('ED-SLH-01 Passage adds an endnote', async ({ page }) => {
    const note = await passageByLabel('n.9');
    const next = await passageByLabel('n.10');
    await freshIn(page, { right: { tab: 'endnotes' } }, note.uuid);
    const count = await rightRows(page).count();
    const lines = await blocks(page, note.uuid).count();

    await slashCommand(page, 'passage', 'Passage');
    await expect(rightRows(page)).toHaveCount(count + 1);
    // The empty line Passage was chosen on is not left behind.
    await expect(blocks(page, note.uuid)).toHaveCount(lines - 1);
    await page.keyboard.type('A new note.');
    await save(page);

    const added = (await workPassages()).find(
      (p) => p.type === 'endnotes' && p.content === 'A new note.',
    );
    expect(added).toMatchObject({ label: 'n.10' });
    expect(added?.sort).toBeGreaterThan(note.sort);
    // The save shifts the notes after the new one, so read the old n.10 again.
    const moved = await passageByUuid(next.uuid);
    expect(added?.sort).toBeLessThan(moved?.sort ?? -Infinity);
    expect(moved?.label).toBe('n.11');
    expect((await passageByUuid(note.uuid))?.content).toBe(note.content);
  });

  test('ED-SLH-01 Passage adds an abbreviation', async ({ page }) => {
    const passages = await workPassages();
    const entries = passages.filter((p) => p.type === 'abbreviations');
    // The tab also draws its header row.
    const tabRows = passages.filter((p) =>
      ['abbreviations', 'abbreviationsHeader'].includes(p.type),
    ).length;
    const first = entries[0];
    await freshIn(page, { right: { tab: 'abbreviations' } }, first.uuid);
    const lines = await blocks(page, first.uuid).count();

    await slashCommand(page, 'passage', 'Passage');
    await expect(rightRows(page)).toHaveCount(tabRows + 1);
    await expect(blocks(page, first.uuid)).toHaveCount(lines - 1);
    // The new entry's placeholder key is selected, so typing replaces it.
    await page.keyboard.type('Z');
    await save(page);

    const added = (await workPassages()).find(
      (p) =>
        p.type === 'abbreviations' && !entries.some((e) => e.uuid === p.uuid),
    );
    expect(added?.content).toBe('ZAbbreviation');
    expect(added?.sort).toBeGreaterThan(first.sort);
    // The save shifts the entries after the new one, so read the next again.
    const second = await passageByUuid(entries[1].uuid);
    expect(added?.sort).toBeLessThan(second?.sort ?? -Infinity);
    const covered = async (type: string) =>
      (await annotationsOf(added?.uuid ?? ''))
        .filter((a) => a.type === type)
        .map((a) => coveredText(added ?? first, a));
    expect(await covered('abbreviation')).toEqual(['Z']);
    expect(await covered('has-abbreviation')).toEqual(['Abbreviation']);
    expect((await passageByUuid(first.uuid))?.content).toBe(first.content);
  });

  test('ED-SLH-01 Typed passage entries', async ({ page }) => {
    const twelve = await passageByLabel('1.12');
    const thirteen = await passageByLabel('1.13');
    const before = await workPassages();

    await fresh(page, twelve.uuid);
    await slashCommand(page, 'colophon', 'Colophon');
    await page.keyboard.type('A new colophon.');
    await save(page);

    const after = await workPassages();
    const added = after.find((p) => !before.some((b) => b.uuid === p.uuid));
    expect(added).toMatchObject({
      type: 'colophon',
      label: '1.13',
      content: 'A new colophon.',
    });
    const order = after.map((p) => p.uuid);
    expect(order.indexOf(added?.uuid ?? '')).toBe(
      order.indexOf(twelve.uuid) + 1,
    );
    expect((await passageByUuid(thirteen.uuid))?.label).toBe('1.14');
  });

  test('ED-SLH-01 List entries', async ({ page }) => {
    test.setTimeout(240_000);
    const twelve = await passageByLabel('1.12');
    for (const entry of [
      ['bullet', 'Bullet List', ['list', 'list-item']],
      ['numbered', 'Numbered List', ['list', 'list-item']],
    ] as const) {
      await test.step(entry[1], async () => {
        restoreTestWork();
        await insertAndCheck(page, twelve, entry);
      });
    }
  });

  test('ED-SLH-01 Text entry', async ({ page }) => {
    // DEV-855: Text used to leave the typed "/text" in the passage.
    const twelve = await passageByLabel('1.12');
    await insertAndCheck(page, twelve, ['text', 'Text', ['paragraph']]);
  });
});
