import { EmptyState, buttonClass } from '@vetos/ui';

export const metadata = { title: 'No access', robots: { index: false } };

export default function ForbiddenPage() {
  return (
    <main id="main">
      <EmptyState
        heading="h1"
        title="This portal is for pet owners"
        action={
          <a href={process.env['WEB_URL'] ?? '/'} className={buttonClass()}>
            Go to the clinic dashboard
          </a>
        }
      >
        You are signed in with a clinic account.
      </EmptyState>
    </main>
  );
}
