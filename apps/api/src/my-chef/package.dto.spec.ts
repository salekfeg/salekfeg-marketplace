import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MAX_PRICE_IN_PENCE } from '../my-restaurant/menu.dto.js';
import { CreatePackageDto, UpdatePackageDto } from './package.dto.js';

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

const valid = { name: 'Dinner party', indicativePriceInPence: 25000 };

describe('CreatePackageDto', () => {
  it('accepts a minimal valid package', async () => {
    const { fields } = await check(CreatePackageDto, valid);

    expect(fields).toEqual([]);
  });

  it('trims the name and turns a blank description into null', async () => {
    const { dto, fields } = await check(CreatePackageDto, {
      ...valid,
      name: '  Dinner party  ',
      description: '   ',
    });

    expect(fields).toEqual([]);
    expect(dto.name).toBe('Dinner party');
    expect(dto.description).toBeNull();
  });

  it('accepts the smallest and the largest price', async () => {
    expect(
      (await check(CreatePackageDto, { ...valid, indicativePriceInPence: 1 })).fields,
    ).toEqual([]);
    expect(
      (
        await check(CreatePackageDto, {
          ...valid,
          indicativePriceInPence: MAX_PRICE_IN_PENCE,
        })
      ).fields,
    ).toEqual([]);
  });

  it.each([[0], [-1], [MAX_PRICE_IN_PENCE + 1], [8.5], ['2500'], [null], [undefined]])(
    'rejects the price %s',
    async (price) => {
      const { fields } = await check(CreatePackageDto, {
        ...valid,
        indicativePriceInPence: price,
      });

      expect(fields).toContain('indicativePriceInPence');
    },
  );

  it('rejects a one-character name', async () => {
    const { fields } = await check(CreatePackageDto, { ...valid, name: 'A' });

    expect(fields).toContain('name');
  });

  it('rejects a description over 500 characters', async () => {
    const { fields } = await check(CreatePackageDto, {
      ...valid,
      description: 'a'.repeat(501),
    });

    expect(fields).toContain('description');
  });

  it('rejects isActive when it is not a true or false value', async () => {
    const { fields } = await check(CreatePackageDto, { ...valid, isActive: 'yes' });

    expect(fields).toContain('isActive');
  });

  it('accepts isActive set to false', async () => {
    const { fields } = await check(CreatePackageDto, { ...valid, isActive: false });

    expect(fields).toEqual([]);
  });

  it('rejects chefProfileId, sortOrder and id', async () => {
    const { fields } = await check(CreatePackageDto, {
      ...valid,
      chefProfileId: 'other',
      sortOrder: 1,
      id: 'mine',
    });

    expect(fields).toEqual(
      expect.arrayContaining(['chefProfileId', 'sortOrder', 'id']),
    );
  });

  it('rejects a missing name', async () => {
    const { fields } = await check(CreatePackageDto, {
      indicativePriceInPence: 25000,
    });

    expect(fields).toContain('name');
  });
});

describe('UpdatePackageDto', () => {
  it('accepts an empty body (the service decides whether that is enough)', async () => {
    const { fields } = await check(UpdatePackageDto, {});

    expect(fields).toEqual([]);
  });

  it('rejects a name set to null', async () => {
    const { fields } = await check(UpdatePackageDto, { name: null });

    expect(fields).toContain('name');
  });

  it('rejects a price set to null', async () => {
    const { fields } = await check(UpdatePackageDto, {
      indicativePriceInPence: null,
    });

    expect(fields).toContain('indicativePriceInPence');
  });

  it('rejects a price with decimals or out of range', async () => {
    for (const price of [8.5, 0, MAX_PRICE_IN_PENCE + 1]) {
      const { fields } = await check(UpdatePackageDto, {
        indicativePriceInPence: price,
      });

      expect(fields, `price ${price}`).toContain('indicativePriceInPence');
    }
  });

  it('rejects isActive set to null', async () => {
    const { fields } = await check(UpdatePackageDto, { isActive: null });

    expect(fields).toContain('isActive');
  });

  it('rejects chefProfileId and sortOrder', async () => {
    const { fields } = await check(UpdatePackageDto, {
      chefProfileId: 'other',
      sortOrder: 1,
    });

    expect(fields).toEqual(expect.arrayContaining(['chefProfileId', 'sortOrder']));
  });

  it('turns a blank description into null so it clears the field', async () => {
    const { dto, fields } = await check(UpdatePackageDto, { description: '' });

    expect(fields).toEqual([]);
    expect(dto.description).toBeNull();
  });
});