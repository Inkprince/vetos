import type { Metadata } from 'next';
import { ReconciliationScreen } from '@/features/billing/reconciliation-screen';

export const metadata: Metadata = { title: 'End-of-day reports' };

export default function Page() {
  return <ReconciliationScreen />;
}
