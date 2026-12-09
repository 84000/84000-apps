'use client';

import type { Editor, JSONContent } from '@tiptap/core';
import { cn } from '@eightyfourthousand/lib-utils';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { EditorCore, type EditorMenuSlot } from '../EditorCore';
import {
  checkMarkdownRoundTrip,
  hasMarkdownChanges,
  saveMarkdown,
  serializeMarkdown,
  type MarkdownFallbackReason,
  type MarkdownRoundTrip,
} from './markdown-codec';
import { createMarkdownExtensions } from './markdown-extensions';
import { MarkdownToolbar } from './MarkdownToolbar';

/**
 * `rich` edits in the markdown subset, saving Prettier's formatting; `raw`
 * edits the markdown text, used when a rich save would change more than
 * Prettier does.
 */
export type MarkdownEditorMode = 'rich' | 'raw';

/** Props for {@link MarkdownEditor}. */
export type MarkdownEditorProps = {
  /**
   * The markdown as loaded or last saved. Dirtiness is measured against these
   * bytes.
   *
   * A new value is an echo of a save when it equals markdown reported
   * through `onChange` since the content was last replaced, and not before
   * the previous echo: the content and the mode stay as they are, and the
   * current content is reported again, dirty if it has changed since. An echo
   * consumes the earliest matching report and everything reported before it,
   * so markdown reported more than once, e.g. A, B, A, is echoed once per
   * report. Any other new value replaces the content and discards unsaved
   * edits, even one with the bytes of the source first loaded, reported once
   * through `onChange(source, false, true)`; the caller decides when to do
   * that, e.g. a rollback or a reload after a conflict.
   *
   * So a reload equal to markdown reported since the last replacement is
   * taken for an echo and keeps the content: remount with a new `key` to
   * force the reload. And a save response that arrives after a replacement
   * replaces the content again, since nothing reported since matches it.
   */
  source: string;
  editable: boolean;
  /**
   * Called with the markdown to save after each change. `dirty` is false
   * whenever it equals `source` byte for byte. `exact` is false when the
   * markdown would load back as a different document from the one shown;
   * it is always true in raw mode and when `dirty` is false. Never write
   * unless `dirty` and `exact` are both true.
   */
  onChange: (markdown: string, dirty: boolean, exact: boolean) => void;
  /**
   * Called with the mode each new source opens in, once it has been checked
   * (an echo is not a new source); in raw mode, also with why.
   */
  onModeChange?: (
    mode: MarkdownEditorMode,
    reason?: MarkdownFallbackReason,
  ) => void;
  /** Optional menu for the rich editor, e.g. a bubble menu. */
  menu?: EditorMenuSlot;
  /** Show a formatting toolbar above the rich editor while it is editable. */
  toolbar?: boolean;
  className?: string;
};

/** The latest value, for effects that must not rerun when it changes. */
const useLatest = <T,>(value: T) => {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
};

/** What a mode reports: its markdown, and whether that parses back exactly. */
type Report = (markdown: string, exact: boolean) => void;

/**
 * Prose styles for the rich editor's content, which Tailwind's preflight
 * leaves unstyled. Scoped to the editor so every host gets them.
 */
