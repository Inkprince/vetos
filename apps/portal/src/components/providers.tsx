'use client';
import { type ClientSession, SessionProvider } from '@vetos/auth/react';
import { createBrowserClient } from '@vetos/graphql-schema';
import { GqlProvider } from '@vetos/graphql-schema/react';
import { ToastProvider } from '@vetos/ui';
import type { ReactNode } from 'react';

const request = createBrowserClient('portal');

export function Providers({ session, children }: { session: ClientSession; children: ReactNode }) {
  return (
    <SessionProvider session={session}>
      <GqlProvider request={request}>
        <ToastProvider>{children}</ToastProvider>
      </GqlProvider>
    </SessionProvider>
  );
}
