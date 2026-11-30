import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { print } from 'graphql';

export interface FieldIssue {
  field: string;
  message: string;
}

/** A GraphQL failure with the API's machine-readable code and field errors. */
export class GraphQLRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly validationErrors: FieldIssue[] = [],
    readonly status = 200,
  ) {
    super(message);
    this.name = 'GraphQLRequestError';
  }
}

export interface RequestOptions {
  url: string;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

interface Payload<T> {
  data?: T | null;
  errors?: { message: string; extensions?: { code?: string; validationErrors?: FieldIssue[] } }[];
}

const OFFLINE = 'We could not reach VetOS. Check your connection and try again.';

/** Sends one typed operation. Throws GraphQLRequestError for every failure, including the network. */
export async function request<TData, TVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  variables: TVariables,
  options: RequestOptions,
): Promise<TData> {
  const definition = document.definitions.find((d) => d.kind === 'OperationDefinition');
  const operationName = definition && 'name' in definition ? definition.name?.value : undefined;
  const init: RequestInit = {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...options.headers },
    body: JSON.stringify({ query: print(document), variables, operationName }),
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
  };
  let response: Response;
  let payload: Payload<TData>;
  try {
    response = await (options.fetch ?? fetch)(options.url, init);
    payload = (await response.json()) as Payload<TData>;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new GraphQLRequestError(OFFLINE, 'NETWORK_ERROR', [], 0);
  }
  const error = payload.errors?.[0];
  if (error) {
    throw new GraphQLRequestError(
      error.message,
      error.extensions?.code ?? 'INTERNAL_ERROR',
      error.extensions?.validationErrors ?? [],
      response.status,
    );
  }
  if (!payload.data) throw new GraphQLRequestError(OFFLINE, 'INTERNAL_ERROR', [], response.status);
  return payload.data;
}

export const readCookie = (cookies: string, name: string): string | null => {
  for (const part of cookies.split('; ')) {
    const at = part.indexOf('=');
    if (part.slice(0, at) === name) return decodeURIComponent(part.slice(at + 1));
  }
  return null;
};

/** Finds the CSRF cookie whichever prefix the environment gave it. */
export const csrfToken = (cookies: string, app: 'web' | 'portal'): string =>
  readCookie(cookies, `__Host-vetos_${app}_csrf`) ?? readCookie(cookies, `vetos_${app}_csrf`) ?? '';

/** Browser client: same-origin, cookie session, CSRF header. */
export const createBrowserClient =
  (app: 'web' | 'portal') =>
  async <TData, TVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    variables: TVariables,
    signal?: AbortSignal,
  ): Promise<TData> => {
    try {
      return await request(document, variables, {
        url: '/api/graphql',
        headers: { 'x-csrf-token': csrfToken(globalThis.document.cookie, app) },
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (error instanceof GraphQLRequestError && error.code === 'UNAUTHENTICATED') {
        const { pathname, search } = globalThis.location;
        globalThis.location.assign(`/login?returnTo=${encodeURIComponent(pathname + search)}`);
      }
      throw error;
    }
  };
