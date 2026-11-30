import type { Metadata } from 'next';
import { ClinicSettingsScreen } from '@/features/settings/clinic-settings-screen';

export const metadata: Metadata = { title: 'Clinic settings' };

export default function Page() {
  return <ClinicSettingsScreen />;
}
