import { reconstructedNamesIn } from './reconstructed';

describe('reconstructedNamesIn', () => {
  it('lists the names labelled reconstructed, without label or asterisk', () => {
    expect(
      reconstructedNamesIn(
        '*bala (Reconstructed Semantic), abala (Reconstructed Phonetic), balā (Attested Source), sabala',
      ),
    ).toEqual(['bala', 'abala']);
  });

  it('drops both asterisks of a name stored with its own', () => {
    expect(
      reconstructedNamesIn('**muktikājñāptikarman (Reconstructed Semantic)'),
    ).toEqual(['muktikājñāptikarman']);
  });

  it('lists a name once when both reconstructions label it', () => {
    expect(
      reconstructedNamesIn(
        '*abala (Reconstructed Semantic), abala (Reconstructed Phonetic)',
      ),
    ).toEqual(['abala']);
  });

  it('is empty without a list', () => {
    expect(reconstructedNamesIn(null)).toEqual([]);
    expect(reconstructedNamesIn('abala (Source Unspecified)')).toEqual([]);
  });
});
