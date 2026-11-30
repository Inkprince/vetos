import { ROLE_PERMISSIONS, type Role } from '@vetos/auth';
import { type ClientSession, SessionProvider } from '@vetos/auth/react';
import { createBrowserClient } from '@vetos/graphql-schema';
import { GqlProvider, createQueryClient } from '@vetos/graphql-schema/react';
import { ToastProvider } from '@vetos/ui';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

export const session = (role: Role, over: Partial<ClientSession> = {}): ClientSession => ({
  userId: 'v1',
  name: 'Dr James Whitlock',
  role,
  permissions: [...ROLE_PERMISSIONS[role]],
  tenantId: 'c1',
  tenantName: 'Bondi Harbour Vets',
  timezone: 'Australia/Sydney',
  orgId: 'org1',
  ...over,
});

/** The real providers and the real client; only the network is replaced, by MSW. */
export function renderScreen(
  ui: ReactElement,
  role: Role = 'clinic_admin',
  over: Partial<ClientSession> = {},
) {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { ...client.getDefaultOptions().queries, retry: false, staleTime: 0 },
  });
  return render(
    <SessionProvider session={session(role, over)}>
      <GqlProvider request={createBrowserClient('web')} client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </GqlProvider>
    </SessionProvider>,
  );
}
