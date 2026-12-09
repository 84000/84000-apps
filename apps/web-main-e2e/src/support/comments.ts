import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { db } from './db';
import { TEST_USER_EMAIL, TEST_WORK } from './local-stack';

/** The seeded threads of the test work (infra `toh90001_comments.sql`). */
export const SEEDED = {
  /** Front matter (summary s.1), open, tagged `terminology`. */
  t4: 'e23d18ee-90f7-4650-8064-9e8b062cf49f',
  /** Front matter (introduction i.2), resolved, no tags. */
  t2: '4b3714b3-8d31-47ba-8513-157f3a1e229e',
  /** Body 1.13, open; only a reply carries `pending`. */
  t1: '83268921-d8bd-4f2e-8af3-19e6d0d42514',
  /** Body 1.50, open, unanchored. */
  t5: '56c67bed-eceb-44cc-8cf8-f65e554412f5',
  /** Body 1.110, open. */
  t6: '34479689-ecd3-4945-8f02-7f5b9baa1d11',
  /** Body 2.100 (deep), open, tagged `pending`. */
  t3: '374f1b04-60f2-4e41-81ef-c759ec914a0d',
} as const;

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

let editorId: string | undefined;

/** The uuid of the account the suite signs in as. */
const author = async (): Promise<string> => {
  if (editorId) return editorId;
  const { data, error } = await db().auth.admin.listUsers({ perPage: 200 });
  const user = data?.users.find((u) => u.email === TEST_USER_EMAIL);
  if (error || !user) throw new Error(`no user ${TEST_USER_EMAIL}`);
  editorId = user.id;
  return editorId;
};

/** Threads written outside the passages the restore script clears. */
const written: string[] = [];
/** Bibliography rows edited, with the HTML to put back. */
const edited = new Map<string, string>();

export type ThreadSpec = {
  body?: string;
  tags?: string[];
  resolved?: boolean;
  /** Tags of each reply, one reply per entry. */
  replies?: string[][];
  /** Anchor the thread in its passage. Default true. */
  anchored?: boolean;
};

/** Writes a thread on the passage of the test work with this label. */
export const seedPassageThread = async (
  label: string,
  spec: ThreadSpec = {},
): Promise<string> => {
  const { data, error: hostError } = await db()
    .from('passages')
    .select('uuid, xmlId, content')
    .eq('work_uuid', TEST_WORK.uuid)
    .eq('label', label);
  if (hostError || data?.length !== 1) {
    throw new Error(`expected one passage ${label}: ${hostError?.message}`);
  }
  const host = data[0] as { uuid: string; xmlId: string; content: string };
  const user = await author();
  const root = randomUUID();
  const { error } = await db()
    .from('comments')
    .insert({
      uuid: root,
      entity_uuid: host.uuid,
      entity_type: 'passage',
      content: `<p>${spec.body ?? 'Seeded thread'}</p>`,
      user_uuid: user,
      tags: spec.tags ?? [],
      resolved_at: spec.resolved ? new Date().toISOString() : null,
      resolved_by: spec.resolved ? user : null,
    });
  fail('insert comment', error);
  for (const tags of spec.replies ?? []) {
    const { error: replyError } = await db().from('comments').insert({
      uuid: randomUUID(),
      parent_uuid: root,
      entity_uuid: host.uuid,
      entity_type: 'passage',
      content: '<p>Seeded reply</p>',
      user_uuid: user,
      tags,
    });
    fail('insert reply', replyError);
  }
  if (spec.anchored !== false) {
    const { error: anchorError } = await db()
      .from('passage_annotations')
      .insert({
        uuid: randomUUID(),
        passage_uuid: host.uuid,
        content: [{ uuid: root }],
        type: 'comment',
        start: 0,
        end: Math.min(6, host.content.length),
        passage_xmlId: host.xmlId,
        toh: null,
      });
    fail('insert anchor', anchorError);
  }
  return root;
};

/** Writes a thread on a glossary entry of the test work. */
export const seedGlossaryThread = async (
  spec: ThreadSpec = {},
): Promise<string> => {
  const { data, error } = await db()
    .from('glossaries')
    .select('uuid')
    .eq('work_uuid', TEST_WORK.uuid)
    .order('uuid')
    .limit(500);
  fail('read glossary rows', error);
  // An entry is a glossaries row the studio can read as one.
  const { data: entries, error: entriesError } = await db().rpc(
    'read_glossary_entries',
    {
      p_work_uuid: TEST_WORK.uuid,
      p_uuids: (data ?? []).map((r) => r.uuid as string),
    },
  );
  fail('read glossary entries', entriesError);
  const entry = (entries as { uuid: string }[] | null)?.[0]?.uuid;
  if (!entry) throw new Error('the test work has no glossary entry');
  const uuid = randomUUID();
  const { error: insertError } = await db()
    .from('comments')
    .insert({
      uuid,
      entity_uuid: entry,
      entity_type: 'glossary',
      content: `<p>${spec.body ?? 'Seeded glossary thread'}</p>`,
      user_uuid: await author(),
      tags: spec.tags ?? [],
    });
  fail('insert glossary comment', insertError);
  written.push(uuid);
  return uuid;
};

