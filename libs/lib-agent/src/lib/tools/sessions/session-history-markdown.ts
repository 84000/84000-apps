import type { SessionHistoryEntry } from '@eightyfourthousand/data-access';

/** Agent-written text on one line, so it cannot open a heading or list item. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const modelLabel = (model: SessionHistoryEntry['model']) =>
  model
    ? `${model.name}${model.version ? ` (${model.version})` : ''}`
    : 'not recorded';

const fileLine = (file: SessionHistoryEntry['files'][number]) =>
  `- \`${file.filename}\` (${file.role}): ${
    file.previousVersionPath
      ? `replaced the version archived at \`${file.previousVersionPath}\``
      : 'no earlier version archived'
  }`;

const section = (entry: SessionHistoryEntry) =>
  [
    `## ${entry.timestamp} · ${entry.stage}`,
    '',
    `- Saved by: ${entry.userUuid}`,
    `- Model: ${modelLabel(entry.model)}`,
    `- Summary: ${oneLine(entry.summary)}`,
    '',
    ...(entry.files.length ? entry.files.map(fileLine) : ['- No files named']),
  ].join('\n');

/** A work's save history as markdown, one section per save, newest first. */
export const renderSessionHistory = ({
  toh,
  entries,
}: {
  toh: string;
  entries: SessionHistoryEntry[];
}) =>
  [
    `# Save history for ${toh}`,
    '',
    'Each entry was recorded when the save was authorized; it does not confirm that the uploads finished.',
    '',
    ...(entries.length
      ? [entries.map(section).join('\n\n')]
      : ['No saves recorded.']),
  ].join('\n');
