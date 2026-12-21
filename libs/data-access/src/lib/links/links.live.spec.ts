/**
 * @jest-environment node
 */
// The link readers against a local Supabase; skipped unless DATA_ACCESS_LIVE=1
// (see live.fixture). Reads are library-wide, so assertions look only at the
// rows the spec seeds, which it deletes afterwards.
import { randomUUID } from 'node:crypto';

import {
  describeLive,
  Scratch,
  serviceClient,
  signedInClient,
} from '../../live.fixture';
import { getInvalidLinks, getPendingLinksToPublished } from '../../index';

const EDITOR = '33333333-3333-3333-3333-333333333333';
const TEST_WORK = 'f09e7249-07a1-496e-8662-665e80f5461c';

const attr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** A mention, as the editor's shared node serializes it in a comment body. */
const mention = (entity: string, linkType: string, label: string) => {
  const id = randomUUID();
  return (
    `<span class="mention-container" data-type="mention" data-items="${attr(
      JSON.stringify([{ uuid: id, entity, linkType, displayText: label }]),
    )}"><a class="mention-link" type="mention" uuid="${id}" entity="${entity}" ` +
    `entity-type="${linkType}" href="/entity/${linkType}/${entity}" ` +
    `target="_blank" rel="noreferrer noopener">${label}</a></span>`
  );
};

/** The short names, sorted, of the seeded rows found among `uuids`. */
const namesIn = (seeded: Record<string, string>, uuids: string[]) =>
  [
    ...new Set(
      Object.entries(seeded)
        .filter(([, uuid]) => uuids.includes(uuid))
        .map(([name]) => name),
    ),
  ].sort();

