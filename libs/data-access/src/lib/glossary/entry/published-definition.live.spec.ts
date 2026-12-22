/**
 * @jest-environment node
 */
// A published definition against a local Supabase: a draft definition keeps
// its comment marks inline, and the copy `snapshot_work_version` publishes
// has them unwrapped and everything else intact. Skipped unless
// DATA_ACCESS_LIVE=1, with SUPABASE_URL (a local URL) and
// SUPABASE_SERVICE_ROLE_KEY. The scratch work and its version are removed in
// afterAll.
import { htmlToText } from '@eightyfourthousand/lib-utils';

import {
  Scratch,
  check,
  describeLive,
  serviceClient,
  uid,
} from '../../../live.fixture';
import type { DataClient } from '../../types';

jest.setTimeout(120_000);

const THREAD = uid();
const ANCHOR = uid();
const OTHER_THREAD = uid();
const OTHER_ANCHOR = uid();

const mark = (thread: string, anchor: string, text: string) =>
  `<span class="comment-mark" type="comment" comment="${thread}" uuid="${anchor}">${text}</span>`;

/** A definition with a comment mark, a foreign span, and a second mark. */
const MARKED =
  `<p class="definition">The ${mark(THREAD, ANCHOR, 'marked words')} are ` +
  `followed by <span class="foreign" lang="sa-LATN">saṃskṛta</span> and ` +
  `${mark(OTHER_THREAD, OTHER_ANCHOR, 'more marked text')}.</p>`;

/** The same definition as a reader should see it. */
const UNMARKED =
  '<p class="definition">The marked words are followed by ' +
  '<span class="foreign" lang="sa-LATN">saṃskṛta</span> and more marked text.</p>';

const STANDARD = 'The standard definition.';

/** Whether text holds a comment mark, or names either of the threads. */
const leaks = (text: string) =>
  /comment-mark|type\s*=\s*\\?["']?comment|\bcomment\s*=/i.test(text) ||
  [THREAD, ANCHOR, OTHER_THREAD, OTHER_ANCHOR].some((id) => text.includes(id));

describeLive('published definitions (live)', () => {
  let db: DataClient;
  let s: Scratch;
  let work: string;
  let plain: string;
  let composed: string;
  const version = uid();

  beforeAll(async () => {
    db = serviceClient();
    s = new Scratch(db);
    work = await s.work();

    const entry = async (
      what: string,
      args: { definitionRend?: string; standard?: string },
    ) => {
      const authority = await s.authority();
      if (args.standard) {
        const { error } = await db
          .from('authorities')
          .update({ definition: args.standard })
          .eq('uuid', authority);
        check(error, 'authority definition');
      }
      const nameUuid = await s.name({
        authorityUuid: authority,
        language: 'en',
        content: s.label(`${what} root`),
      });
      return s.row({
        workUuid: work,
        authorityUuid: authority,
        nameUuid,
        termType: 'translationMain',
        definition: MARKED,
        definitionRend: args.definitionRend ?? null,
      });
    };
    plain = await entry('plain', {});
    composed = await entry('composed', {
      definitionRend: 'appendWithStandard',
      standard: STANDARD,
    });

    const { error } = await db.rpc('snapshot_work_version', {
      p_work_uuid: work,
      p_version_uuid: version,
      p_version: 'live-spec',
      p_artifact_bucket: 'translation-versions',
      p_artifact_root: `live-spec/${version}`,
      p_published_by: null,
      p_notes: null,
    });
    check(error, 'snapshot_work_version');
  });

  afterAll(async () => {
    if (!db) return;
    // Cascades to the version's published_* rows.
    await db.from('work_versions').delete().eq('work_uuid', work);
    await s?.cleanup();
    if (s) {
      const left = await s.leftovers();
      expect(left).toEqual({
        works: 0,
        passages: 0,
        creators: 0,
        authorities: 0,
        names: 0,
        glossaries: 0,
      });
      const { data } = await db
        .from('published_glossaries')
        .select('glossary_uuid')
        .eq('work_uuid', work);
      expect(data ?? []).toEqual([]);
    }
  });

  it('the stored draft definition carries the comment marks', async () => {
    const { data, error } = await db
      .from('glossaries')
      .select('definition')
      .eq('uuid', plain)
      .single();
    check(error, 'read stored definition');
    expect(data?.definition).toBe(MARKED);
  });

  it('the published copy of a definition holds no comment markup, and keeps the rest', async () => {
    const { data, error } = await db
      .from('published_glossaries')
      .select('glossary_uuid, definition')
      .eq('version_uuid', version)
      .order('glossary_uuid');
    check(error, 'read published_glossaries');
    const byUuid = new Map(
      (data ?? []).map((r) => [r.glossary_uuid as string, r.definition]),
    );
    expect([...byUuid.keys()].sort()).toEqual([plain, composed].sort());
    expect(leaks(JSON.stringify(data))).toBe(false);
    expect(htmlToText(byUuid.get(plain) as string)).toBe(htmlToText(UNMARKED));
    expect(byUuid.get(plain)).toContain(
      '<span class="foreign" lang="sa-LATN">saṃskṛta</span>',
    );
    expect(htmlToText(byUuid.get(composed) as string)).toBe(
      htmlToText(`${UNMARKED} ${STANDARD}`),
    );
  });

  it('the published copy marks its standard and work parts, and the draft term does not', async () => {
    const published = await db
      .from('published_glossaries')
      .select('definition, search_text')
      .eq('version_uuid', version)
      .eq('glossary_uuid', composed)
      .single();
    check(published.error, 'read the published term');
    expect(published.data?.definition).toBe(
      `<div data-definition-source="work">${UNMARKED}</div> ` +
        `<div data-definition-source="standard">${STANDARD}</div>`,
    );
    const draft = await db
      .rpc('glossary_term_by_uuid', { p_glossary_uuid: composed })
      .single<{ definition: string; search_text: string }>();
    check(draft.error, 'read the draft term');
    expect(draft.data?.definition).toBe(`${UNMARKED} ${STANDARD}`);
    expect(published.data?.search_text).toBe(draft.data?.search_text);
  });
});
