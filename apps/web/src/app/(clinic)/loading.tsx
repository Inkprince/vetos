import { LoadingState, Skeleton } from '@vetos/ui';

export default function Loading() {
  return (
    <>
      <Skeleton className="mb-6 h-9 w-56" />
      <LoadingState rows={6} />
    </>
  );
}
