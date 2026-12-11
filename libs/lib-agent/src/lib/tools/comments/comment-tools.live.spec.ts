/**
 * @jest-environment node
 */
// Studio MCP comment tools against local Supabase: list-work-comments,
// list-comments-mentioning, get-comment, resolve-comment, and full pending-link
// conversion through apply-work-edits + resolve-comment.
//
// Skipped unless DATA_ACCESS_LIVE=1. Needs SUPABASE_URL (local),
// SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and SUPABASE_JWT_SECRET.
import { z } from 'zod';
import {
  annotationsFromDTO,
  createComment,
  passageFromDTO,
  replyToComment,
  setCommentTags,
  type AnnotationDTO,
  type DataClient,
  type PassageDTO,
} from '@eightyfourthousand/data-access';
import { blockFromPassage } from '@eightyfourthousand/lib-doc-model';
import {
  Scratch,
  anonClient,
  check,
  describeLive,
  serviceClient,
  signedInClient,
  uid,
} from '@eightyfourthousand/data-access/live-fixture';
import type { McpToolDefinition } from '../../types';
import { createWriteTools } from '../write';
import { createCommentReadTools, createCommentWriteTools } from './index';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const EDITOR_USER_ID = '33333333-3333-3333-3333-333333333333';
const MANAGER_USER_ID = '22222222-2222-2222-2222-222222222222';

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

const mentionHtml = ({
  entity,
  linkType,
  label,
}: {
  entity: string;
  linkType: string;
  label: string;
}) => {
  const id = uid();
  const items = escapeAttr(
    JSON.stringify([{ uuid: id, entity, linkType, displayText: label }]),
  );
  return (
    `<p><span class="mention-container" data-type="mention" data-items="${items}">` +
    `<a class="mention-link" type="mention" uuid="${id}" entity="${entity}" ` +
    `entity-type="${linkType}" href="/entity/${linkType}/${entity}" ` +
    `target="_blank" rel="noreferrer noopener">${label}</a></span></p>` +
    `<p>Reference ${label}</p>` +
    `<div hidden data-legacy-annotation-uuid="${uid()}" data-legacy-content="[]"></div>`
  );
};

