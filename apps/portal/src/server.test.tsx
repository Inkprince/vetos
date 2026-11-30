import { createCsrfToken } from '@vetos/auth/next';
import { MeDocument, PublicClinicDocument, PublicClinicsDocument } from '@vetos/graphql-schema';
import { mockFailure, mockOperation } from '@vetos/graphql-schema/testing';
import { DEFAULT_SETTINGS } from '@vetos/utils';
import { hmacSign } from '@vetos/utils/server';
import { render, screen } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contrastRatio } from '@vetos/ui';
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
  headers: async () => new Headers({ 'x-nonce': 'abc', 'user-agent': 'test' }),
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
  OIDC_ISSUER: 'http://idp.test',
  OIDC_CLIENT_ID: 'c',
  OIDC_AUDIENCE: 'a',
  SESSION_SECRET: 's'.repeat(32),
  PAYMENTS_PROVIDER: 'fake',
};
const gql = { url: 'http://api.test/graphql' };
const token = (role: string) =>
  `h.${Buffer.from(JSON.stringify({ sub: 's', exp: Math.floor(Date.now() / 1000) + 900, role, tenant_id: 't', org_id: 'o' })).toString('base64url')}.s`;
const signIn = (role: string) => jar.set('vetos_portal_at', token(role));
const me = {
  me: {
    id: 'u',
    name: 'David',
    role: 'pet_owner',
    permissions: ['portal:access'],
    orgId: 'o',
    clinic: {
      id: 'c',
      name: 'Bondi',
      slug: 'bondi',
      timezone: 'Australia/Sydney',
      branding: { primaryColour: '#0f6b5c', logoUrl: null, tagline: null },
    },
    clinics: [],
  },
};
const clinic = {
  id: 'c',
  name: 'Bondi Harbour Vets',
  slug: 'bondi',
  timezone: 'Australia/Sydney',
  phone: '+61255501001',
  address: '12 Campbell Parade',
  openingHours: DEFAULT_SETTINGS.openingHours,
  branding: { primaryColour: '#0f6b5c', logoUrl: null, tagline: 'Beachside care' },
};

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
});
afterEach(() => {
  jar.clear();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const req = (
  path: string,
  init: { method?: string; role?: string; body?: BodyInit; headers?: Record<string, string> } = {},
) =>
  new NextRequest(`http://portal.test${path}`, {
    method: init.method ?? 'GET',
    ...(init.body ? { body: init.body } : {}),
    headers: {
      ...init.headers,
      ...(init.role ? { cookie: `vetos_portal_at=${token(init.role)}` } : {}),
    },
  });

describe('proxy', () => {
  it('keeps public pages open and private ones closed', async () => {
    const { default: proxy } = await import('./proxy');
    for (const path of ['/', '/login', '/c/bondi', '/robots.txt', '/api/auth/login'])
      expect((await proxy(req(path))).status).toBe(200);
    expect((await proxy(req('/pets'))).headers.get('location')).toContain(
      '/login?returnTo=%2Fpets',
    );
    expect((await proxy(req('/pets', { role: 'pet_owner' }))).status).toBe(200);
    expect((await proxy(req('/pets', { role: 'vet' }))).status).toBe(403);
    expect((await proxy(req('/'))).headers.get('content-security-policy')).toContain(
      'http://api.test',
    );
  });
});

describe('routes', () => {
  const ctx = (action: string) => ({ params: Promise.resolve({ action }) });

  it('starts sign-in and rejects unknown actions', async () => {
    server.use(
      http.get('http://idp.test/.well-known/openid-configuration', () =>
        HttpResponse.json({
          authorization_endpoint: 'http://idp.test/authorize',
          token_endpoint: 'http://idp.test/token',
        }),
      ),
    );
    const { GET, POST } = await import('./app/api/auth/[action]/route');
    expect(
      (await GET(req('/api/auth/login?clinic=bondi'), ctx('login'))).headers.get('location'),
    ).toContain('tenant_hint=bondi');
    expect(
      (await GET(req('/api/auth/callback'), ctx('callback'))).headers.get('location'),
    ).toContain('error=state');
    expect((await GET(req('/x'), ctx('x'))).status).toBe(404);
    expect((await POST(req('/x', { method: 'POST' }), ctx('logout'))).status).toBe(403);
    expect((await POST(req('/x', { method: 'POST' }), ctx('clinic'))).status).toBe(404);
  });

  it('refuses GraphQL without a csrf token', async () => {
    const { POST } = await import('./app/api/graphql/route');
    expect((await POST(req('/api/graphql', { method: 'POST', body: '{}' }))).status).toBe(403);
  });

  describe('test payments', () => {
    const post = async (fields: Record<string, string>, cookie = true) => {
      const { POST } = await import('./app/api/test-payment/route');
      const csrf = createCsrfToken(ENV.SESSION_SECRET);
      return POST(
        req('/api/test-payment', {
          method: 'POST',
          body: new URLSearchParams({ csrf, ...fields }),
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            ...(cookie ? { cookie: `vetos_portal_csrf=${csrf}` } : {}),
          },
        }),
      );
    };

    it('delivers the signed event and returns to the invoice', async () => {
      let signature: string | null = null;
      server.use(
        http.post('http://api.test/webhooks/payments', ({ request }) => {
          signature = request.headers.get('stripe-signature');
          return HttpResponse.json({});
        }),
      );
      const r = await post({
        body: '{}',
        signature: 'sig',
        returnUrl: 'http://portal.test/invoices/1',
      });
      expect(r.headers.get('location')).toBe('http://portal.test/invoices/1?paid=1');
      expect(signature).toBe('sig');
    });

    it('never redirects off site, and needs a csrf token', async () => {
      server.use(
        http.post(
          'http://api.test/webhooks/payments',
          () => new HttpResponse(null, { status: 400 }),
        ),
      );
      expect(
        (await post({ body: '{}', signature: 'x', returnUrl: 'http://evil.test/x' })).headers.get(
          'location',
        ),
      ).toBe('http://portal.test/invoices');
      expect((await post({ body: '{}' }, false)).status).toBe(403);
    });

    it('does not exist with a real provider or in production', async () => {
      vi.stubEnv('APP_ENV', 'production');
      expect((await post({})).status).toBe(404);
      vi.stubEnv('APP_ENV', '');
      vi.stubEnv('PAYMENTS_PROVIDER', 'stripe');
      expect((await post({})).status).toBe(404);
      const { default: Page } = await import('./app/(account)/pay/test/page');
      await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    });

    it('shows the amount and carries the signature', async () => {
      const { default: Page } = await import('./app/(account)/pay/test/page');
      const body = JSON.stringify({ amountCents: 11_000 });
      const { container } = render(
        await Page({
          searchParams: Promise.resolve({ body, signature: hmacSign('k', body), returnUrl: '/x' }),
        }),
      );
      expect(screen.getByText('$110.00')).toBeInTheDocument();
      expect(container.querySelector<HTMLInputElement>('input[name="body"]')!.value).toBe(body);
      await expect(Page({ searchParams: Promise.resolve({ body: 'junk' }) })).rejects.toThrow(
        'NEXT_NOT_FOUND',
      );
    });
  });
});

describe('public pages', () => {
  it('lists clinics, and sends a signed-in owner home', async () => {
    const { default: Home } = await import('./app/(marketing)/page');
    server.use(
      mockOperation(
        PublicClinicsDocument,
        () => ({
          publicClinics: [
            {
              id: 'c',
              name: 'Bondi',
              slug: 'bondi',
              address: null,
              branding: { primaryColour: '#000000', tagline: 'Hi' },
            },
          ],
        }),
        gql,
      ),
    );
    render(await Home());
    expect(screen.getByRole('link', { name: 'Bondi' })).toHaveAttribute('href', '/c/bondi');
    signIn('pet_owner');
    await expect(Home()).rejects.toThrow('NEXT_REDIRECT /home');
  });

  it('stays up when clinics cannot be loaded', async () => {
    const { default: Home } = await import('./app/(marketing)/page');
    server.use(mockFailure(PublicClinicsDocument, 'network', gql));
    render(await Home());
    expect(screen.getByText('Clinics could not be loaded')).toBeInTheDocument();
  });

  it('presents a clinic, its hours and metadata', async () => {
    const { default: Page, generateMetadata } = await import('./app/(marketing)/c/[slug]/page');
    server.use(mockOperation(PublicClinicDocument, () => ({ publicClinic: clinic }), gql));
    const params = Promise.resolve({ slug: 'bondi' });
    render(await Page({ params }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Bondi Harbour Vets' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('8 am to 6 pm')).toHaveLength(5);
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'I am new here' }).getAttribute('href')).toMatch(
      /clinic=bondi.*signup=1/,
    );
    expect(await generateMetadata({ params })).toMatchObject({
      title: 'Bondi Harbour Vets',
      alternates: { canonical: '/c/bondi' },
    });
  });

  it('answers an unknown clinic with not found, and other failures as failures', async () => {
    const { default: Page } = await import('./app/(marketing)/c/[slug]/page');
    const params = Promise.resolve({ slug: 'x' });
    server.use(mockFailure(PublicClinicDocument, { message: 'x', code: 'NOT_FOUND' }, gql));
    await expect(Page({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    server.use(mockFailure(PublicClinicDocument, 'network', gql));
    await expect(Page({ params })).rejects.toThrow('could not reach');
  });

  it('tells clinics what VetOS does, with a contact only when there is one', async () => {
    const { default: Page } = await import('./app/(marketing)/for-clinics/page');
    const { unmount } = render(<Page />);
    expect(
      screen.getByRole('heading', { level: 1, name: /run the whole clinic from one screen/ }),
    ).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: /staff\s*sign-in/i }))
      expect(link).toHaveAttribute('href', expect.stringContaining('http://web.test'));
    expect(screen.queryByRole('link', { name: 'Email us' })).toBeNull();
    unmount();
    vi.stubEnv('CONTACT_EMAIL', 'hello@vetos.test');
    render(<Page />);
    expect(screen.getByRole('link', { name: 'Email us' })).toHaveAttribute(
      'href',
      'mailto:hello@vetos.test',
    );
    vi.unstubAllEnvs();
  });

  it('says a sliding sentence once, however many letters move', async () => {
    const { SlidingWords } = await import('./components/marketing/parts');
    render(
      <SlidingWords words="all in one" boxed="place">
        x
      </SlidingWords>,
    );
    expect(screen.getByRole('heading', { name: 'all in one place' })).toBeInTheDocument();
  });

  it('draws the same blob for the same seed', async () => {
    const { blobPath } = await import('./components/marketing/scribbles');
    expect(blobPath(9)).toBe(blobPath(9));
    expect(blobPath(9)).not.toBe(blobPath(10));
    expect(blobPath(9)).not.toContain('NaN');
  });

  it('keeps a clinic poster readable whatever colour the clinic chose', async () => {
    const { default: Page } = await import('./app/(marketing)/c/[slug]/page');
    for (const primaryColour of ['#ffff00', 'not a colour']) {
      server.use(
        mockOperation(
          PublicClinicDocument,
          () => ({ publicClinic: { ...clinic, branding: { ...clinic.branding, primaryColour } } }),
          gql,
        ),
      );
      const { container, unmount } = render(
        await Page({ params: Promise.resolve({ slug: `s${primaryColour.length}` }) }),
      );
      const poster = container
        .querySelector<HTMLElement>('.mk-hero__card')!
        .style.getPropertyValue('--mk-clinic');
      expect(contrastRatio(poster, '#ffffff')).toBeGreaterThanOrEqual(7);
      unmount();
    }
  });

  it('explains sign-in problems and never forwards a hostile return address', async () => {
    const { default: Login } = await import('./app/(marketing)/login/page');
    render(
      await Login({ searchParams: Promise.resolve({ error: 'access', returnTo: '//evil.test' }) }),
    );
    expect(screen.getByText(/could not find an account/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/api/auth/login?returnTo=%2Fhome',
    );
  });

  it('keeps private pages out of search engines', async () => {
    const { default: robots } = await import('./app/robots');
    const { default: sitemap } = await import('./app/sitemap');
    server.use(
      mockOperation(
        PublicClinicsDocument,
        () => ({
          publicClinics: [
            {
              id: 'c',
              name: 'B',
              slug: 'bondi',
              address: null,
              branding: { primaryColour: '#000000', tagline: null },
            },
          ],
        }),
        gql,
      ),
    );
    expect(robots().rules).toMatchObject({ disallow: '/' });
    expect((await sitemap()).map((s) => s.url)).toEqual([
      'http://portal.test',
      'http://portal.test/for-clinics',
      'http://portal.test/c/bondi',
    ]);
    server.use(mockFailure(PublicClinicsDocument, 'network', gql));
    expect(await sitemap()).toHaveLength(2);
  });

  it('renders the fixed pages', async () => {
    const [{ default: NotFound }, { default: Forbidden }] = await Promise.all([
      import('./app/not-found'),
      import('./app/forbidden/page'),
    ]);
    render(
      <>
        <NotFound />
        <Forbidden />
      </>,
    );
    expect(screen.getByRole('link', { name: 'Go to the clinic dashboard' })).toHaveAttribute(
      'href',
      'http://web.test',
    );
  });
});

describe('account pages', () => {
  it('passes the bearer token to the API and applies the clinic brand', async () => {
    let auth: string | null = null;
    server.use(
      http.post('http://api.test/graphql', ({ request }) => {
        auth = request.headers.get('authorization');
        return undefined;
      }),
      mockOperation(MeDocument, () => me, gql),
    );
    signIn('pet_owner');
    const { default: Layout } = await import('./app/(account)/layout');
    const element = await Layout({ children: 'hello' });
    expect(element.props.session).toMatchObject({ tenantName: 'Bondi', role: 'pet_owner' });
    expect(auth).toBe(`Bearer ${jar.get('vetos_portal_at')}`);
  });

  it('sends someone without an account to sign in', async () => {
    server.use(mockFailure(MeDocument, { message: 'x', code: 'UNAUTHENTICATED' }, gql));
    const { default: Layout } = await import('./app/(account)/layout');
    await expect(Layout({ children: null })).rejects.toThrow('NEXT_REDIRECT /login');
  });

  it('prefetches, and leaves failures for the browser to retry', async () => {
    const { prefetch } = await import('./lib/server');
    server.use(
      mockOperation(MeDocument, () => me, gql),
      mockFailure(PublicClinicsDocument, 'network', gql),
    );
    const state = await prefetch(
      { document: MeDocument, variables: {} },
      { document: PublicClinicsDocument, variables: {} },
    );
    expect(state.queries.map((q) => q.queryKey[0])).toEqual(['Me']);
    const { default: Home } = await import('./app/(account)/home/page');
    expect((await Home()).props.state).toBeDefined();
  });

  it.each(['book', 'pets', 'pets/new', 'appointments', 'invoices', 'messages', 'profile'])(
    '/%s has a page and a title',
    async (path) => {
      const page = await load(`./app/(account)/${path}/page.tsx`);
      expect(page.metadata.title).toBeTruthy();
      expect(page.default().type).toBeInstanceOf(Function);
    },
  );

  it.each(['pets/[id]', 'invoices/[id]', 'messages/[id]'])('/%s passes its id', async (path) => {
    const page = await load(`./app/(account)/${path}/page.tsx`);
    expect((await page.default({ params: Promise.resolve({ id: '7' }) })).props).toEqual({
      id: '7',
    });
  });
});
