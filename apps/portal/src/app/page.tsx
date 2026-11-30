import { PublicClinicsDocument } from '@vetos/graphql-schema';
import { Card, EmptyState } from '@vetos/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PublicHeader } from '@/components/public-header';
import { getSession, serverRequest } from '@/lib/server';

export default async function HomePage() {
  const session = await getSession();
  if (session?.claims.role === 'pet_owner') redirect('/home');
  const clinics = await serverRequest(PublicClinicsDocument, {})
    .then((d) => d.publicClinics)
    .catch(() => []);
  return (
    <>
      <PublicHeader />
      <main id="main" className="mx-auto max-w-6xl px-4 pb-16">
        <section className="relative isolate overflow-hidden rounded-card bg-[#0f3d2e] px-6 pt-12 pb-60 text-[#f0ebe6] sm:px-12 md:py-24 md:pr-[28rem]">
          <svg
            aria-hidden
            viewBox="0 0 400 400"
            className="absolute -right-12 -bottom-24 -z-10 w-80 text-[#a8e86b] sm:w-72 md:-top-12 md:right-[-3rem] md:bottom-auto md:w-[30rem]"
          >
            <path
              fill="currentColor"
              d="M206 38c58-9 118 22 140 74 23 54 2 98-6 146-8 50-32 98-86 108-56 11-98-32-142-58-46-27-92-58-92-112 0-56 42-92 84-122 31-22 64-30 102-36z"
            />
            <g fill="#0f3d2e">
              <ellipse cx="206" cy="244" rx="48" ry="40" />
              <ellipse cx="138" cy="196" rx="20" ry="27" transform="rotate(-24 138 196)" />
              <ellipse cx="182" cy="156" rx="20" ry="29" transform="rotate(-6 182 156)" />
              <ellipse cx="234" cy="157" rx="20" ry="29" transform="rotate(8 234 157)" />
              <ellipse cx="276" cy="199" rx="20" ry="27" transform="rotate(26 276 199)" />
            </g>
          </svg>
          <h1 className="display max-w-xl text-5xl sm:text-7xl">
            Book a vet visit <span className="voice text-[#e6fab9]">online</span>
          </h1>
          <p className="mt-5 max-w-sm text-lg sm:max-w-md">
            Choose your clinic, pick a time, and keep every visit summary and invoice in one place.
          </p>
        </section>
        <h2 className="mt-10 mb-4 heading text-xl">Find your clinic</h2>
        {clinics.length === 0 ? (
          <Card>
            <EmptyState title="Clinics could not be loaded">
              Please try again in a moment.
            </EmptyState>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {clinics.map((c) => (
              <Card
                as="li"
                key={c.id}
                className="transition duration-300 ease-out-soft hover:-translate-y-0.5 hover:border-line-strong"
              >
                <Link
                  href={`/c/${c.slug}`}
                  className="text-lg font-semibold text-brand-ink underline-offset-4 hover:underline"
                >
                  {c.name}
                </Link>
                {c.branding.tagline && <p>{c.branding.tagline}</p>}
                <p className="mt-1 text-ink-2">{c.address}</p>
              </Card>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
