import { getSchema, type JSONContent } from '@tiptap/core';
import { GapCursor } from '@tiptap/pm/gapcursor';
import type { Node as PMNode } from '@tiptap/pm/model';
import {
  EditorState,
  NodeSelection,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { Doc } from 'yjs';
import {
  ANNOTATION_TOH_TYPES,
  PassageLoader,
  type PassageSource,
} from '@eightyfourthousand/lib-doc-model';

import { slashCommandPluginKey } from '../editor/extensions/SlashCommand/SlashCommand';
import { Mention } from '../editor/extensions/Mention/Mention';
import { MentionSSR } from '../editor/extensions/Mention/Mention.ssr';
import { mentionSuggestionPluginKey } from '../editor/extensions/Mention/MentionSuggestion';
import { renderTranslationHTML } from '../reader/translation-html';
import { BoundaryKeymap, secondEnterSplit } from './BoundaryKeymap';
import { buildStackEditorExtensions } from './stack-editor-extensions';
import { buildStackSchemaExtensions } from './stack-extensions';
import { createStackWorkDocument } from './stack-work';
import type { CommandSuggestionItem } from '../editor/extensions/SlashCommand/SuggestionList';
import type { StackKeyboardDelegate } from './types';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const delegate = (): StackKeyboardDelegate => ({
  focusRelative: () => false,
  splitAtSelection: () => false,
  insertPassageAfter: () => false,
  mergeWithPrevious: () => false,
  extendPassageSelection: () => false,
  undo: () => false,
  redo: () => false,
});

const editorExtensions = () => {
  const doc = new Doc();
  const passage = doc.getXmlFragment('content');
  return buildStackEditorExtensions({
    uuid: 'p0',
    fragment: passage,
    undoManager: { destroy: () => undefined } as never,
    delegate: delegate(),
  });
};

const names = (extensions: ReturnType<typeof buildStackSchemaExtensions>) =>
  extensions.map((extension) => extension.name);

describe('stack schema extensions', () => {
  it('replaces the passage wrapper with a single-passage top node', () => {
    const list = names(buildStackSchemaExtensions());

    // Passage identity lives in the spine, so there is no passage node and no
    // translation document wrapping a whole panel.
    expect(list).not.toContain('passage');
    expect(list).not.toContain('translationDocument');
    expect(list).toContain('doc');
  });

  it('declares a toh scope on every annotation-bearing type', () => {
    const schema = getSchema(buildStackSchemaExtensions());

    const missing = ANNOTATION_TOH_TYPES.filter((type) => {
      const spec = schema.nodes[type]?.spec ?? schema.marks[type]?.spec;
      return !spec?.attrs || !('toh' in spec.attrs);
    });

    expect(missing).toEqual([]);
  });

  // `AnnotationToh` is the *intentional* declaration of the toh attribute,
  // tied to `ANNOTATION_TOH_TYPES` — which is why `translationSSRExtensions`
  // carries it and no `TranslationMetadata`. In this list it is belt and
  // braces: `TranslationMetadata` declares `toh` on every type as a side
  // effect of declaring uuid/type/invalid, so retention does not depend on
  // it. Verified both ways — see the round trip below, which passes with and
  // without it. Kept so that dropping `TranslationMetadata` from this list
  // could not silently take toh scopes with it.
  //
  // Note this list is *not* what renders a static row; that is
  // `renderTranslationHTML`, which brings its own. Asserting `data-toh` here
  // would be testing a path nothing uses.
  it('carries no editor-only commands, so parsing cannot depend on them', () => {
    const list = names(buildStackSchemaExtensions());

    // The schema set feeds `PassageDoc` and the static renderer as well as the
    // editors; a plugin in here would be loaded in contexts that have no view.
    expect(list).not.toContain('slashCommand');
    expect(list).not.toContain('abbreviationCommand');
  });

  // The reader builds its schema from here, so the mention node must be the
  // schema-only one: the authoring one brings the suggestion menu with it.
  it('uses the schema-only mention node', () => {
    const schema = buildStackSchemaExtensions();

    expect(schema).toContain(MentionSSR);
    expect(schema).not.toContain(Mention);
  });
});

describe('stack editor extensions', () => {
  it('adds the slash menu on top of the schema', () => {
    const list = names(editorExtensions());

    expect(list).toContain('slashCommand');
    expect(list).not.toContain('abbreviationCommand');
    expect(list).toContain('collaboration');
    expect(list).toContain('boundaryKeymap');
  });

  it('swaps in the authoring mention node, keeping one mention node', () => {
    const extensions = editorExtensions();

    expect(extensions).toContain(Mention);
    expect(extensions).not.toContain(MentionSSR);
    expect(names(extensions).filter((name) => name === 'mention')).toHaveLength(
      1,
    );
  });

  it('routes the slash menu Passage item to the spine, not to splitPassage', () => {
    const calls: string[] = [];
    const stackDelegate: StackKeyboardDelegate = {
      ...delegate(),
      splitAtSelection: (uuid) => {
        calls.push(uuid);
        return true;
      },
    };

    const doc = new Doc();
    const extensions = buildStackEditorExtensions({
      uuid: 'p7',
      fragment: doc.getXmlFragment('content'),
      undoManager: { destroy: () => undefined } as never,
      delegate: stackDelegate,
    });

    const slash = extensions.find((e) => e.name === 'slashCommand');
    const items = slash?.options.suggestion.items({
      query: 'passage',
      editor: { storage: { mention: {} } },
    });
    expect(items).toHaveLength(1);

    // `splitPassage` and `normalizeLabelsAfter` are PassageNode commands this
    // model does not have; a split is a spine operation.
    const chain = {
      deleteRange: () => chain,
      run: () => true,
    };
    items[0].command({
      editor: { chain: () => chain },
      range: { from: 0, to: 1 },
    });

    expect(calls).toEqual(['p7']);
  });
});

describe('slash menu entries by tab', () => {
  const slashItems = (
    tab?: string,
    over: Partial<StackKeyboardDelegate> = {},
  ) => {
    const slash = buildStackEditorExtensions({
      uuid: 'p0',
      fragment: new Doc().getXmlFragment('content'),
      undoManager: { destroy: () => undefined } as never,
      delegate: { ...delegate(), ...over },
      tab,
    }).find((e) => e.name === 'slashCommand');
    const items: CommandSuggestionItem[] = slash?.options.suggestion.items({
      query: '',
      editor: { storage: { mention: {} } },
    });
    return items;
  };
  const titles = (tab?: string) => slashItems(tab).map((item) => item.title);

  /**
   * An editor over "Entry." and a line holding only "/passage", caret at its
   * end, that applies the deletes the command asks for. In a quote, the line
   * is the quote's second, after "Quoted.".
   */
  const typedOnOwnLine = (inQuote = false) => {
    const schema = getSchema(buildStackSchemaExtensions());
    const line = (text: string) =>
      schema.node('paragraph', null, [schema.text(text)]);
    const doc = schema.node('doc', null, [
      line('Entry.'),
      inQuote
        ? schema.node('blockquote', null, [line('Quoted.'), line('/passage')])
        : line('/passage'),
    ]);
    let state = EditorState.create({
      doc,
      selection: TextSelection.atEnd(doc),
    });
    const editor = {
      get state() {
        return state;
      },
      chain: () => ({
        deleteRange: ({ from, to }: { from: number; to: number }) => ({
          run: () => {
            state = state.apply(state.tr.delete(from, to));
            return true;
          },
        }),
      }),
    };
    const end = TextSelection.atEnd(doc).from;
    return { editor, range: { from: end - '/passage'.length, to: end } };
  };

  /** Run "Passage" in `tab`, recording what it asked the controller for. */
  const runPassage = (
    tab?: string,
    { inQuote = false, inserts = true } = {},
  ) => {
    const calls: unknown[][] = [];
    const items = slashItems(tab, {
      splitAtSelection: (...args) => (calls.push(['split', ...args]), true),
      insertPassageAfter: (...args) => (
        calls.push(['insert', ...args]),
        inserts
      ),
    });
    const passage = items.find((item) => item.title === 'Passage');
    const { editor, range } = typedOnOwnLine(inQuote);
    passage?.command({ editor, range } as never);
    const lines: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.isTextblock) lines.push(node.textContent);
      return true;
    });
    return { calls, lines };
  };

  it('keeps an empty line inside a quote, and one the insert refused', () => {
    expect(runPassage('endnotes', { inQuote: true }).lines).toEqual([
      'Entry.',
      'Quoted.',
      '',
    ]);
    expect(runPassage('endnotes', { inserts: false }).lines).toEqual([
      'Entry.',
      '',
    ]);
  });

  it('offers the same entries in every tab, and typed ones in two', () => {
    const entries = [
      'Text',
      'Passage',
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Mention',
      'Bullet List',
      'Numbered List',
      'Quote',
    ];
    for (const tab of ['endnotes', 'abbreviations', undefined]) {
      expect(titles(tab)).toEqual(entries);
    }
    const withTypes = (types: string[]) => [
      ...entries.slice(0, 2),
      ...types,
      ...entries.slice(2),
    ];
    expect(titles('front')).toEqual(
      withTypes(['Acknowledgment', 'Introduction', 'Summary']),
    );
    expect(titles('translation')).toEqual(
      withTypes([
        'Appendix',
        'Colophon',
        'Homage',
        'Prelude',
        'Prologue',
        'Translation',
      ]),
    );
  });

  it('splits the passage in the Front and Translation tabs', () => {
    for (const tab of ['front', 'translation', undefined]) {
      expect(runPassage(tab)).toEqual({
        calls: [['split', 'p0']],
        lines: ['Entry.', ''],
      });
    }
  });

  it('adds an empty endnote after the current one in the Endnotes tab', () => {
    expect(runPassage('endnotes')).toEqual({
      calls: [['insert', 'p0', 'endnotes', {}]],
      lines: ['Entry.'],
    });
  });

  it('adds an abbreviation with placeholders, the key selected', () => {
    const { calls, lines } = runPassage('abbreviations');
    expect(lines).toEqual(['Entry.']);
    const [[kind, uuid, type, options]] = calls as [
      [
        string,
        string,
        string,
        { content: JSONContent[]; focus: { from: number; to: number } },
      ],
    ];
    expect([kind, uuid, type]).toEqual(['insert', 'p0', 'abbreviations']);
    const doc = getSchema(buildStackSchemaExtensions()).nodeFromJSON({
      type: 'doc',
      content: options.content,
    });
    const fields: [string, string][] = [];
    doc.descendants((node) => {
      if (node.isInline && !node.isText) {
        fields.push([node.type.name, node.textContent]);
      }
      return true;
    });
    expect(fields).toEqual([
      ['abbreviation', 'A'],
      ['hasAbbreviation', 'Abbreviation'],
    ]);
    const { from, to } = options.focus;
    expect(doc.resolve(from).parent.type.name).toBe('abbreviation');
    expect(doc.textBetween(from, to)).toBe('A');
  });

  it('splits into the chosen type', () => {
    const calls: unknown[][] = [];
    const slash = buildStackEditorExtensions({
      uuid: 'p7',
      fragment: new Doc().getXmlFragment('content'),
      undoManager: { destroy: () => undefined } as never,
      delegate: {
        ...delegate(),
        splitAtSelection: (...args) => {
          calls.push(args);
          return true;
        },
      },
      tab: 'translation',
    }).find((e) => e.name === 'slashCommand');
    const items = slash?.options.suggestion.items({
      query: 'colophon',
      editor: { storage: { mention: {} } },
    });
    const colophon = items[0];
    const chain = { deleteRange: () => chain, run: () => true };
    colophon.command({
      editor: { chain: () => chain },
      range: { from: 0, to: 1 },
    });

    expect(colophon.title).toBe('Colophon');
    expect(calls).toEqual([['p7', undefined, 'colophon']]);
  });
});