describeLive('pending links to published works and invalid links', () => {
  let svc: ReturnType<typeof serviceClient>;
  let editor: ReturnType<typeof signedInClient>;
  let reader: ReturnType<typeof signedInClient>;
  let scratch: Scratch;
  let w251: string;
  let w145: string;
  let w145Passage: string;
  let hostPassage: string;
  let testWorkPassage: string;
  let toh251Folios: string[];

  const comments: Record<string, string> = {};
  const annotations: Record<string, string> = {};

  const workOf = async (toh: string) => {
    const { data } = await svc
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', toh)
      .single()
      .throwOnError();
    return data.work_uuid as string;
  };

  const passageOf = async (workUuid: string, label: string) => {
    const { data } = await svc
      .from('passages')
      .select('uuid')
      .eq('work_uuid', workUuid)
      .eq('label', label)
      .single()
      .throwOnError();
    return data.uuid as string;
  };

  /** Writes a pending comment on `entity`, straight to the table. */
  const comment = async (
    name: string,
    body: string,
    extra: Record<string, unknown> = {},
    entity = hostPassage,
  ) => {
    const uuid = randomUUID();
    await svc
      .from('comments')
      .insert({
        uuid,
        entity_uuid: entity,
        entity_type: 'passage',
        content: `<p>${body}</p>`,
        user_uuid: EDITOR,
        tags: ['pending'],
        ...extra,
      })
      .throwOnError();
    comments[name] = uuid;
    return uuid;
  };

  const annotate = async (
    name: string,
    passage: string,
    type: string,
    content: Record<string, unknown>[],
  ) => {
    const uuid = randomUUID();
    await svc
      .from('passage_annotations')
      .insert({ uuid, passage_uuid: passage, type, content, start: 0, end: 5 })
      .throwOnError();
    annotations[name] = uuid;
  };

  const pendingLinks = async (client = editor) => {
    const links = await getPendingLinksToPublished({ client });
    if (!links) throw new Error('getPendingLinksToPublished failed');
    return links;
  };

  const invalidLinks = async (client = editor) => {
    const report = await getInvalidLinks({ client });
    if (!report) throw new Error('getInvalidLinks failed');
    return report;
  };

  beforeAll(async () => {
    svc = serviceClient();
    editor = signedInClient('editor');
    reader = signedInClient('manager');
    scratch = new Scratch(svc);

    w251 = await workOf('toh251');
    w145 = await workOf('toh145');
    const { data: works } = await svc
      .from('works')
      .select('uuid, published_version_uuid')
      .in('uuid', [w251, w145, TEST_WORK])
      .throwOnError();
    const published = new Map(
      (works ?? []).map((w) => [w.uuid, !!w.published_version_uuid]),
    );
    expect([w251, w145, TEST_WORK].map((w) => published.get(w))).toEqual([
      true,
      true,
      false,
    ]);

    hostPassage = await passageOf(TEST_WORK, '1.60');
    testWorkPassage = await passageOf(TEST_WORK, '1.40');
    w145Passage = await passageOf(w145, '1.5');

    const { data: folios } = await svc
      .from('temp_tibetan_works_folios')
      .select('folio_uuid')
      .eq('toh', 'toh251')
      .throwOnError();
    toh251Folios = (folios ?? []).map((f) => f.folio_uuid as string);
    expect(toh251Folios).toHaveLength(2);
  });

  afterAll(async () => {
    if (!svc) return;
    if (Object.keys(comments).length) {
      await svc
        .from('comments')
        .delete()
        .in('uuid', Object.values(comments))
        .throwOnError();
    }
    if (Object.keys(annotations).length) {
      await svc
        .from('passage_annotations')
        .delete()
        .in('uuid', Object.values(annotations))
        .throwOnError();
    }
    await scratch?.cleanup();
  });

  describe('getPendingLinksToPublished', () => {
    beforeAll(async () => {
      await comment('toPublished', `see ${mention(w251, 'work', 'Toh 251')}`);
      await comment(
        'twoPublished',
        `${mention(w251, 'work', 'Toh 251')} and ${mention(
          w145,
          'work',
          'Toh 145',
        )} and again ${mention(w251, 'work', 'Toh 251')}`,
      );
      await comment(
        'publishedPassage',
        `at ${mention(w145Passage, 'passage', '1.5')}`,
      );
      // not listed: the target has no published version
      await comment(
        'toUnpublished',
        `see ${mention(TEST_WORK, 'work', 'Toh 90001')}`,
      );
      // not listed: resolved
      await comment('resolved', `see ${mention(w251, 'work', 'Toh 251')}`, {
        resolved_at: new Date().toISOString(),
        resolved_by: EDITOR,
      });
      // not listed: not tagged pending
      await comment('untagged', `see ${mention(w251, 'work', 'Toh 251')}`, {
        tags: [],
      });
      // not listed: a pending reply under an untagged open thread
      const root = await comment('replyRoot', 'a plain thread', { tags: [] });
      await comment('reply', `see ${mention(w145, 'work', 'Toh 145')}`, {
        parent_uuid: root,
      });
    });

    it('lists only open, top-level pending comments that mention a published work', async () => {
      const links = await pendingLinks();
      const uuids = links.map((l) => l.commentUuid);
      expect(namesIn(comments, uuids)).toEqual([
        'publishedPassage',
        'toPublished',
        'twoPublished',
      ]);
    });

    it('gives one link per distinct published target, from the work the comment sits on', async () => {
      const links = await pendingLinks();
      const two = links.filter(
        (l) => l.commentUuid === comments['twoPublished'],
      );
      expect(two.map((l) => l.target.uuid).sort()).toEqual([w251, w145].sort());
      for (const l of two) expect(l.source?.uuid).toBe(TEST_WORK);
      const passage = links.filter(
        (l) => l.commentUuid === comments['publishedPassage'],
      );
      expect(passage.map((l) => l.target.uuid)).toEqual([w145]);
    });

    it('gives a reader with editor.read the same links as an editor', async () => {
      const mine = (
        links: { commentUuid: string; target: { uuid: string } }[],
      ) =>
        links
          .filter((l) => Object.values(comments).includes(l.commentUuid))
          .map((l) => `${l.commentUuid} ${l.target.uuid}`)
          .sort();
      expect(mine(await pendingLinks(reader))).toEqual(
        mine(await pendingLinks(editor)),
      );
    });
  });

  describe('getInvalidLinks', () => {
    let scratchWork: string;
    let passage: string;
    let pendingHost: string;

    beforeAll(async () => {
      scratchWork = await scratch.work();
      passage = await scratch.passage(scratchWork);
      pendingHost = await scratch.passage(scratchWork);
      const missing = () => randomUUID();

      // invalid: one missing target in each table, and one untyped
      for (const type of ['passage', 'work', 'glossary', 'bibliography']) {
        await annotate(`missing-${type}`, passage, 'mention', [
          { uuid: missing() },
          { type },
          { text: `gone ${type}` },
        ]);
      }
      await annotate('missing-folio', passage, 'mention', [
        { toh: 'toh251', type: 'folio', uuid: missing(), same_work: false },
      ]);
      await annotate('untypedMissing', passage, 'mention', [
        { uuid: missing() },
        { text: 'nothing here' },
      ]);
      // toh251 has two folio sides, so the third is past its end
      await annotate('deprecatedPastEnd', passage, 'deprecated-internal-link', [
        { 'link-text': '[F.2.a]' },
        { href: '/source/toh251/folio/3' },
      ]);

      await annotate('untypedFolio', passage, 'mention', [
        { uuid: toh251Folios[0] },
      ]);
      await annotate('typedPassage', passage, 'mention', [
        { uuid: testWorkPassage },
        { type: 'passage' },
      ]);
      await annotate('typedWork', passage, 'mention', [
        { uuid: w251 },
        { type: 'work' },
      ]);
      await annotate('deprecatedLast', passage, 'deprecated-internal-link', [
        { 'link-text': '[F.1.b]' },
        { href: '/source/toh251/folio/2' },
      ]);

      // a pending comment whose mention target is missing, and its anchor
      const pending = await comment(
        'pendingMissingTarget',
        mention(missing(), 'work', 'Toh 99999'),
        {},
        pendingHost,
      );
      await annotate('pendingAnchor', pendingHost, 'comment', [
        { uuid: pending },
      ]);
    });

    it('lists each missing target and a folio past the Toh’s end, and no valid link', async () => {
      const { links, checked } = await invalidLinks();
      expect(checked).toBeGreaterThan(0);
      const uuids = links.map((l) => l.annotationUuid);
      expect(namesIn(annotations, uuids)).toEqual([
        'deprecatedPastEnd',
        'missing-bibliography',
        'missing-folio',
        'missing-glossary',
        'missing-passage',
        'missing-work',
        'untypedMissing',
      ]);
    });

    it('places each invalid link in its work and passage', async () => {
      const { links } = await invalidLinks();
      const missingPassage = links.find(
        (l) => l.annotationUuid === annotations['missing-passage'],
      );
      expect(missingPassage?.work?.uuid).toBe(scratchWork);
      expect(missingPassage?.passageUuid).toBe(passage);
      expect(missingPassage?.annotationType).toBe('mention');
      const pastEnd = links.find(
        (l) => l.annotationUuid === annotations['deprecatedPastEnd'],
      );
      expect(pastEnd?.annotationType).toBe('deprecated-internal-link');
      expect(pastEnd?.target.href).toBe('/source/toh251/folio/3');
    });

    it('never counts a pending comment or its anchor as an invalid link', async () => {
      const { links } = await invalidLinks();
      expect(links.filter((l) => l.passageUuid === pendingHost)).toEqual([]);
    });

    it('gives a reader with editor.read the same invalid links as an editor', async () => {
      const mine = ({ links }: { links: { annotationUuid: string }[] }) => {
        const uuids = links.map((l) => l.annotationUuid);
        return namesIn(annotations, uuids);
      };
      expect(mine(await invalidLinks(reader))).toEqual(
        mine(await invalidLinks(editor)),
      );
    });
  });
});
