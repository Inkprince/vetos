import { EmptyState, buttonClass } from '@vetos/ui';
import Link from 'next/link';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main id="main">
      <EmptyState
        heading="h1"
        title="Page not found"
        action={
          <Link href="/" className={buttonClass()}>
            Go to the home page
          </Link>
        }
      >
        The link may be old, or the record may have been removed.
      </EmptyState>
    </main>
  );
}
