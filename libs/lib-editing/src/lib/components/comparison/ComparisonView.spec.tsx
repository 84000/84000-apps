import { fireEvent, render, screen, within } from '@testing-library/react';
import { columns, item, noFolios, set } from './comparison-set.fixture';
import type { FolioReference } from './comparison-set';
import { ComparisonView } from './ComparisonView';

const articles = () => screen.getAllByRole('article');
const groups = (name: string) =>
  within(screen.getByRole('article', { name })).getAllByRole('group');

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});

describe('ComparisonView', () => {
  it('shows each item with its cells under the column labels, in column order', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          title: 'Chapter 1',
          columns: [...columns, { id: 'fr', label: 'French' }],
          items: [
            item(1, {
              note: 'Check the verb.',
              fields: [{ label: 'Type', value: 'term' }],
              cells: {
                en: { text: 'Awakening', label: 'Draft' },
                bo: { text: 'བྱང་ཆུབ', label: 'Degé F.1.a' },
              },
            }),
          ],
        }}
        folioSource={noFolios}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Chapter 1' })).toBeTruthy();
    const cells = groups('Item 1');
    expect(cells.map((cell) => cell.getAttribute('aria-label'))).toEqual([
      'Tibetan',
      'English',
      'French',
    ]);
    expect(cells.map((cell) => cell.textContent)).toEqual([
      'Degé F.1.aབྱང་ཆུབ',
      'DraftAwakening',
      '',
    ]);
    const scope = within(screen.getByRole('article', { name: 'Item 1' }));
    for (const text of ['F.1.a', 'Check the verb.', 'Type', 'term']) {
      expect(scope.getByText(text)).toBeTruthy();
    }
  });

  it('shows every option of an options cell with its label, text and note', () => {
    render(
      <ComparisonView onSend={jest.fn()} set={set(1)} folioSource={noFolios} />,
    );

    const english = within(groups('Item 1')[1]);
    expect(english.getAllByRole('radio')).toHaveLength(3);
    for (const text of ['Literal', 'English 1', 'Free', 'Other 1', 'looser']) {
      expect(english.getByText(text)).toBeTruthy();
    }
  });

  it('sets every run of Tibetan in the Tibetan face, inside English too', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          title: 'On བྱང་ཆུབ',
          columns,
          items: [
            item(1, {
              label: 'Term ཆོས',
              cells: { en: { text: 'The word ཆོས་ཉིད means reality.' } },
            }),
          ],
        }}
        folioSource={noFolios}
      />,
    );

    const runs = [...document.querySelectorAll('[lang="bo"]')].map(
      (element) => element.textContent,
    );
    expect(runs).toEqual(expect.arrayContaining(['བྱང་ཆུབ', 'ཆོས', 'ཆོས་ཉིད']));
    for (const element of document.querySelectorAll('[lang="bo"]')) {
      expect(element.className).toMatch(/font-tibetan/);
    }
    expect(screen.getByText(/means reality/).textContent).toBe(
      'The word ཆོས་ཉིད means reality.',
    );
  });

  it('marks every occurrence of each phrase, and ignores one that is absent', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          items: [
            item(1, {
              cells: {
                en: {
                  text: 'form is empty; emptiness is form',
                  marks: ['form', 'absent', ''],
                },
              },
            }),
          ],
        }}
        folioSource={noFolios}
      />,
    );

    const marks = [...document.querySelectorAll('mark')];
    expect(marks.map((mark) => mark.textContent)).toEqual(['form', 'form']);
    expect(marks[0].parentElement?.textContent).toBe(
      'form is empty; emptiness is form',
    );
  });

  it('shows markup from the agent as text', () => {
    const markup = '<b>bold</b><script>window.hacked=1</script><img src=x>';
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          title: markup,
          columns: [{ id: 'en', label: markup }],
          items: [
            {
              id: 'i1',
              label: markup,
              note: markup,
              fields: [{ label: markup, value: markup }],
              cells: { en: { text: markup, label: markup } },
            },
          ],
        }}
        folioSource={noFolios}
      />,
    );

    expect(screen.getAllByText(markup).length).toBeGreaterThanOrEqual(7);
    expect(document.querySelector('b, script, img')).toBeNull();
  });

  it('pages ten items at a time', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={set(23)}
        folioSource={noFolios}
      />,
    );

    const previous = screen.getByRole('button', { name: 'Previous page' });
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(articles()).toHaveLength(10);
    expect(screen.getByText('1–10 of 23')).toBeTruthy();
    expect(previous).toHaveProperty('disabled', true);

    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByText('21–23 of 23')).toBeTruthy();
    expect(articles().map((a) => a.getAttribute('aria-label'))).toEqual([
      'Item 21',
      'Item 22',
      'Item 23',
    ]);
    expect(next).toHaveProperty('disabled', true);

    fireEvent.click(previous);
    expect(screen.getByText('11–20 of 23')).toBeTruthy();
  });

  it('loads every folio reference once, and marks one it cannot find', async () => {
    const found: FolioReference = { toh: 'toh44', folio: 105, side: 'b' };
    const missing: FolioReference = {
      toh: 'toh44',
      volume: 2,
      folio: 999,
      side: 'a',
    };
    const loadFolios = jest.fn(async (refs: FolioReference[]) =>
      refs.map((ref) =>
        ref.folio === 105
          ? { found: true as const, tibetan: 'ཀ་ཁ་ག' }
          : { found: false as const },
      ),
    );
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          items: [
            item(1, { cells: { bo: { folio: found } } }),
            item(2, { cells: { bo: { folio: missing }, en: { text: 'x' } } }),
            item(3),
            item(4, { cells: { bo: { folio: found }, en: { folio: found } } }),
          ],
        }}
        folioSource={{ loadFolios }}
      />,
    );

    expect(await screen.findAllByText('ཀ་ཁ་ག')).toHaveLength(3);
    const second = within(screen.getByRole('article', { name: 'Item 2' }));
    expect(second.getByText(/Source not found/)).toBeTruthy();
    expect(second.getByText('toh44 vol. 2 F.999.a')).toBeTruthy();
    expect(second.getByText('x')).toBeTruthy();
    expect(groups('Item 3')[0].textContent).toBe('བོད་ཡིག 3');
    expect(loadFolios).toHaveBeenCalledTimes(1);
    expect(loadFolios).toHaveBeenCalledWith([found, missing]);
  });

  it('says so when the folios cannot be loaded', async () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          items: [
            item(1, {
              cells: { bo: { folio: { toh: 'toh1', folio: 2, side: 'b' } } },
            }),
          ],
        }}
        folioSource={noFolios}
      />,
    );

    expect(await screen.findByText(/Could not load the source/)).toBeTruthy();
    expect(screen.getByText('toh1 F.2.b')).toBeTruthy();
  });
});
