import {
  apteToIast,
  devanagariToIast,
  harvardKyotoToIast,
  monierWilliamsKeyToIast,
} from './transliterate';

describe('devanagariToIast', () => {
  it.each([
    ['व्यूह', 'vyūha'],
    ['पक्षः', 'pakṣaḥ'],
    ['चक्रम्', 'cakram'],
    ['संस्कृत', 'saṃskṛta'],
    ['अउ', 'au'],
    ['अधॐशुक', 'adhoṃśuka'],
    ['ॐकार', 'oṃkāra'],
    ['सोऽहम्', "so'ham"],
  ])('%s is %s', (text, iast) => {
    expect(devanagariToIast(text)).toBe(iast);
  });

  it('drops the nukta, composed or not', () => {
    expect(devanagariToIast('ढ़')).toBe('ḍha');
    expect(devanagariToIast('\u0922\u093c')).toBe('ḍha');
  });
});

describe('apteToIast', () => {
  it.each([
    ['chakram', 'cakram'],
    ['paxaH', 'pakṣaḥ'],
    ['Chaayaa', 'chāyā'],
    ['GYaana', 'jñāna'],
    ['aNga', 'aṅga'],
    ['pancha', 'pañca'],
  ])('%s is %s', (text, iast) => {
    expect(apteToIast(text)).toBe(iast);
  });
});

describe('harvardKyotoToIast', () => {
  it.each([
    ['prabhAsvara', 'prabhāsvara'],
    ['zUnya', 'śūnya'],
    ['kRSNa', 'kṛṣṇa'],
    ['klRpta', 'kḷpta'],
    ['pitRRn', 'pitṝn'],
  ])('%s is %s', (text, iast) => {
    expect(harvardKyotoToIast(text)).toBe(iast);
  });
});

describe('monierWilliamsKeyToIast', () => {
  it.each([
    ['masurak.sita', 'masurakṣita'],
    ['prathamavaasya_pr', 'prathamavāsya'],
    ['H_vyuuha', 'vyūha'],
    ['vyuuha1', 'vyūha'],
    ['vyuuhaf12', 'vyūha'],
    ['afga', 'aṅga'],
  ])('%s is %s', (key, iast) => {
    expect(monierWilliamsKeyToIast(key, 'other')).toBe(iast);
  });

  it('lets the headword settle a key with two readings', () => {
    expect(monierWilliamsKeyToIast('kaaaka', 'kaāka')).toBe('kaāka');
    expect(monierWilliamsKeyToIast('kaaaka', 'kāaka')).toBe('kāaka');
    expect(monierWilliamsKeyToIast('ka.rraaka', 'kaṛrāka')).toBe('kaṛrāka');
    expect(monierWilliamsKeyToIast('H_pra_uga', 'prauga')).toBe('prauga');
  });
});
