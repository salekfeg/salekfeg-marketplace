// Place names (the areas a chef covers) are cleaned up when saved, and searches are cleaned up the
// same way, so "manchester", "MANCHESTER" and " Manchester " all mean the same place.

// Small joining words that stay in lower case inside a place name, such as "Stoke-on-Trent".
const LOWERCASE_JOINERS = new Set([
  'on',
  'upon',
  'under',
  'in',
  'the',
  'le',
  'de',
  'of',
  'and',
  'super',
  'cum',
  'by',
  'with',
]);

// A place name starts with a letter, then has letters, spaces, full stops, apostrophes and hyphens.
// It is 2 to 60 characters long. Digits and symbols such as < and > are not allowed.
export const PLACE_NAME_PATTERN = /^\p{L}[\p{L} .'-]{1,59}$/u;

// Trims, collapses spaces, and capitalises each word, keeping joining words in lower case.
export function cleanPlaceName(input: string): string {
  const text = input.trim().replace(/\s+/g, ' ').toLowerCase();
  if (text === '') return '';

  return text
    .split(' ')
    .map((word, wordIndex) =>
      word
        .split('-')
        .map((part, partIndex) => {
          const isFirst = wordIndex === 0 && partIndex === 0;
          if (!isFirst && LOWERCASE_JOINERS.has(part)) return part;
          return part.charAt(0).toLocaleUpperCase('en-GB') + part.slice(1);
        })
        .join('-'),
    )
    .join(' ');
}

// Cleans every name, drops blanks, and removes repeats, keeping the first of each.
export function cleanPlaceList(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const value of values) {
    const name = cleanPlaceName(value);
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    cleaned.push(name);
  }

  return cleaned;
}

export function isValidPlaceName(value: string): boolean {
  return PLACE_NAME_PATTERN.test(value);
}