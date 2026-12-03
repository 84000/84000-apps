import { groupUsage, type Command } from '../../command';
import { candidatesCommand } from './candidates';

const commands: Command[] = [candidatesCommand];

/** `eft glossary`: glossary entries and their authorities. */
export const glossary: Command = {
  name: 'glossary',
  summary: 'Glossaries: candidate authorities for new entries.',
  usage: groupUsage(
    'eft glossary',
    'eft glossary: glossary entries and their authorities.',
    commands,
  ),
  commands,
};
