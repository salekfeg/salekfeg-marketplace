// Rules for a restaurant's ordering settings. They are plain functions, so they can be tested
// without a database.

export const MAX_DELIVERY_FEE_IN_PENCE = 5000; // 50 pounds
export const MAX_MINIMUM_ORDER_IN_PENCE = 50_000; // 500 pounds
export const MIN_PREP_MINUTES = 5;
export const MAX_PREP_MINUTES = 180;
export const MAX_DELIVERY_AREAS = 30;

// A delivery area is the first part of a UK postcode, like "M1", "M14" or "SW1A".
// Letters, then a digit, then an optional letter or digit. It is checked AFTER cleaning,
// so it only accepts capital letters and no spaces.
export const POSTCODE_AREA_PATTERN = /^[A-Z]{1,2}\d[A-Z\d]?$/;

export interface OrderingSettings {
  acceptsCollection: boolean;
  acceptsDelivery: boolean;
  deliveryFeeInPence: number;
  minimumOrderInPence: number;
  deliveryPostcodeAreas: string[];
  prepTimeMinutes: number;
  ordersPaused: boolean;
}

export const BOTH_OFF_MESSAGE =
  'Turn on collection, delivery or both. To stop orders for a while, use "Pause orders" instead.';
export const DELIVERY_NEEDS_AREA_MESSAGE =
  'Add at least one delivery area before turning delivery on.';

// "m1", " M 1 " and "M1" are all the same area.
export function cleanPostcodeArea(input: string): string {
  return input.replace(/\s+/g, '').toUpperCase();
}

// Cleans every area, drops blanks and repeats, and keeps the order.
export function cleanPostcodeAreas(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const value of values) {
    const area = cleanPostcodeArea(value);
    if (area === '' || seen.has(area)) continue;
    seen.add(area);
    cleaned.push(area);
  }
  return cleaned;
}

// Checks that the settings make sense TOGETHER. It is given the settings as they would be after a
// change. It returns one plain-English message per problem, and an empty list means they are fine.
export function checkOrderingSettings(settings: OrderingSettings): string[] {
  const problems: string[] = [];

  if (!settings.acceptsCollection && !settings.acceptsDelivery) {
    problems.push(BOTH_OFF_MESSAGE);
  }
  if (settings.acceptsDelivery && settings.deliveryPostcodeAreas.length === 0) {
    problems.push(DELIVERY_NEEDS_AREA_MESSAGE);
  }
  return problems;
}