import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Salekfeg's payment model is separate charges and transfers: every customer charge is created on
// Salekfeg's own Stripe account, and restaurants are paid only by transfer. These words are how
// Stripe expresses direct charges, destination charges and charges made for another account.
// If any of them appears in our code, this test fails and the change must be looked at closely.
// Whole words only, so names such as stripeAccountStatus do not count.
const FORBIDDEN = [
  /\bon_behalf_of\b/,
  /\btransfer_data\b/,
  /\bapplication_fee_amount\b/,
  /\bstripeAccount\b/,
  /\bStripe-Account\b/,
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory())
      return name === 'generated' ? [] : sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('platform-only charges', () => {
  it('has no direct, destination or on-behalf-of charge code anywhere in src', () => {
    const files = sourceFiles(join(process.cwd(), 'src'));
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return FORBIDDEN.filter((word) => word.test(text)).map(
        (word) => `${file}: ${word}`,
      );
    });
    expect(offenders).toEqual([]);
  });

  it('keeps charge creation out of the connected-accounts gateway', () => {
    const gateway = readFileSync(
      join(process.cwd(), 'src/payments/stripe/stripe-connect.gateway.ts'),
      'utf8',
    );
    expect(gateway).not.toMatch(
      /paymentIntents|checkout\.sessions|\.charges\./,
    );
  });
});
