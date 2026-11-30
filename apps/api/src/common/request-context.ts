import { AsyncLocalStorage } from 'node:async_hooks';
import type { AuthUser } from '@vetos/auth';
import { AppError } from '@vetos/utils';

interface Store {
  requestId: string;
  user: AuthUser | null;
}

const als = new AsyncLocalStorage<Store>();

/** The caller of the current request. Background jobs have none and act as the system. */
export const requestContext = {
  run: <T>(store: Store, fn: () => T): T => als.run(store, fn),
  get requestId(): string | null {
    return als.getStore()?.requestId ?? null;
  },
  get user(): AuthUser | null {
    return als.getStore()?.user ?? null;
  },
  requireUser(): AuthUser {
    const user = als.getStore()?.user;
    if (!user) throw AppError.unauthenticated();
    return user;
  },
};
