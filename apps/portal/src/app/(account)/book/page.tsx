import type { Metadata } from 'next';
import { BookScreen } from '@/features/book-screen';

export const metadata: Metadata = { title: 'Book a visit' };

export default function Page() {
  return <BookScreen />;
}
