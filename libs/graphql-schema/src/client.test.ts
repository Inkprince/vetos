// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GraphQLRequestError,
  MeDocument,
  createBrowserClient,
  csrfToken,
  readCookie,
  request,
} from './index';

const reply = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const call = (f: typeof fetch) => request(MeDocument, {}, { url: 'http://api', fetch: f });

afterEach(() => vi.unstubAllGlobals());

describe('request', () => {
  it('sends the named operation and returns data', async () => {
    const f = reply({ data: { me: { id: '1' } } });
    expect(await call(f)).toEqual({ me: { id: '1' } });
    const init = (f as any).mock.calls[0][1];
    expect(JSON.parse(init.body)).toMatchObject({
      operationName: 'Me',
      query: expect.stringContaining('query Me'),
    });
  });

  it('carries the code and field errors', async () => {
    const f = reply({
      errors: [
        {
          message: 'Bad',
          extensions: {
            code: 'VALIDATION_ERROR',
            validationErrors: [{ field: 'name', message: 'Bad' }],
          },
        },
      ],
    });
    await expect(call(f)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      validationErrors: [{ field: 'name', message: 'Bad' }],
    });
    await expect(call(reply({ errors: [{ message: 'x' }] }))).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
    await expect(call(reply({}))).rejects.toBeInstanceOf(GraphQLRequestError);
  });

  it('reports network trouble plainly but lets aborts through', async () => {
    await expect(
      call(
        vi.fn(async () => {
          throw new TypeError('fetch failed');
        }) as never,
      ),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(call(vi.fn(async () => new Response('<html>')) as never)).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    const abort = Object.assign(new Error('a'), { name: 'AbortError' });
    await expect(
      call(
        vi.fn(async () => {
          throw abort;
        }) as never,
      ),
    ).rejects.toBe(abort);
  });
});

describe('browser client', () => {
  it('reads either csrf cookie name', () => {
    expect(readCookie('a=1; b=x%20y', 'b')).toBe('x y');
    expect(csrfToken('__Host-vetos_web_csrf=s', 'web')).toBe('s');
    expect(csrfToken('vetos_portal_csrf=p', 'portal')).toBe('p');
    expect(csrfToken('', 'web')).toBe('');
  });

  it('sends the csrf header and goes to sign-in when the session ends', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { pathname: '/patients', search: '?q=1', assign });
    document.cookie = 'vetos_web_csrf=tok';
    const f = reply({ errors: [{ message: 'x', extensions: { code: 'UNAUTHENTICATED' } }] }, 401);
    vi.stubGlobal('fetch', f);
    await expect(createBrowserClient('web')(MeDocument, {})).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect((f as any).mock.calls[0][1].headers['x-csrf-token']).toBe('tok');
    expect(assign).toHaveBeenCalledWith('/login?returnTo=%2Fpatients%3Fq%3D1');
  });
});
