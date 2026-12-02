import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type PluginConfig = {
  plugins: {
    name: string;
    skills?: string[];
    sharedReference?: Record<string, string[]>;
  }[];
};

const config: PluginConfig = JSON.parse(
  readFileSync(resolve(__dirname, '../../../plugins.json'), 'utf8'),
);

describe('glossary-authorities reference', () => {
  it('ships in the Digital Editor Tools plugin through a skill it ships', () => {
    const plugin = config.plugins.find(
      (p) => p.name === '84000-digital-editor-tools',
    );
    const citing = Object.entries(plugin?.sharedReference ?? {})
      .filter(([, sources]) =>
        sources.includes('libs/lib-agent/reference/glossary-authorities'),
      )
      .map(([skill]) => skill);
    expect(citing.length).toBeGreaterThan(0);
    const shipped = (plugin?.skills ?? []).map((s) => s.split('/').pop());
    for (const skill of citing) expect(shipped).toContain(skill);
  });
});
