import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const LIB = resolve(__dirname, '../../..');
const REFERENCE = 'libs/lib-agent/reference/glossary-authorities';

type PluginConfig = {
  plugins: {
    name: string;
    skills?: string[];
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
const citing = Object.entries(plugin?.sharedReference ?? {})
  .filter(([, sources]) => sources.includes(REFERENCE))
  .map(([skill]) => skill);

describe('glossary-authorities reference', () => {
  it('ships in the Digital Editor Tools plugin through a skill it ships', () => {
    expect(citing.length).toBeGreaterThan(0);
    const shipped = (plugin?.skills ?? []).map((s) => s.split('/').pop());
    for (const skill of citing) expect(shipped).toContain(skill);
  });

  it('comes with the eft launcher and its reference, since it runs eft', () => {
    for (const skill of citing) {
      expect(plugin?.eft ?? []).toContain(skill);
      expect(plugin?.sharedReference?.[skill]).toContain(
        'libs/lib-agent/reference/eft',
      );
    }
  });

  it('is cited by each skill that ships it, at its vendored path', () => {
    expect(citing).toEqual(['add-glossary-entries', 'import-glossary-table']);
    for (const name of citing) {
      const skill = readFileSync(join(LIB, `skills/${name}/SKILL.md`), 'utf8');
      expect(skill).toContain('reference/glossary-authorities/assigning.md');
      expect(skill).toContain('reference/eft/running.md');
    }
  });
});
