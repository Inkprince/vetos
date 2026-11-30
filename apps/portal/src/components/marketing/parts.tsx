import { cn } from '@vetos/ui';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { Logo } from '../logo';
import { BoxScribble, LoopArrow, RingText, Underline } from './scribbles';
import { Ball, Bone, CatFace, DogFace, Fish, HeartBeat, Paw, Syringe } from './stickers';

const staffUrl = () => process.env['WEB_URL'] ?? 'http://localhost:3000';

export function MarketingNav({ onLight = false }: { onLight?: boolean }) {
  return (
    <header className={cn('mk-nav', onLight && 'mk-nav--light')}>
      <Link href="/" className="mk-nav__logo">
        <Logo />
        <span className="sr-only">, home</span>
      </Link>
      <nav aria-label="Main" className="mk-nav__links">
        <Link href="/#clinics" className="mk-nav__link">
          Find your clinic
        </Link>
        <Link href="/for-clinics" className="mk-nav__link">
          For clinics
        </Link>
        <Link href="/login" className="mk-pill mk-pill--nav">
          Sign in
        </Link>
      </nav>
    </header>
  );
}

/** A word the eye should land on, with a hand-drawn line under it. */
export const Drawn = ({ children }: { children: ReactNode }) => (
  <em className="mk-drawn">
    {children}
    <Underline className="mk-drawn__line mk-draw" />
  </em>
);

/** A sentence too wide for the screen slides past as you scroll. It wraps where that is not supported or not wanted. */
export function SlidingWords({
  words,
  boxed,
  children,
}: {
  words: string;
  boxed: string;
  children: ReactNode;
}) {
  const letters = (text: string, from: number) =>
    text.split(' ').map((word, w, all) => {
      const before = all.slice(0, w).join(' ').length + (w ? 1 : 0);
      return (
        <span key={w}>
          {w > 0 && ' '}
          <span className="mk-words__word">
            {[...word].map((letter, i) => (
              <span
                key={i}
                className="mk-words__letter"
                style={{ '--i': from + before + i } as CSSProperties}
              >
                {letter}
              </span>
            ))}
          </span>
        </span>
      );
    });
  return (
    <section className="mk-words">
      <div className="mk-words__pin">
        {/* Read as one sentence; the letters are only there to move. */}
        <h2 className="mk-display mk-words__text">
          <span className="sr-only">{`${words} ${boxed}`}</span>
          <span aria-hidden className="mk-words__track">
            <LoopArrow className="mk-words__arrow" />
            {letters(words, 0)}{' '}
            <span className="mk-words__box">
              {letters(boxed, words.length + 1)}
              <BoxScribble className="mk-words__line" />
            </span>
          </span>
        </h2>
        <p className="mk-words__body">{children}</p>
      </div>
    </section>
  );
}

export interface FanCard {
  title: string;
  items: string[];
  tone: 'green' | 'blue' | 'orange' | 'maroon' | 'pink';
  sticker: ReactNode;
}

/** Overlapping cards. The one under the pointer straightens and its neighbours make room. */
export const Fan = ({ cards }: { cards: readonly FanCard[] }) => (
  <ul className="mk-fan">
    {cards.map((c) => (
      <li key={c.title} className={`mk-fan__card mk-tone--${c.tone}`}>
        <span className="mk-fan__sticker">{c.sticker}</span>
        <h3 className="mk-fan__title">{c.title}</h3>
        <hr className="mk-fan__rule" />
        <ul className="mk-fan__list">
          {c.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </li>
    ))}
  </ul>
);

const BAND = [
  ['dogs', DogFace],
  ['cats', CatFace],
  ['rabbits', Paw],
  ['birds', Ball],
  ['reptiles', Fish],
  ['horses', Bone],
] as const;

/** Two crossing bands that move with the page, so nothing moves on its own. */
export const Bands = () => (
  <div aria-hidden className="mk-bands">
    {['a', 'b'].map((band) => (
      <div key={band} className={`mk-band mk-band--${band}`}>
        <div className="mk-band__track">
          {[...BAND, ...BAND].map(([word, Art], i) => (
            <span key={i} className="mk-band__group">
              <span className={i % 2 ? 'mk-band__word mk-serif' : 'mk-band__word'}>{word}</span>
              <Art className="mk-band__sticker" />
            </span>
          ))}
        </div>
      </div>
    ))}
  </div>
);

/** The big round button. Its ring turns only while someone points at it. */
export const RoundButton = ({
  href,
  ring,
  ringId,
  children,
}: {
  href: string;
  ring: string;
  ringId: string;
  children: ReactNode;
}) => (
  <a href={href} className="mk-round">
    <RingText id={ringId} text={ring} className="mk-round__ring" />
    <span className="mk-round__label">{children}</span>
  </a>
);

export function MarketingFooter() {
  return (
    <footer className="mk-footer">
      <div className="mk-footer__panel">
        <div className="mk-footer__cols">
          <div>
            <h2 className="mk-tag">Pet owners</h2>
            <p className="mk-footer__big">
              <Link href="/#clinics">Find your clinic</Link>
              <Link href="/login">Sign in</Link>
            </p>
          </div>
          <div>
            <h2 className="mk-tag">Clinics</h2>
            <p className="mk-footer__big">
              <Link href="/for-clinics">What VetOS does</Link>
              <a href={staffUrl()}>Staff sign-in</a>
            </p>
          </div>
          <div>
            <h2 className="mk-tag">Emergency?</h2>
            <p className="mk-footer__note">
              Call your clinic. Its phone number is on its page here.
            </p>
          </div>
        </div>
        <div aria-hidden className="mk-footer__logo">
          <span className="mk-footer__word">vetos</span>
          {[DogFace, HeartBeat, Bone, CatFace, Syringe, Ball].map((Art, i) => (
            <Art key={i} className={`mk-footer__sticker mk-footer__sticker--${i}`} />
          ))}
        </div>
      </div>
    </footer>
  );
}
