import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChefDetailsDto, SubmitChefDto } from './chef-details.dto.js';

// Runs the same rules as the real validation pipe in app.setup.ts.
async function check<T extends object>(
  type: new () => T,
  input: Record<string, unknown>,
) {
  const dto = plainToInstance(type, input);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((error) => error.property) };
}

const complete = {
  displayName: 'Chef Ada',
  bio: 'Cooks Nigerian food.',
  yearsOfExperience: 8,
  specialities: ['Suya', 'Jollof'],
  cuisines: ['Nigerian', 'Ghanaian'],
  serviceAreas: ['Manchester', 'Salford'],
  availableWeekdays: [5, 6, 7],
  minimumNoticeDays: 3,
};

describe('ChefDetailsDto', () => {
  it('accepts a complete valid body', async () => {
    const { fields } = await check(ChefDetailsDto, complete);

    expect(fields).toEqual([]);
  });

  it('accepts an empty body (the service decides whether that is enough)', async () => {
    const { fields } = await check(ChefDetailsDto, {});

    expect(fields).toEqual([]);
  });

  it('trims the display name and turns a blank bio into null', async () => {
    const { dto, fields } = await check(ChefDetailsDto, {
      displayName: '  Chef Ada  ',
      bio: '   ',
    });

    expect(fields).toEqual([]);
    expect(dto.displayName).toBe('Chef Ada');
    expect(dto.bio).toBeNull();
  });

  it('cleans up service areas: capital letters, spaces and repeats', async () => {
    const { dto, fields } = await check(ChefDetailsDto, {
      serviceAreas: ['manchester', ' LONDON ', 'Manchester'],
    });

    expect(fields).toEqual([]);
    expect(dto.serviceAreas).toEqual(['Manchester', 'London']);
  });

  it('cleans up specialities: trims, drops blanks, and removes repeats that only differ by capital letters', async () => {
    const { dto, fields } = await check(ChefDetailsDto, {
      specialities: [' suya ', 'Suya', '   ', 'jollof'],
    });

    expect(fields).toEqual([]);
    expect(dto.specialities).toEqual(['suya', 'jollof']);
  });

  it('puts the weekdays in order', async () => {
    const { dto, fields } = await check(ChefDetailsDto, {
      availableWeekdays: [7, 1, 5],
    });

    expect(fields).toEqual([]);
    expect(dto.availableWeekdays).toEqual([1, 5, 7]);
  });

  it('rejects status, userId, slug, photoUrl, rejectionReason and foodSafetyDeclaredAt', async () => {
    const { fields } = await check(ChefDetailsDto, {
      status: 'APPROVED',
      userId: 'someone-else',
      slug: 'taken',
      photoUrl: 'http://example.com/x.png',
      rejectionReason: 'none',
      foodSafetyDeclaredAt: '2026-01-01T00:00:00.000Z',
    });

    expect(fields).toEqual(
      expect.arrayContaining([
        'status',
        'userId',
        'slug',
        'photoUrl',
        'rejectionReason',
        'foodSafetyDeclaredAt',
      ]),
    );
  });

  it('rejects a one-character display name', async () => {
    const { fields } = await check(ChefDetailsDto, { displayName: 'A' });

    expect(fields).toContain('displayName');
  });

  it('rejects a display name set to null', async () => {
    const { fields } = await check(ChefDetailsDto, { displayName: null });

    expect(fields).toContain('displayName');
  });

  it('rejects a cuisine that is not on the list', async () => {
    const { fields } = await check(ChefDetailsDto, { cuisines: ['Martian'] });

    expect(fields).toContain('cuisines');
  });

  it('rejects the same cuisine twice', async () => {
    const { fields } = await check(ChefDetailsDto, {
      cuisines: ['Nigerian', 'Nigerian'],
    });

    expect(fields).toContain('cuisines');
  });

  it('rejects cuisines set to null', async () => {
    const { fields } = await check(ChefDetailsDto, { cuisines: null });

    expect(fields).toContain('cuisines');
  });

  it('rejects a service area with characters a place name cannot have', async () => {
    expect(
      (await check(ChefDetailsDto, { serviceAreas: ['M4nchester'] })).fields,
    ).toContain('serviceAreas');
    expect(
      (await check(ChefDetailsDto, { serviceAreas: ['<script>'] })).fields,
    ).toContain('serviceAreas');
  });

  it('rejects more than 20 service areas', async () => {
    const serviceAreas = Array.from(
      { length: 21 },
      (_, index) => `Town ${String.fromCharCode(65 + index)}`,
    );

    const { fields } = await check(ChefDetailsDto, { serviceAreas });

    expect(fields).toContain('serviceAreas');
  });

  it('rejects more than 10 specialities', async () => {
    const specialities = Array.from({ length: 11 }, (_, index) => `Dish ${index}`);

    const { fields } = await check(ChefDetailsDto, { specialities });

    expect(fields).toContain('specialities');
  });

  it('rejects a weekday outside 1 to 7', async () => {
    expect(
      (await check(ChefDetailsDto, { availableWeekdays: [0] })).fields,
    ).toContain('availableWeekdays');
    expect(
      (await check(ChefDetailsDto, { availableWeekdays: [8] })).fields,
    ).toContain('availableWeekdays');
  });

  it('rejects the same weekday twice', async () => {
    const { fields } = await check(ChefDetailsDto, {
      availableWeekdays: [1, 1],
    });

    expect(fields).toContain('availableWeekdays');
  });

  it('rejects a minimum notice that is negative, over 60, has decimals or is null', async () => {
    for (const value of [-1, 61, 2.5, null]) {
      const { fields } = await check(ChefDetailsDto, {
        minimumNoticeDays: value,
      });

      expect(fields, `minimumNoticeDays ${value}`).toContain('minimumNoticeDays');
    }
  });

  it('accepts no years of experience (null) and 0, and rejects values out of range', async () => {
    expect((await check(ChefDetailsDto, { yearsOfExperience: null })).fields).toEqual([]);
    expect((await check(ChefDetailsDto, { yearsOfExperience: 0 })).fields).toEqual([]);

    for (const value of [-1, 61, 2.5]) {
      const { fields } = await check(ChefDetailsDto, {
        yearsOfExperience: value,
      });

      expect(fields, `yearsOfExperience ${value}`).toContain('yearsOfExperience');
    }
  });

  it('rejects a bio over 1500 characters', async () => {
    const { fields } = await check(ChefDetailsDto, { bio: 'a'.repeat(1501) });

    expect(fields).toContain('bio');
  });
});

describe('SubmitChefDto', () => {
  it('accepts the declaration when it is true', async () => {
    const { fields } = await check(SubmitChefDto, {
      foodSafetyDeclaration: true,
    });

    expect(fields).toEqual([]);
  });

  it.each([[false], ['true'], [1], [undefined]])(
    'rejects the declaration value %s',
    async (value) => {
      const { fields } = await check(SubmitChefDto, {
        foodSafetyDeclaration: value,
      });

      expect(fields).toContain('foodSafetyDeclaration');
    },
  );

  it('rejects extra fields', async () => {
    const { fields } = await check(SubmitChefDto, {
      foodSafetyDeclaration: true,
      status: 'APPROVED',
    });

    expect(fields).toContain('status');
  });
});