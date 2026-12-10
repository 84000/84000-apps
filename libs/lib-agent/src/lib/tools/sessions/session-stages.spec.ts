import { z } from 'zod';
import { SESSION_STAGES } from '@eightyfourthousand/data-access';
import type { DataClient } from '@eightyfourthousand/data-access';
import { createReadSessionDocumentsTool } from './read-session-documents';
import { createWriteSessionDocumentsTool } from './write-session-documents';

/** The tools' stage enum is the real list, not a mock of it. */
describe('session stages the tools accept', () => {
  const client = {} as DataClient;
  const write = z.object(
    createWriteSessionDocumentsTool(client, 'user-uuid').inputSchema,
  );
  const read = z.object(createReadSessionDocumentsTool(client).inputSchema);

  it('lists the glossary QA stage', () => {
    expect(SESSION_STAGES).toContain('glossary-qa');
  });

  it('accepts glossary-qa when writing a report', () => {
    const parsed = write.safeParse({
      toh: 'toh204',
      stage: 'glossary-qa',
      files: [{ filename: 'toh204_glossary-qa.md', role: 'primary' }],
    });
    expect(parsed.success).toBe(true);
  });

  it('accepts glossary-qa when reading one back', () => {
    expect(
      read.safeParse({ toh: 'toh204', stage: 'glossary-qa' }).success,
    ).toBe(true);
  });

  it('still refuses a stage that is not listed', () => {
    expect(
      write.safeParse({
        toh: 'toh204',
        stage: 'no-such-stage',
        files: [{ filename: 'a.md', role: 'primary' }],
      }).success,
    ).toBe(false);
  });
});
