import {
  OrderFulfilment,
  OrderStatus,
  PaymentStatus,
} from '../generated/prisma/client.js';
import {
  ACTIVE_STATUSES,
  FINAL_STATUSES,
  allowedMoves,
  checkMove,
  isFinalStatus,
  requiresRefund,
  type OrderActor,
} from './order-status.js';

const ACTORS: OrderActor[] = ['customer', 'restaurant', 'admin', 'system'];
const STATUSES = Object.values(OrderStatus);
const FULFILMENTS = Object.values(OrderFulfilment);

// What each actor may do, written out here separately from the rules. ":DELIVERY" and ":COLLECTION"
// mean the move is only for that kind of order.
const EXPECTED: Record<OrderActor, string[]> = {
  customer: ['PENDING_PAYMENT>CANCELLED', 'PLACED>CANCELLED'],
  restaurant: [
    'PLACED>ACCEPTED',
    'PLACED>REJECTED',
    'ACCEPTED>PREPARING',
    'ACCEPTED>REJECTED',
    'PREPARING>READY',
    'PREPARING>REJECTED',
    'READY>OUT_FOR_DELIVERY:DELIVERY',
    'READY>COMPLETED:COLLECTION',
    'OUT_FOR_DELIVERY>COMPLETED:DELIVERY',
  ],
  admin: [
    'PLACED>CANCELLED',
    'ACCEPTED>CANCELLED',
    'PREPARING>CANCELLED',
    'READY>CANCELLED',
    'OUT_FOR_DELIVERY>CANCELLED',
  ],
  system: ['PENDING_PAYMENT>PLACED', 'PENDING_PAYMENT>CANCELLED', 'PLACED>EXPIRED'],
};

