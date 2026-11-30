import type { Metadata } from 'next';
import { PoliciesScreen } from '@/features/group/policies-screen';

export const metadata: Metadata = { title: 'Group policies' };

export default function Page() {
  return <PoliciesScreen />;
}
