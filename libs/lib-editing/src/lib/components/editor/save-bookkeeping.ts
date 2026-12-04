import type { SaveOutcome } from './editor-context';

/**
 * One result for a save made of several parts: unknown if any part may or may
 * not have been applied, conflict if any part was refused as stale, failed if
 * any part failed, saved if any part wrote something, otherwise nothing to
 * save.
 */
export const combineSaveOutcomes = (outcomes: SaveOutcome[]): SaveOutcome => {
  if (outcomes.includes('unknown')) return 'unknown';
  if (outcomes.includes('conflict')) return 'conflict';
  if (outcomes.includes('failed')) return 'failed';
  if (outcomes.includes('saved')) return 'saved';
  return 'none';
};
