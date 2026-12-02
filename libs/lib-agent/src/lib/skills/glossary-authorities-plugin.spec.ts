import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const LIB = resolve(__dirname, '../../..');

type PluginConfig = {
  plugins: {
    name: string;
    skills?: string[];
    sharedReference?: Record<string, string[]>;
  }[];
};

const config: PluginConfig = JSON.parse(
  readFileSync(join(LIB, 'plugins.json'), 'utf8'),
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

  it('is cited by the skill at its vendored path', () => {
    const skill = readFileSync(
      join(LIB, 'skills/add-glossary-entries/SKILL.md'),
      'utf8',
    );
    expect(skill).toContain('reference/glossary-authorities/assigning.md');
  });

  it('has a script that runs on its own, outside the repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'glossary-authorities-'));
    try {
      const script = join(dir, 'authority-candidates.mjs');
      copyFileSync(
        join(LIB, 'reference/glossary-authorities/authority-candidates.mjs'),
        script,
      );
      writeFileSync(
        join(dir, 'entries.tsv'),
        'uuid\tauthority\twork\ttoh\tenglish\talternatives\twylie\tsanskrit\tchinese\tpali\tdefinition\n' +
          'g1\ta1\tw1\t1\tmind\t\tsems\tcitta\t\t\t\n',
      );
      writeFileSync(
        join(dir, 'authorities.tsv'),
        'uuid\theadword\theadword_language\tdefinition\na1\tcitta\tSa-Ltn\t\n',
      );
      const input = join(dir, 'entries.json');
      writeFileSync(
        input,
        JSON.stringify([
          { id: 1, names: [{ language: 'Bo-Ltn', content: 'sems' }] },
        ]),
      );
      const proc = spawnSync('node', [script, dir, input, join(dir, 'out')], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(proc.status).toBe(0);
      const [result] = JSON.parse(
        readFileSync(join(dir, 'out/candidates.json'), 'utf8'),
      );
      expect(result.candidates[0].authority).toBe('a1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
