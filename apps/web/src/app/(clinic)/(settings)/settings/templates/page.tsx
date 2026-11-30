import type { Metadata } from 'next';
import { TemplatesScreen } from '@/features/settings/templates-screen';

export const metadata: Metadata = { title: 'Treatment templates' };

export default function Page() {
  return <TemplatesScreen />;
}
