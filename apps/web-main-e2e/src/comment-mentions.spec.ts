import { createClient } from '@supabase/supabase-js';
import type { Locator, Page } from '@playwright/test';
import {
  card,
  cleanUpSeeded,
  openComments,
  seedPassageThread,
} from './support/comments.fixture';
import { db, passageByLabel } from './support/db';
import { openEditor, selectText } from './support/editor';
import { expect, test as base } from './support/fixtures';
import {
  GRAPHQL_PORT,
  localStack,
  TEST_USER_EMAIL,
  TEST_WORK,
} from './support/local-stack';

// A comment mention is the editor's own `mention` node, authored with `@` in
// the comment composer and stored inline in the body. Targets: toh251
// (published) and the test work toh90001, which has no published version.

const test = base.extend<{ thread: string; w251: string }>({
  // A fresh open thread on body 1.110 to reply to and edit.
  thread: async ({ seededWork }, use) => {
    void seededWork;
    await use(await seedPassageThread('1.110', { body: 'Mention target' }));
    await cleanUpSeeded();
  },
  // eslint-disable-next-line no-empty-pattern
  w251: async ({}, use) => {
    const { data } = await db()
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', 'toh251')
      .single();
    await use(data?.work_uuid as string);
  },
});

// ------------------------------------------------------------------ helpers

/** The `@` list on screen. */
const mentionList = (page: Page): Locator =>
  page
    .locator('[data-tippy-root]')
    .filter({ has: page.getByRole('button', { name: /^Advanced/ }) })
    .filter({ visible: true });

/** A result whose accent label is `label`, in the list or a dialog. */
const result = (scope: Page | Locator, label: string | RegExp) => {
  const page = 'page' in scope ? scope.page() : scope;
  return scope
    .locator('div.cursor-pointer')
    .filter({ has: page.locator('span.text-accent', { hasText: label }) })
    .filter({ visible: true })
    .first();
};

/** Types `@query` at the caret and picks the result labelled `label`. */
const mentionVia = async (
  page: Page,
  query: string,
  label: string | RegExp,
) => {
  await page.keyboard.type(`@${query}`);
  await result(mentionList(page), label).click();
  await expect(mentionList(page)).toHaveCount(0);
};

/** Saved mention links in a card, outside any open composer. */
const savedMentions = (scope: Locator): Locator =>
  scope.locator(
    'a.mention-link[type="mention"]:not([contenteditable="true"] *)',
  );

/** Comments under a thread root, newest first. */
const repliesOf = async (thread: string) => {
  const { data, error } = await db()
    .from('comments')
    .select('uuid, content')
    .eq('parent_uuid', thread)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
};

const contentOf = async (uuid: string): Promise<string> => {
  const { data, error } = await db()
    .from('comments')
    .select('content')
    .eq('uuid', uuid)
    .single();
  if (error) throw new Error(error.message);
  return data.content as string;
};

let token: string | undefined;

