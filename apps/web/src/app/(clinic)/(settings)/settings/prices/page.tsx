import type { Metadata } from 'next';
import { PricesScreen } from '@/features/settings/prices-screen';

export const metadata: Metadata = { title: 'Price list' };

export default function Page() {
  return <PricesScreen />;
}
