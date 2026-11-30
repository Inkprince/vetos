import { AppointmentsDocument, WalkInsDocument } from '@vetos/graphql-schema';
import { localDate } from '@vetos/utils';
import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { QueueScreen } from '@/features/today/queue-screen';
import { getMe, prefetch } from '@/lib/server';

export const metadata: Metadata = { title: 'Waiting room' };

export default async function QueuePage() {
  const me = await getMe();
  if (!me.clinic) redirect(me.role === 'super_admin' ? '/platform' : '/group');
  const today = localDate(new Date(), me.clinic.timezone);
  const state = await prefetch(
    {
      document: AppointmentsDocument,
      variables: {
        clinicId: me.clinic.id,
        dateRange: { from: today, to: today },
        pagination: { first: 100 },
      },
    },
    { document: WalkInsDocument, variables: {} },
  );
  return (
    <HydrationBoundary state={state}>
      <QueueScreen today={today} />
    </HydrationBoundary>
  );
}
