import { unwrap } from '../glossary/entry/stored';
import { inBatches } from '../passage/in-batches';
import type { DataClient } from '../types';
import type { PassagesOp, WorkEditWarning } from './types';

const KIND = 'glossary-instance';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Instance = {
  /** The passage uuid, or the key or label that names it in this call. */
  passage: string;
  data: Record<string, unknown>;
};

type Resolved =
  | { ok: true; ops: PassagesOp[]; warnings: WorkEditWarning[] }
  | { ok: false; error: string };

const instancesOf = (ops: PassagesOp[]): Instance[] =>
  ops.flatMap((op): Instance[] => {
    if (op.op === 'add-annotation') {
      return op.kind === KIND && op.data
        ? [{ passage: op.passageUuid, data: op.data }]
        : [];
    }
    if (op.op === 'upsert-passage') {
      const passage = op.passage.uuid ?? op.passage.label;
      return (op.annotations ?? []).flatMap((annotation) =>
        annotation.kind === KIND && annotation.data
          ? [{ passage, data: annotation.data }]
          : [],
      );
    }
    return [];
  });

/** Each uuid's entry root among the work's glossaries rows; absent if not one. */
const readRoots = async (
  client: DataClient,
  workUuid: string,
  uuids: string[],
): Promise<Map<string, string>> => {
  const roots = new Map<string, string>();
  for (const batch of inBatches(uuids)) {
    const rows = unwrap<{ uuid: string }>(
      await client
        .from('glossaries')
        .select('uuid')
        .eq('work_uuid', workUuid)
        .in('uuid', batch),
      'reading glossaries',
    );
    const found = rows.map((row) => row.uuid.toLowerCase());
    if (!found.length) continue;
    const edges = unwrap<{ parent_uuid: string; child_uuid: string }>(
      await client
        .from('glossary_edges')
        .select('parent_uuid, child_uuid')
        .in('child_uuid', found),
      'reading glossary edges',
    );
    for (const uuid of found) roots.set(uuid, uuid);
    for (const { parent_uuid, child_uuid } of edges) {
      if (parent_uuid.toLowerCase() !== child_uuid.toLowerCase()) {
        roots.set(child_uuid.toLowerCase(), parent_uuid.toLowerCase());
      }
    }
  }
  return roots;
};

/**
 * Points each glossary instance in `ops` at its entry's root row, with a
 * warning for each one sent a child row. Refuses a uuid that is not a
 * glossaries row of the work.
 */
export const resolveGlossaryRoots = async ({
  client,
  workUuid,
  ops,
}: {
  client: DataClient;
  workUuid: string;
  ops: PassagesOp[];
}): Promise<Resolved> => {
  const instances = instancesOf(ops);
  if (!instances.length) return { ok: true, ops, warnings: [] };

  const sent = (instance: Instance) =>
    typeof instance.data['glossary'] === 'string'
      ? instance.data['glossary'].toLowerCase()
      : '';
  const uuids = [
    ...new Set(instances.map(sent).filter((uuid) => UUID.test(uuid))),
  ];
  let roots: Map<string, string>;
  try {
    roots = await readRoots(client, workUuid, uuids);
  } catch (thrown) {
    return {
      ok: false,
      error: `Nothing was saved: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    };
  }

  const unknown = instances.find((i) => sent(i) && !roots.has(sent(i)));
  if (unknown) {
    return {
      ok: false,
      error: `Nothing was saved: glossary-instance on passage ${unknown.passage} cites ${String(unknown.data['glossary'])}, which is not a glossary entry of this work.`,
    };
  }

  const warnings: WorkEditWarning[] = [];
  const rooted = new Map<Record<string, unknown>, Record<string, unknown>>();
  for (const instance of instances) {
    const uuid = sent(instance);
    const root = uuid && roots.get(uuid);
    if (!root) continue;
    rooted.set(instance.data, { ...instance.data, glossary: root });
    if (root !== uuid) {
      warnings.push({
        message: `glossary-instance on passage ${instance.passage} cited ${uuid}, a name of entry ${root}; it cites ${root}.`,
      });
    }
  }

  const rewrite = (data?: Record<string, unknown>) =>
    (data && rooted.get(data)) ?? data;
  return {
    ok: true,
    warnings,
    ops: ops.map((op): PassagesOp => {
      if (op.op === 'add-annotation' && op.kind === KIND) {
        return { ...op, data: rewrite(op.data) };
      }
      if (op.op === 'upsert-passage' && op.annotations) {
        return {
          ...op,
          annotations: op.annotations.map((annotation) =>
            annotation.kind === KIND
              ? { ...annotation, data: rewrite(annotation.data) }
              : annotation,
          ),
        };
      }
      return op;
    }),
  };
};
