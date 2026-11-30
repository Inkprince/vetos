'use client';
import { GraphQLRequestError } from '@vetos/graphql-schema';
import { Alert, Button, EmptyState, LoadingState } from '@vetos/ui';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useState } from 'react';

interface QueryLike<T> {
  data: T | undefined;
  error: Error | null;
  isPending: boolean;
  refetch: () => unknown;
}

/** Loading, refused, failed and ready, handled the same way on every screen. */
export function QueryBoundary<T>({
  query,
  loading,
  children,
}: {
  query: QueryLike<T>;
  loading?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.error) {
    const code = query.error instanceof GraphQLRequestError ? query.error.code : 'INTERNAL_ERROR';
    if (code === 'NOT_FOUND') {
      return (
        <EmptyState
          title="We could not find that"
          action={
            <Link href="/" className="font-semibold text-brand-ink underline underline-offset-4">
              Go to Today
            </Link>
          }
        >
          It may have been removed, or it belongs to another clinic.
        </EmptyState>
      );
    }
    return (
      <Alert
        tone="bad"
        title={code === 'FORBIDDEN' ? 'You do not have access to this' : 'This could not be loaded'}
        action={
          code === 'FORBIDDEN' ? undefined : (
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              Try again
            </Button>
          )
        }
      >
        {query.error.message}
      </Alert>
    );
  }
  return loading ?? <LoadingState />;
}

/** Search, filters, tabs and cursors live in the address, so a view can be shared and bookmarked. */
export function useUrlState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const set = useCallback(
    (patch: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, router, pathname],
  );
  return { get: (key: string) => params.get(key), set };
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** Cursor paging kept in the address. */
export function useCursorPaging(pageSize = 25) {
  const { get, set } = useUrlState();
  const after = get('after');
  const before = get('before');
  const pagination = before
    ? { last: pageSize, before }
    : { first: pageSize, ...(after ? { after } : {}) };
  return {
    pagination,
    controls: (
      info: {
        hasNextPage: boolean;
        hasPreviousPage: boolean;
        startCursor: string | null;
        endCursor: string | null;
      },
      totalCount: number,
    ) => ({
      totalCount,
      hasNext: info.hasNextPage,
      hasPrevious: info.hasPreviousPage,
      onNext: () => set({ after: info.endCursor, before: null }),
      onPrevious: () => set({ before: info.startCursor, after: null }),
    }),
  };
}

export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="font-semibold text-brand-ink underline-offset-4 hover:underline">
    {children}
  </Link>
);

export const BackLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="text-ink-2 underline-offset-4 hover:underline">
    ← {children}
  </Link>
);

export const errorMessage = (error: unknown): string =>
  error instanceof GraphQLRequestError ? error.message : 'Something went wrong. Please try again.';
