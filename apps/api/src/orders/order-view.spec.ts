import { OrderStatus } from '../generated/prisma/client.js';
import {
  customerStatusLabel,
  toOrderView,
  type CustomerOrderRow,
} from './order-view.js';

const placed = new Date('2026-12-07T12:00:00.000Z');
const ready = new Date('2026-12-07T12:25:00.000Z');

const row = (over: Partial<CustomerOrderRow> = {}): CustomerOrderRow => ({
  reference: 'SF-ABCDEFGH',
  restaurantName: 'Mama Put Kitchen',
  status: 'PLACED',
  paymentStatus: 'PAID',
  fulfilment: 'COLLECTION',
  customerName: 'Cora Customer',
  customerPhone: '+44 7700 900123',
  deliveryAddressLine: null,
  deliveryCity: null,
  deliveryPostcode: null,
  note: null,
  subtotalInPence: 1700,
  deliveryFeeInPence: 0,
  serviceFeeInPence: 0,
  totalInPence: 1700,
  statusReason: null,
  placedAt: placed,
  estimatedReadyAt: ready,
  completedAt: null,
  customerConfirmedAt: null,
  problemReportedAt: null,
  createdAt: placed,
  items: [
    {
      id: 'i1',
      name: 'Jollof rice',
      unitPriceInPence: 850,
      quantity: 2,
      lineTotalInPence: 1700,
      allergens: ['SESAME', 'MILK'],
    },
  ],
  ...over,
});

describe('toOrderView', () => {
  it('shows an order the way its customer should see it', () => {
    expect(toOrderView(row())).toEqual({
      reference: 'SF-ABCDEFGH',
      restaurantName: 'Mama Put Kitchen',
      status: 'PLACED',
      statusLabel: 'Waiting for the restaurant',
      paymentStatus: 'PAID',
      fulfilment: 'COLLECTION',
      contact: { name: 'Cora Customer', phone: '+44 7700 900123' },
      delivery: null,
      note: null,
      totals: {
        subtotalInPence: 1700,
        deliveryFeeInPence: 0,
        serviceFeeInPence: 0,
        totalInPence: 1700,
      },
      statusReason: null,
      refundedInPartInPence: 0,
      placedAt: placed,
      estimatedReadyAt: ready,
      completedAt: null,
      receivedConfirmedAt: null,
      problemReportedAt: null,
      createdAt: placed,
      items: [
        {
          name: 'Jollof rice',
          unitPriceInPence: 850,
          quantity: 2,
          lineTotalInPence: 1700,
          allergens: ['MILK', 'SESAME'],
          allergenLabels: ['Milk', 'Sesame'],
        },
      ],
    });
  });

  it('shows the delivery address on a delivery order', () => {
    const view = toOrderView(
      row({
        fulfilment: 'DELIVERY',
        deliveryAddressLine: '1 High Street',
        deliveryCity: 'Manchester',
        deliveryPostcode: 'M1 1AA',
      }),
    );

    expect(view.delivery).toEqual({
      addressLine: '1 High Street',
      city: 'Manchester',
      postcode: 'M1 1AA',
    });
  });

  it('shows no delivery block on a collection order, even if address columns hold something', () => {
    const view = toOrderView(
      row({ deliveryAddressLine: '1 High Street', deliveryPostcode: 'M1 1AA' }),
    );

    expect(view.delivery).toBeNull();
  });

  it('lists the dishes by name, then by id', () => {
    const base = {
      unitPriceInPence: 100,
      quantity: 1,
      lineTotalInPence: 100,
      allergens: [],
    };
    const view = toOrderView(
      row({
        items: [
          { id: 'b', name: 'Soup', ...base },
          { id: 'a', name: 'Rice', ...base },
          { id: 'z', name: 'Soup', ...base },
        ],
      }),
    );

    expect(view.items.map((item) => item.name)).toEqual([
      'Rice',
      'Soup',
      'Soup',
    ]);
  });

  it('drops allergen codes it does not know, and gives empty lists for a dish with none', () => {
    const view = toOrderView(
      row({
        items: [
          {
            id: 'i1',
            name: 'A',
            unitPriceInPence: 100,
            quantity: 1,
            lineTotalInPence: 100,
            allergens: ['NUTS', 'FISH'],
          },
          {
            id: 'i2',
            name: 'B',
            unitPriceInPence: 100,
            quantity: 1,
            lineTotalInPence: 100,
            allergens: [],
          },
        ],
      }),
    );

    expect(view.items[0]).toMatchObject({
      allergens: ['FISH'],
      allergenLabels: ['Fish'],
    });
    expect(view.items[1]).toMatchObject({ allergens: [], allergenLabels: [] });
  });

  it('never lets anything else on the stored order reach the customer', () => {
    const leaky = {
      ...row(),
      id: 'LEAK_id',
      customerId: 'LEAK_customer',
      restaurantId: 'LEAK_restaurant',
      paymentProvider: 'LEAK_provider',
      paymentReference: 'LEAK_payment',
      commissionBasisPoints: 1234,
      commissionInPence: 4321,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
      items: [{ ...row().items[0], menuItemId: 'LEAK_dish' }],
    } as unknown as CustomerOrderRow;

    const text = JSON.stringify(toOrderView(leaky));

    expect(text).not.toContain('LEAK');
    for (const key of [
      'customerId',
      'restaurantId',
      'paymentProvider',
      'paymentReference',
      'commission',
      'expiresAt',
      'menuItemId',
      '"id"',
    ]) {
      expect(text).not.toContain(key);
    }
  });

  it('passes the note and the reason through', () => {
    const view = toOrderView(
      row({
        status: 'REJECTED',
        note: 'No onions please',
        statusReason: 'We have run out of rice.',
      }),
    );

    expect(view).toMatchObject({
      note: 'No onions please',
      statusReason: 'We have run out of rice.',
    });
  });
});

