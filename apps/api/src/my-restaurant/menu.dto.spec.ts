import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CategoryDto,
  CreateItemDto,
  MAX_PRICE_IN_PENCE,
  UpdateItemDto,
} from './menu.dto.js';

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

const categoryId = '11111111-1111-4111-8111-111111111111';
const validItem = { categoryId, name: 'Jollof rice', priceInPence: 850 };

describe('CategoryDto', () => {
  it('accepts a name and trims it', async () => {
    const { dto, fields } = await check(CategoryDto, { name: '  Soups  ' });

    expect(fields).toEqual([]);
    expect(dto.name).toBe('Soups');
  });

  it('rejects a one-character name', async () => {
    const { fields } = await check(CategoryDto, { name: 'A' });

    expect(fields).toContain('name');
  });

  it('rejects any field other than the name', async () => {
    const { fields } = await check(CategoryDto, {
      name: 'Soups',
      restaurantId: 'x',
      sortOrder: 3,
    });

    expect(fields).toEqual(expect.arrayContaining(['restaurantId', 'sortOrder']));
  });
});

describe('CreateItemDto', () => {
  it('accepts a minimal valid dish', async () => {
    const { fields } = await check(CreateItemDto, validItem);

    expect(fields).toEqual([]);
  });

  it('trims the name and turns a blank description into null', async () => {
    const { dto, fields } = await check(CreateItemDto, {
      ...validItem,
      name: '  Jollof rice  ',
      description: '   ',
    });

    expect(fields).toEqual([]);
    expect(dto.name).toBe('Jollof rice');
    expect(dto.description).toBeNull();
  });

  it('accepts the smallest and the largest price', async () => {
    expect((await check(CreateItemDto, { ...validItem, priceInPence: 1 })).fields).toEqual([]);
    expect(
      (await check(CreateItemDto, { ...validItem, priceInPence: MAX_PRICE_IN_PENCE })).fields,
    ).toEqual([]);
  });

  it.each([[0], [-1], [MAX_PRICE_IN_PENCE + 1], [8.5], ['850'], [null], [undefined]])(
    'rejects the price %s',
    async (price) => {
      const { fields } = await check(CreateItemDto, {
        ...validItem,
        priceInPence: price,
      });

      expect(fields).toContain('priceInPence');
    },
  );

  it('rejects a category id that is not a UUID', async () => {
    const { fields } = await check(CreateItemDto, {
      ...validItem,
      categoryId: 'not-a-uuid',
    });

    expect(fields).toContain('categoryId');
  });

  it('rejects an unknown availability', async () => {
    const { fields } = await check(CreateItemDto, {
      ...validItem,
      availability: 'GONE',
    });

    expect(fields).toContain('availability');
  });

  it('rejects availability set to null', async () => {
    const { fields } = await check(CreateItemDto, {
      ...validItem,
      availability: null,
    });

    expect(fields).toContain('availability');
  });

  it('rejects restaurantId, imageUrl, sortOrder and id', async () => {
    const { fields } = await check(CreateItemDto, {
      ...validItem,
      restaurantId: 'other',
      imageUrl: 'http://example.com/x.png',
      sortOrder: 1,
      id: 'mine',
    });

    expect(fields).toEqual(
      expect.arrayContaining(['restaurantId', 'imageUrl', 'sortOrder', 'id']),
    );
  });

  it('rejects a missing name', async () => {
    const { fields } = await check(CreateItemDto, {
      categoryId,
      priceInPence: 850,
    });

    expect(fields).toContain('name');
  });
});

describe('UpdateItemDto', () => {
  it('accepts an empty body (the service decides whether that is enough)', async () => {
    const { fields } = await check(UpdateItemDto, {});

    expect(fields).toEqual([]);
  });

  it('rejects a name set to null', async () => {
    const { fields } = await check(UpdateItemDto, { name: null });

    expect(fields).toContain('name');
  });

  it('rejects a price set to null', async () => {
    const { fields } = await check(UpdateItemDto, { priceInPence: null });

    expect(fields).toContain('priceInPence');
  });

  it('rejects a price with decimals or out of range', async () => {
    expect((await check(UpdateItemDto, { priceInPence: 8.5 })).fields).toContain('priceInPence');
    expect((await check(UpdateItemDto, { priceInPence: 0 })).fields).toContain('priceInPence');
    expect(
      (await check(UpdateItemDto, { priceInPence: MAX_PRICE_IN_PENCE + 1 })).fields,
    ).toContain('priceInPence');
  });

  it('rejects restaurantId, imageUrl and sortOrder', async () => {
    const { fields } = await check(UpdateItemDto, {
      restaurantId: 'other',
      imageUrl: 'x',
      sortOrder: 1,
    });

    expect(fields).toEqual(
      expect.arrayContaining(['restaurantId', 'imageUrl', 'sortOrder']),
    );
  });

  it('turns a blank description into null so it clears the field', async () => {
    const { dto, fields } = await check(UpdateItemDto, { description: '' });

    expect(fields).toEqual([]);
    expect(dto.description).toBeNull();
  });

  it('rejects a category id that is not a UUID', async () => {
    const { fields } = await check(UpdateItemDto, { categoryId: 'nope' });

    expect(fields).toContain('categoryId');
  });
});