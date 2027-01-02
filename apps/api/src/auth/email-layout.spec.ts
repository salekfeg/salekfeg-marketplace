import { describe, expect, it } from 'vitest';
import { emailHtml } from './email-layout.js';

describe('emailHtml', () => {
  it('turns a link into a button and never lets text become markup', () => {
    const html = emailHtml(
      '<b>Hi',
      'Look <script>\n\nhttps://x.test/verify-email#abc',
    );
    expect(html).toContain('Confirm my email');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Hi');
  });
});
