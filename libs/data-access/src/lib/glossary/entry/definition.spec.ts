import {
  definitionLayout,
  formatAttestation,
  storedGlossaryDefinition,
  termDefinition,
} from './definition';

describe('storedGlossaryDefinition', () => {
  it('drops the source wrappers of a definition copied from a published one', () => {
    expect(
      storedGlossaryDefinition(
        '<div data-definition-source="standard"><p>std</p></div> <div data-definition-source="work"><div type="block">work</div></div>',
      ),
    ).toBe('<p>std</p> <div type="block">work</div>');
  });
});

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

describe('definitionLayout', () => {
  const OWN = '<p>work</p>';
  const STD = '<p>std</p>';

  it('hides the own text under overrideWithStandard, where the standard stands alone', () => {
    expect(definitionLayout(OWN, STD, 'overrideWithStandard')).toEqual({
      own: false,
      standard: 'before',
    });
  });

  it('puts the standard after the own text for append, before it for prepend and both', () => {
    expect(definitionLayout(OWN, STD, 'appendWithStandard')).toEqual({
      own: true,
      standard: 'after',
    });
    expect(definitionLayout(OWN, STD, 'prependWithStandard')).toEqual({
      own: true,
      standard: 'before',
    });
    expect(definitionLayout(OWN, STD, 'bothWithStandard')).toEqual({
      own: true,
      standard: 'before',
    });
  });

  it('leaves the own text alone for incompatibleWithStandard and null', () => {
    for (const rend of ['incompatibleWithStandard', null]) {
      expect(definitionLayout(OWN, STD, rend)).toEqual({
        own: true,
        standard: null,
      });
    }
  });

  it('adds no standard where termDefinition adds none', () => {
    expect(
      definitionLayout(
        '<p>see std here</p>',
        '<i>std</i>',
        'appendWithStandard',
      ).standard,
    ).toBeNull();
    expect(
      definitionLayout(null, STD, 'appendWithStandard').standard,
    ).toBeNull();
    expect(
      definitionLayout(OWN, null, 'prependWithStandard').standard,
    ).toBeNull();
  });

  it('reads as termDefinition does, for each relation', () => {
    for (const rend of [
      null,
      'incompatibleWithStandard',
      'overrideWithStandard',
      'appendWithStandard',
      'prependWithStandard',
      'bothWithStandard',
    ]) {
      const { own, standard } = definitionLayout(OWN, STD, rend);
      const shown = [
        standard === 'before' ? STD : '',
        own ? OWN : '',
        standard === 'after' ? STD : '',
      ]
        .filter(Boolean)
        .join(' ');
      expect(shown).toBe(termDefinition(OWN, STD, rend));
    }
  });

  describe('imported TEI', () => {
    // Toh 569 g.1 asura: the own definition is raw TEI, the standard HTML.
    const TEI_OWN =
      '<note type="definition"> <p>Use standard definition.</p> </note> ';
    const TEI_STD =
      '<note type="definition"><p>Use standard definition.</p></note>';

    it('lays out the asura entry as the standard alone', () => {
      expect(
        definitionLayout(
          TEI_OWN,
          '<p>A type of nonhuman being.</p>',
          'overrideWithStandard',
        ),
      ).toEqual({ own: false, standard: 'before' });
    });

    it('still finds the standard in own text written as TEI, in either form', () => {
      for (const standard of [TEI_STD, '<p>Use standard definition.</p>']) {
        expect(
          definitionLayout(TEI_OWN, standard, 'appendWithStandard').standard,
        ).toBeNull();
        expect(termDefinition(TEI_OWN, standard, 'appendWithStandard')).toBe(
          TEI_OWN,
        );
      }
    });

    it('adds a TEI standard when the own text does not quote it', () => {
      expect(
        definitionLayout('<p>work</p>', TEI_STD, 'appendWithStandard').standard,
      ).toBe('after');
      expect(termDefinition(TEI_OWN, TEI_STD, 'prependWithStandard')).toBe(
        TEI_OWN,
      );
      expect(
        termDefinition('<p>work</p>', TEI_STD, 'prependWithStandard'),
      ).toBe(`${TEI_STD} <p>work</p>`);
    });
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
