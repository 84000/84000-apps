import type { Locator, Page } from '@playwright/test';
import {
  card,
  cleanUpSeeded,
  clearFilter,
  hideTag,
  openComments,
  SEEDED,
  seedPassageThread,
} from './support/comments.fixture';
import { db, passageByLabel } from './support/db';
import { expect, test as base } from './support/fixtures';

// DEV-978 acceptance: mentions in the editor's comments panel. Targets are
// seeded works: toh251 (published) and the test work toh90001, which has no
// published version. Control names come from the issue's contract.

const test = base.extend<{ thread: string }>({
  // A fresh open thread on body 1.110 to reply to.
  thread: async ({ seededWork }, use) => {
    void seededWork;
    await use(await seedPassageThread('1.110', { body: 'Mention target' }));
    await cleanUpSeeded();
  },
});

type Pick = { search: string; folio?: string; passage?: string };

/** Opens the mention dialog from a composer in `scope` and adds one mention. */
const addMention = async (page: Page, scope: Locator, pick: Pick) => {
  await scope.getByRole('button', { name: 'Mention a work' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mention a work' });
  await dialog.getByPlaceholder('Toh or title').fill(pick.search);
  await dialog
    .getByText(new RegExp(`Toh ${pick.search}\\b`))
    .first()
    .click();
  if (pick.folio) await dialog.getByPlaceholder('F.111.b').fill(pick.folio);
  if (pick.passage) {
    await dialog.getByPlaceholder('Passage').fill(pick.passage);
    await dialog
      .getByText(new RegExp(`\\b${pick.passage.replace('.', '\\.')}\\b`))
      .first()
      .click();
  }
  await dialog.getByRole('button', { name: 'Add mention' }).click();
  await expect(dialog).toBeHidden();
};

/** Opens a reply composer on the thread's card. */
const startReply = async (page: Page, uuid: string, text?: string) => {
  const c = card(page, uuid);
  await c.getByRole('button', { name: 'Reply', exact: true }).first().click();
  if (text) await c.getByPlaceholder('Reply…').fill(text);
  return c;
};

const submitReply = (c: Locator) =>
  c.getByRole('button', { name: 'Reply', exact: true }).last();

/** The mentions stored for the newest reply of a thread. */
const newestReplyMentions = async (thread: string) => {
  const { data: replies, error } = await db()
    .from('comments')
    .select('uuid, content')
    .eq('parent_uuid', thread)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !replies?.length) throw new Error(`no reply: ${error?.message}`);
  const { data } = await db()
    .from('comment_mentions')
    .select('toh, folio, passage_uuid, position')
    .eq('comment_uuid', replies[0].uuid)
    .order('position');
  return { content: replies[0].content as string, mentions: data ?? [] };
};

const mentionsList = (c: Locator) => c.getByRole('list', { name: 'Mentions' });

test.describe('comment mentions', () => {
  // criteria 1, 3, 4: mention a work, keep free text, see a readable label
  // after saving and after a reload.
  test('a reply can mention a work by Toh next to free text', async ({
    page,
    thread,
  }) => {
    await openComments(page);
    const c = await startReply(
      page,
      thread,
      'compare with the other recension',
    );
    await addMention(page, c, { search: '251' });
    await expect(c.getByText('Toh 251', { exact: true })).toBeVisible();
    await submitReply(c).click();

    await expect(mentionsList(c).getByRole('listitem')).toHaveText(['Toh 251']);
    await expect(c).toContainText('compare with the other recension');
    const stored = await newestReplyMentions(thread);
    expect(stored.content).toContain('compare with the other recension');
    expect(stored.mentions).toHaveLength(1);
    expect(stored.mentions[0]).toMatchObject({
      toh: 'toh251',
      folio: null,
      passage_uuid: null,
    });

    await openComments(page);
    await expect(
      mentionsList(card(page, thread)).getByRole('listitem').last(),
    ).toHaveText('Toh 251');
  });

  // criterion 2: narrowed to a folio
  test('a mention can be narrowed to a folio', async ({ page, thread }) => {
    await openComments(page);
    const c = await startReply(page, thread, 'see the folio');
    await addMention(page, c, { search: '251', folio: 'F.111.b' });
    await expect(
      c.getByText('Toh 251, F.111.b', { exact: true }),
    ).toBeVisible();
    await submitReply(c).click();
    await expect(mentionsList(c).getByRole('listitem')).toHaveText([
      'Toh 251, F.111.b',
    ]);
    expect((await newestReplyMentions(thread)).mentions[0]).toMatchObject({
      toh: 'toh251',
      folio: 'F.111.b',
      passage_uuid: null,
    });
  });

  // criteria 2, 3: narrowed to a passage; the label stays readable although the
  // target work (the test work) has no published translation.
  test('a mention can be narrowed to a passage of a work with no published translation', async ({
    page,
    thread,
  }) => {
    const { data: work } = await db()
      .from('works')
      .select('published_version_uuid')
      .eq('uuid', 'f09e7249-07a1-496e-8662-665e80f5461c')
      .single();
    expect(work?.published_version_uuid).toBeNull();
    const target = await passageByLabel('1.50');
    await openComments(page);
    const c = await startReply(page, thread, 'see this passage');
    await addMention(page, c, { search: '90001', passage: '1.50' });
    await expect(c.getByText('Toh 90001, 1.50', { exact: true })).toBeVisible();
    await submitReply(c).click();
    await expect(mentionsList(c).getByRole('listitem')).toHaveText([
      'Toh 90001, 1.50',
    ]);
    expect((await newestReplyMentions(thread)).mentions[0]).toMatchObject({
      toh: 'toh90001',
      folio: null,
      passage_uuid: target.uuid,
    });
  });

  // criteria 1, 4: a mention alone is a comment
  test('a reply can be sent with a mention and no text', async ({
    page,
    thread,
  }) => {
    await openComments(page);
    const c = await startReply(page, thread);
    await expect(submitReply(c)).toBeDisabled();
    await addMention(page, c, { search: '251' });
    await expect(submitReply(c)).toBeEnabled();
    await submitReply(c).click();
    await expect(mentionsList(c).getByRole('listitem')).toHaveText(['Toh 251']);
    expect((await newestReplyMentions(thread)).mentions).toHaveLength(1);
  });

  // edge of 1: a chip removed before sending is not stored
  test('a mention removed from the composer is not saved', async ({
    page,
    thread,
  }) => {
    await openComments(page);
    const c = await startReply(page, thread, 'changed my mind');
    await addMention(page, c, { search: '251' });
    await c.getByRole('button', { name: 'Remove mention Toh 251' }).click();
    await expect(c.getByText('Toh 251', { exact: true })).toHaveCount(0);
    await submitReply(c).click();
    // The draft is in the card until the save lands; the composer closes then.
    await expect(c.getByPlaceholder('Reply…')).toBeHidden();
    await expect(c).toContainText('changed my mind');
    expect((await newestReplyMentions(thread)).mentions).toEqual([]);
    await expect(mentionsList(c)).toHaveCount(0);
  });

  // criterion 1 ("writing or editing"): an edit can add a mention
  test('editing a comment can add a mention', async ({ page, thread }) => {
    await openComments(page);
    const c = card(page, thread);
    await c.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await c
      .locator('textarea')
      .first()
      .fill('Mention target, with a reference');
    await addMention(page, c, { search: '251' });
    await c.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(mentionsList(c).getByRole('listitem')).toHaveText(['Toh 251']);
    const { data } = await db()
      .from('comment_mentions')
      .select('toh')
      .eq('comment_uuid', thread);
    expect(data).toEqual([{ toh: 'toh251' }]);
  });

  // criterion 5: comments without mentions look and behave as before
  test('comments without mentions show no mentions list, and plain replies still save', async ({
    page,
    thread,
  }) => {
    await openComments(page);
    const c = await startReply(page, thread, 'just a plain reply');
    await submitReply(c).click();
    // The draft is in the card until the save lands; the composer closes then.
    await expect(c.getByPlaceholder('Reply…')).toBeHidden();
    await expect(c).toContainText('just a plain reply');
    await expect(mentionsList(c)).toHaveCount(0);
    expect((await newestReplyMentions(thread)).mentions).toEqual([]);
    await expect(mentionsList(card(page, SEEDED.t2))).toHaveCount(0);
  });

  // criteria 3, 5: a stored mention renders in a thread that also carries a
  // tag, and the panel's tag filter still hides and restores it.
  test('a stored mention renders on a tagged thread, and the tag filter still works', async ({
    page,
  }) => {
    const tagged = await seedPassageThread('1.30', {
      body: 'Tagged',
      tags: ['pending'],
    });
    const { data: work } = await db()
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', 'toh251')
      .single();
    const { error } = await db().from('comment_mentions').insert({
      comment_uuid: tagged,
      position: 0,
      work_uuid: work?.work_uuid,
      toh: 'toh251',
    });
    expect(error).toBeNull();

    await openComments(page);
    await expect(
      mentionsList(card(page, tagged)).getByRole('listitem'),
    ).toHaveText(['Toh 251']);
    await hideTag(page, 'pending');
    await expect(card(page, tagged)).toHaveCount(0);
    await clearFilter(page, 'pending').click();
    await expect(card(page, tagged)).toHaveCount(1);
  });
});
