import type { Page } from '@playwright/test';
import { annotationsOf, passageByLabel } from './support/db';
import {
  card,
  cards,
  cleanUpSeeded,
  clearFilter,
  hideTag,
  listedThreads,
  openComments,
  SEEDED,
  seedBibliographyThread,
  seedGlossaryThread,
  seedPassageThread,
} from './support/comments.fixture';
import { save, saveButton } from './support/editor';
import { expect, test as base } from './support/fixtures';

/** Threads these tests add to the seeded ones. */
type Added = {
  /** Deep body, the last passage (2.141). */
  deep: string;
  /** Back matter: colophon c.1 and appendix ap1.1. */
  colophon: string;
  appendix: string;
  /** An unanchored thread on colophon c.2. */
  unanchored: string;
  bibliography: string;
  glossary: string;
  /** Body 1.20, open, tagged both `pending` and `terminology`. */
  both: string;
  /** Body 1.30, resolved, tagged `pending`. */
  resolvedPending: string;
};

const test = base.extend<{ added: Added }>({
  added: async ({ seededWork }, use) => {
    void seededWork; // the work is restored before the seeding
    const added: Added = {
      deep: await seedPassageThread('2.141', { body: 'Deep' }),
      colophon: await seedPassageThread('c.1', { body: 'Colo' }),
      appendix: await seedPassageThread('ap1.1', { body: 'Appx' }),
      unanchored: await seedPassageThread('c.2', {
        body: 'Loose',
        anchored: false,
      }),
      bibliography: await seedBibliographyThread({ body: 'Biblio' }),
      glossary: await seedGlossaryThread({ body: 'Gloss' }),
      both: await seedPassageThread('1.20', {
        body: 'Both',
        tags: ['pending', 'terminology'],
      }),
      resolvedPending: await seedPassageThread('1.30', {
        body: 'Done',
        tags: ['pending'],
        resolved: true,
      }),
    };
    await use(added);
    await cleanUpSeeded();
  },
});

const { t1, t2, t3, t4, t5, t6 } = SEEDED;

/** Open threads of the seeded work, plus those `added` puts in it. */
const allOpen = (a: Added) => [
  t4,
  t1,
  a.both,
  t6,
  t3,
  a.deep,
  a.colophon,
  a.appendix,
  a.bibliography,
  a.glossary,
  t5,
  a.unanchored,
];

const sameSet = (list: string[], expected: string[]) =>
  expect([...list].sort()).toEqual([...expected].sort());

/** Waits for the list to settle on the panel's loaded state. */
const loaded = async (page: Page) => {
  await expect(page.getByText('Loading comments…')).toHaveCount(0, {
    timeout: 60_000,
  });
  await expect(cards(page).first()).toBeVisible({ timeout: 60_000 });
};

test.describe('Comments panel lists every thread in the work', () => {
  test('lists every open thread on open, in text order, with place labels', async ({
    page,
    added,
  }) => {
    await openComments(page);
    await loaded(page);
    const listed = await listedThreads(page);

    // Front matter, body, back matter, bibliography, glossary, then the
    // Unanchored section: none of which the first page of the body draws.
    expect(listed.slice(0, 10)).toEqual(allOpen(added).slice(0, 10));
    sameSet(listed.slice(10), [t5, added.unanchored]);
    // The resolved threads are not listed.
    expect(listed).not.toContain(t2);
    expect(listed).not.toContain(added.resolvedPending);

    await expect(
      page.getByText('Unanchored', { exact: false }).first(),
    ).toBeVisible();
    // Each keeps its place label.
    const label = (uuid: string) => card(page, uuid).locator('xpath=..');
    const labels: [string, string][] = [
      [t4, 's.1'],
      [t1, '1.13'],
      [added.both, '1.20'],
      [t6, '1.110'],
      [t3, '2.100'],
      [added.deep, '2.141'],
      [added.colophon, 'c.1'],
      [added.appendix, 'ap1.1'],
      [added.bibliography, 'Bibliography'],
      [added.glossary, 'Glossary'],
    ];
    for (const [uuid, text] of labels) {
      await card(page, uuid).scrollIntoViewIfNeeded();
      await expect(label(uuid)).toContainText(text);
    }
  });

  test('hide a tag lists every thread except those carrying it', async ({
    page,
    added,
  }) => {
    await openComments(page);
    await loaded(page);
    sameSet(await listedThreads(page), allOpen(added)); // probe: they are listed
    await hideTag(page, 'pending');
    // t1 carries it only on a reply, t3 on the root, `both` on the root.
    await expect(card(page, t3)).toHaveCount(0);
    const expected = allOpen(added).filter(
      (u) => ![t1, t3, added.both].includes(u),
    );
    await expect
      .poll(async () => (await listedThreads(page)).sort())
      .toEqual([...expected].sort());

    await clearFilter(page, 'pending').click();
    await expect
      .poll(async () => (await listedThreads(page)).length)
      .toBe(allOpen(added).length);
    await expect(card(page, t3)).toBeVisible();
  });

  test('deleting a thread anchored in a passage with no editor mounted removes its marks', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const host = await passageByLabel('1.3');
    const thread = await seedPassageThread('1.3', { body: 'Doomed' });
    const marksOf = async () =>
      (await annotationsOf(host.uuid)).filter(
        (a) =>
          a.type === 'comment' && JSON.stringify(a.content).includes(thread),
      );
    expect(await marksOf()).toHaveLength(1); // probe: the anchor is found
    await openComments(page);
    await loaded(page);
    await expect(async () => {
      await card(page, thread)
        .getByRole('button', { name: 'Delete', exact: true })
        .click({ timeout: 2_000 });
      await card(page, thread)
        .getByRole('button', { name: 'Confirm' })
        .click({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(card(page, thread)).toHaveCount(0);
    await expect(saveButton(page)).toBeVisible({ timeout: 15_000 });
    await save(page);
    await expect.poll(marksOf).toHaveLength(0);
  });
});
