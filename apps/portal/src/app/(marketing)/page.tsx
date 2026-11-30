import { PublicClinicsDocument } from '@vetos/graphql-schema';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  Bands,
  Drawn,
  Fan,
  type FanCard,
  MarketingFooter,
  MarketingNav,
  RoundButton,
  SlidingWords,
} from '@/components/marketing/parts';
import { Blob, LoopArrow, RingText, WordLoop } from '@/components/marketing/scribbles';
import {
  Ball,
  Bone,
  Calendar,
  CatFace,
  Chat,
  DogFace,
  Fish,
  HeartBeat,
  Paw,
  Receipt,
  Sparkle,
  Syringe,
} from '@/components/marketing/stickers';
import { getSession, serverRequest } from '@/lib/server';

export const metadata: Metadata = {
  title: { absolute: 'VetOS: book a vet visit online' },
  alternates: { canonical: '/' },
};

const CARDS: FanCard[] = [
  {
    title: 'book',
    tone: 'green',
    sticker: <Calendar />,
    items: [
      'See the times that are free',
      'Choose a vet, or any vet',
      'Cancel without a phone call',
    ],
  },
  {
    title: 'visits',
    tone: 'blue',
    sticker: <HeartBeat />,
    items: [
      'Read what the vet wrote for you',
      'Download records as a PDF',
      'Take them to another clinic',
    ],
  },
  {
    title: 'vaccines',
    tone: 'orange',
    sticker: <Syringe />,
    items: ['What was given, and when', 'When the next one is due', 'What is overdue'],
  },
  {
    title: 'invoices',
    tone: 'maroon',
    sticker: <Receipt />,
    items: ['See what you owe', 'Pay by card', 'Download a copy'],
  },
  {
    title: 'messages',
    tone: 'pink',
    sticker: <Ball />,
    items: ['Write to your clinic', 'Reminders before a visit', 'Choose email or text'],
  },
];

const CLINIC_ART = [DogFace, CatFace, Fish, Bone];

export default async function HomePage() {
  const session = await getSession();
  if (session?.claims.role === 'pet_owner') redirect('/home');
  const clinics = await serverRequest(PublicClinicsDocument, {}, AbortSignal.timeout(5_000))
    .then((d) => d.publicClinics)
    .catch(() => []);
  return (
    <>
      <MarketingNav />
      <main id="main">
        <section className="mk-hero">
          <div className="mk-hero__card">
            <Blob seed={9} lobes={5} depth={0.42} className="mk-hero__blob mk-hero__blob--b" />
            <div className="mk-hero__text">
              <h1 className="mk-hero__title">
                <span className="mk-hero__line">book a vet</span>{' '}
                <span className="mk-hero__line">
                  <em>visit</em> online,
                </span>{' '}
                <span className="mk-hero__line">
                  <span className="mk-hero__circled">
                    any time
                    <WordLoop className="mk-hero__loop" />
                  </span>
                </span>
              </h1>
              <p className="mk-hero__lede">
                Choose your clinic, pick a time, and keep every visit summary and invoice in one
                place.
              </p>
              <p className="mk-hero__actions">
                <a href="#clinics" className="mk-pill mk-pill--lime">
                  Find your clinic
                </a>
              </p>
            </div>
            <div className="mk-hero__art">
              <Blob seed={14} lobes={6} depth={0.3} className="mk-hero__blob mk-hero__blob--a" />
              <div
                role="img"
                aria-label="An example booking: Biscuit, vaccination, Tuesday 1 December at 10:30 am with Dr Amara Nwosu"
                className="mk-photo"
              >
                <Calendar className="w-20" />
                <p className="mk-display mt-4 text-4xl">You are booked in</p>
                <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5">
                  <dt>Pet</dt>
                  <dd className="font-bold">Biscuit</dd>
                  <dt>For</dt>
                  <dd className="font-bold">Vaccination</dd>
                  <dt>When</dt>
                  <dd className="font-bold">Tue 1 Dec, 10:30 am</dd>
                  <dt>Vet</dt>
                  <dd className="font-bold">Dr Amara Nwosu</dd>
                </dl>
              </div>
              <DogFace className="mk-float mk-float--tl" />
              <Chat label="good dog!" className="mk-float mk-float--tr" />
              <Bone className="mk-float mk-float--br" />
              <span className="mk-badge">
                <RingText id="hero-ring" text="book ✦ visit ✦ pay ✦ book ✦ visit ✦ pay ✦ " />
                <Paw className="mk-badge__core" />
              </span>
            </div>
          </div>
        </section>

        <section id="clinics" className="mk-section scroll-mt-4" aria-labelledby="clinics-title">
          <h2 id="clinics-title" className="mk-display mk-section__head">
            find your <Drawn>clinic</Drawn>
          </h2>
          {clinics.length === 0 ? (
            <div className="mk-section__head">
              <p className="text-xl font-bold">Clinics could not be loaded</p>
              <p>Please try again in a moment.</p>
            </div>
          ) : (
            <ul className="mk-clinics">
              {clinics.map((c, i) => {
                const Art = CLINIC_ART[i % CLINIC_ART.length] ?? Paw;
                return (
                  <li key={c.id} className="mk-clinic">
                    <span className="mk-clinic__art">
                      <Art />
                    </span>
                    <div className="mk-clinic__text">
                      <h3 className="mk-clinic__name">
                        <Link href={`/c/${c.slug}`}>{c.name}</Link>
                      </h3>
                      {c.branding.tagline && (
                        <p className="mk-serif mt-2 text-xl">{c.branding.tagline}</p>
                      )}
                      {c.address && <p className="mt-2">{c.address}</p>}
                      <span aria-hidden className="mt-5 flex flex-1">
                        <span className="mk-clinic__go">Hours and booking</span>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <SlidingWords words="every visit, vaccine and receipt in one" boxed="place">
          What your clinic shares with you, in your own account.
        </SlidingWords>

        <section className="mk-section mk-fan-section">
          <h2 className="mk-display">
            everything you <Drawn>need:</Drawn>
          </h2>
          <Fan cards={CARDS} />
        </section>

        <section className="mk-dark">
          <Bands />
          <div className="mk-section">
            <h2 className="mk-display mk-section__head">
              how it <Drawn>works</Drawn>
            </h2>
            <ol className="mk-steps">
              <li>
                <h3>Choose your clinic</h3>
                <p>See its hours, address and phone number.</p>
              </li>
              <li>
                <h3>Add your pet</h3>
                <p>New clients only need a name and an email address.</p>
              </li>
              <li>
                <h3>Pick a time</h3>
                <p>You see only the times that are really free.</p>
              </li>
            </ol>
          </div>
        </section>

        <section className="mk-cta">
          <Blob seed={33} lobes={7} depth={0.3} className="mk-cta__blob" />
          <h2 className="mk-display">
            someone due
            <br />a <em>check-up?</em>
          </h2>
          <div className="mk-cta__action">
            <LoopArrow className="mk-cta__arrow mk-draw" />
            <RoundButton
              href="#clinics"
              ringId="cta-ring"
              ring="find your clinic ✦ pick a time ✦ find your clinic ✦ "
            >
              book
              <br />
              now
            </RoundButton>
          </div>
          <CatFace className="mk-cta__sticker mk-cta__sticker--a" />
          <Sparkle className="mk-cta__sticker mk-cta__sticker--b" />
        </section>
      </main>
      <MarketingFooter />
    </>
  );
}
