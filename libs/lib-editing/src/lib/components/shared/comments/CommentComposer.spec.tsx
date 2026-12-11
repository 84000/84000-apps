import { act, fireEvent, render, screen } from '@testing-library/react';

import { CommentComposer } from './CommentComposer';
import { findComposer, stubComposerLayout } from './comment-composer.fixture';

// See PassageStackController.spec.ts — the mention list reaches
// `data-access/ssr` through the shared barrel, which leaks these.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  searchEntities: jest.fn().mockResolvedValue([]),
}));

jest.mock('../NavigationContext', () => ({
  useNavigation: () => ({ uuid: 'w1', toh: 'toh1' }),
}));

const LEGACY =
  '<div hidden="" data-legacy-annotation-uuid="9d7a1c52-6c1e-4f43-9a55-0a4f1d1f3b21" ' +
  'data-legacy-content="&lt;ref target=&quot;/translation/toh3067.html&quot;&gt;F.138.b&lt;/ref&gt;"></div>';

const MENTION =
  '<span data-items="[{&quot;uuid&quot;:&quot;m1&quot;,&quot;entity&quot;:&quot;w1&quot;,&quot;linkType&quot;:&quot;work&quot;,&quot;displayText&quot;:&quot;toh251&quot;}]" class="mention-container" data-type="mention">' +
  '<a class="mention-link" type="mention" uuid="m1" entity="w1" entity-type="work" href="/entity/work/w1" target="_blank" rel="noreferrer noopener">toh251</a></span>';

const composer = (name = 'Reply…') => findComposer(name);

const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;

const edit = (run: () => void) => act(async () => run());

const key = (box: HTMLElement, init: KeyboardEventInit) =>
  act(async () => {
    fireEvent.keyDown(box, init);
  });

beforeAll(stubComposerLayout);

