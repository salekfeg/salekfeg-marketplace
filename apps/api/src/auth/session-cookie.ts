import type { CookieOptions, Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'salekfeg_session';

// Read at call time so tests can change NODE_ENV.
function baseOptions(): CookieOptions {
  return {
    httpOnly: true, // page scripts cannot read it
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    sameSite: 'lax', // not sent on cross-site POST requests
    path: '/',
  };
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...baseOptions(),
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, baseOptions());
}

// The website sends the token in the cookie. The future mobile app will send it
// in an "Authorization: Bearer ..." header. The cookie is checked first.
export function extractSessionToken(req: Request): string | undefined {
  const fromCookie: unknown = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof fromCookie === 'string' && fromCookie.length > 0) {
    return fromCookie;
  }

  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const fromHeader = header.slice('Bearer '.length).trim();
    if (fromHeader.length > 0) {
      return fromHeader;
    }
  }

  return undefined;
}
