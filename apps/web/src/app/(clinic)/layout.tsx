import type { ClientSession } from '@vetos/auth/react';
import { type Permission, type Role, isRole } from '@vetos/auth';
import { brandStyles } from '@vetos/ui';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { Shell } from '@/components/shell';
import { getMe } from '@/lib/server';

export default async function ClinicLayout({ children }: { children: ReactNode }) {
  const me = await getMe().catch(() => null);
  if (!me || !isRole(me.role)) redirect('/login');
  const session: ClientSession = {
    userId: me.id,
    name: me.name,
    role: me.role as Role,
    permissions: me.permissions as Permission[],
    tenantId: me.clinic?.id ?? null,
    tenantName: me.clinic?.name ?? null,
    timezone: me.clinic?.timezone ?? 'Australia/Sydney',
    orgId: me.orgId,
  };
  const brand = brandStyles(me.clinic?.branding.primaryColour);
  return (
    <Providers session={session}>
      {brand && <style>{brand}</style>}
      <Shell clinics={me.clinics}>{children}</Shell>
    </Providers>
  );
}