describe('customerStatusLabel', () => {
  it.each([
    ['PENDING_PAYMENT', 'PENDING', 'COLLECTION', 'Waiting for payment'],
    ['PLACED', 'PAID', 'COLLECTION', 'Waiting for the restaurant'],
    ['ACCEPTED', 'PAID', 'COLLECTION', 'Accepted by the restaurant'],
    ['PREPARING', 'PAID', 'DELIVERY', 'Being prepared'],
    ['READY', 'PAID', 'COLLECTION', 'Ready for collection'],
    ['READY', 'PAID', 'DELIVERY', 'Ready, waiting to be delivered'],
    ['OUT_FOR_DELIVERY', 'PAID', 'DELIVERY', 'Out for delivery'],
    ['COMPLETED', 'PAID', 'COLLECTION', 'Completed'],
    ['REJECTED', 'REFUNDED', 'COLLECTION', 'Rejected by the restaurant'],
    ['CANCELLED', 'PENDING', 'COLLECTION', 'Cancelled'],
    ['CANCELLED', 'FAILED', 'COLLECTION', 'Payment failed'],
    ['CANCELLED', 'REFUNDED', 'COLLECTION', 'Cancelled and refunded'],
    ['CANCELLED', 'PAID', 'COLLECTION', 'Cancelled, refund pending'],
    ['EXPIRED', 'REFUNDED', 'COLLECTION', 'Not accepted in time'],
  ] as const)(
    '%s with payment %s (%s) reads "%s"',
    (status, payment, fulfilment, label) => {
      expect(customerStatusLabel(status, payment, fulfilment)).toBe(label);
    },
  );

  it('has a non-empty label for every status', () => {
    for (const status of Object.values(OrderStatus)) {
      expect(
        customerStatusLabel(status, 'PAID', 'COLLECTION').length,
      ).toBeGreaterThan(0);
    }
  });
});
describe('part refunds on the customer view', () => {
  it('shows how much was returned, and nothing else about the payment', () => {
    const view = toOrderView({
      reference: 'SF-AAAAAAAA',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      fulfilment: 'COLLECTION',
      items: [],
      payments: [{ refundedInPence: 200 }],
    } as never);
    expect(view.refundedInPartInPence).toBe(200);
    expect(view).not.toHaveProperty('payments');
  });
});
