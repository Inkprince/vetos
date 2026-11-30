'use client';
import { DemoNotice } from '@vetos/ui';
import { useRouter } from 'next/navigation';

export function Demo({ apiUrl }: { apiUrl: string }) {
  const router = useRouter();
  return <DemoNotice healthUrl={`${apiUrl}/health/ready`} onAwake={() => router.refresh()} />;
}
