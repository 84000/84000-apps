import { z } from 'zod';
import type {
  DataClient,
  SessionStage,
  TohokuCatalogEntry,
  VerdictDeliverable,
  VerdictInput,
} from '@eightyfourthousand/data-access';
import {
  SESSION_NOTES_FOLDER,
  SESSION_STAGES,
  SESSION_VERDICTS,
  VERDICT_SOURCES,
  VERDICT_WORDS_LIMIT,
  deliverablesWithoutVerdict,
  invalidSessionFilenames,
} from '@eightyfourthousand/data-access';

/** The `verdicts` argument of a session-note save. */
export const verdictsSchema = z
  .array(
    z.object({
      stage: z
        .enum(SESSION_STAGES)
        .optional()
        .describe(
          "The deliverable's stage. Omit with `filename` for a verdict on the session's work as a whole.",
        ),
      filename: z
        .string()
        .optional()
        .describe('The deliverable\'s filename, e.g. "toh345_stage1.docx".'),
      value: z.enum(SESSION_VERDICTS).describe("The user's verdict."),
      source: z
        .enum(VERDICT_SOURCES)
        .describe(
          '`asked`: the user answered the question. `volunteered`: they said it unprompted.',
        ),
      words: z
        .string()
        .optional()
        .describe(
          `The user's own words, at most ${VERDICT_WORDS_LIMIT} characters. Required when volunteered.`,
        ),
    }),
  )
  .optional()
  .describe(
    'Only with stage `sessions`: the verdicts this session has, recorded with the note. Record a skipped or declined question as `no answer`.',
  );

export type VerdictArgument = {
  stage?: SessionStage;
  filename?: string;
  value: VerdictInput['value'];
  source: VerdictInput['source'];
  words?: string;
};

/**
 * Checks the verdicts of a save and names each one's deliverable. A verdict
 * that names none is about the session as a whole, so it is recorded against
 * the note itself. Returns a refusal message instead when one is malformed.
 */
export const resolveVerdicts = ({
  verdicts,
  stage,
  filenames,
}: {
  verdicts: VerdictArgument[];
  stage: SessionStage;
  filenames: string[];
}): { verdicts: VerdictInput[] } | { refusal: string } => {
  if (!verdicts.length) return { verdicts: [] };

  if (stage !== SESSION_NOTES_FOLDER) {
    return {
      refusal: `Verdicts are recorded with a session note: save the note with stage \`${SESSION_NOTES_FOLDER}\` and pass them there.`,
    };
  }
  if (filenames.length !== 1) {
    return {
      refusal: 'Save one note at a time when passing verdicts with it.',
    };
  }

  const resolved: VerdictInput[] = [];
  for (const verdict of verdicts) {
    if (!verdict.stage !== !verdict.filename) {
      return {
        refusal:
          'A verdict names its deliverable by both `stage` and `filename`, or by neither for the session as a whole.',
      };
    }
    if (
      verdict.filename &&
      invalidSessionFilenames([verdict.filename]).length
    ) {
      return {
        refusal: `"${verdict.filename}" is not a valid document name. A filename is a plain name, not a path.`,
      };
    }

    const words = verdict.words?.trim() || undefined;
    if (verdict.source === 'volunteered' && !words) {
      return {
        refusal:
          "A volunteered verdict keeps the user's words; pass them as `words`.",
      };
    }
    const length = [...(words ?? '')].length;
    if (length > VERDICT_WORDS_LIMIT) {
      return {
        refusal: `A verdict's words are ${length} characters; the limit is ${VERDICT_WORDS_LIMIT}. Quote the part that carries the verdict and save again.`,
      };
    }

    resolved.push({
      stage: verdict.stage ?? SESSION_NOTES_FOLDER,
      filename: verdict.filename ?? filenames[0],
      value: verdict.value,
      source: verdict.source,
      ...(words ? { words } : {}),
    });
  }

  return { verdicts: resolved };
};

export type VerdictSuggestion = {
  /** Whether to ask the verdict question, once, about `deliverables`. */
  askVerdict: boolean;
  /** The saved deliverables this user has no verdict or `no answer` for. */
  deliverables: VerdictDeliverable[];
  text: string;
};

const NOTE_ADVICE = `When the work pauses, save or refresh this work's session note (stage \`${SESSION_NOTES_FOLDER}\`).`;

const named = (deliverables: VerdictDeliverable[]) =>
  deliverables.map((d) => `${d.stage}/${d.filename}`).join(', ');

/**
 * Advice for a save that included a primary deliverable: refresh the session
 * note, and whether to ask the verdict question. It never fails the save; when
 * the verdict records can't be read it says not to ask.
 */
export const verdictSuggestion = async ({
  client,
  toh,
  userUuid,
  primaries,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  userUuid: string;
  primaries: VerdictDeliverable[];
}): Promise<VerdictSuggestion> => {
  let without: VerdictDeliverable[] | undefined;
  try {
    ({ without } = await deliverablesWithoutVerdict({
      client,
      toh,
      userUuid,
      deliverables: primaries,
    }));
  } catch (error) {
    console.error('Could not check the verdict records:', error);
  }

  if (!without) {
    return {
      askVerdict: false,
      deliverables: [],
      text: `${NOTE_ADVICE} Do not ask the verdict question: whether the user already answered it could not be checked.`,
    };
  }

  if (!without.length) {
    return {
      askVerdict: false,
      deliverables: [],
      text: `${NOTE_ADVICE} Do not ask the verdict question: the user already has a verdict or \`no answer\` recorded for ${named(primaries)}.`,
    };
  }

  return {
    askVerdict: true,
    deliverables: without,
    text: `${NOTE_ADVICE} At that pause, ask the verdict question once, about ${named(without)}, unless the user has already given a verdict in their own words, is mid-task, or this session already asked. Record the answer, or \`no answer\`, against each of them with the note.`,
  };
};
