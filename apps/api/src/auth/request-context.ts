import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import type { SessionUser } from '@maxi/shared';

interface RequestStore {
  user: SessionUser | null;
}

const storage = new AsyncLocalStorage<RequestStore>();

/** Express middleware: every request gets its own store, so services know who is acting without passing it around. */
export function requestContextMiddleware(_req: Request, _res: Response, next: NextFunction): void {
  storage.run({ user: null }, next);
}

/** Called by the auth guard once the session has been verified. */
export function setCurrentUser(user: SessionUser): void {
  const store = storage.getStore();
  if (store) store.user = user;
}

/** The person making the current request (null outside a request or before the guard ran). */
export function currentUser(): SessionUser | null {
  return storage.getStore()?.user ?? null;
}
