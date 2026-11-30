import type { Role } from '@vetos/auth';
import { createAuthProxy, loadWebAuthConfig } from '@vetos/auth/next';

const STAFF: Role[] = [
  'super_admin',
  'group_admin',
  'clinic_admin',
  'vet',
  'nurse',
  'receptionist',
];
const ADMINS: Role[] = ['super_admin', 'group_admin', 'clinic_admin'];
const origin = (value: string | undefined): string[] => (value ? [new URL(value).origin] : []);

/** Route guards by role. The API makes the same decisions again for every field it returns. */
const proxy = createAuthProxy({
  config: () => loadWebAuthConfig('web'),
  isPublic: (path) => path === '/login' || path === '/forbidden' || path.startsWith('/api/auth/'),
  defaultRoles: STAFF,
  routeRoles: {
    '/api': [...STAFF, 'pet_owner'],
    '/platform': ['super_admin'],
    '/group': ['super_admin', 'group_admin'],
    '/billing': [...ADMINS, 'receptionist'],
    '/billing/reconciliation': ADMINS,
    '/reports': ADMINS,
    '/settings': ADMINS,
    '/settings/templates': ['vet', 'super_admin', 'group_admin', 'clinic_admin'],
    '/settings/notifications': STAFF,
    '/settings/security': STAFF,
  },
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
