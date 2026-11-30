import { GraphQLRequestError, PublicClinicDocument } from '@vetos/graphql-schema';
import { DEFAULT_BRAND, ensureContrast } from '@vetos/ui';
import type { DayHours } from '@vetos/utils';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { type CSSProperties, cache } from 'react';
import { MarketingFooter, MarketingNav } from '@/components/marketing/parts';
import { Blob } from '@/components/marketing/scribbles';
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

/** The clinic's own colour, darkened until white text on it meets AA (the paler blob behind costs a little more). */
const posterColour = (hex: string): string =>
  ensureContrast(/^#[0-9a-f]{6}$/i.test(hex) ? hex : DEFAULT_BRAND, '#ffffff', 7);

const time = (t: string): string => {
  const [h = 0, m = 0] = t.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};

export default async function ClinicPage({ params }: Params) {
  const clinic = await getClinic((await params).slug);
  const hours = clinic.openingHours as (DayHours | null)[];
  const signIn = (signup: boolean) =>
    `/api/auth/login?${new URLSearchParams({ clinic: clinic.slug, returnTo: '/book', ...(signup ? { signup: '1' } : {}) })}`;
  return (
    <>
      <MarketingNav />
      <main id="main">
        <section className="mk-hero mk-clinic-hero">
          <div
            className="mk-hero__card"
            style={{ '--mk-clinic': posterColour(clinic.branding.primaryColour) } as CSSProperties}
          >
            <Blob seed={14} lobes={6} depth={0.3} className="mk-hero__blob mk-hero__blob--a" />
            <div className="mk-hero__text">
              <h1 className="mk-hero__title">{clinic.name}</h1>
              {clinic.branding.tagline && (
                <p className="mk-serif mk-tagline">{clinic.branding.tagline}</p>
              )}
              <p className="mk-hero__actions">
                <a href={signIn(false)} className="mk-pill mk-pill--paper">
                  Book a visit
                </a>
                <a href={signIn(true)} className="mk-pill mk-pill--line">
                  I am new here
                </a>
              </p>
              <p className="mt-4 max-w-md">New clients only need a name and an email address.</p>
            </div>
            <div className="mk-cards">
              <section className="mk-card">
                <h2 className="mk-display">contact</h2>
                {clinic.address && <p>{clinic.address}</p>}
                {clinic.phone && (
                  <a
                    className="mt-1 inline-block text-xl font-bold underline underline-offset-4"
                    href={`tel:${clinic.phone}`}
                  >
                    {clinic.phone}
                  </a>
                )}
              </section>
              <section className="mk-card">
                <h2 className="mk-display">opening hours</h2>
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                    const h = hours[d];
                    return (
                      <div key={d} className="contents">
                        <dt>{DAYS[d]}</dt>
                        <dd className="font-bold">
                          {h ? `${time(h.open)} to ${time(h.close)}` : 'Closed'}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            </div>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </>
  );
}
