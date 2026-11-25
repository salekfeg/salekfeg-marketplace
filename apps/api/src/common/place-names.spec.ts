import {
  cleanPlaceList,
  cleanPlaceName,
  isValidPlaceName,
} from './place-names.js';

describe('cleanPlaceName', () => {
  it.each([
    ['manchester', 'Manchester'],
    ['MANCHESTER', 'Manchester'],
    ['  greater   manchester ', 'Greater Manchester'],
    ['stoke-on-trent', 'Stoke-on-Trent'],
    ['newcastle upon tyne', 'Newcastle upon Tyne'],
    ['STRATFORD-UPON-AVON', 'Stratford-upon-Avon'],
    ['on the hill', 'On the Hill'],
    ["king's lynn", "King's Lynn"],
    ['st. helens', 'St. Helens'],
    ['london', 'London'],
    ['   ', ''],
  ])('turns "%s" into "%s"', (input, expected) => {
    expect(cleanPlaceName(input)).toBe(expected);
  });

  it('gives the same answer when it is applied twice', () => {
    for (const input of ['stoke-on-trent', 'GREATER  MANCHESTER', "king's lynn"]) {
      const once = cleanPlaceName(input);
      expect(cleanPlaceName(once)).toBe(once);
    }
  });
});

describe('cleanPlaceList', () => {
  it('cleans every name, drops blanks and repeats, and keeps the order', () => {
    expect(
      cleanPlaceList(['manchester', '  ', 'MANCHESTER', 'london', 'Manchester']),
    ).toEqual(['Manchester', 'London']);
  });
});

describe('isValidPlaceName', () => {
  it.each(['Manchester', 'Stoke-on-Trent', "King's Lynn", 'St. Helens', 'Llanelli'])(
    'accepts "%s"',
    (name) => {
      expect(isValidPlaceName(name)).toBe(true);
    },
  );

  it.each(['', 'A', 'M4nchester', '<script>', '-Manchester', 'x'.repeat(61)])(
    'rejects "%s"',
    (name) => {
      expect(isValidPlaceName(name)).toBe(false);
    },
  );
});