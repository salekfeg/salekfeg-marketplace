import { isInDeliveryArea, parseUkPostcode } from './uk-postcode.js';

describe('parseUkPostcode', () => {
  it.each([
    ['M1 1AA', 'M1', '1AA'],
    ['m14 1aa', 'M14', '1AA'],
    ['SW1A 1AA', 'SW1A', '1AA'],
    ['EC1A1BB', 'EC1A', '1BB'],
    ['W1A 0AX', 'W1A', '0AX'],
    ['B33 8TH', 'B33', '8TH'],
    ['CR2 6XH', 'CR2', '6XH'],
    ['DN55 1PT', 'DN55', '1PT'],
    ['  m1   1aa ', 'M1', '1AA'],
  ])('reads "%s" as outward %s and inward %s', (input, outward, inward) => {
    expect(parseUkPostcode(input)).toEqual({
      outward,
      inward,
      formatted: `${outward} ${inward}`,
    });
  });

  it.each([
    [''],
    ['   '],
    ['M1'],
    ['M1 1'],
    ['M1 1A'],
    ['M1 1AAA'],
    ['M1-1AA'],
    ['M1 1A1'],
    ['123 456'],
    ['<script>'],
    ['ABC 1AA'],
    ['GIR 0AA'],
  ])('refuses "%s"', (input) => {
    expect(parseUkPostcode(input)).toBeNull();
  });

  it.each([[null], [undefined], [5]])('refuses %j, which is not text', (input) => {
    expect(parseUkPostcode(input)).toBeNull();
  });

  it('refuses anything over 20 characters', () => {
    expect(parseUkPostcode(`M1 1AA${' x'.repeat(10)}`)).toBeNull();
  });
});

describe('isInDeliveryArea', () => {
  const areas = ['M1', 'M2', 'SW1A'];

  it('accepts a postcode whose first part is in the list', () => {
    expect(isInDeliveryArea('M1 1AA', areas)).toBe(true);
    expect(isInDeliveryArea('SW1A 2AA', areas)).toBe(true);
  });

  it('does not let M1 cover M14 or M11', () => {
    expect(isInDeliveryArea('M14 1AA', areas)).toBe(false);
    expect(isInDeliveryArea('M11 1AA', areas)).toBe(false);
  });

  it('ignores capital letters and spaces', () => {
    expect(isInDeliveryArea('m2   4xx', areas)).toBe(true);
    expect(isInDeliveryArea('M24XX', areas)).toBe(true);
  });

  it('refuses a postcode that is not a UK postcode, even if it starts with a listed area', () => {
    expect(isInDeliveryArea('M1', areas)).toBe(false);
    expect(isInDeliveryArea('M1 1', areas)).toBe(false);
    expect(isInDeliveryArea('', areas)).toBe(false);
  });

  it('refuses everything when there are no areas', () => {
    expect(isInDeliveryArea('M1 1AA', [])).toBe(false);
  });

  it('refuses a postcode outside the list', () => {
    expect(isInDeliveryArea('LS1 4AB', areas)).toBe(false);
  });
});