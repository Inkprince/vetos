'use client';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import {
  QueryClient,
  QueryClientProvider,
  type UseQueryResult,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { type ReactNode, createContext, useContext, useState } from 'react';
import { GraphQLRequestError } from '../client';

export type Requester = <TData, TVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  variables: TVariables,
  signal?: AbortSignal,
) => Promise<TData>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- variables are contravariant, so no concrete type accepts every document
type AnyDocument<TData = any> = TypedDocumentNode<TData, any>;

const RequesterContext = createContext<Requester | null>(null);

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

export function GqlProvider({
  request,
  client,
  children,
}: {
  request: Requester;
  client?: QueryClient;
  children: ReactNode;
}) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  return (
    <RequesterContext.Provider value={request}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </RequesterContext.Provider>
  );
}

export function useRequester(): Requester {
  const request = useContext(RequesterContext);
  if (!request) throw new Error('useRequester must be used inside GqlProvider');
  return request;
}

export function operationName(document: AnyDocument): string {
  for (const d of document.definitions)
    if (d.kind === 'OperationDefinition' && d.name) return d.name.value;
  return 'anonymous';
}

export const gqlKey = (document: AnyDocument, variables?: unknown): readonly unknown[] =>
  variables === undefined ? [operationName(document)] : [operationName(document), variables];

export interface GqlQueryOptions {
  enabled?: boolean;
  refetchInterval?: number | false;
  /** Keeps the last page on screen while the next one loads. */
  keepPrevious?: boolean;
}

export function useGqlQuery<TData, TVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  variables: TVariables,
  options: GqlQueryOptions = {},
): UseQueryResult<TData, Error> {
  const request = useRequester();
  return useQuery<TData, Error>({
    queryKey: gqlKey(document, variables),
    queryFn: ({ signal }) => request(document, variables, signal),
    ...(options.enabled !== undefined ? { enabled: options.enabled } : {}),
    ...(options.refetchInterval !== undefined ? { refetchInterval: options.refetchInterval } : {}),
    ...(options.keepPrevious ? { placeholderData: keepPreviousData } : {}),
  });
}

export interface GqlMutationOptions<TData, TVariables> {
  /** Operations whose cached results this mutation makes stale. */
  invalidates?: readonly AnyDocument[];
  /** Updates the cache at once and returns how to undo it if the server says no. */
  optimistic?: (client: QueryClient, variables: TVariables) => (() => void) | undefined;
  onSuccess?: (data: TData, variables: TVariables) => void;
  onError?: (error: Error) => void;
}

export function useGqlMutation<TData, TVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  options: GqlMutationOptions<TData, TVariables> = {},
) {
  const request = useRequester();
  const client = useQueryClient();
  const refresh = () =>
    Promise.all(
      (options.invalidates ?? []).map((d) => client.invalidateQueries({ queryKey: gqlKey(d) })),
    );
  return useMutation<TData, Error, TVariables, (() => void) | undefined>({
    mutationFn: (variables) => request(document, variables),
    onMutate: async (variables) => {
      if (!options.optimistic) return undefined;
      // A refetch already in flight would overwrite the optimistic value.
      await Promise.all(
        (options.invalidates ?? []).map((d) => client.cancelQueries({ queryKey: gqlKey(d) })),
      );
      return options.optimistic(client, variables);
    },
    onError: (error, _variables, undo) => {
      undo?.();
      options.onError?.(error);
    },
    onSuccess: (data, variables) => options.onSuccess?.(data, variables),
    onSettled: refresh,
  });
}

/** Applies `update` to every cached result of a query, and returns a function that restores them. */
export function patchQueries<TData>(
  client: QueryClient,
  document: AnyDocument<TData>,
  update: (data: TData) => TData,
): () => void {
  const snapshot = client.getQueriesData<TData>({ queryKey: gqlKey(document) });
  client.setQueriesData<TData>({ queryKey: gqlKey(document) }, (d) => (d ? update(d) : d));
  return () => {
    for (const [key, data] of snapshot) client.setQueryData(key, data);
  };
}

interface FormLike {
  setError: (
    field: never,
    error: { type: string; message: string },
    options?: { shouldFocus?: boolean },
  ) => void;
}

/**
 * Shows server validation beside the matching fields. Returns a message for the form as a whole when
 * the problem does not belong to a field this form has.
 */
export function applyServerErrors(
  error: unknown,
  form: FormLike,
  fields: readonly string[],
): string | null {
  if (!(error instanceof GraphQLRequestError)) return 'Something went wrong. Please try again.';
  const known = error.validationErrors.filter((e) => fields.includes(e.field));
  known.forEach((e, i) =>
    form.setError(
      e.field as never,
      { type: 'server', message: e.message },
      { shouldFocus: i === 0 },
    ),
  );
  if (known.length > 0 && known.length === error.validationErrors.length) return null;
  return error.validationErrors.find((e) => !fields.includes(e.field))?.message ?? error.message;
}
