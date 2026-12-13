// UK postcodes are an outward code followed by an inward code, like "M1 1AA" or "SW1A 1AA".
// The inward code is always a digit followed by two letters. The outward code is the first part.
// This checks the FORMAT only. It does not prove that the postcode exists.

export interface ParsedPostcode {
  outward: string;
  inward: string;
  // The usual way to write it: the outward code, one space, then the inward code.
  formatted: string;
}

const POSTCODE_PATTERN = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/;

export function parseUkPostcode(input: unknown): ParsedPostcode | null {
  if (typeof input !== 'string' || input.length > 20) return null;

  const compact = input.replace(/\s+/g, '').toUpperCase();
  const match = POSTCODE_PATTERN.exec(compact);
  if (!match) return null;

  return {
    outward: match[1],
    inward: match[2],
    formatted: `${match[1]} ${match[2]}`,
  };
}

// True when the postcode is a real-looking UK postcode whose outward code is one of the areas.
// The areas are exact: "M1" covers postcodes starting M1 and not M14.
export function isInDeliveryArea(postcode: string, areas: readonly string[]): boolean {
  const parsed = parseUkPostcode(postcode);
  return parsed !== null && areas.includes(parsed.outward);
}