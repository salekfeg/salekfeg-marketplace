// Opening hours are always UK time (Europe/London), the same rule as the chef days off. Times are
// whole minutes after midnight: 9:30 is 570, 17:00 is 1020, and the end of the day is 1440.
// A period is open from its opening minute up to, but not including, its closing minute.
// A period cannot run past midnight: a restaurant open until 2am uses two periods.

export const MAX_PERIODS_PER_DAY = 3;

export interface OpeningPeriod {
  // 1 is Monday and 7 is Sunday.
  weekday: number;
  opensAtMinute: number;
  closesAtMinute: number;
}

export interface LondonClock {
  date: string;
  weekday: number;
  minute: number;
}

// The date, the day of the week and the minute of the day in the UK, for any moment.
// Works through summer time and the days the clocks change.
export function londonClock(now: Date = new Date()): LondonClock {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const text = (type: string) => parts.find((part) => part.type === type)?.value ?? '';

  const year = Number(text('year'));
  const month = Number(text('month'));
  const day = Number(text('day'));
  // Some systems write midnight as 24, so the hour is wrapped back to 0.
  const hour = Number(text('hour')) % 24;
  const minute = Number(text('minute'));

  // The weekday comes from the UK calendar date, never from the computer's own time zone.
  const dayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 is Sunday
  return {
    date: `${text('year')}-${text('month')}-${text('day')}`,
    weekday: dayIndex === 0 ? 7 : dayIndex,
    minute: hour * 60 + minute,
  };
}

export function isOpenAt(periods: readonly OpeningPeriod[], now: Date = new Date()): boolean {
  const clock = londonClock(now);
  return periods.some(
    (period) =>
      period.weekday === clock.weekday &&
      period.opensAtMinute <= clock.minute &&
      clock.minute < period.closesAtMinute,
  );
}

export interface NextOpening {
  weekday: number;
  opensAtMinute: number;
  // 0 means later today, 1 means tomorrow, and so on up to 7 (the same day next week).
  daysAhead: number;
}

// The next time the restaurant opens after this moment, or null when it has no opening hours.
export function nextOpening(
  periods: readonly OpeningPeriod[],
  now: Date = new Date(),
): NextOpening | null {
  const clock = londonClock(now);

  for (let daysAhead = 0; daysAhead <= 7; daysAhead++) {
    const weekday = ((clock.weekday - 1 + daysAhead) % 7) + 1;
    const opens = periods
      .filter(
        (period) =>
          period.weekday === weekday &&
          (daysAhead > 0 || period.opensAtMinute > clock.minute),
      )
      .map((period) => period.opensAtMinute)
      .sort((a, b) => a - b);

    if (opens.length > 0) return { weekday, opensAtMinute: opens[0], daysAhead };
  }
  return null;
}

// Returns one plain-English message for each kind of problem. An empty list means the hours are fine.
// An empty set of periods is also fine: it means the restaurant has not set hours yet.
export function validateOpeningPeriods(periods: readonly OpeningPeriod[]): string[] {
  const problems = new Set<string>();

  for (const period of periods) {
    if (!Number.isInteger(period.weekday) || period.weekday < 1 || period.weekday > 7) {
      problems.add('Each opening period needs a day from Monday to Sunday.');
    }
    const opensOk =
      Number.isInteger(period.opensAtMinute) &&
      period.opensAtMinute >= 0 &&
      period.opensAtMinute <= 1439;
    if (!opensOk) {
      problems.add('Opening times must be between 00:00 and 23:59.');
    }
    if (
      !Number.isInteger(period.closesAtMinute) ||
      period.closesAtMinute < 1 ||
      period.closesAtMinute > 1440
    ) {
      problems.add('Closing times must be between 00:01 and 24:00.');
    } else if (opensOk && period.closesAtMinute <= period.opensAtMinute) {
      problems.add('A closing time must be after its opening time.');
    }
  }
  if (problems.size > 0) return [...problems];

  for (let weekday = 1; weekday <= 7; weekday++) {
    const day = periods
      .filter((period) => period.weekday === weekday)
      .sort((a, b) => a.opensAtMinute - b.opensAtMinute);

    if (day.length > MAX_PERIODS_PER_DAY) {
      problems.add(`Use at most ${MAX_PERIODS_PER_DAY} opening periods per day.`);
    }
    for (let i = 1; i < day.length; i++) {
      // Touching is fine (closes at 14:00, opens again at 14:00). Overlapping is not.
      if (day[i].opensAtMinute < day[i - 1].closesAtMinute) {
        problems.add('Opening periods on the same day must not overlap.');
      }
    }
  }
  return [...problems];
}

// 570 becomes "09:30", and 1440 becomes "24:00".
export function formatMinute(minute: number): string {
  const hours = Math.floor(minute / 60);
  const rest = minute % 60;
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

// "09:30" or "9:30" becomes 570. "24:00" is only accepted as a closing time (allowEndOfDay).
// Anything else gives null.
export function parseClock(text: string, allowEndOfDay = false): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59) return null;
  if (hours === 24 && minutes === 0) return allowEndOfDay ? 1440 : null;
  if (hours > 23) return null;
  return hours * 60 + minutes;
}

export type NotOrderableReason =
  | 'PAUSED'
  | 'FULFILMENT_NOT_OFFERED'
  | 'NO_HOURS_SET'
  | 'CLOSED';

export interface OrderabilityInput {
  ordersPaused: boolean;
  acceptsCollection: boolean;
  acceptsDelivery: boolean;
  fulfilment: 'COLLECTION' | 'DELIVERY';
  periods: readonly OpeningPeriod[];
  now?: Date;
}

// Can a customer place this kind of order right now? The reasons are checked in this order, so the
// customer is told the most important one first.
export function canOrderNow(
  input: OrderabilityInput,
): { ok: true } | { ok: false; reason: NotOrderableReason } {
  if (input.ordersPaused) return { ok: false, reason: 'PAUSED' };

  const offered =
    input.fulfilment === 'DELIVERY' ? input.acceptsDelivery : input.acceptsCollection;
  if (!offered) return { ok: false, reason: 'FULFILMENT_NOT_OFFERED' };

  // A restaurant that has not set any hours is treated as closed, not as always open.
  if (input.periods.length === 0) return { ok: false, reason: 'NO_HOURS_SET' };
  if (!isOpenAt(input.periods, input.now)) return { ok: false, reason: 'CLOSED' };

  return { ok: true };
}