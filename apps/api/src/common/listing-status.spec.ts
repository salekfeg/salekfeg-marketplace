import { ListingStatus } from '../generated/prisma/client.js';
import { canTransition, type StatusActor } from './listing-status.js';

const S = ListingStatus;

const everyStatus: ListingStatus[] = [
  S.DRAFT,
  S.PENDING_APPROVAL,
  S.APPROVED,
  S.REJECTED,
  S.SUSPENDED,
];

const actors: StatusActor[] = ['owner', 'admin'];

// The agreed rules, written out in full.
const allowed: Array<[ListingStatus, ListingStatus, StatusActor]> = [
  [S.DRAFT, S.PENDING_APPROVAL, 'owner'],
  [S.PENDING_APPROVAL, S.APPROVED, 'admin'],
  [S.PENDING_APPROVAL, S.REJECTED, 'admin'],
  [S.REJECTED, S.PENDING_APPROVAL, 'owner'],
  [S.APPROVED, S.SUSPENDED, 'admin'],
  [S.SUSPENDED, S.APPROVED, 'admin'],
];

describe('canTransition', () => {
  it.each(allowed)('allows %s to %s for the %s', (from, to, actor) => {
    expect(canTransition(from, to, actor)).toBe(true);
  });

  it('refuses every other combination', () => {
    for (const from of everyStatus) {
      for (const to of everyStatus) {
        for (const actor of actors) {
          const isAllowed = allowed.some(
            ([f, t, a]) => f === from && t === to && a === actor,
          );
          if (!isAllowed) {
            expect(canTransition(from, to, actor), `${from} to ${to} by ${actor}`).toBe(false);
          }
        }
      }
    }
  });

  it('never lets anyone move a listing back to DRAFT', () => {
    for (const from of everyStatus) {
      for (const actor of actors) {
        expect(canTransition(from, S.DRAFT, actor)).toBe(false);
      }
    }
  });

  it('never lets an owner approve, reject, suspend or reinstate their own listing', () => {
    for (const from of everyStatus) {
      expect(canTransition(from, S.APPROVED, 'owner')).toBe(false);
      expect(canTransition(from, S.REJECTED, 'owner')).toBe(false);
      expect(canTransition(from, S.SUSPENDED, 'owner')).toBe(false);
    }
  });
});