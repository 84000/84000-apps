import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const LIB = resolve(__dirname, '../../..');
const SKILL = 'resolve-glossary-instances';

type PluginConfig = {
  plugins: {
    name: string;
    eft?: string[];
    sharedReference?: Record<string, string[]>;
  }[];
};

const config: PluginConfig = JSON.parse(
  readFileSync(join(LIB, 'plugins.json'), 'utf8'),
);
const plugin = config.plugins.find(
  (p) => p.name === '84000-digital-editor-tools',
);
const skill = readFileSync(join(LIB, `skills/${SKILL}/SKILL.md`), 'utf8');

describe(`${SKILL} skill`, () => {
  it('ships the eft launcher and its reference, since it runs eft', () => {
    expect(plugin?.eft ?? []).toContain(SKILL);
    expect(plugin?.sharedReference?.[SKILL]).toContain(
      'libs/lib-agent/reference/eft',
    );
  });

  it('runs both steps through the launcher, and cites the vendored reference', () => {
    expect(skill).toContain('scripts/eft.sh" glossary instances find');
    expect(skill).toContain('scripts/eft.sh" glossary instances ops');
    expect(skill).toContain('reference/eft/running.md');
  });

  it('no longer carries a node script', () => {
    expect(skill).not.toMatch(/\.mjs|node "/);
    expect(existsSync(join(LIB, `skills/${SKILL}/scripts`))).toBe(false);
  });

  it('stops when the pinned eft predates the command', () => {
    expect(skill.replace(/\s+/g, ' ')).toContain('Unknown command: glossary');
  });
});
