import {
  MyAppointmentsDocument,
  MyInvoicesDocument,
  PortalHomeDocument,
} from '@vetos/graphql-schema';
import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { HomeScreen } from '@/features/home-screen';
import { prefetch } from '@/lib/server';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const state = await prefetch(
    { document: PortalHomeDocument, variables: {} },
    { document: MyAppointmentsDocument, variables: {} },
    { document: MyInvoicesDocument, variables: {} },
  );
  return (
    <HydrationBoundary state={state}>
      <HomeScreen />
    </HydrationBoundary>
  );
}