describe('BoundaryKeymap suggestion guard', () => {
  const shortcuts = (delegate: StackKeyboardDelegate) =>
    (
      BoundaryKeymap.config.addKeyboardShortcuts as (this: {
        options: { uuid: string; delegate: StackKeyboardDelegate };
      }) => Record<string, (props: { editor: unknown }) => boolean>
    ).call({ options: { uuid: 'p0', delegate } });

  /**
   * `PluginKey.getState(state)` reads `state[key.key]`, and that property is
   * runtime-only — it is absent from prosemirror's published types.
   */
  const stateKey = (key: PluginKey) => (key as unknown as { key: string }).key;

  /** An editor whose doc is one empty paragraph, caret at the end. */
  const fakeEditor = (suggestionActive: boolean) => {
    const pluginState = suggestionActive ? { active: true } : { active: false };
    return {
      state: {
        [stateKey(slashCommandPluginKey)]: pluginState,
        [stateKey(mentionSuggestionPluginKey)]: { active: false },
        selection: { empty: true, $from: { pos: 1, index: () => 0 } },
        doc: { childCount: 1, content: { size: 2 } },
      },
      view: { endOfTextblock: () => true },
    };
  };

  // Regression: this extension runs at priority 1000, ahead of the suggestion
  // plugins. Enter used to split the passage while the slash menu was open,
  // instead of choosing the highlighted item — which left the `/passage`
  // trigger text behind in the head passage. Verified in a browser against
  // toh145 before and after.
  it('yields Enter and the arrows while a suggestion menu is open', () => {
    const calls: string[] = [];
    const delegate: StackKeyboardDelegate = {
      focusRelative: () => (calls.push('focusRelative'), true),
      splitAtSelection: () => (calls.push('split'), true),
      insertPassageAfter: () => false,
      mergeWithPrevious: () => true,
      extendPassageSelection: () => false,
      undo: () => true,
      redo: () => true,
    };
    const keys = shortcuts(delegate);
    const editor = fakeEditor(true);

    expect(keys['Enter']({ editor })).toBe(false);
    expect(keys['ArrowUp']({ editor })).toBe(false);
    expect(keys['ArrowDown']({ editor })).toBe(false);
    expect(keys['Mod-Enter']({ editor })).toBe(false);
    expect(calls).toEqual([]);
  });

  it('does not swallow Enter when no menu is open', () => {
    const calls: string[] = [];
    const delegate: StackKeyboardDelegate = {
      focusRelative: () => true,
      splitAtSelection: () => (calls.push('split'), true),
      insertPassageAfter: () => false,
      mergeWithPrevious: () => true,
      extendPassageSelection: () => false,
      undo: () => true,
      redo: () => true,
    };

    // A real state, because `atDocEnd` resolves `Selection.atEnd` against the
    // document. Two blocks with an empty trailing one is the "second Enter"
    // shape, which is what now reaches the delegate — a single Enter at the end
    // of a passage is the editor's to handle. No suggestion plugins are
    // installed, so the guard reads them as closed, which is the case covered.
    const schema = getSchema(buildStackSchemaExtensions());
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('text')]),
      schema.node('paragraph', null, []),
    ]);
    let state = EditorState.create({ doc });
    state = state.apply(state.tr.setSelection(Selection.atEnd(state.doc)));
    const editor = {
      state,
      view: { endOfTextblock: () => true },
      chain: () => ({
        deleteCurrentNode: () => ({ run: () => true }),
        run: () => true,
      }),
    };

    expect(shortcuts(delegate)['Enter']({ editor })).toBe(true);
    expect(calls).toEqual(['split']);
  });
});