/** A GraphQL request to the running API, signed in as the suite's user. */
const api = async (
  query: string,
  variables: Record<string, unknown>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<Record<string, any>> => {
  if (!token) {
    const { apiUrl, anonKey } = localStack();
    const { data: link, error } = await db().auth.admin.generateLink({
      type: 'magiclink',
      email: TEST_USER_EMAIL,
    });
    if (error || !link.properties) throw new Error(`link: ${error?.message}`);
    const client = createClient(apiUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await client.auth.verifyOtp({
      token_hash: link.properties.hashed_token,
      type: 'magiclink',
    });
    token = data.session?.access_token;
    if (!token) throw new Error('no session for the API');
  }
  const response = await fetch(`http://localhost:${GRAPHQL_PORT}/api/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'apollo-require-preflight': 'true',
      'x-84000-content-source': 'draft',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await response.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
};

/** What the API returns as a comment's mentions. */
const apiMentions = async (uuid: string) =>
  (
    await api(
      `query ($uuid: ID!) {
         comment(uuid: $uuid, depth: 0) {
           mentions { entity linkType workUuid toh label }
         }
       }`,
      { uuid },
    )
  )['comment'].mentions;

const replyBox = (c: Locator) => c.getByRole('textbox', { name: 'Reply…' });
const replySubmit = (c: Locator) =>
  c.getByRole('button', { name: 'Reply', exact: true }).last();
const openReply = async (c: Locator) => {
  await c.getByRole('button', { name: 'Reply', exact: true }).first().click();
  await replyBox(c).click();
};

// -------------------------------------------------------------------- tests

test.describe('Comment mentions', () => {
  // A new thread mentions a whole work, between free text, through the same
  // `@` list the passage editor shows. Typing goes on after the pick.
  test('a new thread can mention a work by Toh between free text', async ({
    page,
    w251,
  }) => {
    const twelve = await passageByLabel('1.12');
    await openEditor(page, { main: { tab: 'translation', hash: twelve.uuid } });
    await selectText(page, twelve.uuid, 'Mañjuśrī explained');
    await page.getByRole('button', { name: 'Comment on selection' }).click();
    const box = page.getByRole('textbox', { name: 'Add a comment…' });
    await box.click();
    await page.keyboard.type('Compare ');
    await page.keyboard.type('@toh251');
    // the editor's own list: grouped results and the Advanced button
    await expect(mentionList(page)).toContainText('Works');
    await result(mentionList(page), 'toh251').click();
    await expect(box.locator('a.mention-link')).toHaveText('toh251');
    await page.keyboard.type(' for the opening.');
    await page.getByRole('button', { name: 'Comment', exact: true }).click();

    const threadsOn = async () =>
      (
        await db()
          .from('comments')
          .select('uuid')
          .eq('entity_uuid', twelve.uuid)
          .is('parent_uuid', null)
      ).data ?? [];
    await expect.poll(async () => (await threadsOn()).length).toBe(1);
    const [{ uuid }] = await threadsOn();

    const link = savedMentions(card(page, uuid));
    await expect(link).toHaveCount(1);
    await expect(link).toHaveText('toh251');
    await expect(link).toHaveAttribute('entity', w251);
    await expect(link).toHaveAttribute('entity-type', 'work');
    await expect(link).toHaveAttribute('href', `/entity/work/${w251}`);
    await expect(
      card(page, uuid).locator('p:not([contenteditable="true"] *)', {
        has: page.locator(`a.mention-link[type="mention"][entity="${w251}"]`),
      }),
    ).toHaveText(/^Compare\s*toh251\s*for the opening\.$/);

    expect(await apiMentions(uuid)).toEqual([
      {
        entity: w251,
        linkType: 'work',
        workUuid: w251,
        toh: 'toh251',
        label: 'toh251',
      },
    ]);
    // and the comment is found from the work it mentions, by Toh
    const mentioning = await api(
      `query ($toh: String) {
         commentsMentioning(toh: $toh) { comment { uuid } workUuid passageUuid }
       }`,
      { toh: 'Toh 251' },
    );
    expect(mentioning['commentsMentioning']).toContainEqual({
      comment: { uuid },
      workUuid: TEST_WORK.uuid,
      passageUuid: twelve.uuid,
    });
  });

  // A reply holds several mentions: a folio and a passage
  // of the current (unpublished) work from the list, and a passage of another
  // work through the Advanced dialog. Each keeps a readable label.
  test('a reply can mention a folio, a passage, and a passage of another work', async ({
    page,
    thread,
    w251,
  }) => {
    const { data: work } = await db()
      .from('works')
      .select('published_version_uuid')
      .eq('uuid', TEST_WORK.uuid)
      .single();
    expect(work?.published_version_uuid).toBeNull();
    const fifty = await passageByLabel('1.50');
    const { data: s1 } = await db()
      .from('passages')
      .select('uuid')
      .eq('work_uuid', w251)
      .eq('label', 's.1')
      .single();

    await openComments(page);
    const c = card(page, thread);
    await openReply(c);
    await page.keyboard.type('See ');
    await mentionVia(page, 'F.2.a', /F\.2\.a/);
    await page.keyboard.type(' and ');
    await mentionVia(page, '1.50', /^1\.50$/);
    await page.keyboard.type(', then ');
    await page.keyboard.type('@');
    await mentionList(page)
      .getByRole('button', { name: /^Advanced/ })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Insert mention' });
    await dialog.getByPlaceholder('toh…').fill('toh251');
    await dialog
      .getByPlaceholder('Search works, passages, folios, glossary…')
      .fill('s.1');
    await result(dialog, /^s\.1$/).click();
    await expect(dialog).toBeHidden();
    await expect(replyBox(c).locator('a.mention-link')).toHaveCount(3);
    await replySubmit(c).click();

    await expect.poll(async () => (await repliesOf(thread)).length).toBe(1);
    const [reply] = await repliesOf(thread);
    const links = savedMentions(c);
    await expect(links).toHaveCount(3);
    await expect(links.nth(0)).toHaveAttribute('entity-type', 'folio');
    await expect(links.nth(0)).toHaveText(/F\.2\.a/);
    await expect(links.nth(1)).toHaveAttribute('entity-type', 'passage');
    await expect(links.nth(1)).toHaveAttribute('entity', fifty.uuid);
    await expect(links.nth(1)).toHaveText(/1\.50/);
    await expect(links.nth(2)).toHaveAttribute('entity', s1?.uuid);
    await expect(links.nth(2)).toHaveText(/s\.1/);
    await expect(
      c.locator('p:not([contenteditable="true"] *)', {
        has: page.locator(
          'a.mention-link[type="mention"][entity-type="folio"]',
        ),
      }),
    ).toHaveText(/^See\s*\S*F\.2\.a\S*\s*and\s*1\.50\s*,\s*then\s*\S*s\.1\S*$/);

    const mentions = await apiMentions(reply.uuid);
    expect(mentions).toEqual([
      expect.objectContaining({ linkType: 'folio', workUuid: TEST_WORK.uuid }),
      expect.objectContaining({
        linkType: 'passage',
        entity: fifty.uuid,
        workUuid: TEST_WORK.uuid,
      }),
      expect.objectContaining({
        linkType: 'passage',
        entity: s1?.uuid,
        workUuid: w251,
        toh: 'toh251',
      }),
    ]);
    for (const m of mentions) expect(m.label).toMatch(/\S/);
  });

  // An edit adds a mention; the next edit shows it in place, cannot be saved
  // unchanged, and keeps it.
  test('an edit adds a mention, and a later edit keeps it', async ({
    page,
    thread,
    w251,
  }) => {
    await openComments(page);
    const c = card(page, thread);
    const edit = async () => {
      await c
        .getByRole('button', { name: 'Edit', exact: true })
        .first()
        .click();
      return c.getByRole('textbox');
    };
    const saveEdit = c.getByRole('button', { name: 'Save', exact: true });

    const box = await edit();
    await box.getByText('Mention target').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' see ');
    await mentionVia(page, 'toh251', 'toh251');
    await saveEdit.click();
    await expect(savedMentions(c)).toHaveAttribute('entity', w251);

    const again = await edit();
    await expect(again.locator('a.mention-link')).toHaveText('toh251');
    await expect(saveEdit).toBeDisabled();
    await again.getByText('Mention target').click();
    await page.keyboard.press('Home');
    await page.keyboard.type('Still: ');
    await expect(saveEdit).toBeEnabled();
    await saveEdit.click();

    await expect.poll(() => contentOf(thread)).toContain('Still: ');
    await openComments(page);
    await expect(savedMentions(card(page, thread))).toHaveAttribute(
      'entity',
      w251,
    );
    await expect(card(page, thread)).toContainText('Still: Mention target');
    expect(await apiMentions(thread)).toEqual([
      expect.objectContaining({ entity: w251, linkType: 'work' }),
    ]);
  });

  // The hidden block an imported comment ends with never shows, and an edit
  // keeps it with its data.
  test('a hidden legacy block survives an edit and never shows as text', async ({
    page,
    thread,
  }) => {
    const legacyUuid = '9d7a1c52-6c1e-4f43-9a55-0a4f1d1f3b21';
    const legacyContent =
      '&lt;ref target=&quot;/translation/toh3067.html&quot;&gt;F.138.b&lt;/ref&gt;';
    const block = `<div hidden data-legacy-annotation-uuid="${legacyUuid}" data-legacy-content="${legacyContent}"></div>`;
    const { error } = await db()
      .from('comments')
      .update({
        content: `<p>F.138.b</p><p>/translation/toh3067.html</p>${block}`,
      })
      .eq('uuid', thread);
    expect(error).toBeNull();
    expect(await contentOf(thread)).toContain(legacyUuid); // probe

    await openComments(page);
    const c = card(page, thread);
    await expect(c).toContainText('/translation/toh3067.html');
    await expect(c).not.toContainText('data-legacy');
    await expect(c).not.toContainText('ref target');

    await c.getByRole('button', { name: 'Edit', exact: true }).first().click();
    const box = c.getByRole('textbox');
    await expect(box).toContainText('F.138.b');
    await expect(box).not.toContainText('data-legacy');
    await expect(box).not.toContainText('ref target');
    await box.getByText('/translation/toh3067.html').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' (checked)');
    await c.getByRole('button', { name: 'Save', exact: true }).click();

    await expect.poll(() => contentOf(thread)).toContain('(checked)');
    const saved = await contentOf(thread);
    expect(saved).toMatch(
      new RegExp(`<div hidden[^>]*data-legacy-annotation-uuid="${legacyUuid}"`),
    );
    expect(saved).toContain(`data-legacy-content="${legacyContent}"`);
    await expect(c).toContainText('(checked)');
    await expect(c).not.toContainText('data-legacy');
  });
});