const PROSE_CLASS = [
  'relative flex flex-col flex-1 min-h-0 overflow-auto',
  '[&_.tiptap_:is(p,ul,ol,blockquote,pre,table,hr)]:my-3',
  '[&_.tiptap_:is(li,th,td)>p]:my-1',
  '[&_.tiptap>:first-child]:mt-0',
  '[&_.tiptap_:is(h1,h2,h3,h4,h5,h6)]:mt-6',
  '[&_.tiptap_:is(h1,h2,h3,h4,h5,h6)]:mb-2',
  '[&_.tiptap_:is(h1,h2,h3,h4,h5,h6)]:font-semibold',
  '[&_.tiptap_:is(h1,h2,h3,h4,h5,h6)]:leading-tight',
  '[&_.tiptap_h1]:text-3xl',
  '[&_.tiptap_h2]:text-2xl',
  '[&_.tiptap_h3]:text-xl',
  '[&_.tiptap_h4]:text-lg',
  '[&_.tiptap_blockquote]:border-l-4',
  '[&_.tiptap_blockquote]:border-border',
  '[&_.tiptap_blockquote]:pl-4',
  '[&_.tiptap_blockquote]:text-foreground/80',
  '[&_.tiptap_ul]:list-disc',
  // A list's type is the marker its source uses (`a.`, `IV.`).
  '[&_.tiptap_ol:not([data-list-type])]:list-decimal',
  "[&_.tiptap_ol[data-list-type='a']]:list-[lower-alpha]",
  "[&_.tiptap_ol[data-list-type='A']]:list-[upper-alpha]",
  "[&_.tiptap_ol[data-list-type='i']]:list-[lower-roman]",
  "[&_.tiptap_ol[data-list-type='I']]:list-[upper-roman]",
  '[&_.tiptap_:is(ul,ol)]:pl-6',
  // A task item's checkbox stands in for its marker.
  "[&_.tiptap_ul[data-type='taskList']]:list-none",
  "[&_.tiptap_ul[data-type='taskList']]:pl-1",
  '[&_.tiptap_li[data-checked]]:flex',
  '[&_.tiptap_li[data-checked]]:gap-2',
  '[&_.tiptap_li[data-checked]>label]:mt-1.5',
  '[&_.tiptap_li[data-checked]>label]:select-none',
  '[&_.tiptap_li[data-checked]>div]:min-w-0',
  '[&_.tiptap_li[data-checked]>div]:flex-1',
  '[&_.tiptap_li[data-checked]>div>p]:my-1',
  '[&_.tiptap_input[type=checkbox]]:cursor-pointer',
  '[&_.tiptap_input[type=checkbox]]:accent-primary',
  '[&_.tiptap_li]:my-1',
  '[&_.tiptap_code]:font-mono',
  '[&_.tiptap_code]:text-[0.9em]',
  '[&_.tiptap_:not(pre)>code]:rounded',
  '[&_.tiptap_:not(pre)>code]:bg-muted',
  '[&_.tiptap_:not(pre)>code]:px-1',
  '[&_.tiptap_pre]:rounded-md',
  '[&_.tiptap_pre]:bg-muted',
  '[&_.tiptap_pre]:p-3',
  '[&_.tiptap_a]:text-primary',
  '[&_.tiptap_a]:underline',
  '[&_.tiptap_hr]:border-border',
  '[&_.tiptap_table]:border-collapse',
  '[&_.tiptap_:is(th,td)]:border',
  '[&_.tiptap_:is(th,td)]:border-border',
  '[&_.tiptap_:is(th,td)]:px-2',
  '[&_.tiptap_:is(th,td)]:align-top',
  '[&_.tiptap_th]:text-left',
  '[&_.tiptap_th]:font-semibold',
].join(' ');

const WARNING_CLASS =
  'mb-2 rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm';

/**
 * Edits a markdown document without silently changing it beyond Prettier's
 * formatting. A source whose document saves as Prettier formats it opens in
 * the rich editor, and saves formatted; any other opens as raw markdown with
 * a warning, read-only when it has a byte order mark or carriage returns. The
 * rich editor warns while its content has no exact markdown. Loading, saving
 * and permissions belong to the caller.
 */
export const MarkdownEditor = ({
  source,
  editable,
  onChange,
  onModeChange,
  menu,
  toolbar = false,
  className,
}: MarkdownEditorProps) => {
  // The source the content was last replaced with, and how many times it has
  // been. Each replacement starts a load generation, even with the bytes of
  // the last one, and only a new generation decides the mode: an echoed save
  // never moves the editor between rich and raw.
  const [loaded, setLoaded] = useState(source);
  const [generation, setGeneration] = useState(0);
  // The current generation's check, once it has settled. Until then nothing
  // is shown, so each generation mounts its mode afresh.
  const [checked, setChecked] = useState<{
    generation: number;
    roundTrip: MarkdownRoundTrip;
  } | null>(null);
  useEffect(() => {
    let current = true;
    checkMarkdownRoundTrip(loaded).then((roundTrip) => {
      if (current) {
        setChecked({ generation, roundTrip });
      }
    });
    return () => {
      current = false;
    };
  }, [loaded, generation]);
  const roundTrip =
    checked?.generation === generation ? checked.roundTrip : null;
  const mode: MarkdownEditorMode | undefined = roundTrip
    ? roundTrip.ok
      ? 'rich'
      : 'raw'
    : undefined;
  const reason = roundTrip && !roundTrip.ok ? roundTrip.reason : undefined;
  const onChangeRef = useLatest(onChange);
  const onModeChangeRef = useLatest(onModeChange);
  // The bytes dirtiness is measured against: the loaded source, or the last
  // echo of a save.
  const baseline = useRef(source);
  // The markdown reported since the content was last replaced, from the last
  // echoed save on, in order of report, repeats kept but not back to back; a
  // source among them is an echo.
  const reported = useRef<string[]>([]);
  // The last report, with the exactness of its markdown.
  const latest = useRef<{ markdown: string; exact: boolean } | null>(null);
  const [savable, setSavable] = useState(true);
  // What saving the unedited content writes, while the loaded source is the
  // baseline: a rich source not in Prettier's form saves respelled.
  const unchanged = useRef<string | null>(null);
  // The generation whose mode may report: a replaced one's may still be
  // formatting.
  const reporting = useRef(0);

  useEffect(() => {
    unchanged.current = roundTrip?.ok ? roundTrip.serialized : null;
    if (mode) {
      onModeChangeRef.current?.(mode, reason);
    }
  }, [roundTrip, mode, reason, onModeChangeRef]);

  const emit = useCallback<Report>(
    (markdown, exact) => {
      const dirty =
        hasMarkdownChanges(markdown, baseline.current) &&
        markdown !== unchanged.current;
      const ok = exact || !dirty;
      setSavable(ok);
      onChangeRef.current(markdown, dirty, ok);
    },
    [onChangeRef],
  );

  const report = useCallback<Report>(
    (markdown, exact) => {
      if (reported.current.at(-1) !== markdown) {
        reported.current.push(markdown);
      }
      latest.current = { markdown, exact };
      emit(markdown, exact);
    },
    [emit],
  );

  const reportFrom = useMemo(() => {
    const own = generation;
    const reportOwn: Report = (markdown, exact) => {
      if (own === reporting.current) {
        report(markdown, exact);
      }
    };
    return reportOwn;
  }, [generation, report]);

  useEffect(() => {
    if (source === baseline.current) {
      return;
    }
    baseline.current = source;
    const echoed = reported.current.indexOf(source);
    if (latest.current && echoed !== -1) {
      // An echo of a save, perhaps of an earlier state than the content's:
      // keep the content, and report it against the new baseline. It and
      // what was reported before it can no longer come back as an echo.
      reported.current.splice(0, echoed + 1);
      unchanged.current = null;
      emit(latest.current.markdown, latest.current.exact);
      return;
    }
    // Any other new source replaces the content, in whichever mode: say so.
    reported.current = [];
    latest.current = null;
    reporting.current += 1;
    setLoaded(source);
    setGeneration((current) => current + 1);
    setSavable(true);
    onChangeRef.current(source, false, true);
  }, [source, emit, onChangeRef]);

  return (
    <div
      className={cn('flex flex-col flex-1 min-h-0', className)}
      data-markdown-mode={mode}
    >
      {!roundTrip ? null : roundTrip.ok ? (
        <>
          <div role="status">
            {!savable && (
              <p className={WARNING_CLASS}>
                This change cannot be saved exactly as markdown. Undo it or
                rephrase it to save.
              </p>
            )}
          </div>
          <RichMarkdown
            doc={roundTrip.doc}
            editable={editable}
            onReport={reportFrom}
            menu={menu}
            toolbar={toolbar}
          />
        </>
      ) : (
        <RawMarkdown
          source={loaded}
          editable={editable && roundTrip.reason !== 'line-endings'}
          reason={roundTrip.reason}
          onReport={reportFrom}
        />
      )}
    </div>
  );
};

