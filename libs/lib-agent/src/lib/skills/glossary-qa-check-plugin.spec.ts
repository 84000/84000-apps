import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const LIB = resolve(__dirname, '../../..');
const SKILL = 'glossary-qa-check';
const SKILL_SOURCE = `libs/lib-agent/skills/${SKILL}`;

type PluginConfig = {
  plugins: {
    name: string;
    description?: string;
    skills?: string[];
    eft?: string[];
    bundles?: Record<string, unknown>;
    sharedReference?: Record<string, string[]>;
  }[];
};

const config: PluginConfig = JSON.parse(
  readFileSync(join(LIB, 'plugins.json'), 'utf8'),
);
const plugin = config.plugins.find(
  (p) => p.name === '84000-digital-editor-tools',
);
const skillText = readFileSync(join(LIB, 'skills', SKILL, 'SKILL.md'), 'utf8');
const proposing = readFileSync(
  join(LIB, 'skills', SKILL, 'reference', 'proposing.md'),
  'utf8',
);

describe('glossary-qa-check plugin wiring', () => {
  it('ships in the Digital Editor Tools plugin and no other', () => {
    expect(plugin?.skills).toContain(SKILL_SOURCE);
    const shippers = config.plugins.filter((p) =>
      (p.skills ?? []).some((s) => basename(s) === SKILL),
    );
    expect(shippers.map((p) => p.name)).toEqual(['84000-digital-editor-tools']);
    expect(plugin?.description).toMatch(/glossary before publication/);
  });

  it('is named in its SKILL.md frontmatter by its folder name', () => {
    expect(skillText).toMatch(new RegExp(`^---\\nname: ${SKILL}\\n`));
    expect(skillText).toMatch(/\ndescription: .+\n---\n/);
  });

  it('gets the eft launcher and the references it cites, like the other glossary skills', () => {
    expect(plugin?.eft).toContain(SKILL);
    expect(plugin?.sharedReference?.[SKILL]).toEqual(
      expect.arrayContaining([
        'libs/lib-agent/reference/eft',
        'libs/lib-agent/reference/local-files',
        'libs/lib-agent/reference/session-documents',
        'libs/lib-agent/reference/import-model',
      ]),
    );
    for (const source of plugin?.sharedReference?.[SKILL] ?? [])
      expect(existsSync(join(LIB, '../..', source))).toBe(true);
    for (const cited of [
      'reference/eft/running.md',
      'reference/local-files/layout.md',
      'reference/session-documents/saving.md',
      'reference/import-model/glossary.md',
    ])
      expect(skillText).toContain(cited);
  });

  it('bundles no script of its own: the work is eft and the studio tools', () => {
    expect(existsSync(join(LIB, 'skills', SKILL, 'scripts'))).toBe(false);
    expect(plugin?.bundles?.[SKILL]).toBeUndefined();
    expect(skillText).toContain('scripts/eft.sh');
  });

  it('cites a reference file of its own that exists', () => {
    expect(skillText).toContain('reference/proposing.md');
    expect(proposing).toContain('incompatibleWithStandard');
  });
});

describe('glossary-qa-check workflow', () => {
  it('finds with eft check and builds writes with eft ops, from the draft layer', () => {
    expect(skillText).toContain('glossary check <tree> <run> --library');
    expect(skillText).toContain('glossary ops <run>');
    expect(skillText).toContain('"layer": "work.draft"');
    expect(skillText).toContain('"layer": "glossary.library"');
  });

  it('writes only through apply-work-edits, dry run first, then asks', () => {
    expect(skillText).toContain('apply-work-edits');
    const dry = skillText.indexOf('`dryRun: true`');
    const show = skillText.indexOf('**Show the editor**');
    const write = skillText.indexOf('**Write**');
    expect(dry).toBeGreaterThan(-1);
    expect(show).toBeGreaterThan(dry);
    expect(write).toBeGreaterThan(show);
    expect(skillText).toMatch(/Nothing is written until the editor has seen/);
    expect(skillText).toMatch(/wait for a clear yes/);
  });

  it('handles a stale entry: record, remove, dry run again, repeat', () => {
    expect(skillText).toMatch(/record that entry as \*\*stale\*\*/);
    expect(skillText).toMatch(/remove its decision from pending/);
    expect(skillText).toMatch(/Repeat while further entries are refused/);
    expect(skillText).toMatch(/names only the first\s+it\s+finds/);
  });

  it('reports stray values apart from the gaps, and never writes them', () => {
    expect(skillText).toMatch(/\*\*Stray values\*\*, a separate section/);
    expect(skillText).toMatch(/Never write them/);
  });

  it('checks again on a fresh download and stops when eft is too old', () => {
    expect(skillText).toMatch(/Download the work's draft again/);
    expect(skillText).toMatch(/Unknown command/);
    expect(skillText).toMatch(/needs a newer\s+eft release/);
  });

  it('saves its report as the primary document of the glossary-qa stage', () => {
    expect(skillText).toMatch(/stage\s+`glossary-qa`/);
    expect(skillText).toMatch(
      /`<toh>_glossary-qa\.md`\s+with\s+role\s+`primary`/,
    );
    expect(skillText).not.toMatch(/stage\s+`glossary-instances`/);
  });

  it('needs no credentials and carries none', () => {
    expect(skillText).not.toMatch(/service[-_ ]role/i);
    expect(skillText).toMatch(/needs no Supabase credentials/);
  });
});
