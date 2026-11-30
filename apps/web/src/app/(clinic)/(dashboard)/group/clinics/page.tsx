import type { Metadata } from 'next';
import { ClinicsScreen } from '@/features/group/clinics-screen';

export const metadata: Metadata = { title: 'Clinics' };

export default function Page() {
  return <ClinicsScreen />;
}