describeLive('MCP comment tools, live', () => {
  let db: DataClient;
  let editor: DataClient;
  let manager: DataClient;
  let anon: DataClient;
  let scratch: Scratch;

  let sourceWorkUuid: string;
  let targetWorkUuid: string;
  let emptyWorkUuid: string;
  let sourceToh: string;
  let targetToh: string;
  let passageUuid: string;
  let bibUuid: string;
  let commentAnchorUuid: string;
  let pendingCommentUuid: string;
  let bibCommentUuid: string;
  const createdComments: string[] = [];

  const call = async (
    client: DataClient,
    userId: string,
    name: string,
    args: Record<string, unknown>,
  ) => {
    const tools = [
      ...createCommentReadTools(client),
      ...createCommentWriteTools(client, userId),
      ...createWriteTools(client),
    ];
    const tool = tools.find((t) => t.name === name) as McpToolDefinition;
    if (!tool) throw new Error(`no tool named ${name}`);
    const input = z.object(tool.inputSchema as Any).parse(args);
    const result: Any = await tool.handler(input as never, {} as never);
    const text = result.content[0].text as string;
    let body: Any;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { isError: result.isError === true, text, body };
  };

  beforeAll(async () => {
    db = serviceClient();
    editor = signedInClient('editor');
    manager = signedInClient('manager');
    const a = anonClient();
    if (!a) throw new Error('SUPABASE_ANON_KEY is not set');
    anon = a;
    scratch = new Scratch(db);

    const suffix = String(Math.floor(80000 + Math.random() * 9000));
    sourceToh = `toh${suffix}1`;
    targetToh = `toh${suffix}2`;

    sourceWorkUuid = await scratch.work();
    targetWorkUuid = await scratch.work();
    emptyWorkUuid = await scratch.work();

    check(
      (
        await db
          .from('works')
          .update({ toh: sourceToh, title: 'Source Comment Work' })
          .eq('uuid', sourceWorkUuid)
      ).error,
      'update source work toh',
    );
    check(
      (
        await db
          .from('works')
          .update({ toh: targetToh, title: 'Target Mentioned Work' })
          .eq('uuid', targetWorkUuid)
      ).error,
      'update target work toh',
    );
    check(
      (
        await db.from('work_toh').insert([
          { work_uuid: sourceWorkUuid, toh_clean: sourceToh },
          { work_uuid: targetWorkUuid, toh_clean: targetToh },
        ])
      ).error,
      'insert work_toh',
    );

    passageUuid = uid();
    check(
      (
        await db.from('passages').insert({
          uuid: passageUuid,
          work_uuid: sourceWorkUuid,
          toh: sourceToh,
          type: 'introduction',
          label: 'i.7',
          sort: 1,
          content: "Kamalasila's Madhyamakaloka (Toh 3887) discusses this.",
        })
      ).error,
      'insert passage',
    );

    bibUuid = uid();
    check(
      (
        await db.from('bibliographies').insert({
          uuid: bibUuid,
          work_uuid: sourceWorkUuid,
          heading: 'Primary Sources',
          bibl_html: '<p>Sample entry</p>',
        })
      ).error,
      'insert bibliography',
    );

    const written = await createComment({
      client: editor,
      entityUuid: passageUuid,
      entityType: 'passage',
      content: mentionHtml({
        entity: targetWorkUuid,
        linkType: 'work',
        label: `Toh ${suffix}2`,
      }),
      userUuid: EDITOR_USER_ID,
    });
    if (!written.success || !written.comment) throw new Error(written.error);
    pendingCommentUuid = written.comment.uuid;
    createdComments.push(pendingCommentUuid);
    const taggedPending = await setCommentTags({
      client: editor,
      uuid: pendingCommentUuid,
      tags: ['pending'],
    });
    if (!taggedPending.success) throw new Error(taggedPending.error);

    commentAnchorUuid = uid();
    check(
      (
        await db.from('passage_annotations').insert({
          uuid: commentAnchorUuid,
          passage_uuid: passageUuid,
          type: 'comment',
          start: 33,
          end: 37,
          content: [{ uuid: pendingCommentUuid }],
        })
      ).error,
      'insert comment anchor annotation',
    );

    const bibComment = await createComment({
      client: editor,
      entityUuid: bibUuid,
      entityType: 'bibliography',
      content: '<p>Bibliography pending note</p>',
      userUuid: EDITOR_USER_ID,
    });
    if (!bibComment.success || !bibComment.comment) {
      throw new Error(bibComment.error);
    }
    bibCommentUuid = bibComment.comment.uuid;
    createdComments.push(bibCommentUuid);
    const taggedBib = await setCommentTags({
      client: editor,
      uuid: bibCommentUuid,
      tags: ['pending'],
    });
    if (!taggedBib.success) throw new Error(taggedBib.error);
  });

  afterAll(async () => {
    if (createdComments.length > 0) {
      await db.from('comments').delete().in('uuid', createdComments);
    }
    if (bibUuid) {
      await db.from('bibliographies').delete().eq('uuid', bibUuid);
    }
    if (sourceWorkUuid || targetWorkUuid) {
      await db
        .from('work_toh')
        .delete()
        .in('work_uuid', [sourceWorkUuid, targetWorkUuid].filter(Boolean));
    }
    await scratch?.cleanup();
  });

  it('lists work comments with plain text, anchors, mentions, and unanchored bib comments', async () => {
    const res = await call(editor, EDITOR_USER_ID, 'list-work-comments', {
      toh: sourceToh,
      tag: 'pending',
      resolved: false,
    });
    expect(res.isError).toBe(false);
    expect(res.body.count).toBe(2);

    const passageThread = res.body.comments.find(
      (c: Any) => c.uuid === pendingCommentUuid,
    );
    expect(passageThread).toMatchObject({
      uuid: pendingCommentUuid,
      tags: ['pending'],
      resolved: false,
      body: expect.not.stringMatching(/<[^>]+>/),
      anchors: [
        {
          annotationUuid: commentAnchorUuid,
          passageUuid,
          passageLabel: 'i.7',
          start: 33,
          end: 37,
          text: '3887',
        },
      ],
      mentions: [
        {
          entity: targetWorkUuid,
          linkType: 'work',
          workUuid: targetWorkUuid,
          toh: targetToh,
        },
      ],
    });

    const bibThread = res.body.comments.find(
      (c: Any) => c.uuid === bibCommentUuid,
    );
    expect(bibThread).toMatchObject({
      uuid: bibCommentUuid,
      entityType: 'bibliography',
      anchors: [],
    });
  });

  it('finds mentioning comments across the library with source work metadata and handles empty/unknown', async () => {
    const res = await call(editor, EDITOR_USER_ID, 'list-comments-mentioning', {
      toh: targetToh,
    });
    expect(res.isError).toBe(false);
    expect(res.body.count).toBe(1);
    expect(res.body.comments[0]).toMatchObject({
      uuid: pendingCommentUuid,
      work: {
        uuid: sourceWorkUuid,
        toh: sourceToh,
        title: 'Source Comment Work',
      },
      anchors: [{ passageUuid, passageLabel: 'i.7', text: '3887' }],
    });

    const empty = await call(editor, EDITOR_USER_ID, 'list-work-comments', {
      workUuid: emptyWorkUuid,
    });
    expect(empty.isError).toBe(false);
    expect(empty.body.comments).toEqual([]);

    const unknown = await call(
      editor,
      EDITOR_USER_ID,
      'list-comments-mentioning',
      { toh: 'toh999999' },
    );
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain('toh999999');
  });

  it('identifies matching replies separately from other mentions of the same work', async () => {
    const target = await scratch.work();
    const [a, b] = [
      await scratch.passage(target),
      await scratch.passage(target),
    ];
    const body = (entity: string) =>
      mentionHtml({ entity, linkType: 'passage', label: entity });
    const root = await createComment({
      client: editor,
      entityUuid: passageUuid,
      entityType: 'passage',
      content: body(a),
      userUuid: EDITOR_USER_ID,
    });
    if (!root.comment) throw new Error(root.error);
    const uuid = root.comment.uuid;
    createdComments.push(uuid);
    const reply = await replyToComment({
      client: editor,
      parentUuid: uuid,
      content: body(b),
      userUuid: EDITOR_USER_ID,
    });
    if (!reply.comment) throw new Error(reply.error);
    const tag = (id: string) =>
      setCommentTags({ client: editor, uuid: id, tags: ['pending'] });
    const read = async () =>
      (
        await call(editor, EDITOR_USER_ID, 'list-comments-mentioning', {
          workUuid: target,
        })
      ).body.comments;

    await tag(reply.comment.uuid);
    expect(await read()).toMatchObject([
      {
        uuid,
        rootTags: [],
        matchedCommentUuids: [reply.comment.uuid],
        mentions: [{ entity: a }],
        replies: [{ tags: ['pending'], mentions: [{ entity: b }] }],
      },
    ]);
    await tag(uuid);
    expect(await read()).toMatchObject([
      {
        rootTags: ['pending'],
        matchedCommentUuids: [uuid, reply.comment.uuid],
      },
    ]);
  });

  it('uses the destination section and Toh for a same-work passage', async () => {
    const entity = await scratch.passage(sourceWorkUuid);
    check(
      (
        await db
          .from('passages')
          .update({ type: 'endnotes', toh: 'toh2' })
          .eq('uuid', entity)
      ).error,
      'set note location',
    );
    const note = await createComment({
      client: editor,
      entityUuid: passageUuid,
      entityType: 'passage',
      content: mentionHtml({ entity, linkType: 'passage', label: 'n.5' }),
      userUuid: EDITOR_USER_ID,
    });
    if (!note.comment) throw new Error(note.error);
    const { uuid } = note.comment;
    createdComments.push(uuid);
    const result = await call(editor, EDITOR_USER_ID, 'get-comment', { uuid });
    expect(result.body.comment.mentions[0].annotationData).toEqual({
      entity,
      linkType: 'passage',
      isSameWork: true,
      subtype: 'endnotes',
      linkToh: 'toh2',
    });
  });

  it('returns no comments for published source or unauthorized caller', async () => {
    const pubList = await call(editor, EDITOR_USER_ID, 'list-work-comments', {
      workUuid: sourceWorkUuid,
      source: 'published',
    });
    expect(pubList.isError).toBe(false);
    expect(pubList.body.comments).toEqual([]);

    const anonList = await call(anon, '', 'list-comments-mentioning', {
      workUuid: targetWorkUuid,
    });
    expect(anonList.isError).toBe(false);
    expect(anonList.body.comments).toEqual([]);

    const anonGet = await call(anon, '', 'get-comment', {
      uuid: pendingCommentUuid,
    });
    expect(anonGet.isError).toBe(false);
    expect(anonGet.body.comment).toBeNull();
  });

  it('blocks resolve-comment without editor.edit and converts a pending link end to end', async () => {
    // Manager has editor.read but not editor.edit.
    const denied = await call(manager, MANAGER_USER_ID, 'resolve-comment', {
      uuid: pendingCommentUuid,
    });
    expect(denied.isError).toBe(true);

    // Dry-run resolve changes nothing.
    const dryResolve = await call(editor, EDITOR_USER_ID, 'resolve-comment', {
      uuid: pendingCommentUuid,
      dryRun: true,
    });
    expect(dryResolve.isError).toBe(false);
    expect(dryResolve.body).toMatchObject({
      dryRun: true,
      applied: false,
      alreadyResolved: false,
    });

    const before = await call(editor, EDITOR_USER_ID, 'get-comment', {
      uuid: pendingCommentUuid,
    });
    const { annotationData } = before.body.comment.mentions[0];
    expect(annotationData).toMatchObject({
      entity: targetWorkUuid,
      linkType: 'work',
      isSameWork: false,
      linkToh: targetToh,
    });

    // Convert via apply-work-edits using the zero-length mention 3-op pattern:
    // delete-text + remove-annotation + zero-length add-annotation (no end).
    const editRes = await call(editor, EDITOR_USER_ID, 'apply-work-edits', {
      workUuid: sourceWorkUuid,
      ops: [
        {
          op: 'delete-text',
          passageUuid,
          start: 33,
          end: 37,
          text: '3887',
        },
        {
          op: 'remove-annotation',
          passageUuid,
          annotationUuid: commentAnchorUuid,
        },
        {
          op: 'add-annotation',
          passageUuid,
          kind: 'mention',
          start: 33,
          data: {
            ...annotationData,
            text: '3887',
          },
        },
      ],
    });
    expect(editRes.isError).toBe(false);

    // Resolve the comment thread.
    const resolved = await call(editor, EDITOR_USER_ID, 'resolve-comment', {
      uuid: pendingCommentUuid,
    });
    expect(resolved.isError).toBe(false);
    expect(resolved.body).toMatchObject({
      applied: true,
      alreadyResolved: false,
      comment: { uuid: pendingCommentUuid, resolved: true },
    });

    // Second resolve is a no-op that says so.
    const again = await call(editor, EDITOR_USER_ID, 'resolve-comment', {
      uuid: pendingCommentUuid,
    });
    expect(again.isError).toBe(false);
    expect(again.body).toMatchObject({
      applied: false,
      alreadyResolved: true,
    });

    // Passage now has a zero-length mention and no comment anchor, and renders
    // as a real TipTap/ProseMirror `mention` node via blockFromPassage.
    const { data: passageRow, error: pErr } = await db
      .from('passages')
      .select('*')
      .eq('uuid', passageUuid)
      .single();
    check(pErr, 'read converted passage');
    const { data: anns, error: annErr } = await db
      .from('passage_annotations')
      .select('*')
      .eq('passage_uuid', passageUuid);
    check(annErr, 'read passage annotations');

    expect(anns?.filter((a: Any) => a.type === 'comment')).toHaveLength(0);
    expect(anns?.filter((a: Any) => a.type === 'mention')).toEqual([
      expect.objectContaining({ start: 33, end: 33 }),
    ]);

    const domainPassage = passageFromDTO(passageRow as unknown as PassageDTO);
    domainPassage.annotations = annotationsFromDTO(
      (anns ?? []) as unknown as AnnotationDTO[],
      domainPassage.content.length,
    );
    const block = blockFromPassage(domainPassage);
    const serialized = JSON.stringify(block);
    expect(serialized).toContain('"type":"mention"');
    expect(serialized).toContain(targetWorkUuid);
    expect(serialized).not.toContain('"type":"comment"');

    // Unresolved lists no longer include it, while get-comment still finds it with its body.
    const afterMentioning = await call(
      editor,
      EDITOR_USER_ID,
      'list-comments-mentioning',
      { toh: targetToh },
    );
    expect(afterMentioning.body.comments).toEqual([]);

    const thread = await call(editor, EDITOR_USER_ID, 'get-comment', {
      uuid: pendingCommentUuid,
    });
    expect(thread.isError).toBe(false);
    expect(thread.body.comment).toMatchObject({
      uuid: pendingCommentUuid,
      resolved: true,
      anchors: [],
      body: expect.stringContaining('Reference'),
    });
  });
});
