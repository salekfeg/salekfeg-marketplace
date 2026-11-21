import type { AuditService } from '../audit/audit.service.js';
import { PasswordService } from '../auth/password.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  AdminNotFoundError,
  NotAnAdminError,
  resetAdminPassword,
  validateNewAdminPassword,
} from './admin-password-reset.js';

describe('validateNewAdminPassword', () => {
  const email = 'admin@example.com';

  it('accepts a long enough password', () => {
    expect(validateNewAdminPassword(email, 'a-long-enough-passphrase')).toEqual([]);
  });

  it('rejects a password shorter than 14 characters', () => {
    expect(validateNewAdminPassword(email, 'a'.repeat(13))).not.toEqual([]);
  });

  it('accepts a password of exactly 14 characters', () => {
    expect(validateNewAdminPassword(email, 'a'.repeat(14))).toEqual([]);
  });

  it('rejects a password longer than 128 characters', () => {
    expect(validateNewAdminPassword(email, 'a'.repeat(129))).not.toEqual([]);
  });

  it('rejects a password that is the email address', () => {
    const longEmail = 'administrator-account@example.com';

    expect(
      validateNewAdminPassword(longEmail, longEmail.toUpperCase()),
    ).not.toEqual([]);
  });
});

describe('resetAdminPassword', () => {
  const userFindUnique = vi.fn();
  const userUpdate = vi.fn();
  const sessionDeleteMany = vi.fn();
  const auditRecord = vi.fn();
  const tx = {
    user: { findUnique: userFindUnique, update: userUpdate },
    session: { deleteMany: sessionDeleteMany },
  };
  const transaction = vi.fn(async (work: (handle: typeof tx) => unknown) => work(tx));
  const passwords = new PasswordService();

  const deps = {
    prisma: { $transaction: transaction } as unknown as PrismaService,
    passwords,
    audit: { record: auditRecord } as unknown as AuditService,
  };

  const input = { email: 'admin@example.com', password: 'a-long-enough-passphrase' };

  beforeEach(() => {
    userFindUnique.mockReset();
    userUpdate.mockReset();
    sessionDeleteMany.mockReset();
    auditRecord.mockReset();
    userFindUnique.mockResolvedValue({
      id: 'admin-id',
      email: 'admin@example.com',
      roles: [{ role: 'ADMIN' }],
    });
    userUpdate.mockResolvedValue({});
    sessionDeleteMany.mockResolvedValue({ count: 2 });
    auditRecord.mockResolvedValue(undefined);
  });

  it('stores a new Argon2id hash and never the password itself', async () => {
    await resetAdminPassword(deps, input);

    const data = userUpdate.mock.calls[0][0].data;
    expect(userUpdate.mock.calls[0][0].where).toEqual({ id: 'admin-id' });
    expect(data.passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(data)).not.toContain(input.password);
  });

  it('ends every session for that user and reports how many', async () => {
    const result = await resetAdminPassword(deps, input);

    expect(sessionDeleteMany).toHaveBeenCalledWith({ where: { userId: 'admin-id' } });
    expect(result).toEqual({
      id: 'admin-id',
      email: 'admin@example.com',
      sessionsEnded: 2,
    });
  });

  it('records an audit entry inside the same transaction, with no actor and no secrets', async () => {
    await resetAdminPassword(deps, input);

    expect(auditRecord).toHaveBeenCalledTimes(1);
    const [entry, writer] = auditRecord.mock.calls[0];
    expect(entry).toMatchObject({
      actorId: null,
      action: 'admin.password_reset',
      targetType: 'user',
      targetId: 'admin-id',
      metadata: { method: 'cli_script', sessionsEnded: 2 },
    });
    expect(writer).toBe(tx);
    expect(JSON.stringify(entry)).not.toContain(input.password);
  });

  it('looks the account up by the lowercased, trimmed email', async () => {
    await resetAdminPassword(deps, { ...input, email: '  Admin@Example.COM ' });

    expect(userFindUnique.mock.calls[0][0].where).toEqual({
      email: 'admin@example.com',
    });
  });

  it('refuses an email that has no account, and changes nothing', async () => {
    userFindUnique.mockResolvedValue(null);

    await expect(resetAdminPassword(deps, input)).rejects.toBeInstanceOf(
      AdminNotFoundError,
    );

    expect(userUpdate).not.toHaveBeenCalled();
    expect(sessionDeleteMany).not.toHaveBeenCalled();
    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('refuses an account that is not an administrator, and changes nothing', async () => {
    userFindUnique.mockResolvedValue({
      id: 'customer-id',
      email: 'admin@example.com',
      roles: [{ role: 'CUSTOMER' }, { role: 'HOME_CHEF' }],
    });

    await expect(resetAdminPassword(deps, input)).rejects.toBeInstanceOf(
      NotAnAdminError,
    );

    expect(userUpdate).not.toHaveBeenCalled();
    expect(sessionDeleteMany).not.toHaveBeenCalled();
    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('does not swallow a failure to write the audit entry', async () => {
    auditRecord.mockRejectedValue(new Error('audit failed'));

    await expect(resetAdminPassword(deps, input)).rejects.toThrow('audit failed');
  });
});