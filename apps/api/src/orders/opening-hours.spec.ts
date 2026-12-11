import {
  canOrderNow,
  formatMinute,
  isOpenAt,
  londonClock,
  nextOpening,
  parseClock,
  validateOpeningPeriods,
  type OpeningPeriod,
} from './opening-hours.js';

const at = (iso: string) => new Date(iso);

// Monday lunch and dinner. 2026-12-07 is a Monday, and in winter the UK matches UTC.
const week: OpeningPeriod[] = [
  { weekday: 1, opensAtMinute: 660, closesAtMinute: 840 },
  { weekday: 1, opensAtMinute: 1020, closesAtMinute: 1320 },
];

describe('londonClock', () => {
  it.each([
    ['2026-12-07T12:00:00Z', { date: '2026-12-07', weekday: 1, minute: 720 }],
    ['2026-12-07T00:00:00Z', { date: '2026-12-07', weekday: 1, minute: 0 }],
    ['2026-12-06T23:59:00Z', { date: '2026-12-06', weekday: 7, minute: 1439 }],
    // In summer the UK is an hour ahead, so late evening UTC is already the next day in the UK.
    ['2026-07-01T23:30:00Z', { date: '2026-07-02', weekday: 4, minute: 30 }],
    // Clocks go forward at 01:00 UTC on 29 March 2026: 01:00 becomes 02:00.
    ['2026-03-29T00:59:00Z', { date: '2026-03-29', weekday: 7, minute: 59 }],
    ['2026-03-29T01:00:00Z', { date: '2026-03-29', weekday: 7, minute: 120 }],
    // Clocks go back at 01:00 UTC on 25 October 2026, so 01:30 happens twice.
    ['2026-10-25T00:30:00Z', { date: '2026-10-25', weekday: 7, minute: 90 }],
    ['2026-10-25T01:30:00Z', { date: '2026-10-25', weekday: 7, minute: 90 }],
  ])('works out the UK time for %s', (instant, expected) => {
    expect(londonClock(at(instant))).toEqual(expected);
  });
});

describe('isOpenAt', () => {
  it.each([
    ['2026-12-07T10:59:00Z', false],
    ['2026-12-07T11:00:00Z', true],
    ['2026-12-07T13:59:00Z', true],
    ['2026-12-07T14:00:00Z', false],
    ['2026-12-07T16:59:00Z', false],
    ['2026-12-07T17:00:00Z', true],
    ['2026-12-07T21:59:00Z', true],
    ['2026-12-07T22:00:00Z', false],
    ['2026-12-08T12:00:00Z', false],
  ])('on %s the restaurant is open: %s', (instant, expected) => {
    expect(isOpenAt(week, at(instant))).toBe(expected);
  });

  // An all-day Thursday. Late evening UTC on Wednesday is already Thursday in UK summer time.
  const thursday: OpeningPeriod[] = [{ weekday: 4, opensAtMinute: 0, closesAtMinute: 1440 }];

  it.each([
    ['2026-07-01T22:59:00Z', false],
    ['2026-07-01T23:30:00Z', true],
    ['2026-07-02T22:59:00Z', true],
    ['2026-07-02T23:00:00Z', false],
  ])('in summer, on %s a Thursday-only restaurant is open: %s', (instant, expected) => {
    expect(isOpenAt(thursday, at(instant))).toBe(expected);
  });

  // 2026-07-06 is a Monday. Lunch is 11:00 to 14:00 UK time, which is 10:00 to 13:00 UTC in summer.
  const lunch: OpeningPeriod[] = [{ weekday: 1, opensAtMinute: 660, closesAtMinute: 840 }];

  it.each([
    ['2026-07-06T09:59:00Z', false],
    ['2026-07-06T10:00:00Z', true],
    ['2026-07-06T12:59:00Z', true],
    ['2026-07-06T13:00:00Z', false],
  ])('in summer, on %s a Monday lunch restaurant is open: %s', (instant, expected) => {
    expect(isOpenAt(lunch, at(instant))).toBe(expected);
  });

  it('is never open when there are no opening hours', () => {
    expect(isOpenAt([], at('2026-12-07T12:00:00Z'))).toBe(false);
  });
});

