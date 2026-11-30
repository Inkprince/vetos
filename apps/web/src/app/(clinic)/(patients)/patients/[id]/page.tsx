import type { Metadata } from 'next';
import { PatientScreen } from '@/features/patients/patient-screen';

export const metadata: Metadata = { title: 'Patient' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PatientScreen id={(await params).id} />;
}
