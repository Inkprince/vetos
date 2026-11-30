import { EmptyState, buttonClass } from '@vetos/ui';
import Link from 'next/link';

export const metadata = { title: 'No access' };

export default function ForbiddenPage() {
  return (
    <main id="main">
      <EmptyState
        heading="h1"
        title="Your role does not include this page"
        action={
          <Link href="/" className={buttonClass()}>
            Go to Today
          </Link>
        }
      >
        Ask your clinic admin if you need it.
      </EmptyState>
    </main>
  );
}