describe('BoundaryKeymap Enter and Backspace', () => {
  const shortcuts = (delegate: StackKeyboardDelegate) =>
    (
      BoundaryKeymap.config.addKeyboardShortcuts as (this: {
        options: { uuid: string; delegate: StackKeyboardDelegate };
      }) => Record<string, (props: { editor: unknown }) => boolean>
    ).call({ options: { uuid: 'p0', delegate } });

  const splitPositions = new WeakMap<StackKeyboardDelegate, number[]>();
  /** Where the last split was asked for, when the keymap named a position. */
  const splitAt = (delegate: StackKeyboardDelegate) =>
    splitPositions.get(delegate)?.at(-1);

  const spyDelegate = () => {
    const calls: string[] = [];
    const positions: number[] = [];
    const delegate: StackKeyboardDelegate = {
      focusRelative: () => true,
      splitAtSelection: (_uuid, at) => {
        calls.push('split');
        if (at !== undefined) positions.push(at);
        return true;
      },
      insertPassageAfter: () => false,
      mergeWithPrevious: () => (calls.push('merge'), true),
      extendPassageSelection: () => false,
      undo: () => true,
      redo: () => true,
    };
    splitPositions.set(delegate, positions);
    return { calls, delegate };
  };

  /**
   * A real EditorState plus the bits of `Editor` the handlers touch. Real,
   * because `atDocEnd` resolves `Selection.atEnd` and the empty-trailing-block
   * check reads the document.
   */
  const editorFor = (
    paragraphs: string[],
    caret: 'end' | 'start',
    joined: string[] = [],
  ) => {
    const schema = getSchema(buildStackSchemaExtensions());
    const doc = schema.node(
      'doc',
      null,
      paragraphs.map((text) =>
        schema.node('paragraph', null, text ? [schema.text(text)] : []),
      ),
    );
    let state = EditorState.create({ doc });
    state = state.apply(
      state.tr.setSelection(
        caret === 'end'
          ? Selection.atEnd(state.doc)
          : Selection.atStart(state.doc),
      ),
    );
    return {
      state,
      view: { endOfTextblock: () => true },
      chain: () => ({
        deleteCurrentNode: () => ({
          run: () => (joined.push('deleteCurrentNode'), true),
        }),
        run: () => true,
      }),
      commands: { joinBackward: () => (joined.push('joinBackward'), true) },
    };
  };

  // Reported: Enter at the end of a passage created a new passage. It should
  // do what Enter does everywhere else and start a paragraph; the passage
  // gesture is a second Enter, or the slash menu.
  it('leaves a single Enter at the end of a passage to the editor', () => {
    const { calls, delegate } = spyDelegate();
    const editor = editorFor(['text'], 'end');

    expect(shortcuts(delegate)['Enter']({ editor })).toBe(false);
    expect(calls).toEqual([]);
  });

  it('splits on a second Enter, before the empty paragraph the first made', () => {
    const { calls, delegate } = spyDelegate();
    const editor = editorFor(['text', ''], 'end');

    expect(shortcuts(delegate)['Enter']({ editor })).toBe(true);
    expect(calls).toEqual(['split']);
    // Between the two blocks, so the empty paragraph goes to the new passage
    // and the head does not end in a blank line.
    expect(splitAt(delegate)).toBe(editor.state.doc.child(0).nodeSize);
  });

  // DEV-842: in a line group the first Enter adds a line to the group, so the
  // second found no empty top-level block and added another line instead.
  it('splits on a second Enter at the end of a line group', () => {
    const { calls, delegate } = spyDelegate();
    const schema = getSchema(buildStackSchemaExtensions());
    const line = (text: string) =>
      schema.node('line', null, text ? [schema.text(text)] : []);
    const doc = schema.node('doc', null, [
      schema.node('lineGroup', null, [line('one'), line('two'), line('')]),
    ]);
    let state = EditorState.create({ doc });
    state = state.apply(state.tr.setSelection(Selection.atEnd(state.doc)));
    const editor = {
      state,
      view: {
        endOfTextblock: () => true,
        dispatch: (tr: Transaction) => {
          editor.state = editor.state.apply(tr);
        },
      },
    };

    expect(shortcuts(delegate)['Enter']({ editor })).toBe(true);
    expect(calls).toEqual(['split']);
    // The empty line left the group, as a paragraph, and the split is before it.
    expect(
      editor.state.doc.toJSON().content.map((n: { type: string }) => n.type),
    ).toEqual(['lineGroup', 'paragraph']);
    expect(editor.state.doc.child(0).childCount).toBe(2);
    expect(splitAt(delegate)).toBe(editor.state.doc.child(0).nodeSize);
  });

  it('does not treat an Enter in an empty passage as the second press', () => {
    const { calls, delegate } = spyDelegate();
    // One empty block only: the first Enter should still make a paragraph, so
    // the gesture is always two presses rather than one here and two there.
    expect(
      shortcuts(delegate)['Enter']({ editor: editorFor([''], 'end') }),
    ).toBe(false);
    expect(calls).toEqual([]);
  });

  it('merges on Backspace at the start of a passage', () => {
    const { calls, delegate } = spyDelegate();

    expect(
      shortcuts(delegate)['Backspace']({
        editor: editorFor(['text'], 'start'),
      }),
    ).toBe(true);
    expect(calls).toEqual(['merge']);
  });

  // Reported: after a merge, Backspace put the bubble menu over the passage and
  // a further press deleted a block. ProseMirror was falling through to
  // `selectNodeBackward` at a block start it could not join.
  it('joins rather than letting a block start select the block before it', () => {
    const { calls, delegate } = spyDelegate();
    const joined: string[] = [];
    // Caret at the start of the second block, which is not the doc start.
    const schema = getSchema(buildStackSchemaExtensions());
    const doc = schema.node('doc', null, [
      schema.node('heading', { level: 2 }, [schema.text('Summary')]),
      schema.node('paragraph', null, [schema.text('body')]),
    ]);
    let state = EditorState.create({ doc });
    const secondBlockStart = doc.child(0).nodeSize + 1;
    state = state.apply(
      state.tr.setSelection(
        Selection.near(state.doc.resolve(secondBlockStart), 1),
      ),
    );
    const editor = {
      state,
      view: { endOfTextblock: () => true },
      commands: { joinBackward: () => (joined.push('joinBackward'), true) },
    };

    expect(shortcuts(delegate)['Backspace']({ editor })).toBe(true);
    expect(joined).toEqual(['joinBackward']);
    expect(calls).toEqual([]);
  });

  it('leaves an ordinary character delete alone', () => {
    const { calls, delegate } = spyDelegate();
    const editor = {
      ...editorFor(['text'], 'end'),
      view: { endOfTextblock: () => false },
    };

    expect(shortcuts(delegate)['Backspace']({ editor })).toBe(false);
    expect(calls).toEqual([]);
  });

  describe('on rows that are edited in place', () => {
    const fixed = (delegate: StackKeyboardDelegate, singleLine = false) =>
      (
        BoundaryKeymap.config.addKeyboardShortcuts as (this: {
          options: {
            uuid: string;
            delegate: StackKeyboardDelegate;
            restructure: boolean;
            singleLine: boolean;
          };
        }) => Record<string, (props: { editor: unknown }) => boolean>
      ).call({
        options: { uuid: 'p0', delegate, restructure: false, singleLine },
      });

    it('leaves a second Enter to the editor rather than splitting', () => {
      const { calls, delegate } = spyDelegate();
      const joined: string[] = [];
      const editor = editorFor(['text', ''], 'end', joined);

      expect(fixed(delegate)['Enter']({ editor })).toBe(false);
      expect(fixed(delegate)['Mod-Enter']({ editor })).toBe(false);
      expect(calls).toEqual([]);
      expect(joined).toEqual([]);
    });

    it('swallows Backspace at the start rather than merging', () => {
      const { calls, delegate } = spyDelegate();
      const editor = editorFor(['text'], 'start');

      expect(fixed(delegate)['Backspace']({ editor })).toBe(true);
      expect(calls).toEqual([]);
    });

    it('adds no line to a single-line row', () => {
      const { calls, delegate } = spyDelegate();
      const editor = editorFor(['text'], 'end');

      expect(fixed(delegate, true)['Enter']({ editor })).toBe(true);
      expect(fixed(delegate, true)['Mod-Enter']({ editor })).toBe(true);
      expect(calls).toEqual([]);
    });
  });
});

