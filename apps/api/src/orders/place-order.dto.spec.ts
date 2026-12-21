import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MAX_LINES } from './order-money.js';
import { PlaceOrderDto } from './place-order.dto.js';

// Runs the same rules as the real validation pipe in app.setup.ts.
async function check(input: Record<string, unknown>) {
  const dto = plainToInstance(PlaceOrderDto, input);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((error) => error.property) };
}

const restaurantId = '11111111-1111-4111-8111-111111111111';
const dishId = '22222222-2222-4222-8222-222222222222';

const collection = {
  checkoutKey: '33333333-3333-4333-8333-333333333333',
  restaurantId,
  fulfilment: 'COLLECTION',
  lines: [{ dishId, quantity: 2 }],
  paymentToken: 'sim_success',
};
const delivery = {
  ...collection,
  fulfilment: 'DELIVERY',
  deliveryAddressLine: '1 High Street',
  deliveryPostcode: 'M1 1AA',
};

describe('PlaceOrderDto', () => {
  it('accepts a collection order', async () => {
    expect((await check(collection)).fields).toEqual([]);
  });

  it('accepts a delivery order and trims the address', async () => {
    const { dto, fields } = await check({
      ...delivery,
      deliveryAddressLine: '  1 High Street  ',
      deliveryPostcode: ' M1 1AA ',
    });

    expect(fields).toEqual([]);
    expect(dto.deliveryAddressLine).toBe('1 High Street');
    expect(dto.deliveryPostcode).toBe('M1 1AA');
  });

  it('ignores delivery details on a collection order', async () => {
    const { fields } = await check({
      ...collection,
      deliveryAddressLine: 5,
      deliveryPostcode: {},
    });

    expect(fields).toEqual([]);
  });

  it.each([
    ['deliveryAddressLine', undefined],
    ['deliveryAddressLine', '   '],
    ['deliveryPostcode', undefined],
    ['deliveryPostcode', 'M1'],
  ])('needs a good %s for delivery (got %j)', async (field, value) => {
    const { fields } = await check({ ...delivery, [field]: value });

    expect(fields).toContain(field);
  });

  it.each([['not-a-uuid'], [5], [undefined]])(
    'refuses the restaurant id %j',
    async (value) => {
      expect(
        (await check({ ...collection, restaurantId: value })).fields,
      ).toContain('restaurantId');
    },
  );

  it.each([['PICKUP'], ['collection'], [null]])(
    'refuses the kind of order %j',
    async (value) => {
      expect(
        (await check({ ...collection, fulfilment: value })).fields,
      ).toContain('fulfilment');
    },
  );

  it('refuses an empty cart', async () => {
    expect((await check({ ...collection, lines: [] })).fields).toContain(
      'lines',
    );
  });

  it('refuses a missing cart', async () => {
    expect((await check({ ...collection, lines: undefined })).fields).toContain(
      'lines',
    );
  });

  it('refuses more than 30 lines', async () => {
    const lines = Array.from({ length: MAX_LINES + 1 }, () => ({
      dishId,
      quantity: 1,
    }));

    expect((await check({ ...collection, lines })).fields).toContain('lines');
  });

  it('accepts exactly 30 lines', async () => {
    const lines = Array.from({ length: MAX_LINES }, () => ({
      dishId,
      quantity: 1,
    }));

    expect((await check({ ...collection, lines })).fields).toEqual([]);
  });

  it.each([
    [{ dishId: 'nope', quantity: 1 }],
    [{ dishId, quantity: 0 }],
    [{ dishId, quantity: 21 }],
    [{ dishId, quantity: 1.5 }],
    [{ dishId, quantity: '2' }],
    [{ dishId }],
    [{ dishId, quantity: 1, priceInPence: 1 }],
  ])('refuses the cart line %j', async (line) => {
    expect((await check({ ...collection, lines: [line] })).fields).toContain(
      'lines',
    );
  });

  it('refuses fields the customer must never send', async () => {
    const { fields } = await check({
      ...collection,
      priceInPence: 1,
      totalInPence: 1,
      status: 'PLACED',
      customerId: 'someone-else',
      restaurantName: 'Fake',
      paymentStatus: 'PAID',
    });

    expect(fields).toEqual(
      expect.arrayContaining([
        'priceInPence',
        'totalInPence',
        'status',
        'customerId',
        'restaurantName',
        'paymentStatus',
      ]),
    );
  });

  it('trims the note', async () => {
    const { dto, fields } = await check({
      ...collection,
      note: '  No onions please  ',
    });

    expect(fields).toEqual([]);
    expect(dto.note).toBe('No onions please');
  });

  it('turns a blank note into nothing', async () => {
    const { dto, fields } = await check({ ...collection, note: '   ' });

    expect(fields).toEqual([]);
    expect(dto.note).toBeNull();
  });

  it('refuses a note over 300 characters', async () => {
    expect(
      (await check({ ...collection, note: 'a'.repeat(301) })).fields,
    ).toContain('note');
  });

  it('turns a blank city into nothing', async () => {
    const { dto, fields } = await check({ ...delivery, deliveryCity: '  ' });

    expect(fields).toEqual([]);
    expect(dto.deliveryCity).toBeNull();
  });

  it.each([[''], ['has space'], ['x'.repeat(101)]])(
    'refuses the payment token %j',
    async (value) => {
      expect(
        (await check({ ...collection, paymentToken: value })).fields,
      ).toContain('paymentToken');
    },
  );

  it('does not need a payment token, because a Stripe customer pays on the Stripe page', async () => {
    const { paymentToken: _token, ...withoutToken } = collection;
    expect((await check(withoutToken)).fields).not.toContain('paymentToken');
  });
});
