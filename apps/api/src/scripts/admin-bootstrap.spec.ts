import type { AuditService } from '../audit/audit.service.js';
import { PasswordService } from '../auth/password.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  AdminAlreadyExistsError,
  createAdminAccount,
  describeDatabaseTarget,
  needsProductionConfirmation,
  validateAdminInput,
} from './admin-bootstrap.js';

const valid = {
  email: 'admin@example.com',
  firstName: 'Ada',
  lastName: 'Admin',
  password: 'a-long-enough-passphrase',
};

describe('validateAdminInput', () => {
  it('accepts a valid input', () => {
    expect(validateAdminInput(valid)).toEqual([]);
  });

  it('rejects a password shorter than 14 characters', () => {
    expect(validateAdminInput({ ...valid, password: 'a'.repeat(13) })).not.toEqual([]);
  });

  it('accepts a password of exactly 14 characters', () => {
    expect(validateAdminInput({ ...valid, password: 'a'.repeat(14) })).toEqual([]);
  });

  it('rejects a password longer than 128 characters', () => {
    expect(validateAdminInput({ ...valid, password: 'a'.repeat(129) })).not.toEqual([]);
  });

  it('rejects a password that is the email address', () => {
    const email = 'administrator-account@example.com';

    expect(
      validateAdminInput({ ...valid, email, password: email.toUpperCase() }),
    ).not.toEqual([]);
  });

  it('rejects an invalid email', () => {
    expect(validateAdminInput({ ...valid, email: 'not-an-email' })).not.toEqual([]);
  });

  it('rejects empty names', () => {
    expect(validateAdminInput({ ...valid, firstName: '   ' })).not.toEqual([]);
    expect(validateAdminInput({ ...valid, lastName: '' })).not.toEqual([]);
  });
});

describe('describeDatabaseTarget', () => {
  it('recognises localhost as local', () => {
    expect(
      describeDatabaseTarget('postgresql://u:p@localhost:5432/dev').isLocal,
    ).toBe(true);
  });

  it('recognises 127.0.0.1 as local', () => {
    expect(
      describeDatabaseTarget('postgresql://u:p@127.0.0.1:5432/dev').isLocal,
    ).toBe(true);
  });

  it('treats any other host as not local', () => {
    const target = describeDatabaseTarget('postgresql://u:p@db.example.com:5432/app');

    expect(target).toEqual({ host: 'db.example.com', name: 'app', isLocal: false });
  });

  it('treats an unreadable address as not local', () => {
    expect(describeDatabaseTarget('not a url')).toEqual({
      host: 'unknown',
      name: 'unknown',
      isLocal: false,
    });
  });

  it('never includes the user name or password', () => {
    const target = describeDatabaseTarget(
      'postgresql://someone:SuperSecret@db.example.com:5432/app',
    );

    expect(JSON.stringify(target)).not.toContain('SuperSecret');
    expect(JSON.stringify(target)).not.toContain('someone');
  });
});

describe('needsProductionConfirmation', () => {
  const local = { host: 'localhost', name: 'dev', isLocal: true };
  const remote = { host: 'db.example.com', name: 'app', isLocal: false };

  it('asks when NODE_ENV is production, even for a local database', () => {
    expect(needsProductionConfirmation('production', local)).toBe(true);
  });

  it('asks when the database is not local, even in development', () => {
    expect(needsProductionConfirmation('development', remote)).toBe(true);
  });

  it('does not ask for a local database in development', () => {
    expect(needsProductionConfirmation('development', local)).toBe(false);
    expect(needsProductionConfirmation(undefined, local)).toBe(false);
  });
});

describe('createAdminAccount', () => {
  const userCreate = vi.fn();
  const auditRecord = vi.fn();
  const tx = { user: { create: userCreate } };
  const transaction = vi.fn(async (work: (handle: typeof tx) => unknown) => work(tx));
  const passwords = new PasswordService();

  const deps = {
    prisma: { $transaction: transaction } as unknown as PrismaService,
    passwords,
    audit: { record: auditRecord } as unknown as AuditService,
  };

  beforeEach(() => {
    userCreate.mockReset();
    auditRecord.mockReset();
    userCreate.mockResolvedValue({ id: 'new-id', email: 'admin@example.com' });
    auditRecord.mockResolvedValue(undefined);
  });

  it('creates an account with only the ADMIN role, a verified email and a hashed password', async () => {
    await createAdminAccount(deps, valid);

    const data = userCreate.mock.calls[0][0].data;
    expect(data.roles).toEqual({ create: { role: 'ADMIN' } });
    expect(data.emailVerifiedAt).toBeInstanceOf(Date);
    expect(data.passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(data)).not.toContain(valid.password);
  });

  it('lowercases and trims the email and the names', async () => {
    await createAdminAccount(deps, {
      ...valid,
      email: '  Admin@Example.COM ',
      firstName: ' Ada ',
    });

    const data = userCreate.mock.calls[0][0].data;
    expect(data.email).toBe('admin@example.com');
    expect(data.firstName).toBe('Ada');
  });

  it('records an audit entry inside the same transaction, with no actor and no secrets', async () => {
    await createAdminAccount(deps, valid);

    expect(auditRecord).toHaveBeenCalledTimes(1);
    const [entry, writer] = auditRecord.mock.calls[0];
    expect(entry).toMatchObject({
      actorId: null,
      action: 'admin.created',
      targetType: 'user',
      targetId: 'new-id',
    });
    expect(writer).toBe(tx);
    expect(JSON.stringify(entry)).not.toContain(valid.password);
  });

  it('reports a duplicate email and writes no audit entry', async () => {
    userCreate.mockRejectedValue({ code: 'P2002' });

    await expect(createAdminAccount(deps, valid)).rejects.toBeInstanceOf(
      AdminAlreadyExistsError,
    );

    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('does not swallow a failure to write the audit entry', async () => {
    auditRecord.mockRejectedValue(new Error('audit failed'));

    await expect(createAdminAccount(deps, valid)).rejects.toThrow('audit failed');
  });
});