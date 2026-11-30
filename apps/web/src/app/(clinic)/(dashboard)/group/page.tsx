import type { Metadata } from 'next';
import { GroupScreen } from '@/features/group/group-screen';

export const metadata: Metadata = { title: 'Group dashboard' };

export default function Page() {
  return <GroupScreen />;
}
