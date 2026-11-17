import type { Request, Response } from 'express';
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  extractSessionToken,
  setSessionCookie,
} from './session-cookie.js';

function fakeResponse() {
  return { cookie: vi.fn(), clearCookie: vi.fn() };
}

function fakeRequest(parts: {
  cookies?: Record<string, unknown>;
  authorization?: string;
}): Request {
  return {
    cookies: parts.cookies,
    headers: { authorization: parts.authorization },
  } as unknown as Request;
}

describe('session cookie helpers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sets an HttpOnly, SameSite=Lax cookie that expires with the session', () => {
    const res = fakeResponse();
    const expiresAt = new Date('2030-01-01T00:00:00.000Z');

    setSessionCookie(res as unknown as Response, 'tok', expiresAt);

    expect(res.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'tok',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        expires: expiresAt,
      }),
    );
  });

  it('marks the cookie Secure in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = fakeResponse();

    setSessionCookie(res as unknown as Response, 'tok', new Date());

    expect(res.cookie.mock.calls[0][2].secure).toBe(true);
  });

  it('does not require HTTPS outside production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const res = fakeResponse();

    setSessionCookie(res as unknown as Response, 'tok', new Date());

    expect(res.cookie.mock.calls[0][2].secure).toBe(false);
  });

  it('clears the cookie using the same options it was set with', () => {
    const res = fakeResponse();

    clearSessionCookie(res as unknown as Response);

    expect(res.clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/' }),
    );
  });

  it('reads the token from the cookie', () => {
    const req = fakeRequest({ cookies: { [SESSION_COOKIE_NAME]: 'cookie-token' } });

    expect(extractSessionToken(req)).toBe('cookie-token');
  });

  it('reads the token from a Bearer header', () => {
    const req = fakeRequest({ authorization: 'Bearer header-token' });

    expect(extractSessionToken(req)).toBe('header-token');
  });

  it('prefers the cookie when both are present', () => {
    const req = fakeRequest({
      cookies: { [SESSION_COOKIE_NAME]: 'cookie-token' },
      authorization: 'Bearer header-token',
    });

    expect(extractSessionToken(req)).toBe('cookie-token');
  });

  it('returns undefined when there is no token', () => {
    expect(extractSessionToken(fakeRequest({}))).toBeUndefined();
    expect(extractSessionToken(fakeRequest({ cookies: {} }))).toBeUndefined();
  });

  it('ignores other authorization schemes and empty Bearer values', () => {
    expect(
      extractSessionToken(fakeRequest({ authorization: 'Basic dXNlcjpwYXNz' })),
    ).toBeUndefined();
    expect(
      extractSessionToken(fakeRequest({ authorization: 'Bearer    ' })),
    ).toBeUndefined();
  });
});