describe('BoundaryKeymap arrows at a passage edge', () => {
  const shortcuts = (delegate: StackKeyboardDelegate) =>
    (
      BoundaryKeymap.config.addKeyboardShortcuts as (this: {
        options: { uuid: string; delegate: StackKeyboardDelegate };
      }) => Record<string, (props: { editor: unknown }) => boolean>
    ).call({ options: { uuid: 'p0', delegate } });

  const schema = getSchema(buildStackSchemaExtensions());
  const text = () => schema.node('paragraph', null, [schema.text('text')]);
  const audio = () => schema.node('audio', { src: 'a.mp3' });

  /** Each key the keymap sends to the next or previous passage. */
  const crossings = (doc: PMNode, selection: (doc: PMNode) => Selection) => {
    const calls: string[] = [];
    const keys = shortcuts({
      ...delegate(),
      focusRelative: (_uuid, direction, where) => (
        calls.push(`${direction} ${where}`),
        true
      ),
    });
    let state = EditorState.create({ doc });
    state = state.apply(state.tr.setSelection(selection(state.doc)));
    const editor = { state, view: { endOfTextblock: () => false } };
    const crossed = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].filter(
      (key) => keys[key]({ editor }),
    );
    return { crossed, calls };
  };

  // Regression: a passage ending in audio trapped the caret. Its last caret
  // position is the gap cursor after the audio, never a text caret. With the
  // node selected, ArrowRight is one step short (ProseMirror moves to the gap)
  // but ArrowDown leaves, as it does from a last line.
  it('leaves a passage that ends with an atom block', () => {
    const doc = schema.node('doc', null, [text(), audio()]);

    expect(
      crossings(doc, (d) => new GapCursor(d.resolve(d.content.size))),
    ).toEqual({
      crossed: ['ArrowRight', 'ArrowDown'],
      calls: ['1 start', '1 start'],
    });
    expect(crossings(doc, (d) => Selection.atEnd(d)).crossed).toEqual([
      'ArrowDown',
    ]);
    // Arriving from below with focus('end') spans the audio as text.
    expect(
      crossings(doc, (d) =>
        TextSelection.create(d, text().nodeSize, d.content.size),
      ).crossed,
    ).toEqual(['ArrowDown']);
  });

  it('leaves a passage that starts with an atom block', () => {
    const doc = schema.node('doc', null, [audio(), text()]);

    expect(crossings(doc, (d) => new GapCursor(d.resolve(0)))).toEqual({
      crossed: ['ArrowLeft', 'ArrowUp'],
      calls: ['-1 end', '-1 end'],
    });
    expect(crossings(doc, (d) => Selection.atStart(d)).crossed).toEqual([
      'ArrowUp',
    ]);
  });

  /** Each Shift+Arrow the keymap turns into a passage selection. */
  const extensions = (doc: PMNode, selection: (doc: PMNode) => Selection) => {
    const calls: string[] = [];
    const keys = shortcuts({
      ...delegate(),
      extendPassageSelection: (uuid, direction) => (
        calls.push(`${uuid} ${direction}`),
        true
      ),
    });
    let state = EditorState.create({ doc });
    state = state.apply(state.tr.setSelection(selection(state.doc)));
    const editor = { state, view: { endOfTextblock: () => true } };
    ['Left', 'Up', 'Right', 'Down'].forEach((key) =>
      keys[`Shift-Arrow${key}`]({ editor }),
    );
    return calls;
  };

  it('extends a selection past the edge into whole passages', () => {
    const doc = schema.node('doc', null, [text(), audio()]);

    // A selection running back to the start, then one onto the trailing audio.
    expect(extensions(doc, (d) => TextSelection.create(d, 4, 1))).toEqual([
      'p0 -1',
      'p0 -1',
    ]);
    expect(extensions(doc, (d) => Selection.atEnd(d))).toEqual([
      'p0 1',
      'p0 1',
    ]);
  });

  // The audio has no line of its own: Shift+Down from the text's last line
  // leaves, as a drag past the passage does.
  it('extends down from the text before a trailing atom block', () => {
    const doc = schema.node('doc', null, [text(), audio()]);

    expect(extensions(doc, (d) => TextSelection.create(d, 2, 3))).toEqual([
      'p0 1',
    ]);
  });

  it('extends a selection within the passage as usual', () => {
    const doc = schema.node('doc', null, [text(), text()]);

    // Mid-way through the first of two blocks, at neither edge.
    expect(extensions(doc, (d) => TextSelection.create(d, 2, 3))).toEqual([]);
  });

  it('extends down through a trailing line group line by line', () => {
    const line = (value: string) =>
      schema.node('line', null, [schema.text(value)]);
    const doc = schema.node('doc', null, [
      text(),
      schema.node('lineGroup', null, [line('one'), line('two')]),
    ]);
    // In the group's first line: the passage's last top-level block, but not
    // its last line.
    const inFirstLine = text().nodeSize + 3;

    expect(
      extensions(doc, (d) => TextSelection.create(d, inFirstLine)),
    ).toEqual([]);
  });

  it('keeps the arrows inside the passage away from its edges', () => {
    const doc = schema.node('doc', null, [text(), audio(), text()]);

    expect(
      crossings(doc, (d) => NodeSelection.create(d, text().nodeSize)).crossed,
    ).toEqual([]);
    expect(crossings(doc, (d) => TextSelection.create(d, 3)).crossed).toEqual(
      [],
    );
  });
});

