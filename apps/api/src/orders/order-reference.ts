import { randomBytes } from 'node:crypto';

// What customers and restaurants quote about an order, for example "SF-7K3M9QXA".
// The alphabet has 32 characters and leaves out I, O, 0 and 1, which are easy to mix up
// when read aloud or copied by hand. 32 divides 256 exactly, so every character is equally likely.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PREFIX = 'SF-';
const LENGTH = 8;

export const ORDER_REFERENCE_PATTERN = /^SF-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

// Turns 8 random bytes into a reference. Only the low 5 bits of each byte are used.
export function orderReferenceFromBytes(bytes: Uint8Array): string {
  if (bytes.length < LENGTH) {
    throw new Error(`An order reference needs at least ${LENGTH} random bytes.`);
  }
  let out = '';
  for (let i = 0; i < LENGTH; i++) {
    out += ALPHABET[bytes[i] & 31];
  }
  return PREFIX + out;
}

export function newOrderReference(): string {
  return orderReferenceFromBytes(randomBytes(LENGTH));
}

export function isOrderReference(value: string): boolean {
  return typeof value === 'string' && ORDER_REFERENCE_PATTERN.test(value);
}