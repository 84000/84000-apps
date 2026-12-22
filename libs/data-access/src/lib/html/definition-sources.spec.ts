import {
  isDefinitionSourceLabeled,
  splitDefinitionSources,
  stripDefinitionSources,
} from './definition-sources';

const standard = (html: string) =>
  `<div data-definition-source="standard">${html}</div>`;
const work = (html: string) =>
  `<div data-definition-source="work">${html}</div>`;

describe('splitDefinitionSources', () => {
  it('returns an unmarked definition as one part, unchanged', () => {
    for (const html of [
      '',
      'plain text',
      '<p>One.</p> <div type="block"><p>Two.</p></div>',
    ]) {
      expect(splitDefinitionSources(html)).toEqual([{ source: null, html }]);
    }
  });

  it('returns the marked parts in order', () => {
    expect(
      splitDefinitionSources(`${standard('<p>S</p>')} ${work('<p>W</p>')}`),
    ).toEqual([
      { source: 'standard', html: '<p>S</p> ' },
      { source: 'work', html: '<p>W</p>' },
    ]);
    expect(
      splitDefinitionSources(`${work('W')}${standard('S')}`).map(
        (part) => part.source,
      ),
    ).toEqual(['work', 'standard']);
  });

  it('keeps divs inside a part, even unclosed ones', () => {
    const nested = '<div type="block"><p>S</p></div>';
    expect(
      splitDefinitionSources(`${standard(nested)} ${work('<div>W')}`),
    ).toEqual([
      { source: 'standard', html: `${nested} ` },
      { source: 'work', html: '<div>W' },
    ]);
  });

  it('keeps unmarked HTML after a part, which publishing leaves for empty own text', () => {
    const html = `${standard('<div>S</div>')} <div><p></p></div>`;
    expect(splitDefinitionSources(html)).toEqual([
      { source: 'standard', html: '<div>S</div>' },
      { source: null, html: ' <div><p></p></div>' },
    ]);
    expect(stripDefinitionSources(html)).toBe(
      '<div>S</div> <div><p></p></div>',
    );
  });

  it('keeps text outside the marks as a part of its own', () => {
    expect(splitDefinitionSources(`before ${standard('S')}`)).toEqual([
      { source: null, html: 'before ' },
      { source: 'standard', html: 'S' },
    ]);
  });
});

describe('stripDefinitionSources', () => {
  it('gives back the definition as it was joined', () => {
    const own = '<p>W</p> <div><p>more</p></div>';
    expect(stripDefinitionSources(`${standard('<p>S</p>')} ${work(own)}`)).toBe(
      `<p>S</p> ${own}`,
    );
    expect(stripDefinitionSources(own)).toBe(own);
    expect(stripDefinitionSources(` ${standard('S')}`)).toBe(' S');
  });
});

describe('isDefinitionSourceLabeled', () => {
  it("labels the standard always, and the work's own text only after it", () => {
    expect(isDefinitionSourceLabeled('standard')).toBe(true);
    expect(isDefinitionSourceLabeled('standard', 'work')).toBe(true);
    expect(isDefinitionSourceLabeled('work', 'standard')).toBe(true);
    expect(isDefinitionSourceLabeled('work')).toBe(false);
    expect(isDefinitionSourceLabeled(null, 'standard')).toBe(false);
  });
});
