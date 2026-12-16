/**
 * Rows for the passage-references live specs: the things that point
 * at a passage, written with the service role so a spec can then read or
 * delete the passage through the code under test. Everything is registered
 * and removed again by `cleanup`, which must run before `Scratch.cleanup`:
 * folio annotations hold a foreign key to the passages that cleanup deletes.
 * (An alignment row outlives its passage, detached, so cleanup removes it.)
 * Not part of the published library.
 */
import { Scratch, check, uid } from '../../live.fixture';

/** The seeded editor, who authors the comments. */
const EDITOR = '33333333-3333-3333-3333-333333333333';

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export type LinkKind = 'end-note-link' | 'mention' | 'internal-link';

export class ReferenceRig {
  private readonly alignments: string[] = [];
  private readonly folioRows: string[] = [];
  private readonly comments: string[] = [];
  private readonly tohWorks: string[] = [];
  private seq = 0;

  constructor(readonly s: Scratch) {}

  private get db() {
    return this.s.db;
  }

  /**
   * A work with a Toh, the way the catalog gives one: `works.toh` as
   * `toh<number>`, a `work_toh` row, and the bare number that alignments
   * carry. The number is unique to this call.
   */
  async workWithToh(): Promise<{ work: string; number: string }> {
    const work = await this.s.work();
    const number = String(
      9_000_000 + Math.floor(Math.random() * 900_000) + ++this.seq,
    );
    const updated = await this.db
      .from('works')
      .update({ toh: `toh${number}` })
      .eq('uuid', work);
    check(updated.error, 'set work toh');
    const inserted = await this.db
      .from('work_toh')
      .insert({ work_uuid: work, toh_clean: `toh${number}` });
    check(inserted.error, 'insert work_toh');
    this.tohWorks.push(work);
    return { work, number };
  }

  /** A passage's label, as stored. */
  async labelOf(passage: string): Promise<string> {
    const { data, error } = await this.db
      .from('passages')
      .select('label')
      .eq('uuid', passage)
      .single();
    check(error, 'read passage label');
    return data?.label as string;
  }

  /**
   * An annotation of `kind` on `holder` whose content names `target`, in the
   * shape the real ones have. The target need not exist.
   */
  async link(kind: LinkKind, holder: string, target: string): Promise<string> {
    const uuid = uid();
    const content =
      kind === 'end-note-link'
        ? [
            { 'link-text-lookup': 'endnoteIndex' },
            { endnote_xmlId: `live-spec-${uid().slice(0, 8)}` },
            { uuid: target },
          ]
        : kind === 'mention'
          ? [
              { href: `live-spec-${uid().slice(0, 8)}` },
              { uuid: target },
              { type: 'passage' },
              { same_work: false },
              { subtype: 'translation' },
            ]
          : [{ uuid: target }];
    const { error } = await this.db.from('passage_annotations').insert({
      uuid,
      passage_uuid: holder,
      type: kind,
      content,
      start: 0,
      end: 3,
    });
    check(error, `insert ${kind}`);
    return uuid;
  }

  /**
   * A Tibetan alignment row for `passage`, which must exist: the row has a
   * foreign key to it. When the passage is deleted the row stays with its
   * passage cleared, so `cleanup` removes it. It carries a `passage_xmlid` and
   * character positions, the columns a re-attach matches on.
   */
  async alignment(
    passage: string,
    toh: string,
    folios: { start: string; end: string } = { start: '1a', end: '1b' },
  ): Promise<string> {
    const uuid = uid();
    const { error } = await this.db
      .from('folio_annotations_passage_alignments')
      .insert({
        uuid,
        passage_uuid: passage,
        passage_xmlid: `live-spec-${uuid.slice(0, 8)}`,
        start_character_position: 10,
        end_character_position: 20,
        toh,
        start_folio: folios.start,
        end_folio: folios.end,
      });
    check(error, 'insert alignment');
    this.alignments.push(uuid);
    return uuid;
  }

  /** A `folio_annotations` row on `passage`: it blocks the passage's delete. */
  async folioAnnotation(passage: string, work: string): Promise<string> {
    const uuid = uid();
    const { error } = await this.db.from('folio_annotations').insert({
      uuid,
      passage_uuid: passage,
      work_uuid: work,
      annotation_type: 'live-spec',
    });
    check(error, 'insert folio annotation');
    this.folioRows.push(uuid);
    return uuid;
  }

  /** Removes a folio annotation, so the passage can be deleted. */
  async removeFolioAnnotation(uuid: string): Promise<void> {
    const { error } = await this.db
      .from('folio_annotations')
      .delete()
      .eq('uuid', uuid);
    check(error, 'delete folio annotation');
  }

  /** A comment thread anchored on `passage`; the root comment's uuid. */
  async thread(passage: string): Promise<string> {
    const root = uid();
    const inserted = await this.db.from('comments').insert({
      uuid: root,
      entity_uuid: passage,
      entity_type: 'passage',
      content: '<p>live-spec thread</p>',
      user_uuid: EDITOR,
    });
    check(inserted.error, 'insert comment');
    this.comments.push(root);
    const anchored = await this.db.from('passage_annotations').insert({
      uuid: uid(),
      passage_uuid: passage,
      type: 'comment',
      content: [{ uuid: root }],
      start: 0,
      end: 3,
    });
    check(anchored.error, 'anchor comment');
    return root;
  }

  /** A comment, on `onPassage`, whose body mentions the passage `target`. */
  async commentMention(onPassage: string, target: string): Promise<string> {
    const uuid = uid();
    const items = escapeAttr(
      JSON.stringify([
        {
          uuid: uid(),
          entity: target,
          linkType: 'passage',
          displayText: 'live-spec',
        },
      ]),
    );
    const { error } = await this.db.from('comments').insert({
      uuid,
      entity_uuid: onPassage,
      entity_type: 'passage',
      content: `<p><span class="mention-container" data-type="mention" data-items="${items}">live-spec</span></p>`,
      user_uuid: EDITOR,
    });
    check(error, 'insert comment mention');
    this.comments.push(uuid);
    return uuid;
  }

  /** Removes what this rig wrote outside the tables `Scratch.cleanup` covers. */
  async cleanup(): Promise<void> {
    const steps: [
      string,
      () => PromiseLike<{ error: { message: string } | null }>,
    ][] = [
      [
        'alignments',
        () =>
          this.db
            .from('folio_annotations_passage_alignments')
            .delete()
            .in('uuid', this.alignments),
      ],
      [
        'folio annotations',
        () =>
          this.db.from('folio_annotations').delete().in('uuid', this.folioRows),
      ],
      [
        'comments',
        () => this.db.from('comments').delete().in('uuid', this.comments),
      ],
      [
        'work_toh',
        () => this.db.from('work_toh').delete().in('work_uuid', this.tohWorks),
      ],
    ];
    for (const [what, run] of steps) {
      const { error } = await run();
      if (error) console.warn(`rig cleanup (${what}): ${error.message}`);
    }
  }
}
