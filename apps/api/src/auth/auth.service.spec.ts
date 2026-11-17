import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService, INVALID_LOGIN_MESSAGE } from './auth.service.js';
import { PasswordService } from './password.service.js';
import type { SessionsService } from './sessions.service.js';

describe('AuthService.login', () => {
  const passwords = new PasswordService();
  const findUnique = vi.fn();
  const createSession = vi.fn();
  let service: AuthService;
  let userHash: string;

  const dto = { email: 'ada@example.com', password: 'correct-password-123' };

  beforeAll(async () => {
    userHash = await passwords.hash('correct-password-123');
  });

  function storedUser(overrides: Record<string, unknown> = {}) {
    return {
      id: 'u1',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Obi',
      passwordHash: userHash,
      status: 'ACTIVE',
      roles: [{ role: 'CUSTOMER' }],
      ...overrides,
    };
  }

  beforeEach(() => {
    findUnique.mockReset();
    createSession.mockReset();
    createSession.mockResolvedValue({
      token: 'session-token',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    });
    const prisma = { user: { findUnique } } as unknown as PrismaService;
    const sessions = { create: createSession } as unknown as SessionsService;
    service = new AuthService(prisma, passwords, sessions);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The message a failed login produces, or "no error" if it wrongly succeeded.
  async function failureMessage(
    input: { email: string; password: string },
  ): Promise<string> {
    try {
      await service.login(input);
      return 'no error';
    } catch (error) {
      return (error as Error).message;
    }
  }

  it('creates a session and returns the user without the password hash', async () => {
    findUnique.mockResolvedValue(storedUser());

    const result = await service.login(dto, {
      userAgent: 'TestBrowser/1.0',
      ipAddress: '203.0.113.9',
    });

    expect(result.token).toBe('session-token');
    expect(result.user).toEqual({
      id: 'u1',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Obi',
      roles: ['CUSTOMER'],
    });
    expect(JSON.stringify(result)).not.toContain('argon2id');
    expect(createSession).toHaveBeenCalledWith('u1', {
      userAgent: 'TestBrowser/1.0',
      ipAddress: '203.0.113.9',
    });
  });

  it('rejects an unknown email but still does a password check', async () => {
    findUnique.mockResolvedValue(null);
    const verifySpy = vi.spyOn(passwords, 'verify');

    await expect(service.login(dto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('rejects a wrong password and creates no session', async () => {
    findUnique.mockResolvedValue(storedUser());

    await expect(
      service.login({ ...dto, password: 'wrong-password-123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(createSession).not.toHaveBeenCalled();
  });

  it('rejects a suspended account even with the correct password', async () => {
    findUnique.mockResolvedValue(storedUser({ status: 'SUSPENDED' }));

    await expect(service.login(dto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(createSession).not.toHaveBeenCalled();
  });

  it('uses the identical message for every kind of failure', async () => {
    findUnique.mockResolvedValue(null);
    const unknownEmail = await failureMessage(dto);

    findUnique.mockResolvedValue(storedUser());
    const wrongPassword = await failureMessage({
      ...dto,
      password: 'wrong-password-123',
    });

    findUnique.mockResolvedValue(storedUser({ status: 'SUSPENDED' }));
    const suspended = await failureMessage(dto);

    expect(unknownEmail).toBe(INVALID_LOGIN_MESSAGE);
    expect(wrongPassword).toBe(INVALID_LOGIN_MESSAGE);
    expect(suspended).toBe(INVALID_LOGIN_MESSAGE);
  });
});
