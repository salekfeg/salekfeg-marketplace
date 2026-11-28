import { slugify } from '../my-restaurant/restaurant-rules.js';
import { missingForChefSubmission } from './chef-rules.js';

const complete = {
  displayName: 'Chef Ada',
  bio: 'Cooks Nigerian food.',
  cuisines: ['Nigerian'],
  serviceAreas: ['Manchester'],
  availableWeekdays: [5, 6],
  activePackageCount: 1,
};

describe('missingForChefSubmission', () => {
  it('finds nothing missing when everything is filled in', () => {
    expect(missingForChefSubmission(complete)).toEqual([]);
  });

  it('lists every missing item', () => {
    const missing = missingForChefSubmission({
      displayName: '',
      bio: null,
      cuisines: [],
      serviceAreas: [],
      availableWeekdays: [],
      activePackageCount: 0,
    });

    expect(missing).toEqual([
      'Add a display name before submitting.',
      'Add a short bio before submitting.',
      'Choose at least one cuisine before submitting.',
      'Add at least one area you cover before submitting.',
      'Choose at least one day you take bookings before submitting.',
      'Add at least one package that customers can see before submitting.',
    ]);
  });

  it('treats a bio of only spaces as missing', () => {
    expect(missingForChefSubmission({ ...complete, bio: '   ' })).toEqual([
      'Add a short bio before submitting.',
    ]);
  });

  it('treats missing weekdays (null) as none', () => {
    expect(
      missingForChefSubmission({ ...complete, availableWeekdays: null }),
    ).toEqual(['Choose at least one day you take bookings before submitting.']);
  });

  it('treats no visible packages as missing', () => {
    expect(
      missingForChefSubmission({ ...complete, activePackageCount: 0 }),
    ).toEqual([
      'Add at least one package that customers can see before submitting.',
    ]);
  });
});

describe('slugify with a fallback', () => {
  it('uses the fallback when a name has no usable characters, and keeps the old default', () => {
    expect(slugify('!!!', 'chef')).toBe('chef');
    expect(slugify('!!!')).toBe('restaurant');
  });
});