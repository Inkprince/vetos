import 'server-only';
import {
  type ServerSession,
  loadWebAuthConfig,
  readSession,
  serverHeaders,
} from '@vetos/auth/next';
import { type MeQuery, MeDocument, request } from '@vetos/graphql-schema';
import { createQueryClient, gqlKey } from '@vetos/graphql-schema/react';
import { dehydrate } from '@tanstack/react-query';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';

export const getSession = cache(async (): Promise<ServerSession | null> =>
  readSession(await cookies(), loadWebAuthConfig('portal')),
);

export async function serverRequest<TData, TVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  variables: TVariables,
  signal?: AbortSignal,
): Promise<TData> {
  const config = loadWebAuthConfig('portal');
  return request(document, variables, {
    url: `${config.apiUrl}/graphql`,
    ...(signal ? { signal } : {}),
    headers: {
      ...serverHeaders(await getSession()),
      'user-agent': (await headers()).get('user-agent') ?? 'VetOS web',
    },
  });
}

export const getMe = cache(
  async (): Promise<MeQuery['me']> => (await serverRequest(MeDocument, {})).me,
);

interface Prefetch {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- any operation may be prefetched
  document: TypedDocumentNode<any, any>;
  variables: object;
}

/**
 * Loads data on the server so the first paint already has it. A failure is left for the browser to
 * retry and explain, rather than failing the whole page.
 */
export async function prefetch(...queries: Prefetch[]) {
  const client = createQueryClient();
  await Promise.all(
    queries.map(({ document, variables }) =>
      client.prefetchQuery({
        queryKey: gqlKey(document, variables),
        queryFn: () => serverRequest(document, variables),
        retry: false,
      }),
    ),
  );
  return dehydrate(client);
}
