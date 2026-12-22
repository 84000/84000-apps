import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { card, seedPassageThread, SEEDED } from './support/comments.fixture';
import { db, passageByLabel } from './support/db';
import { expect, test as base } from './support/fixtures';
import { accessToken, GRAPHQL_URL } from './support/glossary';
import { TEST_WORK } from './support/local-stack';

// The landing page's Mentions tab, on the test work (toh90001, unpublished,
// restored before each test). toh251 is published.

const INVALID_LINKS_QUERY =
  'query GetInvalidLinks($refresh: Boolean) { invalidLinks(refresh: $refresh) { links { work { uuid } } } }';

const test = base.extend<{ ids: { w251: string; title: string } }>({
  // eslint-disable-next-line no-empty-pattern
  ids: async ({}, use) => {
    const { data: toh } = await db()
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', 'toh251')
      .single()
      .throwOnError();
    const { data: work } = await db()
      .from('works')
      .select('title')
      .eq('uuid', TEST_WORK.uuid)
      .single()
      .throwOnError();
    await use({ w251: toh.work_uuid as string, title: work.title as string });
  },
});

// ------------------------------------------------------------------ seeding

const attr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** A mention, as the editor's shared node serializes it in a comment body. */
const mention = (entity: string, linkType: string, label: string) => {
  const id = randomUUID();
  return (
    `<span class="mention-container" data-type="mention" data-items="${attr(
      JSON.stringify([{ uuid: id, entity, linkType, displayText: label }]),
    )}"><a class="mention-link" type="mention" uuid="${id}" entity="${entity}" ` +
    `entity-type="${linkType}" href="/entity/${linkType}/${entity}" ` +
    `target="_blank" rel="noreferrer noopener">${label}</a></span>`
  );
};

/** An open pending thread on the test work that mentions toh251. */
const seedPendingToPublished = (w251: string) =>
  seedPassageThread('1.60', {
    body: `Link to ${mention(w251, 'work', 'Toh 251')}`,
    tags: ['pending'],
  });

/** Writes an annotation over a passage's first 8 characters. */
const annotate = async (
  passage: { uuid: string; content: string },
  type: string,
  content: (text: string) => Record<string, unknown>[],
) => {
  const text = passage.content.slice(0, 8);
  await db()
    .from('passage_annotations')
    .insert({
      uuid: randomUUID(),
      passage_uuid: passage.uuid,
      type,
      content: content(text),
      start: 0,
      end: 8,
    })
    .throwOnError();
  return text;
};

// ------------------------------------------------------------------ the page

const panel = (page: Page): Locator =>
  page.getByRole('tabpanel', { name: 'Mentions' });

const filterSelect = (page: Page): Locator =>
  panel(page).getByRole('combobox', { name: 'Filter works' });

const openMentions = async (page: Page) => {
  await page.goto('/translations/editor?view=mentions');
  await expect(
    panel(page).getByRole('columnheader', { name: 'Target published' }),
  ).toBeVisible({ timeout: 60_000 });
};

/** Runs the invalid-link check again from the page and waits for it. */
const refreshInvalid = async (page: Page) => {
  const done = page.waitForResponse(
    (r) => r.request().postDataJSON()?.operationName === 'GetInvalidLinks',
    { timeout: 120_000 },
  );
  await panel(page)
    .getByRole('button', { name: 'Refresh invalid links' })
    .click();
  expect((await done).ok()).toBe(true);
};

/** How many invalid links the server finds in a work, checked again. */
const invalidCountFromApi = async (page: Page, workUuid: string) => {
  const response = await page.request.post(GRAPHQL_URL, {
    headers: {
      authorization: `Bearer ${await accessToken()}`,
      'x-84000-content-source': 'draft',
    },
    data: { query: INVALID_LINKS_QUERY, variables: { refresh: true } },
    timeout: 120_000,
  });
  expect(response.ok()).toBe(true);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(JSON.stringify(errors));
  const links: { work: { uuid: string } | null }[] = data.invalidLinks.links;
  return links.filter((l) => l.work?.uuid === workUuid).length;
};

