import { ListingStatus } from '../generated/prisma/client.js';

export type StatusActor = 'owner' | 'admin';

// The ONLY allowed status changes, and who may make each one.
// Every status change in the API must be checked against this table.
const TRANSITIONS: Record<
  ListingStatus,
  Partial<Record<ListingStatus, StatusActor>>
> = {
  [ListingStatus.DRAFT]: {
    [ListingStatus.PENDING_APPROVAL]: 'owner',
  },
  [ListingStatus.PENDING_APPROVAL]: {
    [ListingStatus.APPROVED]: 'admin',
    [ListingStatus.REJECTED]: 'admin',
  },
  [ListingStatus.REJECTED]: {
    [ListingStatus.PENDING_APPROVAL]: 'owner',
  },
  [ListingStatus.APPROVED]: {
    [ListingStatus.SUSPENDED]: 'admin',
  },
  [ListingStatus.SUSPENDED]: {
    [ListingStatus.APPROVED]: 'admin',
  },
};

export function canTransition(
  from: ListingStatus,
  to: ListingStatus,
  actor: StatusActor,
): boolean {
  return TRANSITIONS[from][to] === actor;
}