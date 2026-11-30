import type { Metadata } from 'next';
import { NewPetScreen } from '@/features/pet-form';

export const metadata: Metadata = { title: 'Add a pet' };

export default function Page() {
  return <NewPetScreen />;
}
