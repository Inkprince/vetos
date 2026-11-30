import type { Metadata } from 'next';
import { InvoiceScreen } from '@/features/billing/invoice-screen';

export const metadata: Metadata = { title: 'Invoice' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <InvoiceScreen id={(await params).id} />;
}
