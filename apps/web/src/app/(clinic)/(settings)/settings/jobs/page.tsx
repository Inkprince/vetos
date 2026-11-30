import type { Metadata } from 'next';
import { JobsScreen } from '@/features/settings/jobs-screen';

export const metadata: Metadata = { title: 'Background jobs' };

export default function Page() {
  return <JobsScreen />;
}
