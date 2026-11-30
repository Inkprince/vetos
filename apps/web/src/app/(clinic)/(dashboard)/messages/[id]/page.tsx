import type { Metadata } from 'next';
import { ThreadScreen } from '@/features/messages/thread-screen';

export const metadata: Metadata = { title: 'Conversation' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ThreadScreen id={(await params).id} />;
}
