import type { Metadata } from 'next';
import { RosterScreen } from '@/features/roster/roster-screen';

export const metadata: Metadata = { title: 'Roster' };

export default function Page() {
  return <RosterScreen />;
}
