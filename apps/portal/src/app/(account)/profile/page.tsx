import type { Metadata } from 'next';
import { ProfileScreen } from '@/features/profile-screen';

export const metadata: Metadata = { title: 'My details' };

export default function Page() {
  return <ProfileScreen />;
}
