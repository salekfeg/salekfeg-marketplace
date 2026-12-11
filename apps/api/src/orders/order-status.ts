import type {
  OrderFulfilment,
  OrderStatus,
  PaymentStatus,
} from '../generated/prisma/client.js';

// Who is asking for a change. "system" means our own code, for example the payment step or the timer.
export type OrderActor = 'customer' | 'restaurant' | 'admin' | 'system';

interface MoveRule {
  from: OrderStatus;
  to: OrderStatus;
  actors: readonly OrderActor[];
  // Only for this kind of order. Left out means both.
  fulfilment?: OrderFulfilment;
}

// Every allowed move. A move that is not in this list is refused.
const RULES: readonly MoveRule[] = [
  { from: 'PENDING_PAYMENT', to: 'PLACED', actors: ['system'] },
  { from: 'PENDING_PAYMENT', to: 'CANCELLED', actors: ['customer', 'system'] },

  { from: 'PLACED', to: 'ACCEPTED', actors: ['restaurant'] },
  { from: 'PLACED', to: 'REJECTED', actors: ['restaurant'] },
  { from: 'PLACED', to: 'CANCELLED', actors: ['customer', 'admin'] },
  { from: 'PLACED', to: 'EXPIRED', actors: ['system'] },

  { from: 'ACCEPTED', to: 'PREPARING', actors: ['restaurant'] },
  { from: 'ACCEPTED', to: 'REJECTED', actors: ['restaurant'] },
  { from: 'ACCEPTED', to: 'CANCELLED', actors: ['admin'] },

  { from: 'PREPARING', to: 'READY', actors: ['restaurant'] },
  { from: 'PREPARING', to: 'REJECTED', actors: ['restaurant'] },
  { from: 'PREPARING', to: 'CANCELLED', actors: ['admin'] },

  { from: 'READY', to: 'OUT_FOR_DELIVERY', actors: ['restaurant'], fulfilment: 'DELIVERY' },
  { from: 'READY', to: 'COMPLETED', actors: ['restaurant'], fulfilment: 'COLLECTION' },
  { from: 'READY', to: 'CANCELLED', actors: ['admin'] },

  { from: 'OUT_FOR_DELIVERY', to: 'COMPLETED', actors: ['restaurant'], fulfilment: 'DELIVERY' },
  { from: 'OUT_FOR_DELIVERY', to: 'CANCELLED', actors: ['admin'] },
];

// Nothing moves out of these.
export const FINAL_STATUSES: readonly OrderStatus[] = [
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
];

// The orders a restaurant is currently working on.
export const ACTIVE_STATUSES: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
];

export function isFinalStatus(status: OrderStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

export type MoveCheck = { ok: true; reasonRequired: boolean } | { ok: false };

// Says whether this actor may move an order from one status to another. When it is allowed, it also
// says whether a written reason must come with the move.
export function checkMove(
  from: OrderStatus,
  to: OrderStatus,
  fulfilment: OrderFulfilment,
  actor: OrderActor,
): MoveCheck {
  const rule = RULES.find(
    (candidate) =>
      candidate.from === from &&
      candidate.to === to &&
      candidate.actors.includes(actor) &&
      (candidate.fulfilment === undefined || candidate.fulfilment === fulfilment),
  );
  if (!rule) return { ok: false };

  return {
    ok: true,
    reasonRequired: to === 'REJECTED' || (to === 'CANCELLED' && actor === 'admin'),
  };
}

// The statuses this actor may move an order to right now. The website uses this to decide which
// buttons to show. The API checks every move again with checkMove.
export function allowedMoves(
  status: OrderStatus,
  fulfilment: OrderFulfilment,
  actor: OrderActor,
): OrderStatus[] {
  const moves = RULES.filter(
    (rule) =>
      rule.from === status &&
      rule.actors.includes(actor) &&
      (rule.fulfilment === undefined || rule.fulfilment === fulfilment),
  ).map((rule) => rule.to);

  return [...new Set(moves)];
}

// A paid order that ends without being completed must be refunded.
export function requiresRefund(to: OrderStatus, paymentStatus: PaymentStatus): boolean {
  return (
    paymentStatus === 'PAID' &&
    (to === 'REJECTED' || to === 'CANCELLED' || to === 'EXPIRED')
  );
}