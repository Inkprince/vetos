import type { Metadata } from 'next';
import { PetsScreen } from '@/features/pets-screen';

export const metadata: Metadata = { title: 'Pets' };

export default function Page() {
  return <PetsScreen />;
}