type ModeProps = Pick<MarkdownEditorProps, 'editable' | 'menu' | 'toolbar'> & {
  onReport: Report;
};

const RichMarkdown = ({
  doc,
  editable,
  onReport,
  menu,
  toolbar,
}: ModeProps & { doc: JSONContent }) => {
  const extensions = useMemo(() => createMarkdownExtensions(), []);
  const [initial] = useState(doc);
  const [editor, setEditor] = useState<Editor | null>(null);
  // Counts updates, so only the latest one's markdown is reported.
  const updates = useRef(0);

  useEffect(() => {
    editor?.setEditable(editable, false);
  }, [editor, editable]);

  // An update still formatting when the editor goes is not reported.
  useEffect(
    () => () => {
      updates.current += 1;
    },
    [],
  );

  return (
    <>
      {toolbar && editable && editor && <MarkdownToolbar editor={editor} />}
      <EditorCore
        className={PROSE_CLASS}
        content={initial}
        extensions={extensions}
        isEditable={editable}
        undoableInitialContent={false}
        menu={menu}
        onCreate={({ editor }) => setEditor(editor)}
        onUpdate={({ editor }) => {
          const update = (updates.current += 1);
          const json = editor.getJSON();
          saveMarkdown(json)
            // Prettier failed to load: report it unsavable.
            .catch(() => ({ ...serializeMarkdown(json), exact: false }))
            .then(({ markdown, exact }) => {
              if (update === updates.current) {
                onReport(markdown, exact);
              }
            });
        }}
      />
    </>
  );
};

const WARNINGS: Record<MarkdownFallbackReason, string> = {
  'line-endings':
    'This document has a byte order mark or carriage returns, which this ' +
    'editor does not keep, so it is shown read-only as raw markdown.',
  unsupported:
    'This document uses markdown the rich editor does not support, so it is ' +
    'shown as raw markdown.',
  'not-identical':
    'This document uses markdown the rich editor cannot save as Prettier ' +
    'formats it, so it is shown as raw markdown to avoid changing it.',
};

const RawMarkdown = ({
  source,
  editable,
  reason,
  onReport,
}: Omit<ModeProps, 'menu' | 'toolbar'> & {
  source: string;
  reason: MarkdownFallbackReason;
}) => {
  const [text, setText] = useState(source);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setText(event.target.value);
    onReport(event.target.value, true);
  };

  return (
    <>
      <p role="note" className={WARNING_CLASS}>
        {WARNINGS[reason]}
      </p>
      <textarea
        aria-label="Markdown source"
        className="flex-1 min-h-64 w-full resize-none rounded-md border p-3 font-mono text-sm focus:outline-none"
        value={text}
        readOnly={!editable}
        spellCheck={false}
        onChange={handleChange}
      />
    </>
  );
};
