import { describe, expect, it, vi } from 'vitest';
import { PasswordResetService } from './password-reset.js';

function setup(user: { id: string; status: string } | null) {
  const create = vi.fn(async (_args: { data: { tokenHash: string } }) => ({}));
  const send = vi.fn(async (..._args: string[]) => {});
  const service = new PasswordResetService(
    {
      user: { findUnique: async () => user },
      passwordReset: { count: async () => 0, create },
    } as never,
    {} as never,
    { send } as never,
  );
  return { create, send, service };
}

describe('forgot password', () => {
  it('emails a link and stores only a hash of its token', async () => {
    const t = setup({ id: 'u', status: 'ACTIVE' });
    await t.service.request('a@b.test');
    const token = t.send.mock.calls[0][2].split('#')[1].split('\n')[0];
    expect(t.create.mock.calls[0][0].data.tokenHash).not.toContain(token);
  });

  it('sends nothing for an unknown address', async () => {
    const t = setup(null);
    await t.service.request('nobody@b.test');
    expect(t.send).not.toHaveBeenCalled();
  });
});
