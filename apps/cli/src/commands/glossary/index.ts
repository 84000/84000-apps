import { groupUsage, type Command } from '../../command';
import { candidatesCommand } from './candidates';
import { checkCommand } from './check';
import { compareCommand } from './compare';
import { importOpsCommand } from './import-ops';
import { instancesCommand } from './instances';
import { opsCommand } from './ops';
import { tableCommand } from './table';

const commands: Command[] = [
  candidatesCommand,
  tableCommand,
  compareCommand,
  importOpsCommand,
  instancesCommand,
  checkCommand,
  opsCommand,
];

/** `eft glossary`: glossary entries and their authorities. */
export const glossary: Command = {
  name: 'glossary',
  summary:
    'Glossaries: candidate authorities, importing a table, glossary instances, and checking a work.',
  usage: groupUsage(
    'eft glossary',
    'eft glossary: glossary entries and their authorities.',
    commands,
  ),
  commands,
};
