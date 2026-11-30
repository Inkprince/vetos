'use client';
import { type ReactNode, createContext, useContext, useMemo } from 'react';
import type { Permission, Role } from '../roles';

export interface ClientSession {
  userId: string;
  name: string;
  role: Role;
  permissions: Permission[];
  tenantId: string | null;
  tenantName: string | null;
  timezone: string;
  orgId: string | null;
}

const SessionContext = createContext<ClientSession | null>(null);

export function SessionProvider({
  session,
  children,
}: {
  session: ClientSession;
  children: ReactNode;
}) {
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useSession(): ClientSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider');
  return session;
}

export function useCan(): (permission: Permission) => boolean {
  const { permissions } = useSession();
  return useMemo(() => (p) => permissions.includes(p), [permissions]);
}

/** Hides controls the API would reject anyway. Never the only check. */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return useCan()(permission) ? children : fallback;
}
