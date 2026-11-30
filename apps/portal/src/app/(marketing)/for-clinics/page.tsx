import type { Metadata } from 'next';
import Image from 'next/image';
import {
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
  Calendar,
  CatFace,
  Chat,
  HeartBeat,
  Paw,
  Receipt,
  Sparkle,
  Syringe,
} from '@/components/marketing/stickers';

const description =
  'Appointments, patient records, billing, staff and reporting for vet clinics and clinic groups.';

export const metadata: Metadata = {
  title: 'For clinics',
  description,
  alternates: { canonical: '/for-clinics' },
  openGraph: { title: 'VetOS for clinics', description, type: 'website' },
};

const CARDS: FanCard[] = [
  {
    title: 'calendar',
    tone: 'green',
    sticker: <Calendar />,
    items: ['Drag a visit to move it', 'No double bookings', 'Walk-ins by urgency'],
  },
  {
    title: 'records',
    tone: 'blue',
    sticker: <HeartBeat />,
    items: ['Visit notes from templates', 'Allergies beside every visit', 'Lab results and files'],
  },
  {
    title: 'billing',
    tone: 'orange',
    sticker: <Receipt />,
    items: ['Invoices from finished visits', 'Card payments and plans', 'End-of-day reports'],
  },
  {
    title: 'team',
    tone: 'maroon',
    sticker: <Paw />,
    items: ['A role for each job', 'Roster and leave', 'An audit trail of every change'],
  },
  {
    title: 'owners',
    tone: 'pink',
    sticker: <Ball />,
    items: ['Online booking', 'Reminders by email and text', 'Messages in one inbox'],
  },
];

const SHOTS = [
  {
    src: '/marketing/calendar.jpg',
    title: 'see the week',
    text: 'Every vet’s bookings in one grid. Drag a visit to a new time and its length stays the same.',
    alt: 'The VetOS calendar showing a week of appointments',
  },
  {
    src: '/marketing/record.jpg',
    title: 'know the patient',
    text: 'History, vaccinations, results and files together, with allergies where nobody can miss them.',
    alt: 'A patient record in dark mode, with an allergy warning beside the visit history',
  },
  {
    src: '/marketing/reports.jpg',
    title: 'follow the numbers',
    text: 'Revenue, no-shows and how full each day was, for one clinic or the whole group.',
    alt: 'The VetOS reports page with revenue and appointment charts',
  },
];

export default function ForClinicsPage() {
  const signIn = `${process.env['WEB_URL'] ?? 'http://localhost:3000'}/login`;
  const contact = process.env['CONTACT_EMAIL'];
  return (
    <>
      <MarketingNav />
      <main id="main">
        <section className="mk-hero">
          <div className="mk-hero__card mk-hero__card--deep">
            <Blob seed={9} lobes={5} depth={0.42} className="mk-hero__blob mk-hero__blob--b" />
            <div className="mk-hero__text">
              <h1 className="mk-hero__title">
                <span className="mk-hero__line">run the</span>{' '}
                <span className="mk-hero__line">
                  whole <em>clinic</em>
                </span>{' '}
                <span className="mk-hero__line">from one</span>{' '}
                <span className="mk-hero__line">
                  <span className="mk-hero__circled">
                    screen
                    <WordLoop className="mk-hero__loop" />
                  </span>
                </span>
              </h1>
              <p className="mk-hero__lede">{description}</p>
              <p className="mk-hero__actions">
                {contact && (
                  <a href={`mailto:${contact}`} className="mk-pill mk-pill--lime">
                    Email us
                  </a>
                )}
                <a
                  href={signIn}
                  className={contact ? 'mk-pill mk-pill--line' : 'mk-pill mk-pill--lime'}
                >
                  Staff sign-in
                </a>
              </p>
            </div>
            <div className="mk-hero__art">
              <Blob seed={14} lobes={6} depth={0.3} className="mk-hero__blob mk-hero__blob--a" />
              <figure className="mk-photo mk-photo--shot">
                <Image
                  src="/marketing/today.jpg"
                  alt="The VetOS Today page: two animals waiting, and where every visit stands"
                  width={1280}
                  height={800}
                  priority
                  sizes="(max-width: 56rem) 78vw, 25rem"
                />
              </figure>
              <HeartBeat className="mk-float mk-float--tl" />
              <Chat label="next please" className="mk-float mk-float--tr" />
              <Syringe className="mk-float mk-float--br" />
              <span className="mk-badge">
                <RingText id="hero-ring" text="book ✦ treat ✦ bill ✦ book ✦ treat ✦ bill ✦ " />
                <Paw className="mk-badge__core" />
              </span>
            </div>
          </div>
        </section>

        <SlidingWords words="reception, vets and nurses on the same" boxed="page">
          Everyone works from the same day, and sees only what their role should see.
        </SlidingWords>

        <section className="mk-section mk-fan-section">
          <h2 className="mk-display">
            it does the <Drawn>lot:</Drawn>
          </h2>
          <Fan cards={CARDS} />
        </section>

        <section className="mk-dark">
          <div className="mk-section">
            <h2 className="mk-display mk-section__head">
              take a <Drawn>look</Drawn>
            </h2>
            <div className="mk-deck">
              {SHOTS.map((s) => (
                <article key={s.src} className="mk-shot">
                  <figure className="mk-shot__frame">
                    <Image
                      src={s.src}
                      alt={s.alt}
                      width={1280}
                      height={800}
                      sizes="(max-width: 48rem) 94vw, 50rem"
                    />
                  </figure>
                  <div>
                    <h3 className="mk-display">{s.title}</h3>
                    <p>{s.text}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mk-cta">
          <Blob seed={33} lobes={7} depth={0.3} className="mk-cta__blob" />
          <h2 className="mk-display">
            already with <em>us?</em>
          </h2>
          <div className="mk-cta__action">
            <LoopArrow className="mk-cta__arrow mk-draw" />
            <RoundButton
              href={signIn}
              ringId="cta-ring"
              ring="open the desk ✦ open the desk ✦ open the desk ✦ "
            >
              staff
              <br />
              sign-in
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
