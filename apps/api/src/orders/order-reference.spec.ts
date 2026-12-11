import {
  isOrderReference,
  newOrderReference,
  orderReferenceFromBytes,
} from './order-reference.js';

describe('orderReferenceFromBytes', () => {
  it('turns all-zero bytes into the first character each time', () => {
    expect(orderReferenceFromBytes(new Uint8Array(8))).toBe('SF-AAAAAAAA');
  });

  it('walks along the alphabet', () => {
    expect(orderReferenceFromBytes(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]))).toBe('SF-ABCDEFGH');
  });

  it('skips I and O', () => {
    expect(orderReferenceFromBytes(Uint8Array.from([8, 9, 10, 11, 12, 13, 14, 15]))).toBe(
      'SF-JKLMNPQR',
    );
  });

  it('ends the alphabet with the digits 2 to 9', () => {
    expect(orderReferenceFromBytes(Uint8Array.from([24, 25, 26, 27, 28, 29, 30, 31]))).toBe(
      'SF-23456789',
    );
  });

  it('uses only the low five bits of each byte', () => {
    expect(orderReferenceFromBytes(Uint8Array.from([32, 33, 34, 35, 36, 37, 38, 39]))).toBe(
      'SF-ABCDEFGH',
    );
    expect(orderReferenceFromBytes(new Uint8Array(8).fill(255))).toBe('SF-99999999');
  });

  it('refuses fewer than eight bytes', () => {
    expect(() => orderReferenceFromBytes(new Uint8Array(7))).toThrow();
  });

  it('uses only the first eight bytes when given more', () => {
    expect(orderReferenceFromBytes(new Uint8Array(10).fill(1))).toBe('SF-BBBBBBBB');
  });
});

describe('newOrderReference', () => {
  it('always has the right shape', () => {
    for (let i = 0; i < 200; i++) {
      expect(isOrderReference(newOrderReference())).toBe(true);
    }
  });

  it('gives a different reference each time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) seen.add(newOrderReference());

    expect(seen.size).toBe(500);
  });
});

describe('isOrderReference', () => {
  it('accepts a real reference', () => {
    expect(isOrderReference('SF-ABCDEFGH')).toBe(true);
    expect(isOrderReference('SF-23456789')).toBe(true);
  });

  it.each([
    ['lower case', 'sf-ABCDEFGH'],
    ['too short', 'SF-ABCDEFG'],
    ['too long', 'SF-ABCDEFGHJ'],
    ['wrong prefix', 'XX-ABCDEFGH'],
    ['a zero', 'SF-ABCDEFG0'],
    ['a letter O', 'SF-ABCDEFGO'],
    ['a one', 'SF-ABCDEFG1'],
    ['a letter I', 'SF-ABCDEFGI'],
    ['empty', ''],
    ['a leading space', ' SF-ABCDEFGH'],
  ])('rejects %s', (_label, value) => {
    expect(isOrderReference(value)).toBe(false);
  });
});