import { z } from 'zod';
import type { DataClient, SessionStage } from '@eightyfourthousand/data-access';
import {
  SESSION_STAGES,
  countStage2Verdicts,
  hasPermission,
  invalidArchivePaths,
  invalidSessionFilenames,
  listSessionDocuments,
  readSessionDocuments,
  readSessionHistory,
  readWorkStage2Verdicts,
  sessionPath,
  sessionToh,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult, errorResult } from '../read/util';
import { renderSessionHistory } from './session-history-markdown';
import {
  renderVerdictTotals,
  renderWorkVerdicts,
} from './stage2-verdicts-markdown';

const inputSchema = {
  toh: z
    .string()
    .optional()
    .describe(
      'Tohoku number of the work, e.g. "toh345". Required, except for verdict counts across works.',
    ),
  stage: z
    .enum(SESSION_STAGES)
    .optional()
    .describe('Limit to one stage. Omit to cover every stage of the work.'),
  names: z
    .array(z.string())
    .optional()
    .describe(
      'Filenames to read, e.g. ["toh345_stage0.md"]. Requires `stage`. Omit to list what the work has without reading it.',
    ),
  archivePaths: z
    .array(z.string())
    .optional()
    .describe(
      'Earlier versions to read, by the archive path a history entry gives, e.g. "archive/toh345/stage1/toh345_stage1.md/20261210T120000Z.md".',
    ),
  history: z
    .boolean()
    .optional()
    .describe(
      "Return the work's save history instead: every save, newest first, with who saved it, when, with what model, why, and which files it replaced. Add `stage` to limit it to one stage.",
    ),
  verdicts: z
    .boolean()
    .optional()
    .describe(
      "Return editors' verdicts on Stage 2 findings instead. With a toh: that work's verdicts, each marked as referring to the current findings index or an earlier revision of it. Without a toh: counts across every work with verdicts, by category, confidence and verdict, with unjudged findings as `no verdict`.",
    ),
};

/**
 * Read tool for a session's working documents. Requires `harness.read`.
 *
 * With no names it lists the tree, so a session can see what an earlier one
 * left. With names it returns markdown and JSON inline, and anything binary as
 * a signed download URL for the client to fetch.
 */
export function createReadSessionDocumentsTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: 'read-session-documents',
    description:
      "Read the working documents of a translation session — Stage 0 records, Stage 1 drafts, Stage 2 review reports, copyedit reviews, collation reports, alignment records, glossary reports. Call with a toh to list what has been saved for that work; add a stage and names to read specific documents. Pass `history: true` for a dated history of every save to the work, with the reason each was made, and read an earlier version by its archive path. Pass `verdicts: true` for editors' verdicts on Stage 2 findings: one work's with a toh, counts across works without. Markdown and JSON come back as text; a .docx comes back as a download URL to fetch. Read the previous stage from here rather than assuming a local file survives from an earlier session.",
    inputSchema,
    annotations: {
      title: 'Read Session Documents',
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    handler: async (args) => {
      const {
        toh: requestedToh,
        stage,
        names,
        archivePaths,
        history,
        verdicts,
      } = args as {
        toh?: string;
        stage?: SessionStage;
        names?: string[];
        archivePaths?: string[];
        history?: boolean;
        verdicts?: boolean;
      };

      const allowed = await hasPermission({
        client,
        permission: 'harness.read',
      });
      if (!allowed) {
        return errorResult(
          'This tool requires the harness.read permission on the current account.',
        );
      }

      if (
        verdicts &&
        (history || stage || names?.length || archivePaths?.length)
      ) {
        return errorResult(
          'A verdicts call covers Stage 2 only and reads no documents or history; call again without stage, names, archivePaths or history.',
        );
      }

      if (verdicts && requestedToh === undefined) {
        const { totals, error } = await countStage2Verdicts({ client });
        if (!totals) {
          return errorResult(error ?? 'Could not count the verdicts.');
        }
        return jsonResult({ ...totals, markdown: renderVerdictTotals(totals) });
      }

      if (requestedToh === undefined) {
        return errorResult(
          'A toh is required, except when counting verdicts across works.',
        );
      }

      const toh = sessionToh(requestedToh);
      if (!toh) {
        return errorResult(
          `"${requestedToh}" is not a Tohoku number, so it names no session folder.`,
        );
      }

      const invalid = invalidSessionFilenames(names ?? []);
      if (invalid.length) {
        return errorResult(
          `These are not valid document names: ${invalid.join(', ')}. A name is a plain filename, not a path.`,
        );
      }

      if (verdicts) {
        const { reports, unreadable, error } = await readWorkStage2Verdicts({
          client,
          toh,
        });
        if (!reports || !unreadable) {
          return errorResult(
            `Could not read the verdicts of ${toh} (${error}). It may well have some; do not treat it as having none.`,
          );
        }
        return jsonResult({
          toh,
          reports,
          unreadable,
          markdown: renderWorkVerdicts({ toh, reports, unreadable }),
        });
      }

      if (history) {
        if (names?.length || archivePaths?.length) {
          return errorResult(
            'A history call reads no documents; call again with names or archivePaths to read them.',
          );
        }
        const { entries, error } = await readSessionHistory({
          client,
          toh,
          stage,
        });
        if (!entries) {
          return errorResult(
            `${error ?? `Could not read the history of ${toh}.`} It may well have saves; do not treat it as empty.`,
          );
        }
        return jsonResult({
          toh,
          ...(stage ? { stage } : {}),
          entries,
          markdown: renderSessionHistory({ toh, entries }),
        });
      }

      const outside = invalidArchivePaths({ toh, paths: archivePaths ?? [] });
      if (outside.length) {
        return errorResult(
          `These are not archive paths of ${toh}: ${outside.join(', ')}. Use a path a history entry gives.`,
        );
      }

      if (!names?.length && !archivePaths?.length) {
        const paths = await listSessionDocuments({ client, toh, stage });
        if (!paths) {
          return errorResult(`Could not list the documents for ${toh}.`);
        }
        return jsonResult({
          toh,
          ...(stage ? { stage } : {}),
          documents: paths,
        });
      }

      if (names?.length && !stage) {
        return errorResult(
          'Reading documents by name needs a stage, because the same filename can exist in more than one.',
        );
      }

      const { documents, missing, failed } = await readSessionDocuments({
        client,
        paths: [
          ...(names ?? []).map((filename) =>
            sessionPath({ toh, stage: stage as SessionStage, filename }),
          ),
          ...(archivePaths ?? []),
        ],
      });

      // A document that could not be read is not a document that was never
      // saved, and must never be reported as one: a stage told its predecessor
      // produced nothing would start over and discard that work.
      if (failed.length) {
        return errorResult(
          `Could not read ${failed.map((f) => `${f.path} (${f.error})`).join(', ')}. These documents may well exist; do not treat them as unsaved.`,
        );
      }

      if (!documents.length) {
        return errorResult(
          `No document matched ${missing.join(', ')}. Call this tool without names to list what ${toh} has.`,
        );
      }

      return jsonResult({
        toh,
        ...(stage ? { stage } : {}),
        documents,
        ...(missing.length ? { missing } : {}),
      });
    },
  };
}
