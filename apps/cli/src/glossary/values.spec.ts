import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AUTHORITY_CLASSIFICATIONS,
  GLOSSARY_DEFINITION_RENDS,
  GLOSSARY_MODES,
} from './values';

/**
 * The CLI can't load data-access (its barrel breaks jest here), so this
 * reads the constants from its source to catch the copies drifting.
 */
const DATA_ACCESS = join(
  __dirname,
  '../../../../libs/data-access/src/lib/glossary/entry/types.ts',
);

const listIn = (source: string, name: string) => {
  const match = new RegExp(
    `export const ${name} = \\[([^\\]]*)\\] as const`,
  ).exec(source);
  if (!match) throw new Error(`${name} is not in ${DATA_ACCESS}`);
  return [...match[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
};

describe('glossary values', () => {
  const source = readFileSync(DATA_ACCESS, 'utf8');

  it('match data-access', () => {
    expect([...GLOSSARY_DEFINITION_RENDS]).toEqual(
      listIn(source, 'GLOSSARY_DEFINITION_RENDS'),
    );
    expect([...GLOSSARY_MODES]).toEqual(listIn(source, 'GLOSSARY_MODES'));
    expect([...AUTHORITY_CLASSIFICATIONS]).toEqual(
      listIn(source, 'AUTHORITY_CLASSIFICATIONS'),
    );
  });
});
