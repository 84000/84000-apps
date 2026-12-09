import { formatAttestation, termDefinition } from './definition';

describe('termDefinition', () => {
  it('follows the rend rules', () => {
    expect(termDefinition('work', 'std', null)).toBe('work');
    expect(termDefinition(null, 'std', null)).toBe('');
    expect(termDefinition('work', 'std', 'overrideWithStandard')).toBe('std');
    expect(termDefinition('work', 'std', 'incompatibleWithStandard')).toBe(
      'work',
    );
    expect(termDefinition('work', 'std', 'appendWithStandard')).toBe(
      'work std',
    );
    expect(termDefinition('work', 'std', 'prependWithStandard')).toBe(
      'std work',
    );
    expect(termDefinition('work', 'std', 'bothWithStandard')).toBe('std work');
  });

  it('does not repeat a standard definition the work already quotes', () => {
    expect(
      termDefinition('<p>see std here</p>', '<i>std</i>', 'appendWithStandard'),
    ).toBe('<p>see std here</p>');
  });

  it('is empty when either side of a combination is null, as SQL concatenation is', () => {
    expect(termDefinition(null, 'std', 'appendWithStandard')).toBe('');
    expect(termDefinition('work', null, 'prependWithStandard')).toBe('');
  });

  it('unwraps comment marks, keeping the text and other markup', () => {
    const stored =
      '<p class="definition">King of <span class="comment-mark" type="comment" comment="t1" uuid="a1">the <span data-glossary-id="g">gods</span></span>.</p>';
    const read =
      '<p class="definition">King of the <span data-glossary-id="g">gods</span>.</p>';

    expect(termDefinition(stored, 'std', null)).toBe(read);
    expect(termDefinition(stored, 'std', 'appendWithStandard')).toBe(
      `${read} std`,
    );
  });
});

describe('formatAttestation', () => {
  it('splits camel case and title-cases words', () => {
    expect(formatAttestation('sourceUnspecified')).toBe('Source Unspecified');
    expect(formatAttestation('attestedSource')).toBe('Attested Source');
    expect(formatAttestation('reconstructedSemantic')).toBe(
      'Reconstructed Semantic',
    );
  });

  it('is null for blank input', () => {
    expect(formatAttestation(null)).toBeNull();
    expect(formatAttestation('  ')).toBeNull();
  });
});
