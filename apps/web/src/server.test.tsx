import { MeDocument } from '@vetos/graphql-schema';
import { mockFailure, mockOperation } from '@vetos/graphql-schema/testing';
import { render, screen } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';

interface PageModule {
  metadata: { title: string };
  default: (props?: { params: Promise<{ id: string }> }) => any;
}
const pages = import.meta.glob<PageModule>('./app/**/*.tsx');
const load = (path: string): Promise<PageModule> => {
  const loader = pages[path];
  if (!loader) throw new Error(`No page at ${path}`);
  return loader();
};

const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined) }),
  headers: async () => new Headers({ 'x-nonce': 'abc' }),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  cache: <T,>(f: T) => f,
}));

const ENV = {
  PORTAL_URL: 'http://portal.test',
  WEB_URL: 'http://web.test',
  API_URL: 'http://api.test',
  API_PUBLIC_URL: 'http://api.test',
  STORAGE_ORIGIN: 'https://files.test',
  OIDC_ISSUER: 'http://idp.test',
  OIDC_CLIENT_ID: 'c',
  OIDC_AUDIENCE: 'a',
  SESSION_SECRET: 's'.repeat(32),
};
const gql = { url: 'http://api.test/graphql' };
const token = (role: string) =>
  `h.${Buffer.from(JSON.stringify({ sub: 's', exp: Math.floor(Date.now() / 1000) + 900, role, tenant_id: 't', org_id: 'o' })).toString('base64url')}.s`;
