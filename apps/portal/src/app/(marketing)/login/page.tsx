import { safeReturnTo } from '@vetos/auth/next';
import { Alert } from '@vetos/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { Blob } from '@/components/marketing/scribbles';
import { DogFace } from '@/components/marketing/stickers';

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
    <main id="main" className="mk-login">
      <Blob seed={14} lobes={6} depth={0.3} className="mk-login__blob" />
      <div className="mk-login__card">
        <DogFace className="mk-login__sticker" />
        <Link href="/" className="mb-8 inline-block">
          <Logo />
          <span className="sr-only">, home</span>
        </Link>
        <h1 className="mk-display">sign in</h1>
        {error && (
          <Alert tone="bad" className="mt-5">
            {ERRORS[error] ?? ERRORS['state']}
          </Alert>
        )}
        <a
          href={`/api/auth/login?${query}`}
          className="mk-pill mk-pill--lime mt-7 w-full justify-center"
        >
          Sign in
        </a>
        <p className="mt-6">
          First visit?{' '}
          <Link href="/#clinics" className="font-bold underline underline-offset-4">
            Choose your clinic
          </Link>{' '}
          to create an account.
        </p>
      </div>
    </main>
  );
}
