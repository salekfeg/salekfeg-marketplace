import {
  addDays,
  fromDateColumn,
  isValidCalendarDate,
  todayInLondon,
  toDateColumn,
} from './dates.js';

describe('isValidCalendarDate', () => {
  it.each(['2026-02-28', '2028-02-29', '2026-12-31', '2026-01-01'])(
    'accepts %s',
    (value) => {
      expect(isValidCalendarDate(value)).toBe(true);
    },
  );

  it.each([
    '2026-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '2026-1-1',
    '',
    '2026-12-25T00:00:00Z',
    ' 2026-12-25',
    'abc',
  ])('rejects "%s"', (value) => {
    expect(isValidCalendarDate(value)).toBe(false);
  });
});

describe('todayInLondon', () => {
  it.each([
    // In summer the UK is one hour ahead of UTC, so late evening UTC is already tomorrow.
    ['2026-07-01T23:30:00Z', '2026-07-02'],
    ['2026-06-30T23:00:00Z', '2026-07-01'],
    // In winter the UK matches UTC.
    ['2026-12-01T23:30:00Z', '2026-12-01'],
  ])('works out the UK date for %s as %s', (instant, expected) => {
    expect(todayInLondon(new Date(instant))).toBe(expected);
  });
});

describe('addDays', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-11-28', 0, '2026-11-28'],
  ])('adds to %s %i days, giving %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe('date column helpers', () => {
  it('turn a date into a stored value and back without changing it', () => {
    for (const date of ['2026-01-01', '2026-12-31', '2028-02-29']) {
      expect(fromDateColumn(toDateColumn(date))).toBe(date);
    }
  });
});