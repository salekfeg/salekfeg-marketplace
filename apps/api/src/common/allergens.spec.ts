import {
  ALLERGENS,
  ALLERGEN_CODES,
  allergenLabel,
  allergenStatus,
  isAllergenCode,
  normaliseAllergens,
} from './allergens.js';

describe('ALLERGENS', () => {
  it('lists the 14 regulated allergens', () => {
    expect(ALLERGEN_CODES).toEqual([
      'CELERY',
      'GLUTEN',
      'CRUSTACEANS',
      'EGGS',
      'FISH',
      'LUPIN',
      'MILK',
      'MOLLUSCS',
      'MUSTARD',
      'PEANUTS',
      'SESAME',
      'SOYBEANS',
      'SULPHITES',
      'TREE_NUTS',
    ]);
    expect(ALLERGENS).toHaveLength(14);
  });

  it('has unique codes and a label for every code', () => {
    expect(new Set(ALLERGEN_CODES).size).toBe(14);
    expect(ALLERGENS.every((item) => item.label.trim().length > 0)).toBe(true);
  });
});

describe('isAllergenCode', () => {
  it('accepts every listed code', () => {
    expect(ALLERGEN_CODES.every((code) => isAllergenCode(code))).toBe(true);
  });

  it.each([['peanuts'], [''], ['NUTS'], [null], [5]])('rejects %j', (value) => {
    expect(isAllergenCode(value)).toBe(false);
  });
});

describe('normaliseAllergens', () => {
  it('puts codes in the order of the list and removes repeats', () => {
    expect(normaliseAllergens(['SESAME', 'CELERY', 'SESAME', 'FISH'])).toEqual([
      'CELERY',
      'FISH',
      'SESAME',
    ]);
  });

  it('drops anything that is not a known code', () => {
    expect(normaliseAllergens(['peanuts', 'NUTS', 'MILK', 5, null])).toEqual(['MILK']);
  });

  it('gives an empty list for an empty list', () => {
    expect(normaliseAllergens([])).toEqual([]);
  });
});

describe('allergenLabel', () => {
  it('gives the label for a code', () => {
    expect(allergenLabel('MILK')).toBe('Milk');
    expect(allergenLabel('SULPHITES')).toBe('Sulphur dioxide and sulphites');
  });

  it('gives null for an unknown code', () => {
    expect(allergenLabel('NUTS')).toBeNull();
  });
});

describe('allergenStatus', () => {
  const confirmed = new Date('2026-12-01T10:00:00Z');

  it('says unconfirmed when nothing has been recorded', () => {
    expect(allergenStatus([], null)).toEqual({ state: 'UNCONFIRMED' });
    expect(allergenStatus(null, null)).toEqual({ state: 'UNCONFIRMED' });
    expect(allergenStatus(undefined, null)).toEqual({ state: 'UNCONFIRMED' });
  });

  it('says none only when the restaurant confirmed an empty list', () => {
    expect(allergenStatus([], confirmed)).toEqual({ state: 'NONE' });
  });

  it('lists what the dish contains, with labels in the order of the list', () => {
    expect(allergenStatus(['PEANUTS', 'MILK'], confirmed)).toEqual({
      state: 'CONTAINS',
      codes: ['MILK', 'PEANUTS'],
      labels: ['Milk', 'Peanuts'],
    });
  });

  it('still shows allergens that are recorded when the dish was never confirmed', () => {
    expect(allergenStatus(['EGGS'], null)).toEqual({
      state: 'CONTAINS',
      codes: ['EGGS'],
      labels: ['Eggs'],
    });
  });

  it('treats a list of only unknown codes as no information', () => {
    expect(allergenStatus(['NUTS'], null)).toEqual({ state: 'UNCONFIRMED' });
  });

  it('treats a confirmed list of only unknown codes as none', () => {
    expect(allergenStatus(['NUTS'], confirmed)).toEqual({ state: 'NONE' });
  });
});