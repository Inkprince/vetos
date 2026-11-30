import type { Metadata } from 'next';
import { PetScreen } from '@/features/pet-screen';

export const metadata: Metadata = { title: 'Pet' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PetScreen id={(await params).id} />;
}
