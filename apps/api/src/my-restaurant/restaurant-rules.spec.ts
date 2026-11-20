import { missingForSubmission, slugify } from './restaurant-rules.js';

describe('slugify', () => {
  it.each([
    ['Mama Put Kitchen', 'mama-put-kitchen'],
    ['Café Ñandú!!', 'cafe-nandu'],
    ['Jollof & Co.', 'jollof-co'],
    ['---a---', 'a'],
    ['   ', 'restaurant'],
    ['!!!', 'restaurant'],
  ])('turns "%s" into "%s"', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('never returns more than 60 characters or ends with a hyphen', () => {
    const slug = slugify('a'.repeat(59) + ' b' + ' c'.repeat(10));

    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('missingForSubmission', () => {
  const complete = {
    name: 'Mama Put Kitchen',
    description: 'Home cooking.',
    cuisines: ['Nigerian'],
    phone: '+44 7700 900123',
    addressLine: '1 High Street',
    city: 'Manchester',
    postcode: 'M1 1AA',
  };

  it('finds nothing missing when everything is filled in', () => {
    expect(missingForSubmission(complete)).toEqual([]);
  });

  it('lists every missing field', () => {
    const missing = missingForSubmission({
      name: '',
      description: null,
      cuisines: [],
      phone: null,
      addressLine: null,
      city: null,
      postcode: null,
    });

    expect(missing).toHaveLength(7);
  });

  it('treats text that is only spaces as missing', () => {
    expect(missingForSubmission({ ...complete, description: '   ' })).toEqual([
      'Add a description before submitting.',
    ]);
  });

  it('needs at least one cuisine', () => {
    expect(missingForSubmission({ ...complete, cuisines: [] })).toEqual([
      'Choose at least one cuisine before submitting.',
    ]);
  });
});