/**
 * Writes a thread on the work's second bibliography row, with the mark in the
 * row's HTML that places it. The row is put back by `cleanUpSeeded`.
 */
export const seedBibliographyThread = async (
  spec: ThreadSpec = {},
): Promise<string> => {
  const { data, error } = await db()
    .from('bibliographies')
    .select('uuid, bibl_html')
    .eq('work_uuid', TEST_WORK.uuid)
    .eq('sort', 2)
    .single();
  fail('read bibliography row', error);
  const html = data?.bibl_html as string;
  if (!html.includes('</em>')) throw new Error('unexpected bibliography row');
  const uuid = randomUUID();
  const { error: insertError } = await db()
    .from('comments')
    .insert({
      uuid,
      entity_uuid: data?.uuid,
      entity_type: 'bibliography',
      content: `<p>${spec.body ?? 'Seeded bibliography thread'}</p>`,
      user_uuid: await author(),
      tags: spec.tags ?? [],
    });
  fail('insert bibliography comment', insertError);
  written.push(uuid);
  if (!edited.has(data?.uuid)) edited.set(data?.uuid, html);
  const { error: updateError } = await db()
    .from('bibliographies')
    .update({
      bibl_html: html
        .replace(
          '<p>',
          `<p><span type="comment" comment="${uuid}" uuid="${randomUUID()}">`,
        )
        .replace('</em>', '</em></span>'),
    })
    .eq('uuid', data?.uuid);
  fail('mark bibliography row', updateError);
  return uuid;
};

/** Puts back what `seedBibliographyThread` changed and removes what it wrote. */
export const cleanUpSeeded = async (): Promise<void> => {
  if (written.length > 0) {
    const { error } = await db().from('comments').delete().in('uuid', written);
    fail('delete seeded comments', error);
    written.length = 0;
  }
  for (const [uuid, html] of edited) {
    const { error } = await db()
      .from('bibliographies')
      .update({ bibl_html: html })
      .eq('uuid', uuid);
    fail('restore bibliography row', error);
  }
  edited.clear();
};

// ---------------------------------------------------------------- the panel

/** The comments panel's cards on screen. */
export const cards = (page: Page): Locator =>
  page.locator('[data-comment-thread]:visible');

/** One card by its thread uuid. */
export const card = (page: Page, uuid: string): Locator =>
  page.locator(`[data-comment-thread="${uuid}"]:visible`);

/**
 * The thread uuids the panel lists, in the order it lists them. The panel
 * may draw only some cards at a time, so this walks it top to bottom and
 * puts its scroll position back.
 */
export const listedThreads = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const visibleCards = () =>
      [...document.querySelectorAll<HTMLElement>('[data-comment-thread]')]
        .filter((el) => el.offsetParent !== null)
        .map((el) => el.getAttribute('data-comment-thread') as string);
    const first = document.querySelector<HTMLElement>('[data-comment-thread]');
    let scroller: HTMLElement | null = first?.parentElement ?? null;
    while (scroller) {
      const { overflowY } = getComputedStyle(scroller);
      if (
        /(auto|scroll)/.test(overflowY) &&
        scroller.scrollHeight > scroller.clientHeight
      ) {
        break;
      }
      scroller = scroller.parentElement;
    }
    const seen: string[] = [];
    const take = () =>
      visibleCards().forEach((id) => !seen.includes(id) && seen.push(id));
    if (!scroller) {
      take();
      return seen;
    }
    const origin = scroller.scrollTop;
    scroller.scrollTop = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, 120));
      take();
      const before = scroller.scrollTop;
      scroller.scrollTop += Math.max(100, scroller.clientHeight * 0.7);
      if (scroller.scrollTop === before) break;
    }
    scroller.scrollTop = origin;
    return seen;
  });

/** Opens the studio on the first page of the body with the Comments tab. */
export const openComments = async (page: Page): Promise<void> => {
  const params = new URLSearchParams({
    toh: TEST_WORK.toh,
    main: 'open:translation',
    left: 'open:comments',
  });
  await page.goto(`/translations/editor/${TEST_WORK.uuid}?${params}`);
  await page
    .locator('[data-stack-passage]:visible')
    .first()
    .waitFor({ timeout: 120_000 });
  await page
    .getByRole('tab', { name: 'Comments', exact: true })
    .filter({ visible: true })
    .click();
};

/** Hides a tag with the panel's "Filter by tag" control. */
export const hideTag = async (page: Page, tag: string): Promise<void> => {
  await page
    .getByRole('button', { name: 'Filter by tag', exact: true })
    .filter({ visible: true })
    .click();
  // Always chosen: the control may reopen in the mode last used.
  await page
    .getByRole('combobox', { name: 'Filter mode' })
    .filter({ visible: true })
    .click();
  await page.getByRole('option', { name: 'Hide', exact: true }).click();
  const input = page
    .getByRole('textbox', { name: 'Filter tag' })
    .filter({ visible: true });
  await input.fill(tag);
  await input.press('Enter');
};

/** The control that clears whichever tag filter is active. */
export const clearFilter = (page: Page, tag: string): Locator =>
  page
    .getByRole('button', { name: new RegExp(`^Clear .*${tag}.*$`, 'i') })
    .filter({ visible: true });
