import type { CookieOptions, Request } from 'express';

export const SESSION_COOKIE = 'maxi_session';

/** Reads one cookie from the raw `Cookie` header (no extra dependency needed). */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * The session cookie: not readable by scripts (HttpOnly), never sent from another site (SameSite=Strict).
 * `Secure` is added only when the request came over https (the shop LAN uses plain http, where Secure cookies would not work).
 */
export function sessionCookieOptions(req: Request, maxAgeMs: number): CookieOptions {
  const https = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return { httpOnly: true, sameSite: 'strict', secure: https, path: '/', maxAge: maxAgeMs };
}
