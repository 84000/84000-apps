import {
  readDictionaryForms,
  readLexiconSources,
  readWholeEntries,
} from './bulk-read';
import { fakeDictionaries, type FakeDictionary } from './lookup-fixture';

const dictionary = (
  slug: string,
  entries: FakeDictionary['entries'],
): FakeDictionary => ({ slug, language: 'bo', entries });

const numbered = (count: number, keys = 0) =>
  Array.from({ length: count }, (_, i) => ({
    headword: `word ${i}`,
    keys: Array.from({ length: keys }, (_, k) => `key ${i} ${k}`),
  }));

describe('readLexiconSources', () => {
  it('reads what each dictionary is, without the copies an import makes', async () => {
    const { client } = fakeDictionaries([
      dictionary('negi', []),
      dictionary('negi--loading', []),
      dictionary('apte--old', []),
      { ...dictionary('apte', []), language: 'sa', citation: 'Pune 1957' },
    ]);
    expect(await readLexiconSources(client)).toEqual([
      expect.objectContaining({
        slug: 'apte',
        title: 'The apte',
        citation: 'Pune 1957',
        licenseNote: 'The license of apte',
        permission: 'editor.read',
        headwordLanguage: 'sa',
      }),
      expect.objectContaining({ slug: 'negi', uuid: 'negi-v1' }),
    ]);
  });
});

describe('readDictionaryForms', () => {
  it('reads every headword and lookup key past the size of one page', async () => {
    const { client } = fakeDictionaries([
      dictionary('big', numbered(2_500, 2)),
      dictionary('other', numbered(5, 1)),
    ]);
    const forms = await readDictionaryForms(client, 'big-v1');
    const headwords = forms.filter(({ key }) => key === undefined);
    const keys = forms.filter(({ key }) => key !== undefined);
    expect(headwords.map(({ position }) => position)).toEqual(
      Array.from({ length: 2_500 }, (_, i) => i),
    );
    expect(new Set(keys.map(({ form }) => form)).size).toBe(5_000);
    expect(keys.at(-1)).toEqual({
      position: 2_499,
      form: 'key 2499 1',
      key: 'key 2499 1 as printed',
    });
  });

  it('reads nothing from a dictionary with no entries', async () => {
    const { client } = fakeDictionaries([dictionary('empty', [])]);
    expect(await readDictionaryForms(client, 'empty-v1')).toEqual([]);
  });
});

describe('readWholeEntries', () => {
  it('reads the entries asked for, with every equivalent and nothing cut', async () => {
    const definition = 'long '.repeat(1_000);
    const equivalents = Array.from({ length: 30 }, (_, i) => ({
      language: 'sa' as const,
      term: `term ${i}`,
    }));
    const entries = numbered(1_300).map((entry) => ({
      ...entry,
      definition,
      equivalents,
    }));
    const { client } = fakeDictionaries([dictionary('big', entries)]);
    const positions = Array.from({ length: 1_200 }, (_, i) => i + 50);
    const read = await readWholeEntries(client, 'big-v1', positions);
    expect(read.map(({ position }) => position)).toEqual(positions);
    expect(read[0]).toEqual({
      position: 50,
      headword: 'word 50',
      definition,
      equivalents,
    });
  });
});
