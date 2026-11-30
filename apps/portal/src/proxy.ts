import { createAuthProxy, loadWebAuthConfig } from '@vetos/auth/next';

const origin = (value: string | undefined): string[] => (value ? [new URL(value).origin] : []);
const PUBLIC = new Set([
  '/',
  '/for-clinics',
  '/login',
  '/forbidden',
  '/sitemap.xml',
  '/robots.txt',
]);

const proxy = createAuthProxy({
  config: () => loadWebAuthConfig('portal'),
  isPublic: (path) => PUBLIC.has(path) || path.startsWith('/c/') || path.startsWith('/api/auth/'),
  defaultRoles: ['pet_owner'],
  routeRoles: {},
  csp: () => {
    const files = [
      ...origin(process.env['API_PUBLIC_URL']),
      ...origin(process.env['STORAGE_ORIGIN']),
    ];
    return { connect: files, img: files };
  },
});

export default proxy;
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.svg|.*\\.(?:svg|png|jpg|woff2)$).*)'],
};
