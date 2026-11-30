// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GraphQLRequestError,
  MarkThreadReadDocument,
  MeDocument,
  PatientsDocument,
} from '../index';
import {
  GqlProvider,
  applyServerErrors,
  createQueryClient,
  gqlKey,
  patchQueries,
  shouldRetry,
  useGqlMutation,
  useGqlQuery,
  useRequester,
} from './index';

afterEach(cleanup);

const setup = (request: any) => {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <GqlProvider request={request} client={client}>
      {children}
    </GqlProvider>
  );
  return { client, wrapper };
};

describe('queries', () => {
  it('loads once and serves repeat visits from cache', async () => {
    const request = vi.fn(async () => ({ me: { id: '1' } }));
    const { wrapper } = setup(request);
    const first = renderHook(
      () => useGqlQuery(MeDocument, {}, { refetchInterval: false, keepPrevious: true }),
      { wrapper },
    );
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    renderHook(() => useGqlQuery(MeDocument, {}), { wrapper });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('waits until enabled', () => {
    const request = vi.fn();
    const { wrapper } = setup(request);
    renderHook(() => useGqlQuery(MeDocument, {}, { enabled: false }), { wrapper });
    expect(request).not.toHaveBeenCalled();
  });

  it('keys by operation and variables', () => {
    expect(gqlKey(MeDocument)).toEqual(['Me']);
    expect(gqlKey(PatientsDocument, { search: 'a' })).toEqual(['Patients', { search: 'a' }]);
  });

  it('retries only what a retry can fix', () => {
    const e = (code: string) => new GraphQLRequestError('x', code);
    expect([
      shouldRetry(0, e('NETWORK_ERROR')),
      shouldRetry(2, e('NETWORK_ERROR')),
      shouldRetry(0, e('FORBIDDEN')),
      shouldRetry(0, new Error()),
    ]).toEqual([true, false, false, false]);
  });

  it('needs its provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useRequester())).toThrow('GqlProvider');
  });
});

describe('mutations', () => {
  it('shows the change at once and refreshes after', async () => {
    let finish: (v: unknown) => void = () => undefined;
    const request = vi.fn((doc: unknown) =>
      doc === MeDocument
        ? Promise.resolve({ me: { name: 'server' } })
        : new Promise((r) => (finish = r)),
    );
    const { client, wrapper } = setup(request);
    const onSuccess = vi.fn();
    const q = renderHook(() => useGqlQuery(MeDocument, {}), { wrapper });
    await waitFor(() => expect(q.result.current.isSuccess).toBe(true));
    const m = renderHook(
      () =>
        useGqlMutation(MarkThreadReadDocument, {
          invalidates: [MeDocument],
          onSuccess,
          optimistic: (c) =>
            patchQueries(c, MeDocument, (d) => ({ me: { ...d.me, name: 'optimistic' } })),
        }),
      { wrapper },
    );
    act(() => m.result.current.mutate({ id: '1' }));
    await waitFor(() =>
      expect((client.getQueryData(gqlKey(MeDocument, {})) as any).me.name).toBe('optimistic'),
    );
    await act(async () => finish({ markThreadRead: true }));
    await waitFor(() =>
      expect((client.getQueryData(gqlKey(MeDocument, {})) as any).me.name).toBe('server'),
    );
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it('puts things back when the server refuses', async () => {
    const request = vi.fn((doc: unknown) =>
      doc === MeDocument
        ? Promise.resolve({ me: { name: 'server' } })
        : Promise.reject(new GraphQLRequestError('No', 'FORBIDDEN')),
    );
    const { client, wrapper } = setup(request);
    client.setQueryData(gqlKey(MeDocument, {}), { me: { name: 'before' } });
    const onError = vi.fn();
    const m = renderHook(
      () =>
        useGqlMutation(MarkThreadReadDocument, {
          onError,
          optimistic: (c) =>
            patchQueries(c, MeDocument, (d) => ({ me: { ...d.me, name: 'optimistic' } })),
        }),
      { wrapper },
    );
    act(() => m.result.current.mutate({ id: '1' }));
    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect((client.getQueryData(gqlKey(MeDocument, {})) as any).me.name).toBe('before');
  });
});

describe('applyServerErrors', () => {
  const form = () => ({ setError: vi.fn() });
  it('places errors on fields and reports the rest', () => {
    const f = form();
    const err = new GraphQLRequestError('Bad', 'VALIDATION_ERROR', [
      { field: 'startTime', message: 'Taken' },
    ]);
    expect(applyServerErrors(err, f, ['startTime'])).toBeNull();
    expect(f.setError).toHaveBeenCalledWith(
      'startTime',
      { type: 'server', message: 'Taken' },
      { shouldFocus: true },
    );
    expect(applyServerErrors(err, form(), ['other'])).toBe('Taken');
    expect(applyServerErrors(new GraphQLRequestError('Denied', 'FORBIDDEN'), form(), [])).toBe(
      'Denied',
    );
    expect(applyServerErrors(new Error('x'), form(), [])).toContain('Something went wrong');
  });
});
