/**
 * @jest-environment node
 */
// Saves planned from an old view of a passage, against a local Supabase
// (DEV-845). Live (see live.fixture.ts): creates its own work and deletes it
// in afterAll.
import {
  Scratch,
  check,
  describeLive,
  serviceClient,
  signedInClient,
} from '../../../live.fixture';
import type { DataClient, Passage } from '../../types';
import { applyWorkEdits } from '../../work-edits';
import { getPassage } from '../read';
import { savePassagesWithDeletions } from './save-passages';

const TEXT = 'The Blessed One spoke to Samantabhadra.';
const TERM = 'Samantabhadra';
const PREFIX = 'Then ';

describeLive('a passage save planned from an old view', () => {
  let db: DataClient;
  let editor: DataClient;
  let s: Scratch;
  let work: string;
  let glossary: string;

  beforeAll(async () => {
    db = serviceClient();
    editor = signedInClient('editor');
    s = new Scratch(db);
    work = await s.work();
    const authority = await s.authority();
    const name = await s.name({
      authorityUuid: authority,
      language: 'en',
      content: TERM,
    });
    glossary = await s.row({
      workUuid: work,
      authorityUuid: authority,
      nameUuid: name,
    });
  });

  afterAll(async () => {
    await s?.cleanup();
  });

  const passageWith = async (content: string) => {
    const uuid = await s.passage(work);
    const { error } = await db
      .from('passages')
      .update({ content })
      .eq('uuid', uuid);
    check(error, 'set passage content');
    return uuid;
  };

  /** Tags the term in `passage` as an agent does; the new annotation's uuid. */
  const agentTags = async (passage: string) => {
    const start = TEXT.indexOf(TERM);
    const tagged = await applyWorkEdits({
      client: editor,
      workUuid: work,
      ops: [
        {
          op: 'add-annotation',
          passageUuid: passage,
          kind: 'glossary-instance',
          start,
          end: start + TERM.length,
          text: TERM,
          data: { glossary },
        },
      ],
    });
    expect(tagged.error).toBeUndefined();
    const { data, error } = await db
      .from('passage_annotations')
      .select('uuid')
      .eq('passage_uuid', passage)
      .eq('type', 'glossary-instance');
    check(error, 'read agent annotations');
    expect(data).toHaveLength(1);
    return data?.[0]?.uuid as string;
  };

  /** The passage as the editor loads it, with the version it was read at. */
  const editorLoads = async (passage: string) => {
    const { data, error } = await editor
      .from('passages')
      .select('version')
      .eq('uuid', passage)
      .single();
    check(error, 'read the passage version');
    const loaded = await getPassage({ client: editor, uuid: passage });
    expect(loaded?.content).toBe(TEXT);
    return { loaded: loaded as Passage, version: data?.version as number };
  };

  /**
   * The editor types before the term and saves from what it loaded,
   * shifting only the annotations it holds.
   */
  const editorSaves = ({
    loaded,
    version,
  }: {
    loaded: Passage;
    version: number;
  }) =>
    savePassagesWithDeletions({
      client: editor,
      expectedVersions: { [loaded.uuid]: version },
      passages: [
        {
          ...loaded,
          content: PREFIX + TEXT,
          annotations: loaded.annotations.map((a) => ({
            ...a,
            start: a.start + PREFIX.length,
            end: a.end + PREFIX.length,
          })),
        },
      ],
    });

  /** The text an annotation marks now, or undefined when it is gone. */
  const markedBy = async (passage: string, annotation: string) => {
    const { data: rows, error } = await db
      .from('passage_annotations')
      .select('start, end')
      .eq('uuid', annotation);
    check(error, 'read the annotation');
    const { data: stored, error: storedError } = await db
      .from('passages')
      .select('content')
      .eq('uuid', passage)
      .single();
    check(storedError, 'read the passage');
    const row = rows?.[0] as { start: number; end: number } | undefined;
    return row && (stored?.content as string).slice(row.start, row.end);
  };

  it('keeps an annotation the editor loaded before it saved (control)', async () => {
    const passage = await passageWith(TEXT);
    const agentAnnotation = await agentTags(passage);
    const view = await editorLoads(passage);

    const saved = await editorSaves(view);

    expect(saved.error).toBeUndefined();
    expect(await markedBy(passage, agentAnnotation)).toBe(TERM);
  });

  it("refuses an editor's save over an agent's annotation, keeping both", async () => {
    const passage = await passageWith(TEXT);
    // The editor opens the passage, then an agent tags the term.
    const view = await editorLoads(passage);
    const agentAnnotation = await agentTags(passage);

    const saved = await editorSaves(view);

    expect(saved.success).toBe(false);
    expect(saved.conflict).toEqual({ passageUuids: [passage] });
    expect(await markedBy(passage, agentAnnotation)).toBe(TERM);
  });
});
