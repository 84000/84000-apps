import { openEditor, row } from './support/editor';
import { expect, test } from './support/fixtures';
import {
  BODHISATTVA_DEFINITION_TEXT,
  seedDefinitionThread,
  TERMS,
} from './support/glossary';

/**
 * Comments anchored on a selection in a glossary definition, seeded straight
 * to the database.
 */

test.describe('Comments on a glossary definition', () => {
  let restore: () => Promise<void> = async () => undefined;
  test.afterEach(async () => restore());

  test('clicking a highlighted span opens its thread in the comments panel', async ({
    page,
  }) => {
    const seeded = await seedDefinitionThread(
      TERMS.bodhisattva,
      BODHISATTVA_DEFINITION_TEXT,
    );
    restore = seeded.restore;
    await openEditor(page, {
      right: { tab: 'glossary', hash: TERMS.bodhisattva },
    });

    const mark = row(page, TERMS.bodhisattva).locator(
      `span[type="comment"][comment="${seeded.thread}"]`,
    );
    const card = page.locator(
      `[data-comment-thread="${seeded.thread}"]:visible`,
    );
    await expect(mark).toHaveText(BODHISATTVA_DEFINITION_TEXT, {
      timeout: 60_000,
    });
    await expect(card).toHaveCount(0);

    await mark.click();
    await expect(card).toBeVisible();
  });
});
