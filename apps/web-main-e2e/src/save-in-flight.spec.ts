import type { Page, Route } from '@playwright/test';
import { passageByLabel, passageByUuid } from './support/db';
import {
  markToasts,
  openEditor,
  SAVE_ROUTE,
  saveButton,
  savingButton,
  toast,
  typeAtEnd,
  type MainTab,
  type RightTab,
} from './support/editor';
import { expect, test } from './support/fixtures';

/** A glossary entry and a bibliography entry of the test work. */
const GLOSSARY_ENTRY = 'bc10eef7-7805-4050-849c-371dafae0a06';
const BIBLIOGRAPHY_ENTRY = '9d89bca4-914e-4642-8b2a-ff70179c4f25';

/**
 * Holds the first request to `pattern` sent after `hold()` until `release`
 * lets it through or `cancel` aborts it, so nothing is written.
 */
const holdRequest = async (page: Page, pattern: string) => {
  let holding = false;
  let sent: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => (sent = resolve));
  let answer: (through: boolean) => void = () => undefined;
  const decided = new Promise<boolean>((resolve) => (answer = resolve));
  await page.route(pattern, async (route: Route) => {
    if (!holding) return route.continue();
    holding = false;
    sent();
    return (await decided) ? route.continue() : route.abort();
  });
  return {
    hold: () => {
      holding = true;
    },
    reached,
    release: () => answer(true),
    cancel: () => answer(false),
  };
};

/** Whether leaving the page now brings up the browser's prompt. */
const asksBeforeLeaving = async (page: Page): Promise<boolean> => {
  const dialog = page
    .waitForEvent('dialog', { timeout: 2_000 })
    .then(async (d) => {
      await d.dismiss();
      return d.type() === 'beforeunload';
    })
    .catch(() => false);
  await page.close({ runBeforeUnload: true });
  return dialog;
};

/** Edits, clicks Save with its first request held, and checks the button. */
const saveHeld = async (
  page: Page,
  open: {
    main?: { tab: MainTab; hash: string };
    right?: { tab: RightTab; hash: string };
  },
  uuid: string,
  pattern: string,
) => {
  const request = await holdRequest(page, pattern);
  await openEditor(page, open);
  await typeAtEnd(page, uuid, ' ZZHELD');
  await markToasts(page);
  request.hold();
  await saveButton(page).click();
  await request.reached;
  await expect(savingButton(page)).toBeVisible();
  await expect(savingButton(page)).toBeDisabled();
  expect(await asksBeforeLeaving(page)).toBe(true);
  // Dismissed: the page and its save are still there.
  await expect(savingButton(page)).toBeVisible();
  return request;
};

test.describe('A save in flight', () => {
  test('ED-SAV-11 keeps the Save button and asks before leaving: passages', async ({
    page,
  }) => {
    const p = await passageByLabel('1.4');
    const request = await saveHeld(
      page,
      { main: { tab: 'translation', hash: p.uuid } },
      p.uuid,
      SAVE_ROUTE,
    );
    request.release();
    await expect(toast(page, 'Content saved')).toBeVisible();
    await expect(savingButton(page)).toBeHidden();
    await expect(saveButton(page)).toBeHidden();
    expect((await passageByUuid(p.uuid))?.content).toMatch(/ ZZHELD$/);
  });

  // These writes are not undone by the suite's restore, so the held request
  // is aborted: the save fails, and the button stays.
  for (const [name, tab, uuid, pattern] of [
    [
      'glossary',
      'glossary',
      GLOSSARY_ENTRY,
      '**/rest/v1/rpc/read_glossary_entries',
    ],
    [
      'bibliography',
      'bibliography',
      BIBLIOGRAPHY_ENTRY,
      '**/rest/v1/rpc/apply_bibliography_save',
    ],
  ] as const) {
    test(`ED-SAV-11 keeps the Save button and asks before leaving: ${name}`, async ({
      page,
    }) => {
      const request = await saveHeld(
        page,
        { right: { tab, hash: uuid } },
        uuid,
        pattern,
      );
      request.cancel();
      await expect(toast(page, 'Error saving content.')).toBeVisible();
      await expect(saveButton(page)).toBeEnabled();
    });
  }
});