describe('nextOpening', () => {
  const hours: OpeningPeriod[] = [
    ...week,
    { weekday: 3, opensAtMinute: 660, closesAtMinute: 840 },
  ];

  it.each([
    ['2026-12-07T10:00:00Z', { weekday: 1, opensAtMinute: 660, daysAhead: 0 }],
    ['2026-12-07T11:00:00Z', { weekday: 1, opensAtMinute: 1020, daysAhead: 0 }],
    ['2026-12-07T12:00:00Z', { weekday: 1, opensAtMinute: 1020, daysAhead: 0 }],
    ['2026-12-07T22:30:00Z', { weekday: 3, opensAtMinute: 660, daysAhead: 2 }],
    ['2026-12-09T15:00:00Z', { weekday: 1, opensAtMinute: 660, daysAhead: 5 }],
    ['2026-12-06T23:00:00Z', { weekday: 1, opensAtMinute: 660, daysAhead: 1 }],
  ])('after %s the next opening is %j', (instant, expected) => {
    expect(nextOpening(hours, at(instant))).toEqual(expected);
  });

  it('comes back to the same day next week when that is the only opening day', () => {
    expect(
      nextOpening(
        [{ weekday: 1, opensAtMinute: 660, closesAtMinute: 840 }],
        at('2026-12-07T12:00:00Z'),
      ),
    ).toEqual({ weekday: 1, opensAtMinute: 660, daysAhead: 7 });
  });

  it('gives null when there are no opening hours', () => {
    expect(nextOpening([], at('2026-12-07T12:00:00Z'))).toBeNull();
  });
});

describe('validateOpeningPeriods', () => {
  const period = (weekday: number, opensAtMinute: number, closesAtMinute: number) => ({
    weekday,
    opensAtMinute,
    closesAtMinute,
  });

  it('accepts a normal week', () => {
    expect(
      validateOpeningPeriods([
        period(1, 660, 840),
        period(1, 1020, 1320),
        period(2, 540, 1440),
        period(7, 0, 600),
      ]),
    ).toEqual([]);
  });

  it('accepts no opening hours at all, meaning none are set yet', () => {
    expect(validateOpeningPeriods([])).toEqual([]);
  });

  it('accepts periods that touch', () => {
    expect(validateOpeningPeriods([period(1, 660, 840), period(1, 840, 1020)])).toEqual([]);
  });

  it.each([
    [period(0, 660, 840), 'Each opening period needs a day from Monday to Sunday.'],
    [period(8, 660, 840), 'Each opening period needs a day from Monday to Sunday.'],
    [period(1.5, 660, 840), 'Each opening period needs a day from Monday to Sunday.'],
    [period(1, -1, 840), 'Opening times must be between 00:00 and 23:59.'],
    [period(1, 1440, 1440), 'Opening times must be between 00:00 and 23:59.'],
    [period(1, 600.5, 840), 'Opening times must be between 00:00 and 23:59.'],
    [period(1, 600, 0), 'Closing times must be between 00:01 and 24:00.'],
    [period(1, 600, 1441), 'Closing times must be between 00:01 and 24:00.'],
    [period(1, 660, 660), 'A closing time must be after its opening time.'],
    [period(1, 700, 660), 'A closing time must be after its opening time.'],
  ])('refuses %j with a clear message', (bad, message) => {
    expect(validateOpeningPeriods([bad])).toContain(message);
  });

  it('refuses periods that overlap on the same day', () => {
    expect(validateOpeningPeriods([period(1, 660, 840), period(1, 800, 1000)])).toContain(
      'Opening periods on the same day must not overlap.',
    );
  });

  it('refuses overlapping periods whatever order they are listed in', () => {
    expect(validateOpeningPeriods([period(1, 800, 1000), period(1, 660, 840)])).toContain(
      'Opening periods on the same day must not overlap.',
    );
  });

  it('refuses two periods that open at the same time', () => {
    expect(validateOpeningPeriods([period(1, 660, 700), period(1, 660, 840)])).toContain(
      'Opening periods on the same day must not overlap.',
    );
  });

  it('allows the same hours on different days', () => {
    expect(validateOpeningPeriods([period(1, 660, 840), period(2, 700, 900)])).toEqual([]);
  });

  it('allows three periods on a day and refuses four', () => {
    const three = [period(1, 60, 120), period(1, 180, 240), period(1, 300, 360)];

    expect(validateOpeningPeriods(three)).toEqual([]);
    expect(validateOpeningPeriods([...three, period(1, 420, 480)])).toContain(
      'Use at most 3 opening periods per day.',
    );
  });

  it('says each kind of problem only once, however many periods have it', () => {
    expect(
      validateOpeningPeriods([period(0, 660, 840), period(9, 660, 840), period(10, 660, 840)]),
    ).toHaveLength(1);
  });
});