describe('secondEnterSplit', () => {
  const schema = getSchema(buildStackSchemaExtensions());
  const text = (value: string) => (value ? [schema.text(value)] : []);
  const p = (value: string) => schema.node('paragraph', null, text(value));
  const line = (value: string) => schema.node('line', null, text(value));
  const group = (...lines: string[]) =>
    schema.node('lineGroup', null, lines.map(line));

  /** A state over these blocks, caret at the very end. */
  const stateAtEnd = (...blocks: ReturnType<typeof p>[]) => {
    const state = EditorState.create({ doc: schema.node('doc', null, blocks) });
    return state.apply(state.tr.setSelection(Selection.atEnd(state.doc)));
  };

  const types = (state: EditorState) =>
    (state.doc.toJSON().content as { type: string }[]).map((n) => n.type);

  it('cuts before an empty trailing paragraph, with no edit', () => {
    const state = stateAtEnd(p('text'), p(''));
    expect(secondEnterSplit(state)).toEqual({ at: 6, tr: null });
  });

  it('is not the gesture with text in the caret block', () => {
    expect(secondEnterSplit(stateAtEnd(p('text'), p('more')))).toBeNull();
    expect(secondEnterSplit(stateAtEnd(group('one', 'two')))).toBeNull();
  });

  it('is not the gesture in an empty passage', () => {
    expect(secondEnterSplit(stateAtEnd(p('')))).toBeNull();
    expect(secondEnterSplit(stateAtEnd(group('')))).toBeNull();
  });

  it('is not the gesture away from the end of the passage', () => {
    let state = stateAtEnd(p(''), p('after'));
    state = state.apply(state.tr.setSelection(Selection.atStart(state.doc)));
    expect(secondEnterSplit(state)).toBeNull();
  });

  it('moves an empty last line out of its group as a paragraph', () => {
    const state = stateAtEnd(group('one', 'two', ''));
    const split = secondEnterSplit(state);
    expect(split?.tr).not.toBeNull();
    const after = state.apply(split?.tr as Transaction);

    expect(types(after)).toEqual(['lineGroup', 'paragraph']);
    expect(after.doc.child(0).textContent).toBe('onetwo');
    expect(after.doc.child(0).childCount).toBe(2);
    expect(split?.at).toBe(after.doc.child(0).nodeSize);
    // The caret follows the empty block, in the paragraph.
    expect(after.selection.$from.parent.type.name).toBe('paragraph');
  });

  it('takes a group whose only line is the empty one with it', () => {
    const state = stateAtEnd(p('text'), group(''));
    const split = secondEnterSplit(state);
    const after = state.apply(split?.tr as Transaction);

    expect(types(after)).toEqual(['paragraph', 'paragraph']);
    expect(split?.at).toBe(6);
  });

  // Lists lift an empty item out on Enter themselves; the Enter after that is
  // the paragraph case.
  it('leaves an empty list item to the list', () => {
    const list = schema.node('bulletList', null, [
      schema.node('listItem', null, [p('item')]),
      schema.node('listItem', null, [p('')]),
    ]);
    expect(secondEnterSplit(stateAtEnd(list))).toBeNull();
  });
});

