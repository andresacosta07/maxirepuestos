import { createHash, createHmac, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getAuthSecret } from '../config';

const BCRYPT_COST = 10;

/**
 * A PIN has only a few thousand possibilities, so it is protected twice:
 * first mixed with a server secret (AUTH_SECRET, not in the database), then hashed with bcrypt (slow on purpose).
 * A copy of the database alone is not enough to try PINs offline.
 */
const mix = (pin: string): string => createHmac('sha256', getAuthSecret()).update(pin).digest('hex');

export const hashPin = (pin: string): Promise<string> => bcrypt.hash(mix(pin), BCRYPT_COST);

export const verifyPin = (pin: string, hash: string): Promise<boolean> => bcrypt.compare(mix(pin), hash);

let dummyHash: Promise<string> | undefined;

/** Takes as long as a real check: used when the user does not exist so the response time does not reveal it. */
export async function fakeVerifyPin(pin: string): Promise<void> {
  dummyHash ??= hashPin('0000');
  await verifyPin(pin, await dummyHash);
}

/** A random session token (sent to the browser) and the SHA-256 that is stored in the database. */
export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
