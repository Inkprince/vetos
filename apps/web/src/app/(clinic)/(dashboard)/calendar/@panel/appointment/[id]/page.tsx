import { AppointmentPanel } from '@/features/calendar/appointment-panel';

export default async function AppointmentPanelPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <AppointmentPanel id={(await params).id} />;
}
