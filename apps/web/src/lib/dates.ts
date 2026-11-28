// Calendar dates are written as "2026-12-25" (year-month-day). They sort correctly as plain text.
// "Today" is always worked out in UK time, the same rule the API uses.

export const MAX_DAYS_AHEAD = 365;
export const MAX_DAYS_OFF = 100;

// Today's date in the UK, wherever the visitor's computer is.
export function todayInLondon(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

// Moves a date forwards (or backwards, with a negative number) by whole days.
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

// True only for a real calendar day: "2026-02-30" is not.
export function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// "2026-12-25" becomes something like "Fri 25 Dec 2026". The day is never shifted by a time zone.
export function formatDayLabel(date: string): string {
  if (!isRealDate(date)) return date;

  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}