const chooseFilter = async (page: Page, option: string) => {
  await filterSelect(page).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(filterSelect(page)).toContainText(option);
};

const bodyRows = (page: Page): Locator =>
  panel(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell') });

/** The table row of the work with this title. */
const rowOf = (page: Page, title: string): Locator =>
  bodyRows(page).filter({
    has: page.getByRole('cell', { name: title, exact: true }),
  });

const HEADERS = [
  'Work Title',
  'Toh',
  'Pending',
  'Target published',
  'Invalid links',
] as const;
type Header = (typeof HEADERS)[number];

/** A header's visible text, anchored at its start (resize handles add to its name). */
const headerText = (header: Header): RegExp =>
  new RegExp(`^${header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

const columnIndex = async (page: Page, header: Header): Promise<number> => {
  const names = (
    await panel(page).getByRole('columnheader').allInnerTexts()
  ).map((t) => t.trim());
  const index = names.indexOf(header);
  if (index < 0) throw new Error(`no column ${header} in ${names}`);
  return index;
};

const cellOf = async (row: Locator, header: Header): Promise<Locator> =>
  row.getByRole('cell').nth(await columnIndex(row.page(), header));

/** The number a count cell shows, or NaN while it shows none. */
const countIn = async (row: Locator, header: Header): Promise<number> => {
  const text = (await (await cellOf(row, header)).innerText()).trim();
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
};

/** A column's values, top to bottom, skipping the empty-state row. */
const columnValues = async (page: Page, header: Header): Promise<string[]> => {
  const index = await columnIndex(page, header);
  const values: string[] = [];
  for (const row of await bodyRows(page).all()) {
    if ((await row.getByRole('cell').count()) === 1) continue;
    values.push((await row.getByRole('cell').nth(index).innerText()).trim());
  }
  return values;
};

// -------------------------------------------------------------------- tests

test.describe('Mentions tab', () => {
  test.setTimeout(240_000);

  test('replaces the Pending tab with one table of works with pending comments', async ({
    page,
    ids,
  }) => {
    await page.goto('/translations/editor');
    await expect(
      page.getByRole('tab', { name: 'Pending', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('tab', { name: 'Mentions', exact: true }).click();
    await expect(page).toHaveURL(/[?&]view=mentions\b/);
    await expect(panel(page).getByRole('table')).toHaveCount(1);
    for (const header of HEADERS) {
      const column = panel(page)
        .getByRole('columnheader')
        .filter({ hasText: headerText(header) });
      await expect(column).toHaveCount(1);
      await expect(column).toBeVisible();
    }
    const row = rowOf(page, ids.title);
    await expect(row).toHaveCount(1);
    await expect(await cellOf(row, 'Toh')).toContainText('90001');
    await expect.poll(() => countIn(row, 'Pending')).toBeGreaterThan(0);
  });

  test('filters works by Target published and Invalid links, and drops a resolved link', async ({
    page,
    ids,
  }) => {
    await openMentions(page);
    const invalidBefore = await invalidCountFromApi(page, TEST_WORK.uuid);
    await page.reload();
    const row = rowOf(page, ids.title);
    await expect(row).toHaveCount(1);
    // the seed's pending comments mention no published work
    await expect.poll(() => countIn(row, 'Target published')).toBe(0);
    await expect.poll(() => countIn(row, 'Invalid links')).toBe(invalidBefore);
    const allRows = await bodyRows(page).count();

    const expectOnlyCounted = async (
      header: 'Target published' | 'Invalid links',
      empty: string,
    ) => {
      const values = (await columnValues(page, header)).map(Number);
      const shown = values.filter((v) => !Number.isNaN(v));
      for (const v of shown) expect(v, header).toBeGreaterThan(0);
      if (shown.length === 0) {
        await expect(
          panel(page).getByText(empty, { exact: true }),
        ).toBeVisible();
      }
      expect(await bodyRows(page).count()).toBeLessThanOrEqual(allRows);
    };

    await chooseFilter(page, 'Target published');
    await expect(row).toHaveCount(0);
    await expectOnlyCounted(
      'Target published',
      'No works with target published.',
    );

    await chooseFilter(page, 'Invalid links');
    await expect(row).toHaveCount(invalidBefore > 0 ? 1 : 0);
    await expectOnlyCounted('Invalid links', 'No works with invalid links.');

    await chooseFilter(page, 'All');
    await expect(row).toHaveCount(1);
    await expect(bodyRows(page)).toHaveCount(allRows);

    // a search with no match says so, and is not an error
    await panel(page).getByRole('textbox').fill('no such work zzqx');
    await expect(
      panel(page).getByText('No works.', { exact: true }),
    ).toBeVisible();
    await chooseFilter(page, 'Target published');
    await expect(
      panel(page).getByText('No works with target published.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(panel(page).getByText(/error|failed/i)).toHaveCount(0);

    // a pending comment that mentions a published work shows in the filter
    const thread = await seedPendingToPublished(ids.w251);
    await page.reload();
    await chooseFilter(page, 'Target published');
    await expect(row).toHaveCount(1);
    await expect.poll(() => countIn(row, 'Target published')).toBe(1);

    // resolved, it no longer counts after a reload
    await db()
      .from('comments')
      .update({
        resolved_at: new Date().toISOString(),
        resolved_by: '33333333-3333-3333-3333-333333333333',
      })
      .eq('uuid', thread)
      .throwOnError();
    await page.reload();
    await chooseFilter(page, 'All');
    await expect.poll(() => countIn(row, 'Target published')).toBe(0);
  });

  test('opens the work with its comments filtered to pending from a row’s title, Toh or Pending count', async ({
    page,
    ids,
  }) => {
    for (const header of ['Work Title', 'Toh', 'Pending'] as const) {
      await openMentions(page);
      await (await cellOf(rowOf(page, ids.title), header)).click();
      await expect(page).toHaveURL(
        new RegExp(`/translations/editor/${TEST_WORK.uuid}\\?`),
      );
      const url = new URL(page.url());
      expect(url.searchParams.get('commentTag'), header).toBe('pending');
      expect(url.searchParams.get('left'), header).toContain('comments');
    }
    await expect(card(page, SEEDED.t3)).toBeVisible({ timeout: 120_000 });
  });

  test('lists a work’s invalid links in a dialog, each linking to its passage', async ({
    page,
    ids,
  }) => {
    const p140 = await passageByLabel('1.40');
    const p141 = await passageByLabel('1.41');
    // a mention of a passage that does not exist
    const gone = await annotate(p140, 'mention', (text) => [
      { uuid: randomUUID() },
      { type: 'passage' },
      { text },
    ]);
    // toh90001 has 16 folio sides, so the 17th is past its end
    await annotate(p141, 'deprecated-internal-link', () => [
      { 'link-text': '[F.9.a]' },
      { href: '/source/toh90001/folio/17' },
    ]);

    await openMentions(page);
    await refreshInvalid(page);
    await rowOf(page, ids.title)
      .getByRole('button', { name: /^Show invalid links in / })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const entry140 = dialog.getByRole('row').filter({ hasText: gone });
    await expect(entry140.first()).toContainText('1.40');
    const entry141 = dialog.getByRole('row').filter({ hasText: '[F.9.a]' });
    await expect(entry141.first()).toContainText('1.41');
    await expect(entry141.first()).toContainText('/source/toh90001/folio/17');

    for (const passage of [p140, p141]) {
      const link = dialog.locator(`a[href="/entity/passage/${passage.uuid}"]`);
      await expect(link.first()).toBeVisible();
      const response = await page.request.get(
        `/entity/passage/${passage.uuid}`,
        { maxRedirects: 0 },
      );
      expect(response.status()).toBeGreaterThanOrEqual(300);
      expect(response.status()).toBeLessThan(400);
      expect(response.headers()['location']).toContain(
        `/translations/editor/${TEST_WORK.uuid}`,
      );
    }
  });
});
