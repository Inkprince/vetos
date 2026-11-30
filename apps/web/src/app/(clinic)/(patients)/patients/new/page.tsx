import type { Metadata } from 'next';
import { NewPatientScreen } from '@/features/patients/new-patient-screen';

export const metadata: Metadata = { title: 'New patient' };

export default function Page() {
  return <NewPatientScreen />;
}