describe('order status rules', () => {
  it('allows exactly the moves written above, for every actor, pair of statuses and kind of order', () => {
    for (const actor of ACTORS) {
      for (const from of STATUSES) {
        for (const to of STATUSES) {
          for (const fulfilment of FULFILMENTS) {
            const allowed =
              EXPECTED[actor].includes(`${from}>${to}`) ||
              EXPECTED[actor].includes(`${from}>${to}:${fulfilment}`);

            expect(
              checkMove(from, to, fulfilment, actor).ok,
              `${actor}: ${from} > ${to} (${fulfilment})`,
            ).toBe(allowed);
          }
        }
      }
    }
  });

  it('knows about every status and both kinds of order, so a new one forces this file to be updated', () => {
    expect(STATUSES).toHaveLength(10);
    expect(FULFILMENTS).toHaveLength(2);
  });

  it('lets nothing move out of a final status', () => {
    for (const status of FINAL_STATUSES) {
      for (const actor of ACTORS) {
        for (const fulfilment of FULFILMENTS) {
          expect(allowedMoves(status, fulfilment, actor), `${actor} from ${status}`).toEqual([]);
        }
      }
    }
  });

  it('never allows a move to the same status', () => {
    for (const status of STATUSES) {
      for (const actor of ACTORS) {
        for (const fulfilment of FULFILMENTS) {
          expect(checkMove(status, status, fulfilment, actor).ok).toBe(false);
        }
      }
    }
  });

  it('sends collection orders from Ready to Completed and delivery orders through Out for delivery', () => {
    expect(checkMove('READY', 'COMPLETED', 'COLLECTION', 'restaurant').ok).toBe(true);
    expect(checkMove('READY', 'COMPLETED', 'DELIVERY', 'restaurant').ok).toBe(false);
    expect(checkMove('READY', 'OUT_FOR_DELIVERY', 'DELIVERY', 'restaurant').ok).toBe(true);
    expect(checkMove('READY', 'OUT_FOR_DELIVERY', 'COLLECTION', 'restaurant').ok).toBe(false);
    expect(checkMove('OUT_FOR_DELIVERY', 'COMPLETED', 'DELIVERY', 'restaurant').ok).toBe(true);
    expect(checkMove('OUT_FOR_DELIVERY', 'COMPLETED', 'COLLECTION', 'restaurant').ok).toBe(false);
  });

  it.each([
    ['PLACED', 'REJECTED', 'COLLECTION', 'restaurant', true],
    ['ACCEPTED', 'REJECTED', 'DELIVERY', 'restaurant', true],
    ['PREPARING', 'REJECTED', 'COLLECTION', 'restaurant', true],
    ['PLACED', 'CANCELLED', 'COLLECTION', 'admin', true],
    ['READY', 'CANCELLED', 'DELIVERY', 'admin', true],
    ['PLACED', 'CANCELLED', 'COLLECTION', 'customer', false],
    ['PENDING_PAYMENT', 'CANCELLED', 'COLLECTION', 'system', false],
    ['PLACED', 'ACCEPTED', 'COLLECTION', 'restaurant', false],
    ['PENDING_PAYMENT', 'PLACED', 'COLLECTION', 'system', false],
    ['PLACED', 'EXPIRED', 'COLLECTION', 'system', false],
  ] as const)(
    '%s > %s (%s, by the %s) needs a reason: %s',
    (from, to, fulfilment, actor, reasonRequired) => {
      expect(checkMove(from, to, fulfilment, actor)).toEqual({ ok: true, reasonRequired });
    },
  );

  it.each([
    ['PLACED', 'COLLECTION', 'restaurant', ['ACCEPTED', 'REJECTED']],
    ['READY', 'DELIVERY', 'restaurant', ['OUT_FOR_DELIVERY']],
    ['READY', 'COLLECTION', 'restaurant', ['COMPLETED']],
    ['ACCEPTED', 'COLLECTION', 'customer', []],
    ['PREPARING', 'DELIVERY', 'admin', ['CANCELLED']],
    ['PLACED', 'DELIVERY', 'system', ['EXPIRED']],
  ] as const)(
    'from %s (%s) the %s may move the order to %j',
    (status, fulfilment, actor, expected) => {
      expect([...allowedMoves(status, fulfilment, actor)].sort()).toEqual([...expected].sort());
    },
  );

  it.each([
    ['REJECTED', 'PAID', true],
    ['CANCELLED', 'PAID', true],
    ['EXPIRED', 'PAID', true],
    ['REJECTED', 'PENDING', false],
    ['CANCELLED', 'PENDING', false],
    ['CANCELLED', 'REFUNDED', false],
    ['CANCELLED', 'FAILED', false],
    ['COMPLETED', 'PAID', false],
    ['ACCEPTED', 'PAID', false],
    ['PLACED', 'PAID', false],
  ] as const)('ending as %s with payment %s needs a refund: %s', (to, payment, expected) => {
    expect(requiresRefund(to, PaymentStatus[payment])).toBe(expected);
  });

  it('splits the statuses into waiting for payment, active and final, with no overlap', () => {
    const all = new Set<string>(['PENDING_PAYMENT', ...ACTIVE_STATUSES, ...FINAL_STATUSES]);

    expect(all.size).toBe(STATUSES.length);
    expect(STATUSES.every((status) => all.has(status))).toBe(true);
    expect(ACTIVE_STATUSES.some((status) => isFinalStatus(status))).toBe(false);
    expect(FINAL_STATUSES.every((status) => isFinalStatus(status))).toBe(true);
  });

  it('walks a collection order all the way through', () => {
    const steps: Array<[OrderStatus, OrderActor]> = [
      ['PLACED', 'system'],
      ['ACCEPTED', 'restaurant'],
      ['PREPARING', 'restaurant'],
      ['READY', 'restaurant'],
      ['COMPLETED', 'restaurant'],
    ];
    let current: OrderStatus = 'PENDING_PAYMENT';

    for (const [to, actor] of steps) {
      expect(checkMove(current, to, 'COLLECTION', actor).ok, `${current} > ${to}`).toBe(true);
      current = to;
    }
    expect(isFinalStatus(current)).toBe(true);
  });

  it('walks a delivery order all the way through', () => {
    const steps: Array<[OrderStatus, OrderActor]> = [
      ['PLACED', 'system'],
      ['ACCEPTED', 'restaurant'],
      ['PREPARING', 'restaurant'],
      ['READY', 'restaurant'],
      ['OUT_FOR_DELIVERY', 'restaurant'],
      ['COMPLETED', 'restaurant'],
    ];
    let current: OrderStatus = 'PENDING_PAYMENT';

    for (const [to, actor] of steps) {
      expect(checkMove(current, to, 'DELIVERY', actor).ok, `${current} > ${to}`).toBe(true);
      current = to;
    }
    expect(isFinalStatus(current)).toBe(true);
  });
});