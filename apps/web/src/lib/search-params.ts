export type RawSearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// Anything typed into the address bar is untrusted. Trim it, cap its length,
// and treat an empty value as "not set".
export function cleanText(
  value: string | string[] | undefined,
  maxLength = 100,
): string | undefined {
  const text = first(value)?.trim().slice(0, maxLength);
  return text ? text : undefined;
}

// A page number must be a whole number from 1 to 10000. Anything else means page 1.
export function cleanPage(value: string | string[] | undefined): number {
  const text = first(value);
  const page = text === undefined ? Number.NaN : Number(text);
  return Number.isInteger(page) && page >= 1 && page <= 10000 ? page : 1;
}