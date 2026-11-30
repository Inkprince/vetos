import type { Metadata } from 'next';
import { AuditScreen } from '@/features/settings/audit-screen';

export const metadata: Metadata = { title: 'Audit trail' };

export default function Page() {
  return <AuditScreen />;
}
