import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import { createWriteTools } from './index';

// Agents and the glossary builder build `authority.new` from this schema, so
// its classification is a published contract.
const FIVE = ['term', 'person', 'place', 'thing', 'text'];

const tool = createWriteTools({} as DataClient).find(
  (t) => t.name === 'apply-work-edits',
);
if (!tool) throw new Error('no apply-work-edits tool');
const input = z.object(tool.inputSchema as z.ZodRawShape);

const op = (classification?: unknown) => ({
  op: 'upsert-glossary-entry',
  entry: {
    authority: {
      new: {
        headword: 'citta',
        headwordLanguage: 'Sa-Ltn',
        ...(classification === undefined ? {} : { classification }),
      },
    },
    names: [{ language: 'en', content: 'mind' }],
  },
});

/** The `authority.new` object schemas anywhere in a JSON schema. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const newAuthoritySchemas = (node: unknown, found: any[] = []): any[] => {
  if (Array.isArray(node)) node.forEach((n) => newAuthoritySchemas(n, found));
  else if (node && typeof node === 'object') {
    const p = (node as { properties?: object }).properties;
    if (p && 'headword' in p && 'headwordLanguage' in p) found.push(node);
    Object.values(node).forEach((v) => newAuthoritySchemas(v, found));
  }
  return found;
};

describe('apply-work-edits: a new authority’s classification', () => {
  it('is required in the published schema, with the five values', () => {
    const found = newAuthoritySchemas(z.toJSONSchema(input));
    expect(found).toHaveLength(1);
    expect(found[0].required).toContain('classification');
    expect([...found[0].properties.classification.enum].sort()).toEqual(
      [...FIVE].sort(),
    );
  });

  it('accepts each of the five, and refuses none or another', () => {
    const parses = (classification?: unknown) =>
      input.safeParse({
        workUuid: '00000000-0000-4000-8000-000000000001',
        ops: [op(classification)],
      }).success;
    for (const value of FIVE) expect(parses(value)).toBe(true);
    expect(parses()).toBe(false);
    expect(parses('collection')).toBe(false);
  });
});
