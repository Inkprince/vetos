import { safeReturnTo } from '@vetos/auth/next';
import { Alert, buttonClass } from '@vetos/ui';
import type { Metadata } from 'next';
import { Logo } from '@/components/logo';
import { WaitingBench } from '@/features/today/illustrations';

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
    <main id="main" className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col justify-between gap-10 p-6 sm:p-12">
        <Logo />
        <div className="w-full max-w-md">
          <p className="font-semibold text-brand-ink">Clinic desk</p>
          <h1 className="display mt-2 text-4xl sm:text-5xl">Sign in to run your clinic</h1>
          <p className="mt-4 text-ink-2">For vets, nurses, reception and clinic admins.</p>
          {error && (
            <Alert tone="bad" className="mt-5">
              {ERRORS[error] ?? ERRORS['state']}
            </Alert>
          )}
          {/* A plain link: the response sets cookies and leaves the app, so client routing must not prefetch it. */}
          <a href={`/api/auth/login?${query}`} className={buttonClass('primary', 'md', 'mt-7')}>
            Sign in
          </a>
        </div>
        <p className="text-ink-2">
          Looking after a pet instead?{' '}
          <a
            className="font-semibold text-brand-ink underline underline-offset-4"
            href={process.env['PORTAL_URL'] ?? '/'}
          >
            Go to the pet owner portal
          </a>
          .
        </p>
      </div>
      <div
        aria-hidden
        className="m-4 hidden items-end justify-center overflow-hidden rounded-card bg-[#0f3d2e] lg:flex"
      >
        <div className="w-[85%] rounded-t-[50%] bg-[#a8e86b] px-[12%] pt-[14%]">
          <WaitingBench />
        </div>
      </div>
    </main>
  );
}
