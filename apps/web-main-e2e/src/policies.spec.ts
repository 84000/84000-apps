import { expect, test } from '@playwright/test';
import {
  openPolicy,
  pageAs,
  purgeTestPolicies,
  rawContent,
  stored,
  testPolicy,
  writeAsService,
} from './support/policies';

/**
 * The studio's policy page at /harness/policies. It does not use
 * `support/fixtures`, so it never restores or touches the test work; its
 * policies live under `e2e-test/` in the policy bucket and are removed before
 * and after the run.
 */

test.describe.configure({ timeout: 180_000 });
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'The page is browser-neutral; one browser is enough.',
);

test.beforeAll(purgeTestPolicies);
test.afterAll(purgeTestPolicies);

// The version check once read the policy back from the browser's HTTP cache,
// so a save over a change made elsewhere overwrote it.
test('saving over a change made elsewhere writes nothing and shows the stored content', async ({
  browser,
}) => {
  const name = testPolicy('stale');
  const opened = rawContent('as opened');
  const elsewhere = rawContent('changed elsewhere meanwhile');
  await writeAsService(name, opened);

  const page = await pageAs(browser, 'translator@local.test');
  await openPolicy(page, name);
  const text = page.getByRole('textbox', { name: 'Markdown source' });
  await expect(text).toHaveValue(opened);

  await writeAsService(name, elsewhere);
  const before = await stored(name);

  await text.fill(rawContent('as opened', 'Edited by the test.'));
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const conflict = page.getByRole('dialog', {
    name: 'This policy changed after you opened it',
  });
  await expect(conflict).toContainText('changed elsewhere meanwhile');
  expect(await stored(name)).toEqual(before);

  await conflict.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(conflict).toBeHidden();
  await expect(text).toHaveValue(elsewhere);
  expect(await stored(name)).toEqual(before);
  await page.context().close();
});
