// Small helpers for the home chef form. They are plain functions, so they are easy to check.

// 1 is Monday and 7 is Sunday, the same numbering the API uses.
export const WEEKDAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
] as const;

export function weekdayLabel(value: number): string {
  return WEEKDAYS.find((day) => day.value === value)?.label ?? `Day ${value}`;
}

// The same rule the API uses: a place name starts with a letter, then letters, spaces,
// full stops, apostrophes and hyphens, 2 to 60 characters long.
export const PLACE_NAME_PATTERN = /^\p{L}[\p{L} .'-]{1,59}$/u;

// Turns "suya, Jollof ,  suya" into ["suya", "Jollof"]: trimmed, no blanks, no repeats.
export function parseCommaList(input: string): string[] {
  const seen = new Set<string>();
  const items: string[] = [];

  for (const part of input.split(",")) {
    const text = part.trim().replace(/\s+/g, " ");
    if (text === "") continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(text);
  }
  return items;
}

export function listToText(list: readonly string[]): string {
  return list.join(", ");
}

export type ParsedNumber =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

// A whole number from min to max. A blank box means "nothing" when blanks are allowed.
export function parseWholeNumber(
  input: string,
  min: number,
  max: number,
  allowBlank: boolean,
): ParsedNumber {
  const text = input.trim();

  if (text === "") {
    return allowBlank
      ? { ok: true, value: null }
      : { ok: false, error: "Enter a number." };
  }
  if (!/^\d{1,3}$/.test(text)) {
    return { ok: false, error: `Enter a whole number from ${min} to ${max}.` };
  }
  const value = Number(text);
  if (value < min || value > max) {
    return { ok: false, error: `Enter a whole number from ${min} to ${max}.` };
  }
  return { ok: true, value };
}