describe('formatMinute and parseClock', () => {
  it.each([
    [0, '00:00'],
    [570, '09:30'],
    [1020, '17:00'],
    [1439, '23:59'],
    [1440, '24:00'],
  ])('writes minute %i as %s', (minute, text) => {
    expect(formatMinute(minute)).toBe(text);
  });

  it.each([
    ['09:30', 570],
    ['9:30', 570],
    ['00:00', 0],
    ['23:59', 1439],
    ['17:00', 1020],
  ])('reads %s as minute %i', (text, minute) => {
    expect(parseClock(text)).toBe(minute);
  });

  it('accepts 24:00 only as a closing time', () => {
    expect(parseClock('24:00', true)).toBe(1440);
    expect(parseClock('24:00')).toBeNull();
  });

  it.each(['', 'abc', '12:60', '24:01', '1230', '-1:00', '12:5', '12:30:00', ' 12:30'])(
    'refuses "%s"',
    (text) => {
      expect(parseClock(text)).toBeNull();
      expect(parseClock(text, true)).toBeNull();
    },
  );

  it('reads back every minute of the day exactly as it was written', () => {
    for (let minute = 0; minute < 1440; minute++) {
      expect(parseClock(formatMinute(minute))).toBe(minute);
    }
  });
});

describe('canOrderNow', () => {
  const base = {
    ordersPaused: false,
    acceptsCollection: true,
    acceptsDelivery: true,
    fulfilment: 'COLLECTION' as const,
    periods: [{ weekday: 1, opensAtMinute: 660, closesAtMinute: 840 }],
    now: at('2026-12-07T12:00:00Z'),
  };

  it('lets an order through when the restaurant is open', () => {
    expect(canOrderNow(base)).toEqual({ ok: true });
  });

  it('refuses everything while orders are paused, even when open', () => {
    expect(canOrderNow({ ...base, ordersPaused: true })).toEqual({ ok: false, reason: 'PAUSED' });
  });

  it('tells the customer about the pause first, before any other problem', () => {
    expect(
      canOrderNow({
        ...base,
        ordersPaused: true,
        acceptsCollection: false,
        periods: [],
      }),
    ).toEqual({ ok: false, reason: 'PAUSED' });
  });

  it('refuses collection when the restaurant does not offer it', () => {
    expect(canOrderNow({ ...base, acceptsCollection: false })).toEqual({
      ok: false,
      reason: 'FULFILMENT_NOT_OFFERED',
    });
  });

  it('refuses delivery when the restaurant does not offer it', () => {
    expect(canOrderNow({ ...base, fulfilment: 'DELIVERY', acceptsDelivery: false })).toEqual({
      ok: false,
      reason: 'FULFILMENT_NOT_OFFERED',
    });
  });

  it('lets a delivery order through when delivery is offered and the restaurant is open', () => {
    expect(canOrderNow({ ...base, fulfilment: 'DELIVERY' })).toEqual({ ok: true });
  });

  it('treats a restaurant with no opening hours as closed, with its own reason', () => {
    expect(canOrderNow({ ...base, periods: [] })).toEqual({ ok: false, reason: 'NO_HOURS_SET' });
  });

  it('refuses an order outside the opening hours', () => {
    expect(canOrderNow({ ...base, now: at('2026-12-07T15:00:00Z') })).toEqual({
      ok: false,
      reason: 'CLOSED',
    });
  });

  it('reports a kind of order that is not offered before reporting that it is closed', () => {
    expect(
      canOrderNow({
        ...base,
        acceptsCollection: false,
        now: at('2026-12-07T15:00:00Z'),
      }),
    ).toEqual({ ok: false, reason: 'FULFILMENT_NOT_OFFERED' });
  });

  it('reports a kind of order that is not offered before reporting missing hours', () => {
    expect(canOrderNow({ ...base, acceptsCollection: false, periods: [] })).toEqual({
      ok: false,
      reason: 'FULFILMENT_NOT_OFFERED',
    });
  });
});