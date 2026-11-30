export const ROLES = [
  'super_admin',
  'group_admin',
  'clinic_admin',
  'vet',
  'nurse',
  'receptionist',
  'pet_owner',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super admin',
  group_admin: 'Group admin',
  clinic_admin: 'Clinic admin',
  vet: 'Veterinarian',
  nurse: 'Nurse',
  receptionist: 'Receptionist',
  pet_owner: 'Pet owner',
};

export const PERMISSIONS = [
  'platform:manage',
  'org:manage',
  'reports:group',
  'clinic:manage',
  'catalogue:manage',
  'staff:read',
  'staff:manage',
  'roster:read',
  'roster:manage',
  'audit:read',
  'jobs:manage',
  'reports:read',
  'appointments:read',
  'appointments:write',
  'patients:read',
  'patients:write',
  'records:read',
  'records:write',
  'clinical:write',
  'billing:read',
  'billing:write',
  'payments:write',
  'messages:read',
  'messages:write',
  'notifications:read',
  'portal:access',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const everyone: Permission[] = ['notifications:read'];
const staff: Permission[] = [
  ...everyone,
  'staff:read',
  'roster:read',
  'appointments:read',
  'appointments:write',
  'patients:read',
  'messages:read',
  'messages:write',
];
const clinicAdmin: Permission[] = [
  ...staff,
  'clinic:manage',
  'catalogue:manage',
  'staff:manage',
  'roster:manage',
  'audit:read',
  'jobs:manage',
  'reports:read',
  'patients:write',
  'records:read',
  'billing:read',
  'billing:write',
  'payments:write',
];
const groupAdmin: Permission[] = [...clinicAdmin, 'org:manage', 'reports:group'];

/** Least privilege: nobody but a vet writes a medical record, and nobody but staff sees a roster. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: [...groupAdmin, 'platform:manage'],
  group_admin: groupAdmin,
  clinic_admin: clinicAdmin,
  vet: [
    ...staff,
    'patients:write',
    'records:read',
    'records:write',
    'clinical:write',
    'billing:write',
  ],
  nurse: [...staff, 'patients:write', 'records:read', 'clinical:write'],
  receptionist: [...staff, 'patients:write', 'billing:read', 'billing:write', 'payments:write'],
  pet_owner: [...everyone, 'portal:access'],
};

export const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);
export const isStaffRole = (role: Role): boolean => role !== 'pet_owner';
export const isGroupRole = (role: Role): boolean =>
  role === 'super_admin' || role === 'group_admin';

/** A token can narrow what its role allows, never widen it. */
export function effectivePermissions(role: Role, claimed: readonly string[] | null): Permission[] {
  const allowed = ROLE_PERMISSIONS[role];
  return claimed && claimed.length > 0 ? allowed.filter((p) => claimed.includes(p)) : [...allowed];
}
