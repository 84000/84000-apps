import { groupUsage, type Command } from '../../command';
import { candidatesCommand } from './candidates';
import { tableCommand } from './table';

const commands: Command[] = [candidatesCommand, tableCommand];

/** `eft glossary`: glossary entries and their authorities. */
export const glossary: Command = {
  name: 'glossary',
  summary:
    'Glossaries: candidate authorities for new entries, and reading a glossary table.',
  usage: groupUsage(
    'eft glossary',
    'eft glossary: glossary entries and their authorities.',
    commands,
  ),
  commands,
};
