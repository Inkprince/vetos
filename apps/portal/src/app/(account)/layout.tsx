import { type Permission, isRole } from '@vetos/auth';
import type { ClientSession } from '@vetos/auth/react';
import { brandStyles } from '@vetos/ui';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { Shell } from '@/components/shell';
import { getMe } from '@/lib/server';

export const metadata: Metadata = { robots: { index: false } };

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const me = await getMe().catch(() => null);
  if (!me?.clinic || !isRole(me.role)) redirect('/login');
  const session: ClientSession = {
    userId: me.id,
    name: me.name,
    role: me.role,
    permissions: me.permissions as Permission[],
    tenantId: me.clinic.id,
    tenantName: me.clinic.name,
    timezone: me.clinic.timezone,
    orgId: me.orgId,
  };
  const brand = brandStyles(me.clinic.branding.primaryColour);
  return (
    <Providers session={session}>
      {brand && <style>{brand}</style>}
      <Shell>{children}</Shell>
    </Providers>
  );
}