describe('stack toh round trip', () => {
  const source = (content: unknown): PassageSource => ({
    name: 'test',
    loadPassages: async (_workUuid, uuids) =>
      uuids.map((uuid) => ({ uuid, content: content as never })),
  });

  const scopedPassage = [
    {
      type: 'paragraph',
      attrs: { uuid: 'para-1' },
      content: [
        {
          type: 'text',
          text: 'scoped',
          marks: [{ type: 'italic', attrs: { uuid: 'mark-1', toh: 'toh417' } }],
        },
      ],
    },
  ];

  /**
   * The concern DEV-757 fixed: `passage_annotations.toh` was stripped from
   * every annotation on the first save of its passage. The stack materializes
   * rows through the same exporters, so it has to keep the scope too — this is
   * the assertion that matters, rather than anything about how it renders.
   */
  it('keeps an annotation toh scope through hydrate and materialize', async () => {
    const work = createStackWorkDocument({
      workUuid: 'w1',
      loader: new PassageLoader({
        sources: [source(scopedPassage)],
        buffer: 0,
      }),
    });
    work.seedSpine([{ uuid: 'p0', label: '1', type: 'translation' }]);
    await work.hydrateWindow({ start: 0, end: 1 });

    const passage = work.store
      .peek('p0')
      ?.toPassage({ label: '1', sort: 0, type: 'translation' });

    const span = passage?.annotations.find((a) => a.type === 'span');
    expect(span).toBeDefined();
    expect((span as { toh?: string[] }).toh).toEqual(['toh417']);
  });

  /**
   * And the rendering half, through the path a static row actually uses.
   * `data-toh` is what the reader's toh-visibility rule reads, so without it a
   * passage scoped to an inactive Tohoku text cannot be hidden.
   */
  it('renders a toh scope as data-toh through the static row renderer', () => {
    const html = renderTranslationHTML({
      content: { type: 'doc', content: scopedPassage },
    });

    expect(html).toContain('data-toh="toh417"');
  });
});

