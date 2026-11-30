/** Die-cut stickers, drawn for VetOS: thick ink, flat colour, a white cut edge. */
import type { ReactNode } from 'react';

const INK = '#0c1c15';

export const StickerDefs = () => (
  <svg width="0" height="0" aria-hidden className="absolute">
    <defs>
      <filter id="sticker-edge" x="-25%" y="-25%" width="150%" height="150%">
        <feMorphology in="SourceAlpha" operator="dilate" radius="4.5" result="grown" />
        <feFlood floodColor="#ffffff" />
        <feComposite in2="grown" operator="in" result="edge" />
        <feMerge>
          <feMergeNode in="edge" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  </svg>
);

const Sticker = ({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}) => (
  <svg viewBox="-10 -10 120 120" aria-hidden className={className}>
    <g
      filter="url(#sticker-edge)"
      stroke={INK}
      strokeWidth="4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </g>
  </svg>
);

type P = { className?: string };

export const Bone = ({ className }: P) => (
  <Sticker className={className}>
    <path
      d="M26 34c-12-10-24 4-15 13-9 9 3 23 15 13l48 4c10 12 24 0 15-10 9-9-4-24-15-14z"
      fill="#f0ebe6"
      transform="rotate(-18 50 50)"
    />
  </Sticker>
);

export const Paw = ({ className }: P) => (
  <Sticker className={className}>
    <circle cx="50" cy="50" r="44" fill="#a8e86b" />
    <g fill={INK} stroke="none">
      <path d="M50 50c12 0 22 11 20 20-2 8-11 6-20 6s-18 2-20-6c-2-9 8-20 20-20z" />
      <ellipse cx="27" cy="47" rx="7" ry="9" transform="rotate(-22 27 47)" />
      <ellipse cx="41" cy="31" rx="7" ry="10" />
      <ellipse cx="59" cy="31" rx="7" ry="10" />
      <ellipse cx="73" cy="47" rx="7" ry="9" transform="rotate(22 73 47)" />
    </g>
  </Sticker>
);

export const DogFace = ({ className }: P) => (
  <Sticker className={className}>
    <path d="M24 34c0-16 12-24 26-24s26 8 26 24v26c0 18-12 30-26 30S24 78 24 60z" fill="#ffd6c6" />
    <path
      d="M26 18C8 14 4 40 12 56c5 9 14 4 14-6zM74 18c18-4 22 22 14 38-5 9-14 4-14-6z"
      fill="#a0325a"
    />
    <path d="M42 62c0-6 16-6 16 0 0 5-5 8-8 8s-8-3-8-8z" fill={INK} />
    <path d="M50 70v6c-3 5-11 4-12-1m12 1c3 5 11 4 12-1" fill="none" />
    <path d="M46 80c0 12 12 12 12 0" fill="#f0befa" />
    <g fill={INK} stroke="none">
      <circle cx="38" cy="46" r="4.5" />
      <circle cx="62" cy="46" r="4.5" />
    </g>
  </Sticker>
);

export const CatFace = ({ className }: P) => (
  <Sticker className={className}>
    <path d="M16 12l20 14c9-3 19-3 28 0l20-14v44c0 22-16 34-34 34S16 78 16 56z" fill="#82a0ff" />
    <path d="M45 60h10l-5 6z" fill="#f0befa" />
    <path
      d="M50 66v5c-3 5-10 4-12 0m12 0c3 5 10 4 12 0M22 60 6 57m16 10L8 70m70-10 16-3M78 67l14 3"
      fill="none"
    />
    <g fill={INK} stroke="none">
      <ellipse cx="35" cy="49" rx="4.5" ry="6.5" />
      <ellipse cx="65" cy="49" rx="4.5" ry="6.5" />
    </g>
  </Sticker>
);

export const Ball = ({ className }: P) => (
  <Sticker className={className}>
    <circle cx="50" cy="50" r="38" fill="#e6fab9" />
    <path d="M22 24c18 16 18 36 0 52M78 24c-18 16-18 36 0 52" fill="none" />
  </Sticker>
);

export const Fish = ({ className }: P) => (
  <Sticker className={className}>
    <path d="M8 50c14-26 48-28 62-6l20-16c-4 16-4 28 0 44L70 56C56 78 22 76 8 50z" fill="#f5693c" />
    <path d="M36 36c8 8 8 20 0 28" fill="none" />
    <circle cx="24" cy="46" r="3" fill={INK} />
  </Sticker>
);

export const HeartBeat = ({ className }: P) => (
  <Sticker className={className}>
    <path
      d="M50 88C14 62 8 46 12 32c5-18 28-20 38-2 10-18 33-16 38 2 4 14-2 30-38 56z"
      fill="#a0325a"
    />
    <path d="M18 48h18l6-14 12 26 6-12h22" fill="none" stroke="#f0ebe6" />
  </Sticker>
);

export const Syringe = ({ className }: P) => (
  <Sticker className={className}>
    <g transform="rotate(45 50 50)">
      <path d="M38 18h24v52H38z" fill="#f0ebe6" />
      <path d="M38 42h24v28H38z" fill="#82a0ff" />
      <path d="M50 70v28M50 18V2M38 2h24M30 18h40" fill="none" />
    </g>
  </Sticker>
);

export const Calendar = ({ className }: P) => (
  <Sticker className={className}>
    <rect x="12" y="20" width="76" height="70" rx="10" fill="#f0ebe6" />
    <path d="M12 42h76V30a10 10 0 0 0-10-10H22a10 10 0 0 0-10 10z" fill="#f5693c" />
    <path d="M32 10v18M68 10v18" />
    <path d="M34 64l11 11 22-22" fill="none" stroke="#2d7864" strokeWidth="8" />
  </Sticker>
);

export const Receipt = ({ className }: P) => (
  <Sticker className={className}>
    <path
      d="M20 8l10 8 10-8 10 8 10-8 10 8 10-8v84l-10-8-10 8-10-8-10 8-10-8-10 8z"
      fill="#f0ebe6"
    />
    <path d="M34 34h32M34 48h20M34 64h32" fill="none" />
  </Sticker>
);

export const Chat = ({ className, label }: P & { label: string }) => (
  <svg viewBox="-10 -10 180 120" aria-hidden className={className}>
    <g filter="url(#sticker-edge)" stroke={INK} strokeWidth="4" strokeLinejoin="round">
      <path
        d="M14 4h132a10 10 0 0 1 10 10v48a10 10 0 0 1-10 10H56L36 94l2-22H14A10 10 0 0 1 4 62V14A10 10 0 0 1 14 4z"
        fill="#f0befa"
      />
    </g>
    <text
      x="80"
      y="47"
      textAnchor="middle"
      fontSize="21"
      fontWeight="900"
      fill={INK}
      className="mk-ring-text"
    >
      {label}
    </text>
  </svg>
);

export const Sparkle = ({ className }: P) => (
  <Sticker className={className}>
    <path
      d="M50 4c4 30 16 42 46 46-30 4-42 16-46 46-4-30-16-42-46-46 30-4 42-16 46-46z"
      fill="#f0befa"
    />
  </Sticker>
);