const clinic = {
  id: 'c',
  name: 'Bondi',
  slug: 'bondi',
  timezone: 'Australia/Sydney',
  branding: { primaryColour: '#0f6b5c', logoUrl: null, tagline: null },
};
const me = (over: object = {}) => ({
  me: {
    id: 'u',
    name: 'Sarah',
    role: 'clinic_admin',
    permissions: [],
    orgId: 'o',
    clinic,
    clinics: [],
    ...over,
  },
});

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
});
afterEach(() => {
  jar.clear();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const req = (path: string, role?: string, method = 'GET') =>
  new NextRequest(`http://web.test${path}`, {
    method,
    headers: role ? { cookie: `vetos_web_at=${token(role)}` } : {},
  });

describe('route guards', () => {
  const cases: [string, string, number][] = [
    ['/', 'nurse', 200],
    ['/', 'pet_owner', 403],
    ['/billing', 'vet', 403],
    ['/billing', 'receptionist', 200],
    ['/billing/reconciliation', 'receptionist', 403],
    ['/billing/reconciliation', 'clinic_admin', 200],
    ['/settings', 'vet', 403],
    ['/settings/templates', 'vet', 200],
    ['/settings/templates', 'nurse', 403],
    ['/settings/security', 'nurse', 200],
    ['/reports', 'receptionist', 403],
    ['/group', 'clinic_admin', 403],
    ['/group/policies', 'group_admin', 200],
    ['/platform', 'group_admin', 403],
    ['/platform', 'super_admin', 200],
  ];
  it.each(cases)('%s as %s answers %i', async (path, role, status) => {
    const { default: proxy } = await import('./proxy');
    expect((await proxy(req(path, role))).status).toBe(status);
  });

  it('asks anonymous visitors to sign in and allows file storage in the policy', async () => {
    const { default: proxy } = await import('./proxy');
    const r = await proxy(req('/patients'));
    expect(r.headers.get('location')).toContain('/login');
    expect(r.headers.get('content-security-policy')).toContain('https://files.test');
    expect((await proxy(req('/login'))).status).toBe(200);
  });
});

describe('routes', () => {
  const ctx = (action: string) => ({ params: Promise.resolve({ action }) });
  it('handles every auth action and nothing else', async () => {
    server.use(
      http.get('http://idp.test/.well-known/openid-configuration', () =>
        HttpResponse.json({
          authorization_endpoint: 'http://idp.test/authorize',
          token_endpoint: 'http://idp.test/token',
        }),
      ),
    );
    const { GET, POST } = await import('./app/api/auth/[action]/route');
    expect((await GET(req('/api/auth/login'), ctx('login'))).status).toBe(307);
    expect(
      (await GET(req('/api/auth/callback'), ctx('callback'))).headers.get('location'),
    ).toContain('error=state');
    expect((await GET(req('/x'), ctx('logout'))).status).toBe(404);
    expect((await POST(req('/x', undefined, 'POST'), ctx('logout'))).status).toBe(403);
    expect((await POST(req('/x', undefined, 'POST'), ctx('clinic'))).status).toBe(403);
    expect((await POST(req('/x', undefined, 'POST'), ctx('x'))).status).toBe(404);
    const graphql = await import('./app/api/graphql/route');
    expect((await graphql.POST(req('/api/graphql', undefined, 'POST'))).status).toBe(403);
  });
});

describe('server pages', () => {
  it('builds the session from the API, not from the token', async () => {
    server.use(mockOperation(MeDocument, () => me({ permissions: ['billing:read'] }), gql));
    const { default: Layout } = await import('./app/(clinic)/layout');
    const element = await Layout({ children: null });
    expect(element.props.session).toMatchObject({
      role: 'clinic_admin',
      tenantId: 'c',
      permissions: ['billing:read'],
    });
  });

  it('sends people without a session to sign in', async () => {
    server.use(mockFailure(MeDocument, { message: 'x', code: 'UNAUTHENTICATED' }, gql));
    const { default: Layout } = await import('./app/(clinic)/layout');
    await expect(Layout({ children: null })).rejects.toThrow('NEXT_REDIRECT /login');
  });

  it('opens on the right page for each scope', async () => {
    const { default: Today } = await import('./app/(clinic)/(dashboard)/page');
    server.use(mockOperation(MeDocument, () => me({ clinic: null, role: 'group_admin' }), gql));
    await expect(Today()).rejects.toThrow('NEXT_REDIRECT /group');
    server.use(mockOperation(MeDocument, () => me({ clinic: null, role: 'super_admin' }), gql));
    await expect(Today()).rejects.toThrow('NEXT_REDIRECT /platform');
    server.use(http.post('http://api.test/graphql', () => HttpResponse.error()));
    server.use(mockOperation(MeDocument, () => me(), gql));
    expect((await Today()).props.state).toBeDefined();
  });

  it('explains sign-in failures', async () => {
    const { default: Login } = await import('./app/login/page');
    render(
      await Login({ searchParams: Promise.resolve({ error: 'nonsense', returnTo: '/patients' }) }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('had expired');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/api/auth/login?returnTo=%2Fpatients',
    );
  });

  it('renders the fixed pages', async () => {
    const [{ default: NotFound }, { default: Forbidden }, { default: Loading }] = await Promise.all(
      [import('./app/not-found'), import('./app/forbidden/page'), import('./app/(clinic)/loading')],
    );
    render(
      <>
        <NotFound />
        <Forbidden />
        <Loading />
      </>,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(2);
  });

  const PAGES = [
    '(patients)/patients',
    '(patients)/patients/new',
    '(billing)/billing',
    '(billing)/billing/reconciliation',
    '(dashboard)/calendar',
    '(dashboard)/messages',
    '(dashboard)/roster',
    '(dashboard)/reports',
    '(dashboard)/notifications',
    '(dashboard)/group',
    '(dashboard)/group/clinics',
    '(dashboard)/group/policies',
    '(dashboard)/platform',
    '(settings)/settings',
    '(settings)/settings/staff',
    '(settings)/settings/prices',
    '(settings)/settings/templates',
    '(settings)/settings/audit',
    '(settings)/settings/jobs',
    '(settings)/settings/notifications',
    '(settings)/settings/security',
  ];
  it.each(PAGES)('%s has a page and a title', async (path) => {
    const page = await load(`./app/(clinic)/${path}/page.tsx`);
    expect(page.metadata.title).toBeTruthy();
    expect(page.default().type).toBeInstanceOf(Function);
  });

  it.each([
    '(patients)/patients/[id]',
    '(patients)/patients/[id]/visit',
    '(billing)/billing/[id]',
    '(dashboard)/messages/[id]',
    '(dashboard)/calendar/@panel/appointment/[id]',
  ])('%s passes its id', async (path) => {
    const page = await load(`./app/(clinic)/${path}/page.tsx`);
    expect((await page.default({ params: Promise.resolve({ id: '7' }) })).props).toEqual({
      id: '7',
    });
  });

  it('keeps the calendar behind its panel, and the panel empty by default', async () => {
    const { default: Layout } = await import('./app/(clinic)/(dashboard)/calendar/layout');
    render(Layout({ children: 'calendar', panel: 'panel' }));
    expect(screen.getByText(/calendar/)).toHaveTextContent('calendarpanel');
    for (const f of ['page', 'default'])
      expect(
        (await load(`./app/(clinic)/(dashboard)/calendar/@panel/${f}.tsx`)).default(),
      ).toBeNull();
  });
});
