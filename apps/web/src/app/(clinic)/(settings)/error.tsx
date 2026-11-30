'use client';
import { Button, EmptyState } from '@vetos/ui';
import { useEffect } from 'react';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The digest links this screen to the full, redacted error in the server log.
    if (error.digest) document.documentElement.dataset['errorDigest'] = error.digest;
  }, [error.digest]);
  return (
    <EmptyState
      heading="h1"
      title="This page could not be loaded"
      action={<Button onClick={reset}>Try again</Button>}
    >
      {error.digest
        ? `If it keeps happening, quote reference ${error.digest}.`
        : 'Check your connection and try again.'}
    </EmptyState>
  );
}
