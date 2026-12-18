import {
  addCommentMarkToPassageDoc,
  staticSelectionFromRange,
  textOffsetAt,
} from './static-comment';
import { createStackWorkDocument } from './stack-work';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const mountRow = (uuid: string, html: string) => {
  const root = document.createElement('div');
  const row = document.createElement('div');
  row.dataset['stackPassage'] = uuid;
  const tiptap = document.createElement('div');
  tiptap.className = 'tiptap pm-text-metrics';
  tiptap.innerHTML = html;
  row.appendChild(tiptap);
  root.appendChild(row);
  document.body.appendChild(root);
  return { root, row, tiptap };
};

describe('staticSelectionFromRange', () => {
  beforeAll(() => {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 10,
        bottom: 30,
        left: 20,
        right: 100,
        width: 80,
        height: 20,
      }) as DOMRect;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('maps plain text selection to exact UTF-16 offsets', () => {
    const { root, tiptap } = mountRow('p1', '<p>Homage to the Buddha.</p>');
    const textNode = tiptap.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 14);
    range.setEnd(textNode, 20);

    const hit = staticSelectionFromRange(range, root);
    expect(hit).toMatchObject({ passageUuid: 'p1', start: 14, end: 20 });
    expect('Homage to the Buddha.'.slice(hit!.start, hit!.end)).toBe('Buddha');
  });

  it('skips synthetic endnote superscripts and mention atoms', () => {
    const { root, tiptap } = mountRow(
      'p1',
      '<p>Hello<sup type="endNoteLink">12</sup> <span data-type="mention"><a type="mention">Toh 251</a></span>world!</p>',
    );
    const p = tiptap.querySelector('p')!;
    const lastText = p.lastChild!;
    const range = document.createRange();
    range.setStart(lastText, 0);
    range.setEnd(lastText, 5);

    const hit = staticSelectionFromRange(range, root);
    // Real passage text is "Hello world!" (length 12); "world" starts at 6.
    expect(hit).toMatchObject({ passageUuid: 'p1', start: 6, end: 11 });
    expect('Hello world!'.slice(hit!.start, hit!.end)).toBe('world');
  });

  it('handles selections spanning multiple paragraphs and inline marks', () => {
    const { root, tiptap } = mountRow(
      'p1',
      '<p>First <em>italic</em></p><p>Second</p>',
    );
    const emText = tiptap.querySelector('em')!.firstChild!;
    const secondText = tiptap.querySelectorAll('p')[1].firstChild!;
    const range = document.createRange();
    range.setStart(emText, 0);
    range.setEnd(secondText, 3);

    const hit = staticSelectionFromRange(range, root);
    // ProseMirror textContent concatenates paragraphs with no separator: "First italicSecond".
    expect('First italicSecond'.slice(hit!.start, hit!.end)).toBe('italicSec');
  });

  it('handles element-node range boundaries (e.g. triple click)', () => {
    const { root, tiptap } = mountRow('p1', '<p>One</p><p>Two</p>');
    const p2 = tiptap.querySelectorAll('p')[1];
    const range = document.createRange();
    range.setStart(p2, 0);
    range.setEnd(p2, 1);

    const hit = staticSelectionFromRange(range, root);
    expect('OneTwo'.slice(hit!.start, hit!.end)).toBe('Two');
  });

  it('handles UTF-16 surrogate pairs consistently with JS string indices', () => {
    const content = 'A 🪷 lotus';
    const { root, tiptap } = mountRow('p1', `<p>${content}</p>`);
    const textNode = tiptap.querySelector('p')!.firstChild!;
    const start = content.indexOf('lotus');
    const end = start + 'lotus'.length;
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, end);

    const hit = staticSelectionFromRange(range, root);
    expect(hit).toMatchObject({ start, end });
    expect(content.slice(hit!.start, hit!.end)).toBe('lotus');
  });

  it('returns null when selecting only synthetic text', () => {
    const { root, tiptap } = mountRow(
      'p1',
      '<p>Text<sup type="endNoteLink">1</sup></p>',
    );
    const sup = tiptap.querySelector('sup')!;
    const range = document.createRange();
    range.setStart(sup.firstChild!, 0);
    range.setEnd(sup.firstChild!, 1);

    expect(staticSelectionFromRange(range, root)).toBeNull();
    expect(textOffsetAt(tiptap, sup, 1)).toBe(4);
  });

  it('returns null for collapsed, cross-passage, or contenteditable selections', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <div data-stack-passage="p1"><div class="tiptap"><p>First</p></div></div>
      <div data-stack-passage="p2"><div class="tiptap"><p>Second</p></div></div>
      <div data-stack-passage="p3"><div class="tiptap" contenteditable="true"><p>Live</p></div></div>
    `;
    document.body.appendChild(root);

    const p1Text = root.querySelector('[data-stack-passage="p1"] p')!.firstChild!;
    const p2Text = root.querySelector('[data-stack-passage="p2"] p')!.firstChild!;
    const p3Text = root.querySelector('[data-stack-passage="p3"] p')!.firstChild!;

    const collapsed = document.createRange();
    collapsed.setStart(p1Text, 1);
    collapsed.setEnd(p1Text, 1);
    expect(staticSelectionFromRange(collapsed, root)).toBeNull();

    const cross = document.createRange();
    cross.setStart(p1Text, 0);
    cross.setEnd(p2Text, 2);
    expect(staticSelectionFromRange(cross, root)).toBeNull();

    const live = document.createRange();
    live.setStart(p3Text, 0);
    live.setEnd(p3Text, 4);
    expect(staticSelectionFromRange(live, root)).toBeNull();
  });
});

describe('addCommentMarkToPassageDoc', () => {
  it('applies a comment mark remotely without dirtying the document and preserves overlapping comments', () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([{ uuid: 'p1', label: '1.1', type: 'translation' }]);
    work.store.create('p1', [
      {
        type: 'paragraph',
        attrs: { uuid: 'para-1' },
        content: [
          { type: 'text', text: 'Homage to ' },
          {
            type: 'text',
            text: 'the Buddha',
            marks: [
              {
                type: 'comment',
                attrs: { uuid: 'ann-existing', comment: 'thread-existing' },
              },
            ],
          },
          { type: 'text', text: '.' },
        ],
      },
    ]);
    const doc = work.store.ensure('p1');
    doc.markSynced();

    const applied = addCommentMarkToPassageDoc(doc, {
      annotationUuid: 'ann-new',
      commentUuid: 'thread-new',
      start: 7,
      end: 17,
    });

    expect(applied).toBe(true);
    expect(doc.isDirty).toBe(false);
    expect(doc.loadedCommentAnnotations().sort()).toEqual([
      'ann-existing',
      'ann-new',
    ]);

    const marks: { uuid: string; comment: string; text: string }[] = [];
    doc.toNode().descendants((node) => {
      if (!node.isText || !node.text) return true;
      for (const mark of node.marks) {
        if (mark.type.name === 'comment') {
          marks.push({
            uuid: mark.attrs.uuid,
            comment: mark.attrs.comment,
            text: node.text,
          });
        }
      }
      return false;
    });

    expect(marks.filter((m) => m.comment === 'thread-new').map((m) => m.text).join('')).toBe(
      'to the Bud',
    );
    expect(
      marks.filter((m) => m.comment === 'thread-existing').map((m) => m.text).join(''),
    ).toBe('the Buddha');
  });

  it('spans a mention atom and multiple paragraphs, and returns false when out of range', () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([{ uuid: 'p1', label: '1.1', type: 'translation' }]);
    work.store.create('p1', [
      {
        type: 'paragraph',
        attrs: { uuid: 'para-1' },
        content: [
          { type: 'text', text: 'Before ' },
          {
            type: 'mention',
            attrs: {
              uuid: 'm-1',
              items: [{ uuid: 'mi-1', entity: 'e-1', linkType: 'work', text: 'Toh 1' }],
            },
          },
          { type: 'text', text: ' after' },
        ],
      },
      {
        type: 'paragraph',
        attrs: { uuid: 'para-2' },
        content: [{ type: 'text', text: ' second' }],
      },
    ]);
    const doc = work.store.ensure('p1');
    doc.markSynced();

    // Real textContent is "Before  after second" (length 20).
    expect(
      addCommentMarkToPassageDoc(doc, {
        annotationUuid: 'ann-span',
        commentUuid: 'thread-span',
        start: 0,
        end: doc.text.length,
      }),
    ).toBe(true);
    expect(doc.isDirty).toBe(false);

    expect(
      addCommentMarkToPassageDoc(doc, {
        annotationUuid: 'ann-oob',
        commentUuid: 'thread-oob',
        start: 100,
        end: 110,
      }),
    ).toBe(false);
  });
});
