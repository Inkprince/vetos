import { useSyncExternalStore } from 'react';
import { vi } from 'vitest';

/** A tiny in-memory router, so screens that keep state in the address behave as they do in a browser. */
let current = new URL('http://localhost/');
const listeners = new Set<() => void>();
const go = (href: string) => {
  current = new URL(href, current);
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const router = {
  push: vi.fn((href: string) => go(href)),
  replace: vi.fn((href: string) => go(href)),
  refresh: vi.fn(),
  back: vi.fn(),
  prefetch: vi.fn(),
};
export const visit = (href: string) => go(href);
export const address = () => `${current.pathname}${current.search}`;
export const resetNavigation = () => {
  current = new URL('http://localhost/');
  for (const f of Object.values(router)) f.mockClear();
};

const useHref = () =>
  useSyncExternalStore(
    subscribe,
    () => current.href,
    () => current.href,
  );
let params = new URLSearchParams();
let paramsFor = '';

export const navigationMock = {
  useRouter: () => router,
  usePathname: () => new URL(useHref()).pathname,
  useSearchParams: () => {
    const href = useHref();
    // Next returns the same object until the address changes; effects rely on that.
    if (paramsFor !== href) {
      params = new URL(href).searchParams;
      paramsFor = href;
    }
    return params;
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
};
