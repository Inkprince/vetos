/** Flat, ink-outlined drawings for the desk, anchored to the bottom edge of whatever holds them. */
const INK = '#0c1c15';
const art = { viewBox: '0 0 160 120', 'aria-hidden': true, className: 'w-full' } as const;

/** A dog and a cat on the waiting-room bench. */
export const WaitingBench = () => (
  <svg {...art}>
    <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M38 120V74c0-16 10-26 24-26s24 10 24 26v46z" fill="#ffd6c6" />
      <path
        d="M40 60c-12-4-15 10-10 22 4 8 11 4 12-4zM84 60c12-4 15 10 10 22-4 8-11 4-12-4z"
        fill="#8a4f33"
      />
      <path d="M62 78l-5-5h10z" fill={INK} />
      <path d="M62 78v5m0 0c-3 4-8 3-9 0m9 0c3 4 8 3 9 0" fill="none" />
      <path d="M46 96h32" stroke="#9c2115" strokeWidth="6" />
      <circle cx="62" cy="101" r="5" fill="#f2c76b" />
      <path d="M100 120V86l-3-18 12 8h14l12-8-3 18v34z" fill="#d3ddff" />
      <path d="M116 92l-3-3h6zM116 92v3m-18-4-9-2m9 6-9 1m45-5 9-2m-9 6 9 1" fill="none" />
      <path d="M134 118c14-2 18-14 12-24" fill="none" />
    </g>
    <g fill={INK}>
      <circle cx="53" cy="68" r="2.8" />
      <circle cx="71" cy="68" r="2.8" />
      <circle cx="108" cy="85" r="2.4" />
      <circle cx="124" cy="85" r="2.4" />
    </g>
  </svg>
);

/** A vial, a syringe and a torn-off date. */
export const Vaccines = () => (
  <svg {...art}>
    <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      <rect x="18" y="46" width="58" height="80" rx="6" fill="#fff" transform="rotate(-7 47 86)" />
      <path d="M17 64l58-7" fill="none" />
      <path d="M30 42l1 10m29-14 1 10" />
      <path d="M33 90l8 8 16-20" fill="none" stroke="#1c8060" strokeWidth="5" />
      <path d="M92 70h34v46a6 6 0 0 1-6 6H98a6 6 0 0 1-6-6z" fill="#a8e86b" />
      <path d="M96 56h26v14H96z" fill="#d3ddff" />
      <path d="M92 88h34v18H92z" fill="#fff" />
      <path d="M100 97h18" />
      <g transform="rotate(38 120 36)">
        <path d="M112 8h16v36h-16z" fill="#fff" />
        <path d="M112 24h16v20h-16z" fill="#ffd6c6" />
        <path d="M120 44v16M120 8V-2m-7 0h14" fill="none" />
      </g>
    </g>
  </svg>
);

/** A till receipt curling out beside two coins. */
export const Receipts = () => (
  <svg {...art}>
    <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M34 22l9 6 9-6 9 6 9-6 9 6 9-6v100H34z" fill="#fff" />
      <path d="M44 46h34M44 60h22m6 0h6M44 74h18m10 0h6M44 92h34" fill="none" />
      <path d="M96 120V98h44v22" fill="#f2c76b" />
      <ellipse cx="118" cy="98" rx="22" ry="8" fill="#f9e3ad" />
      <path d="M96 108c0 5 10 8 22 8s22-3 22-8" fill="none" />
      <circle cx="122" cy="56" r="20" fill="#a8e86b" />
      <path d="M128 49c-2-3-12-4-12 2 0 7 13 3 13 10 0 6-12 6-14 1m7-17v24" fill="none" />
    </g>
  </svg>
);

/** A letter with a paw for a seal. */
export const Letters = () => (
  <svg {...art}>
    <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      <rect x="34" y="28" width="92" height="66" rx="6" fill="#fff" transform="rotate(5 80 60)" />
      <rect x="24" y="52" width="104" height="72" rx="8" fill="#d3ddff" />
      <path d="M24 60l52 34 52-34" fill="none" />
      <circle cx="76" cy="92" r="15" fill="#a8e86b" />
    </g>
    <g fill={INK}>
      <ellipse cx="76" cy="96" rx="6" ry="5" />
      <circle cx="68" cy="89" r="2.6" />
      <circle cx="73.5" cy="84.5" r="2.6" />
      <circle cx="79" cy="84.5" r="2.6" />
      <circle cx="84" cy="89" r="2.6" />
    </g>
  </svg>
);
