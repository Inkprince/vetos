import { GraphQLRequestError, PublicClinicDocument } from '@vetos/graphql-schema';
import { Card, brandStyles, buttonClass } from '@vetos/ui';
import type { DayHours } from '@vetos/utils';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { PublicHeader } from '@/components/public-header';
import { serverRequest } from '@/lib/server';

type Params = { params: Promise<{ slug: string }> };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const getClinic = cache(async (slug: string) => {
  try {
    return (await serverRequest(PublicClinicDocument, { slug })).publicClinic;
  } catch (error) {
    if (error instanceof GraphQLRequestError && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const clinic = await getClinic((await params).slug);
  const description = `Book a visit at ${clinic.name} online${clinic.address ? `, ${clinic.address}` : ''}.`;
  return {
    title: clinic.name,
    description,
    alternates: { canonical: `/c/${clinic.slug}` },
    openGraph: { title: clinic.name, description, type: 'website' },
  };
}

const time = (t: string): string => {
  const [h = 0, m = 0] = t.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};

export default async function ClinicPage({ params }: Params) {
  const clinic = await getClinic((await params).slug);
  const hours = clinic.openingHours as (DayHours | null)[];
  const brand = brandStyles(clinic.branding.primaryColour);
  const signIn = (signup: boolean) =>
    `/api/auth/login?${new URLSearchParams({ clinic: clinic.slug, returnTo: '/book', ...(signup ? { signup: '1' } : {}) })}`;
  return (
    <>
      {brand && <style>{brand}</style>}
      <PublicHeader />
      <main id="main" className="mx-auto grid max-w-6xl gap-10 px-4 py-10 md:grid-cols-[1fr_20rem]">
        <div>
          <h1 className="display text-5xl sm:text-6xl">{clinic.name}</h1>
          {clinic.branding.tagline && (
            <p className="voice mt-4 text-2xl text-ink-2">{clinic.branding.tagline}</p>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            <a href={signIn(false)} className={buttonClass()}>
              Book a visit
            </a>
            <a href={signIn(true)} className={buttonClass('secondary')}>
              I am new here
            </a>
          </div>
          <p className="mt-4 max-w-md text-ink-2">
            New clients only need a name and an email address.
          </p>
        </div>
        <div className="flex flex-col gap-4">
          <Card as="section">
            <h2 className="mb-2 heading text-lg">Contact</h2>
            {clinic.address && <p>{clinic.address}</p>}
            {clinic.phone && (
              <a
                className="font-semibold text-brand-ink underline underline-offset-4"
                href={`tel:${clinic.phone}`}
              >
                {clinic.phone}
              </a>
            )}
          </Card>
          <Card as="section">
            <h2 className="mb-2 heading text-lg">Opening hours</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const h = hours[d];
                return (
                  <div key={d} className="contents">
                    <dt>{DAYS[d]}</dt>
                    <dd className="text-ink-2">
                      {h ? `${time(h.open)} to ${time(h.close)}` : 'Closed'}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Card>
        </div>
      </main>
    </>
  );
}
