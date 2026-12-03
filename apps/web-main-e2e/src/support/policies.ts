import { expect, type Browser, type Page } from '@playwright/test';
import {
  HARNESS_ARCHIVE_PREFIX,
  HARNESS_BUCKET,
  listPolicyRevisions,
  readPolicy,
  readPolicyRevision,
  writePolicy,
  type DataClient,
} from '@eightyfourthousand/data-access';
import { createServerClient } from '@supabase/ssr';
import { randomUUID } from 'node:crypto';
import { db } from './db';
import { BASE_URL, localStack } from './local-stack';

/**
 * Support for the policy page checks. Everything they create lives under the
 * policy bucket's `e2e-test/` folder and its archive, and
 * `purgeTestPolicies` removes only that.
 */

const TEST_FOLDER = 'e2e-test';

/** This run's prefix, so a name never collides with a leftover. */
const RUN = randomUUID().slice(0, 6);

/** A policy name owned by this run, under the test-only folder. */
export const testPolicy = (what: string) => `${TEST_FOLDER}/${RUN}-${what}`;

/** A raw-markdown policy: an HTML block does not round-trip, so the editor shows a textarea. */
export const rawContent = (...lines: string[]) =>
  ['<div>policy</div>', '', ...lines, ''].join('\n');

/** Writes `content` as the live policy through the service role. */
export const writeAsService = async (name: string, content: string) => {
  const result = await writePolicy({ client: db(), name, content });
  if (!result.ok) throw new Error(`write ${name}: ${JSON.stringify(result)}`);
};

/** The live content (null when there is none) and archived contents, newest first, read past RLS. */
export const stored = async (name: string) => {
  const client: DataClient = db();
  const live = await readPolicy({ client, name });
  const listed = (await listPolicyRevisions({ client, name })) ?? [];
  const revisions = await Promise.all(
    listed.map(async ({ path }) => {
      const read = await readPolicyRevision({ client, path });
      return read.ok ? read.content : '<unreadable>';
    }),
  );
  return { content: live.ok ? live.policy.content : null, revisions };
};

/** Entries directly under `prefix` in the policy bucket. */
const entries = async (prefix: string) => {
  const { data, error } = await db()
    .storage.from(HARNESS_BUCKET)
    .list(prefix, { limit: 1000 });
  if (error) throw new Error(`list ${prefix}: ${error.message}`);
  return (data ?? []).map((entry) => entry.name);
};

/** Removes everything under `e2e-test/` and `archive/e2e-test/`, and nothing else. */
export const purgeTestPolicies = async () => {
  const paths = (await entries(TEST_FOLDER)).map(
    (file) => `${TEST_FOLDER}/${file}`,
  );
  const archiveDir = `${HARNESS_ARCHIVE_PREFIX}/${TEST_FOLDER}`;
  for (const file of await entries(archiveDir)) {
    for (const stamp of await entries(`${archiveDir}/${file}`)) {
      paths.push(`${archiveDir}/${file}/${stamp}`);
    }
  }
  if (!paths.length) return;
  const { error } = await db().storage.from(HARNESS_BUCKET).remove(paths);
  if (error) throw new Error(`purge: ${error.message}`);
};

/** A page in a fresh browser context signed in as `email`, as `auth.setup.ts` signs in. */
export const pageAs = async (browser: Browser, email: string) => {
  const { apiUrl, anonKey } = localStack();
  const { data: link, error } = await db().auth.admin.generateLink({
    type: 'magiclink',
    email,
  });
  if (error || !link.properties) {
    throw new Error(`generateLink ${email}: ${error?.message}`);
  }
  const jar = new Map<string, string>();
  const supabase = createServerClient(apiUrl, anonKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) =>
        cookies.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const verified = await supabase.auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (verified.error) {
    throw new Error(`verifyOtp ${email}: ${verified.error.message}`);
  }
  const context = await browser.newContext({ baseURL: BASE_URL });
  const { hostname } = new URL(BASE_URL);
  await context.addCookies(
    [...jar].map(([name, value]) => ({
      name,
      value,
      domain: hostname,
      path: '/',
      sameSite: 'Lax' as const,
    })),
  );
  return context.newPage();
};

/** Opens the policy page on `name` and waits for its heading. */
export const openPolicy = async (page: Page, name: string) => {
  await page.goto('/harness/policies');
  const entry = page
    .getByRole('navigation', { name: 'Policies' })
    .getByRole('button', { name, exact: true });
  await expect(entry).toBeVisible({ timeout: 60_000 });
  await entry.click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
};
