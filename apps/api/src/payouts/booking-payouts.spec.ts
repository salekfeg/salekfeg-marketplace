import { describe, expect, it } from 'vitest';
import { chefEarnings } from './booking-payouts.js';

describe('what a chef is paid', () => {
  it('takes 10% of the cooking and nothing from the ingredients', () => {
    expect(chefEarnings(15_000, 5_000)).toBe(14_000);
    expect(chefEarnings(10_000, 0)).toBe(9_000);
  });
});