/**
 * DEV-773 registered the `comment` annotation but could only exercise it
 * against a throwaway schema, because the editor had no comment mark. These run
 * it through the real one, which is where an undeclared attribute would be
 * dropped (`2026-08-26-prosemirror-drops-undeclared-attrs`).
 */
describe('stack comment anchor round trip', () => {
  const source = (content: unknown): PassageSource => ({
    name: 'test',
    loadPassages: async (_workUuid, uuids) =>
      uuids.map((uuid) => ({ uuid, content: content as never })),
  });

  const commentedPassage = (
    marks: { comment: string; uuid: string; toh?: string }[],
  ) => [
    {
      type: 'paragraph',
      attrs: { uuid: 'para-1' },
      content: [
        {
          type: 'text',
          text: 'commented',
          marks: marks.map((attrs) => ({ type: 'comment', attrs })),
        },
      ],
    },
  ];

  const materialize = async (content: unknown) => {
    const work = createStackWorkDocument({
      workUuid: 'w1',
      loader: new PassageLoader({ sources: [source(content)], buffer: 0 }),
    });
    work.seedSpine([{ uuid: 'p0', label: '1', type: 'translation' }]);
    await work.hydrateWindow({ start: 0, end: 1 });

    return work.store
      .peek('p0')
      ?.toPassage({ label: '1', sort: 0, type: 'translation' })
      ?.annotations.filter((a) => a.type === 'comment');
  };

  it('carries the thread uuid, the anchor uuid and the toh scope back out', async () => {
    const anchors = await materialize(
      commentedPassage([
        { comment: 'thread-1', uuid: 'anchor-1', toh: 'toh417' },
      ]),
    );

    expect(anchors).toHaveLength(1);
    expect(anchors?.[0]).toEqual(
      expect.objectContaining({
        uuid: 'anchor-1',
        comment: 'thread-1',
        toh: ['toh417'],
        start: 0,
        end: 'commented'.length,
      }),
    );
  });

  // Overlapping anchors are ordinary, and a mark type excludes itself by
  // default — so without `excludes: ''` the second would never reach the doc
  // and its anchor row would be deleted on the next save.
  it('materializes both anchors where two threads cover the same words', async () => {
    const anchors = await materialize(
      commentedPassage([
        { comment: 'thread-1', uuid: 'anchor-1' },
        { comment: 'thread-2', uuid: 'anchor-2' },
      ]),
    );

    expect(
      anchors?.map((a) => (a as { comment: string }).comment).sort(),
    ).toEqual(['thread-1', 'thread-2']);
  });

  it('renders an anchor the static row renderer can find', () => {
    const html = renderTranslationHTML({
      content: {
        type: 'doc',
        content: commentedPassage([
          { comment: 'thread-1', uuid: 'anchor-1', toh: 'toh417' },
        ]),
      },
    });

    // `type` is what the click delegation in `NavigationProvider` matches on,
    // and `comment` is the thread it focuses.
    expect(html).toContain('type="comment"');
    expect(html).toContain('comment="thread-1"');
    expect(html).toContain('data-toh="toh417"');
  });
});
