import { safeReturnTo } from '@vetos/auth/next';
import { Alert, Card, buttonClass } from '@vetos/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/logo';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

const ERRORS: Record<string, string> = {
  state: 'That sign-in link had expired. Please sign in again.',
  nonce: 'That sign-in could not be verified. Please sign in again.',
  exchange: 'The sign-in service did not respond. Please try again.',
  access: 'We could not find an account for you. Choose your clinic first to create one.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { returnTo, error } = await searchParams;
  const target = safeReturnTo(returnTo);
  const query = new URLSearchParams({ returnTo: target === '/' ? '/home' : target });
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-md p-8">
        <Link href="/" className="mb-8 inline-block">
          <Logo />
        </Link>
        <h1 className="text-2xl font-bold">Sign in</h1>
        {error && (
          <Alert tone="bad" className="mt-5">
            {ERRORS[error] ?? ERRORS['state']}
          </Alert>
        )}
        <a
          href={`/api/auth/login?${query}`}
          className={buttonClass('primary', 'md', 'mt-6 w-full')}
        >
          Sign in
        </a>
        <p className="mt-6 text-ink-2">
          First visit?{' '}
          <Link href="/" className="font-semibold text-brand-ink underline underline-offset-4">
            Choose your clinic
          </Link>{' '}
          to create an account.
        </p>
      </Card>
    </main>
  );
}
