// Prices are stored as a whole number of pence, so 850 means 8.50 pounds.
// These two functions are the only place pounds and pence are converted.

export const MAX_PRICE_IN_PENCE = 1_000_000; // 10,000 pounds

export type ParsedPrice =
  | { ok: true; pence: number }
  | { ok: false; error: string };

// Turns what someone typed ("8.5", "8.50", "£8.50", "12") into pence, or says what is wrong.
// It never uses floating point maths on the money, so 19.99 can never become 1998.9999.
export function parsePoundsToPence(input: string): ParsedPrice {
  const text = input.trim().replace(/^£\s*/, "");

  if (text === "") {
    return { ok: false, error: "Enter a price." };
  }
  // Whole pounds, optionally followed by a point and one or two digits.
  const match = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) {
    return {
      ok: false,
      error: "Enter a price like 8.50, with no more than two decimal places.",
    };
  }

  const pounds = Number(match[1]);
  const pence = Number((match[2] ?? "").padEnd(2, "0") || "0");
  const total = pounds * 100 + pence;

  if (total < 1) {
    return { ok: false, error: "The price must be more than zero." };
  }
  if (total > MAX_PRICE_IN_PENCE) {
    return { ok: false, error: "The price must be 10,000 pounds or less." };
  }
  return { ok: true, pence: total };
}

// Turns pence back into text for an input box: 850 becomes "8.50".
export function penceToPoundsText(pence: number): string {
  const pounds = Math.floor(pence / 100);
  const rest = String(pence % 100).padStart(2, "0");
  return `${pounds}.${rest}`;
}