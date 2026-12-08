import { groupUsage, type Command } from '../../../command';
import { instancesFindCommand } from './find';
import { instancesOpsCommand } from './ops';

const commands: Command[] = [instancesFindCommand, instancesOpsCommand];

/** `eft glossary instances`: link a work's glossary terms in its text. */
export const instancesCommand: Command = {
  name: 'instances',
  summary:
    "Find where a work's glossary terms are used, and add the instances.",
  usage: groupUsage(
    'eft glossary instances',
    "eft glossary instances: find where a work's glossary terms are used in its text, and turn the confirmed uses into apply-work-edits ops.",
    commands,
  ),
  commands,
};
