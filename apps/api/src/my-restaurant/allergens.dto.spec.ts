import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ALLERGEN_CODES } from '../common/allergens.js';
import { SetAllergensDto } from './allergens.dto.js';

// Runs the same rules as the real validation pipe in app.setup.ts.
async function check(input: Record<string, unknown>) {
  const dto = plainToInstance(SetAllergensDto, input);
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  return errors.map((error) => error.property);
}

describe('SetAllergensDto', () => {
  it('accepts an empty list, which means none of the 14', async () => {
    expect(await check({ allergens: [] })).toEqual([]);
  });

  it('accepts a valid list', async () => {
    expect(await check({ allergens: ['MILK', 'SESAME'] })).toEqual([]);
  });

  it('accepts all 14 allergens', async () => {
    expect(await check({ allergens: [...ALLERGEN_CODES] })).toEqual([]);
  });

  it.each([['SESAME'], [null], [{}], [undefined]])(
    'rejects %j in place of a list',
    async (value) => {
      expect(await check({ allergens: value })).toContain('allergens');
    },
  );

  it.each([
    [['peanuts']],
    [['NUTS']],
    [['']],
    [[5]],
    [[null]],
    [['CELERY', 'peanuts']],
  ])('rejects the list %j because of an unknown entry', async (list) => {
    expect(await check({ allergens: list })).toContain('allergens');
  });

  it('rejects the same allergen twice', async () => {
    expect(await check({ allergens: ['MILK', 'MILK'] })).toContain('allergens');
  });

  it('rejects extra fields', async () => {
    const fields = await check({
      allergens: [],
      restaurantId: 'x',
      status: 'APPROVED',
      allergensConfirmedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(fields).toEqual(
      expect.arrayContaining(['restaurantId', 'status', 'allergensConfirmedAt']),
    );
  });

  it('rejects more than 14 entries', async () => {
    expect(await check({ allergens: [...ALLERGEN_CODES, 'MILK'] })).toContain('allergens');
  });
});