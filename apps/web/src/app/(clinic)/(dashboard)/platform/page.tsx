import type { Metadata } from 'next';
import { PlatformScreen } from '@/features/group/platform-screen';

export const metadata: Metadata = { title: 'Organisations' };

export default function Page() {
  return <PlatformScreen />;
}
