'use client';
import { GraphQLRequestError } from '@vetos/graphql-schema';
import { Alert, Button, EmptyState, LoadingState } from '@vetos/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

interface QueryLike<T> {
  data: T | undefined;
  error: Error | null;
  refetch: () => unknown;
}

export function QueryBoundary<T>({
  query,
  children,
}: {
  query: QueryLike<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (!query.error) return <LoadingState />;
  if (query.error instanceof GraphQLRequestError && query.error.code === 'NOT_FOUND') {
    return (
      <EmptyState
        title="We could not find that"
        action={<TextLink href="/home">Go to the home page</TextLink>}
      >
        It may have been removed.
      </EmptyState>
    );
  }
  return (
    <Alert
      tone="bad"
      title="This could not be loaded"
      action={
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      }
    >
      {query.error.message}
    </Alert>
  );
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
