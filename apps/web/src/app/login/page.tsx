import { safeReturnTo } from '@vetos/auth/next';
import { Alert, Card, buttonClass } from '@vetos/ui';
import type { Metadata } from 'next';
import { Logo } from '@/components/logo';

export const metadata: Metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
  state: 'That sign-in link had expired. Please sign in again.',
  nonce: 'That sign-in could not be verified. Please sign in again.',
  exchange: 'The sign-in service did not respond. Please try again.',
  access: 'Your account does not have access to VetOS yet. Ask your clinic admin to invite you.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { returnTo, error } = await searchParams;
  const query = new URLSearchParams({ returnTo: safeReturnTo(returnTo) });
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-md p-8">
        <Logo className="mb-8" />
        <h1 className="text-2xl font-bold">Sign in to your clinic</h1>
        {error && (
          <Alert tone="bad" className="mt-5">
            {ERRORS[error] ?? ERRORS['state']}
          </Alert>
        )}
        {/* A plain link: the response sets cookies and leaves the app, so client routing must not prefetch it. */}
        <a
          href={`/api/auth/login?${query}`}
          className={buttonClass('primary', 'md', 'mt-6 w-full')}
        >
          Sign in
        </a>
        <p className="mt-6 text-ink-2">
          Looking after a pet instead?{' '}
          <a
            className="font-semibold text-brand-ink underline underline-offset-4"
            href={process.env['PORTAL_URL'] ?? '/'}
          >
            Go to the pet owner portal
          </a>
          .
        </p>
      </Card>
    </main>
  );
}
