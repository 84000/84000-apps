/**
 * @jest-environment node
 */
// getTaggedCommentWorks against a local Supabase, so PostgREST applies its
// filters for real. Skipped unless DATA_ACCESS_LIVE=1, with SUPABASE_URL
// (local) and SUPABASE_SERVICE_ROLE_KEY. Every comment the spec writes is
// deleted afterwards.
import { randomUUID } from 'node:crypto';

import { check, describeLive, serviceClient } from '../../live.fixture';
import { getTaggedCommentWorks } from '../../index';

const EDITOR = '33333333-3333-3333-3333-333333333333';
const TEST_WORK = 'f09e7249-07a1-496e-8662-665e80f5461c';

describeLive('getTaggedCommentWorks', () => {
  let svc: ReturnType<typeof serviceClient>;
  const tag = `live-${randomUUID().slice(0, 8)}`;
  const open = randomUUID();
  const resolved = randomUUID();
  const reply = randomUUID();

  beforeAll(async () => {
    svc = serviceClient();
    const { data, error } = await svc
      .from('passages')
      .select('uuid')
      .eq('work_uuid', TEST_WORK)
      .limit(1)
      .single();
    check(error, 'read a test-work passage');
    const comment = (uuid: string, extra: Record<string, unknown> = {}) => ({
      uuid,
      entity_uuid: data?.uuid,
      entity_type: 'passage',
      content: '<p>live tagged-comment check</p>',
      user_uuid: EDITOR,
      tags: [tag],
      ...extra,
    });
    const { error: insertError } = await svc.from('comments').insert([
      comment(open),
      comment(resolved, {
        resolved_at: new Date().toISOString(),
        resolved_by: EDITOR,
      }),
    ]);
    check(insertError, 'insert root comments');
    const { error: replyError } = await svc
      .from('comments')
      .insert(comment(reply, { parent_uuid: open }));
    check(replyError, 'insert reply');
  });

  afterAll(async () => {
    const { error } = await svc
      .from('comments')
      .delete()
      .in('uuid', [reply, open, resolved]);
    check(error, 'delete comments');
  });

  it('counts open, top-level comments only', async () => {
    const works = await getTaggedCommentWorks({
      client: svc,
      tag,
      source: 'draft',
    });
    expect(works).toEqual([
      expect.objectContaining({ workUuid: TEST_WORK, count: 1 }),
    ]);
  });
});
