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
      <main id="main" className="mx-auto max-w-5xl px-4 py-12">
        <h1 className="max-w-2xl text-4xl font-bold">Book a vet visit online</h1>
        <p className="mt-3 max-w-xl text-lg text-ink-2">
          Choose your clinic to see its hours and book. You can also read visit summaries and pay
          invoices.
        </p>
        <h2 className="mt-10 mb-4 text-xl font-semibold">Find your clinic</h2>
        {clinics.length === 0 ? (
          <Card>
            <EmptyState title="Clinics could not be loaded">
              Please try again in a moment.
            </EmptyState>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {clinics.map((c) => (
              <Card as="li" key={c.id}>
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
