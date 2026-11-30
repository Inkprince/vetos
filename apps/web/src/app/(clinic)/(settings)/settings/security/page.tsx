import type { Metadata } from 'next';
import { SecurityScreen } from '@/features/settings/security-screen';

export const metadata: Metadata = { title: 'My sign-ins' };

export default function Page() {
  return <SecurityScreen />;
}
