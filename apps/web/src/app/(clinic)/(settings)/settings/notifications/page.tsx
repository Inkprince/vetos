import type { Metadata } from 'next';
import { NotificationSettingsScreen } from '@/features/settings/notification-settings-screen';

export const metadata: Metadata = { title: 'My notifications' };

export default function Page() {
  return <NotificationSettingsScreen />;
}
