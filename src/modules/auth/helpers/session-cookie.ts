import type { Request } from 'express';

export const sessionCookie = 'vortex_session';

export function readSessionToken(request: Request): string | undefined {
  const token: unknown = request.cookies[sessionCookie];
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? token
    : undefined;
}
