import { groupUsage, type Command } from '../../command';
import { candidatesCommand } from './candidates';
import { compareCommand } from './compare';
import { importOpsCommand } from './import-ops';
import { tableCommand } from './table';

const commands: Command[] = [
  candidatesCommand,
  tableCommand,
  compareCommand,
  importOpsCommand,
];

/** `eft glossary`: glossary entries and their authorities. */
export const glossary: Command = {
  name: 'glossary',
  summary:
    'Glossaries: candidate authorities for new entries, and importing a table.',
  usage: groupUsage(
    'eft glossary',
    'eft glossary: glossary entries and their authorities.',
    commands,
  ),
  commands,
};
