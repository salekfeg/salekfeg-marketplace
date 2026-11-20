import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RestaurantDetailsDto } from './restaurant-details.dto.js';

// Runs the same rules as the real validation pipe in app.setup.ts.
async function check(input: Record<string, unknown>) {
  const dto = plainToInstance(RestaurantDetailsDto, input);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((error) => error.property) };
}

const complete = {
  name: 'Mama Put Kitchen',
  description: 'Home cooking.',
  cuisines: ['Nigerian', 'Jamaican'],
  phone: '+44 7700 900123',
  email: 'owner@example.com',
  addressLine: '1 High Street',
  city: 'Manchester',
  postcode: 'M1 1AA',
};

describe('RestaurantDetailsDto', () => {
  it('accepts a complete valid body', async () => {
    const { fields } = await check(complete);

    expect(fields).toEqual([]);
  });

  it('accepts an empty body (the service decides whether that is enough)', async () => {
    const { fields } = await check({});

    expect(fields).toEqual([]);
  });

  it('trims the name and turns blank optional text into null', async () => {
    const { dto, fields } = await check({
      name: '  Mama  ',
      city: '   ',
      description: '',
    });

    expect(fields).toEqual([]);
    expect(dto.name).toBe('Mama');
    expect(dto.city).toBeNull();
    expect(dto.description).toBeNull();
  });

  it('rejects status, ownerId, slug, imageUrl and rejectionReason', async () => {
    const { fields } = await check({
      status: 'APPROVED',
      ownerId: 'someone-else',
      slug: 'taken',
      imageUrl: 'http://example.com/x.png',
      rejectionReason: 'none',
    });

    expect(fields).toEqual(
      expect.arrayContaining([
        'status',
        'ownerId',
        'slug',
        'imageUrl',
        'rejectionReason',
      ]),
    );
  });

  it('rejects a one-character name', async () => {
    const { fields } = await check({ name: 'A' });

    expect(fields).toContain('name');
  });

  it('rejects a name set to null', async () => {
    const { fields } = await check({ name: null });

    expect(fields).toContain('name');
  });

  it('rejects a cuisine that is not on the list', async () => {
    const { fields } = await check({ cuisines: ['Martian'] });

    expect(fields).toContain('cuisines');
  });

  it('rejects the same cuisine twice', async () => {
    const { fields } = await check({ cuisines: ['Nigerian', 'Nigerian'] });

    expect(fields).toContain('cuisines');
  });

  it('rejects cuisines set to null', async () => {
    const { fields } = await check({ cuisines: null });

    expect(fields).toContain('cuisines');
  });

  it('rejects a bad phone number', async () => {
    const { fields } = await check({ phone: 'call me maybe' });

    expect(fields).toContain('phone');
  });

  it('rejects a bad postcode', async () => {
    const { fields } = await check({ postcode: '!!' });

    expect(fields).toContain('postcode');
  });

  it('rejects a bad email', async () => {
    const { fields } = await check({ email: 'not-an-email' });

    expect(fields).toContain('email');
  });

  it('rejects a description over 1000 characters', async () => {
    const { fields } = await check({ description: 'a'.repeat(1001) });

    expect(fields).toContain('description');
  });
});