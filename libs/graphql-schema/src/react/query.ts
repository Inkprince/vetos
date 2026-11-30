import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { QueryClient } from '@tanstack/react-query';
import { GraphQLRequestError } from '../client';

// No 'use client' here: server components build the same client and keys when they prefetch.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- variables are contravariant, so no concrete type accepts every document
export type AnyDocument<TData = any> = TypedDocumentNode<TData, any>;

/** Retrying cannot fix a rejected request; it can fix a dropped connection. */
export const shouldRetry = (count: number, error: unknown): boolean =>
  count < 2 &&
  error instanceof GraphQLRequestError &&
  ['NETWORK_ERROR', 'INTERNAL_ERROR'].includes(error.code);

export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 10 * 60_000,
        retry: shouldRetry,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });

export function operationName(document: AnyDocument): string {
  for (const d of document.definitions)
    if (d.kind === 'OperationDefinition' && d.name) return d.name.value;
  return 'anonymous';
}

export const gqlKey = (document: AnyDocument, variables?: unknown): readonly unknown[] =>
  variables === undefined ? [operationName(document)] : [operationName(document), variables];