describe('CommentComposer', () => {
  it('is a textbox named for its placeholder, which cannot send while empty', async () => {
    render(
      <CommentComposer
        placeholder="Add a comment…"
        submitLabel="Comment"
        onSubmit={jest.fn()}
      />,
    );
    const { editor } = await composer('Add a comment…');
    expect(button('Comment').disabled).toBe(true);

    await edit(() => editor.commands.insertContent('   '));
    expect(button('Comment').disabled).toBe(true);

    await edit(() => editor.commands.insertContent('Noted.'));
    expect(button('Comment').disabled).toBe(false);
  });

  it('sends paragraphs and line breaks as HTML', async () => {
    const onSubmit = jest.fn();
    render(<CommentComposer onSubmit={onSubmit} />);
    const { editor } = await composer();

    await edit(() =>
      editor
        .chain()
        .focus()
        .insertContent('first line')
        .setHardBreak()
        .insertContent('second line')
        .splitBlock()
        .insertContent('second paragraph')
        .run(),
    );
    await act(async () => fireEvent.click(button('Reply')));

    expect(onSubmit).toHaveBeenCalledWith(
      '<p>first line<br>second line</p><p>second paragraph</p>',
    );
  });

  it('breaks a line on Shift+Enter, starts a paragraph on Enter and sends on Cmd/Ctrl+Enter', async () => {
    const onSubmit = jest.fn();
    render(<CommentComposer onSubmit={onSubmit} />);
    const { box, editor } = await composer();

    await edit(() => editor.chain().focus().insertContent('one').run());
    await key(box, { key: 'Enter', shiftKey: true });
    await edit(() => editor.commands.insertContent('two'));
    await key(box, { key: 'Enter' });
    await edit(() => editor.commands.insertContent('three'));
    await key(box, { key: 'Enter', ctrlKey: true });

    expect(onSubmit).toHaveBeenCalledWith('<p>one<br>two</p><p>three</p>');
  });

  it('cancels on Escape', async () => {
    const onCancel = jest.fn();
    render(<CommentComposer onSubmit={jest.fn()} onCancel={onCancel} />);
    const { box, editor } = await composer();

    await edit(() => editor.commands.focus());
    await key(box, { key: 'Escape' });

    expect(onCancel).toHaveBeenCalled();
  });

  it('closes the mention list on Escape without cancelling', async () => {
    const onCancel = jest.fn();
    render(<CommentComposer onSubmit={jest.fn()} onCancel={onCancel} />);
    const { box, editor } = await composer();

    await edit(() => editor.chain().focus().insertContent('@toh').run());
    await key(box, { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();

    await key(box, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('edits a saved comment: its mention in place, its legacy block hidden and kept last', async () => {
    const onSubmit = jest.fn();
    render(
      <CommentComposer
        initialValue={`<p>See ${MENTION} here</p>${LEGACY}`}
        submitLabel="Save"
        onSubmit={onSubmit}
      />,
    );
    const { box, editor } = await composer();

    expect(box.querySelector('a.mention-link')?.textContent).toBe('toh251');
    expect(box.textContent).not.toContain('legacy');
    expect(box.textContent).not.toContain('ref target');
    // Unchanged: nothing to save.
    expect(button('Save').disabled).toBe(true);

    // Select-all and delete can only empty the text, never the block.
    await edit(() => editor.chain().selectAll().deleteSelection().run());
    expect(button('Save').disabled).toBe(true);
    await edit(() => editor.commands.undo());

    await edit(() => editor.chain().focus('end').insertContent('!').run());
    expect(button('Save').disabled).toBe(false);
    await act(async () => fireEvent.click(button('Save')));

    expect(onSubmit).toHaveBeenCalledWith(
      `<p>See ${MENTION} here!</p>${LEGACY}`,
    );
  });

  it('edits a body the backfill wrote: its mention bytes differ, its meaning does not', async () => {
    const items =
      '[{&quot;uuid&quot;: &quot;m9&quot;, &quot;entity&quot;: &quot;f1&quot;, &quot;linkToh&quot;: &quot;toh3067&quot;, ' +
      '&quot;linkType&quot;: &quot;folio&quot;, &quot;displayText&quot;: &quot;Toh 3067, F.138.b&quot;}]';
    const backfilled =
      `<span class="mention-container" data-type="mention" data-items="${items}">` +
      '<a class="mention-link" type="mention" uuid="m9" entity="f1" entity-type="folio" ' +
      'href="/entity/folio/f1" target="_blank" rel="noreferrer noopener">Toh 3067, F.138.b</a></span>';
    const onSubmit = jest.fn();
    render(
      <CommentComposer
        initialValue={`<p>F.138.b</p><p>${backfilled}</p>${LEGACY}`}
        submitLabel="Save"
        onSubmit={onSubmit}
      />,
    );
    const { box, editor } = await composer();

    expect(box.querySelector('a.mention-link')?.textContent).toBe(
      'Toh 3067, F.138.b',
    );
    expect(button('Save').disabled).toBe(true);

    await edit(() =>
      editor.chain().focus('end').insertContent(' checked').run(),
    );
    expect(button('Save').disabled).toBe(false);
    await act(async () => fireEvent.click(button('Save')));

    const [sent] = onSubmit.mock.calls[0] as [string];
    const container = document.createElement('div');
    container.innerHTML = sent;
    const link = container.querySelector('a.mention-link[type="mention"]');
    expect(link?.textContent).toBe('Toh 3067, F.138.b');
    expect(link?.getAttribute('entity')).toBe('f1');
    expect(link?.getAttribute('entity-type')).toBe('folio');
    expect(link?.getAttribute('href')).toBe('/entity/folio/f1');
    expect(
      JSON.parse(
        container
          .querySelector('[data-type="mention"]')
          ?.getAttribute('data-items') ?? '[]',
      ),
    ).toEqual([
      {
        uuid: 'm9',
        entity: 'f1',
        linkToh: 'toh3067',
        linkType: 'folio',
        displayText: 'Toh 3067, F.138.b',
      },
    ]);
    expect(sent.startsWith('<p>F.138.b</p><p>')).toBe(true);
    expect(sent.endsWith(`checked</p>${LEGACY}`)).toBe(true);
  });

  it('moves Home and End to the ends of a paragraph that holds a mention', async () => {
    render(
      <CommentComposer
        initialValue={`<p>Mention target see ${MENTION}</p>`}
        onSubmit={jest.fn()}
      />,
    );
    const { box, editor } = await composer();

    await edit(() => editor.chain().focus().setTextSelection(5).run());
    await key(box, { key: 'Home' });
    expect(editor.state.selection.from).toBe(1);

    await key(box, { key: 'End' });
    expect(editor.state.selection.from).toBe(
      editor.state.doc.child(0).nodeSize - 1,
    );
  });

  it('sends once while a send is in flight, and holds the text still', async () => {
    let finish = () => undefined as void;
    const onSubmit = jest.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    render(<CommentComposer onSubmit={onSubmit} />);
    const { box, editor } = await composer();

    await edit(() => editor.chain().focus().insertContent('Noted.').run());
    await key(box, { key: 'Enter', ctrlKey: true });
    await key(box, { key: 'Enter', ctrlKey: true });
    await act(async () => fireEvent.click(button('Reply')));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    // Typed while sending: refused, rather than lost when the send lands.
    await edit(() => editor.commands.insertContent(' more'));
    expect(editor.getText()).toBe('Noted.');
    expect(box.getAttribute('contenteditable')).toBe('true');

    await act(async () => finish());
    await edit(() => editor.commands.insertContent(' more'));
    expect(editor.getText()).toBe('Noted. more');
  });

  it('cannot send a mention that has no label, which would not be kept', async () => {
    const unlabelled = MENTION.replace(
      /,&quot;displayText&quot;:&quot;toh251&quot;/,
      '',
    );
    render(
      <CommentComposer
        initialValue={`<p>See ${unlabelled}</p>`}
        submitLabel="Save"
        onSubmit={jest.fn()}
      />,
    );
    const { editor } = await composer();

    await edit(() => editor.chain().focus('end').insertContent('!').run());
    expect(button('Save').disabled).toBe(true);
  });

  it('reads a bare-text body as paragraphs and breaks', async () => {
    render(
      <CommentComposer
        initialValue={'One\ntwo\n\nThree'}
        onSubmit={jest.fn()}
      />,
    );
    const { box } = await composer();

    expect(box.innerHTML).toContain('One<br');
    expect(box.querySelectorAll('p')).toHaveLength(2);
  });
});
