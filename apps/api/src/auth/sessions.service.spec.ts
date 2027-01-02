import { SessionsService, SESSION_LIFETIME_MS, hashToken } from './sessions.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('SessionsService', () => {
  const create = vi.fn();
  const findUnique = vi.fn();
  const update = vi.fn();
  const deleteMany = vi.fn();
  let service: SessionsService;

  const activeUser = {
    id: 'u1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Obi',
    passwordHash: '$argon2id$should-never-leave-the-service',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }, { role: 'HOME_CHEF' }],
  };

  function storedSession(overrides: Record<string, unknown> = {}) {
    return {
      id: 's1',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastUsedAt: new Date(),
      user: activeUser,
      ...overrides,
    };
  }

  beforeEach(() => {
    create.mockReset();
    findUnique.mockReset();
    update.mockReset();
    deleteMany.mockReset();
    const prisma = {
      session: { create, findUnique, update, deleteMany },
    } as unknown as PrismaService;
    service = new SessionsService(prisma);
  });

  it('creates a session and stores only the hash of the token', async () => {
    const { token, expiresAt } = await service.create('u1', {
      userAgent: 'TestBrowser/1.0',
      ipAddress: '203.0.113.9',
    });

    const data = create.mock.calls[0][0].data;
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(data.tokenHash).toBe(hashToken(token));
    expect(data.tokenHash).not.toBe(token);
    expect(JSON.stringify(data)).not.toContain(token);
    expect(data.userId).toBe('u1');
    expect(data.userAgent).toBe('TestBrowser/1.0');
    expect(Math.abs(expiresAt.getTime() - (Date.now() + SESSION_LIFETIME_MS))).toBeLessThan(5000);
  });

  it('gives every session a different token', async () => {
    const first = await service.create('u1');
    const second = await service.create('u1');

    expect(first.token).not.toBe(second.token);
  });

  it('returns null for an unknown token', async () => {
    findUnique.mockResolvedValue(null);

    expect(await service.validate('unknown-token')).toBeNull();
  });

  it('looks sessions up by the hash of the token, never the token', async () => {
    findUnique.mockResolvedValue(null);

    await service.validate('some-token');

    expect(findUnique.mock.calls[0][0].where).toEqual({
      tokenHash: hashToken('some-token'),
    });
  });

  it('returns null and deletes the row for an expired session', async () => {
    findUnique.mockResolvedValue(
      storedSession({ expiresAt: new Date(Date.now() - 1000) }),
    );

    expect(await service.validate('token')).toBeNull();
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 's1' } });
  });

  it('returns null for a suspended user', async () => {
    findUnique.mockResolvedValue(
      storedSession({ user: { ...activeUser, status: 'SUSPENDED' } }),
    );

    expect(await service.validate('token')).toBeNull();
  });

  it('returns the user and roles but never the password hash', async () => {
    findUnique.mockResolvedValue(storedSession());

    const result = await service.validate('token');

    expect(result).toEqual({
      sessionId: 's1',
      twoFactorVerified: true,
      twoFactorPending: false,
      user: {
        id: 'u1',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Obi',
        roles: ['CUSTOMER', 'HOME_CHEF'],
      },
    });
    expect(JSON.stringify(result)).not.toContain('argon2id');
  });

  it('refreshes lastUsedAt when it is older than five minutes', async () => {
    findUnique.mockResolvedValue(
      storedSession({ lastUsedAt: new Date(Date.now() - 10 * 60 * 1000) }),
    );

    await service.validate('token');

    expect(update).toHaveBeenCalledTimes(1);
  });

  it('does not write to the database when lastUsedAt is recent', async () => {
    findUnique.mockResolvedValue(storedSession());

    await service.validate('token');

    expect(update).not.toHaveBeenCalled();
  });

  it('revokes a session by the hash of its token', async () => {
    await service.revoke('token');

    expect(deleteMany).toHaveBeenCalledWith({
      where: { tokenHash: hashToken('token') },
    });
  });

  it('revokes every session of a user', async () => {
    await service.revokeAllForUser('u1');

    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });
});
