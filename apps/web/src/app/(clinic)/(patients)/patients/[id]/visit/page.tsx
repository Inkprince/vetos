import type { Metadata } from 'next';
import { VisitScreen } from '@/features/patients/visit-screen';

export const metadata: Metadata = { title: 'Visit notes' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <VisitScreen id={(await params).id} />;
}
