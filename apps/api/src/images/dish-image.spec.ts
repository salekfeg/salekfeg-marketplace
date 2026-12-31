import { describe, expect, it } from 'vitest';
import { dishPublicId, isDishPublicIdFor } from './dish-image.js';

const mine = '11111111-1111-4111-8111-111111111111';
const theirs = '22222222-2222-4222-8222-222222222222';

describe('dish photo file names', () => {
  it('accepts only a name made for that dish', () => {
    expect(isDishPublicIdFor(mine, dishPublicId(mine))).toBe(true);
    expect(isDishPublicIdFor(mine, dishPublicId(theirs))).toBe(false);
    expect(isDishPublicIdFor(mine, `salekfeg/dishes/${mine}/../x`)).toBe(false);
  });
});
