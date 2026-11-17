import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import {
  AUTH_REQUIRED_MESSAGE,
  SessionAuthGuard,
  type AuthenticatedRequest,
} from './session-auth.guard.js';
import type { SessionsService } from './sessions.service.js';

describe('SessionAuthGuard', () => {
  const validate = vi.fn();
  let guard: SessionAuthGuard;

  const user = {
    id: 'u1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Obi',
    roles: ['CUSTOMER'],
  };

  function contextFor(parts: {
    cookies?: Record<string, unknown>;
    authorization?: string;
  }) {
    const request = {
      cookies: parts.cookies,
      headers: { authorization: parts.authorization },
    } as unknown as AuthenticatedRequest;
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { request, context };
  }

  beforeEach(() => {
    validate.mockReset();
    guard = new SessionAuthGuard({ validate } as unknown as SessionsService);
  });

  it('lets a valid cookie session through and attaches the user', async () => {
    validate.mockResolvedValue({ sessionId: 's1', user });
    const { request, context } = contextFor({
      cookies: { salekfeg_session: 'good-token' },
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(validate).toHaveBeenCalledWith('good-token');
    expect(request.user).toEqual(user);
    expect(request.sessionId).toBe('s1');
  });

  it('lets a valid Bearer token through', async () => {
    validate.mockResolvedValue({ sessionId: 's1', user });
    const { context } = contextFor({ authorization: 'Bearer mobile-token' });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(validate).toHaveBeenCalledWith('mobile-token');
  });

  it('rejects a request with no token without touching the database', async () => {
    const { context } = contextFor({});

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(validate).not.toHaveBeenCalled();
  });

  it('rejects a token that is not valid', async () => {
    validate.mockResolvedValue(null);
    const { context } = contextFor({
      cookies: { salekfeg_session: 'bad-token' },
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('uses the identical message whether the token is missing or invalid', async () => {
    validate.mockResolvedValue(null);

    const missing = await contextFor({}).context;
    const invalid = await contextFor({
      cookies: { salekfeg_session: 'bad-token' },
    }).context;

    const messageOf = async (context: ExecutionContext) => {
      try {
        await guard.canActivate(context);
        return 'no error';
      } catch (error) {
        return (error as Error).message;
      }
    };

    expect(await messageOf(missing)).toBe(AUTH_REQUIRED_MESSAGE);
    expect(await messageOf(invalid)).toBe(AUTH_REQUIRED_MESSAGE);
  });
});
