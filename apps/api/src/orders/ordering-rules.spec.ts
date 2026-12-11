import {
  BOTH_OFF_MESSAGE,
  DELIVERY_NEEDS_AREA_MESSAGE,
  POSTCODE_AREA_PATTERN,
  checkOrderingSettings,
  cleanPostcodeArea,
  cleanPostcodeAreas,
  type OrderingSettings,
} from './ordering-rules.js';

const defaults: OrderingSettings = {
  acceptsCollection: true,
  acceptsDelivery: false,
  deliveryFeeInPence: 0,
  minimumOrderInPence: 0,
  deliveryPostcodeAreas: [],
  prepTimeMinutes: 20,
  ordersPaused: false,
};

describe('cleanPostcodeArea', () => {
  it.each([
    ['m1', 'M1'],
    ['  sw1a ', 'SW1A'],
    ['M 1', 'M1'],
    ['m14', 'M14'],
    ['ec1a', 'EC1A'],
  ])('turns "%s" into "%s"', (input, expected) => {
    expect(cleanPostcodeArea(input)).toBe(expected);
  });
});

describe('cleanPostcodeAreas', () => {
  it('cleans every area, drops blanks and repeats, and keeps the order', () => {
    expect(cleanPostcodeAreas(['m2', ' M1 ', 'm2', '   ', 'sw1a', 'M 1'])).toEqual([
      'M2',
      'M1',
      'SW1A',
    ]);
  });
});

describe('POSTCODE_AREA_PATTERN', () => {
  it.each(['M1', 'M14', 'SW1A', 'EC1A', 'W1', 'CR0', 'B33', 'SW19'])('accepts %s', (area) => {
    expect(POSTCODE_AREA_PATTERN.test(area)).toBe(true);
  });

  it.each(['', 'M', '1', '1M', 'M1A1', 'M11AA', 'M1 1AA', 'ABC1', 'M-1', 'm1'])(
    'rejects "%s"',
    (area) => {
      expect(POSTCODE_AREA_PATTERN.test(area)).toBe(false);
    },
  );
});

describe('checkOrderingSettings', () => {
  it('accepts the settings of a new restaurant: collection on, delivery off', () => {
    expect(checkOrderingSettings(defaults)).toEqual([]);
  });

  it('accepts delivery only, when there is an area', () => {
    expect(
      checkOrderingSettings({
        ...defaults,
        acceptsCollection: false,
        acceptsDelivery: true,
        deliveryPostcodeAreas: ['M1'],
      }),
    ).toEqual([]);
  });

  it('accepts collection and delivery together, when there is an area', () => {
    expect(
      checkOrderingSettings({
        ...defaults,
        acceptsDelivery: true,
        deliveryPostcodeAreas: ['M1', 'M2'],
      }),
    ).toEqual([]);
  });

  it('refuses turning both collection and delivery off', () => {
    expect(checkOrderingSettings({ ...defaults, acceptsCollection: false })).toEqual([
      BOTH_OFF_MESSAGE,
    ]);
  });

  it('refuses turning delivery on without a delivery area', () => {
    expect(checkOrderingSettings({ ...defaults, acceptsDelivery: true })).toEqual([
      DELIVERY_NEEDS_AREA_MESSAGE,
    ]);
  });

  it('does not need delivery areas while delivery is off', () => {
    expect(checkOrderingSettings({ ...defaults, deliveryPostcodeAreas: [] })).toEqual([]);
  });

  it('does not mind the pause switch, the fee, the minimum or the prep time', () => {
    expect(
      checkOrderingSettings({
        ...defaults,
        ordersPaused: true,
        deliveryFeeInPence: 5000,
        minimumOrderInPence: 50_000,
        prepTimeMinutes: 180,
      }),
    ).toEqual([]);
  });
});