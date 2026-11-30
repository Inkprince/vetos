/** Hand-drawn line work and seeded blobs, carried over from the author's own portfolio. */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const line = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const LoopArrow = (p: P) => (
  <svg viewBox="0 0 220 120" aria-hidden {...p}>
    <path
      {...line}
      strokeWidth="2.4"
      d="M6 108C18 52 60 18 104 30c34 9 30 52 6 52c-24 0-22-40 14-56c30-13 64 4 86 46"
    />
    <path {...line} strokeWidth="2.4" d="M194 58l16 14-20 4" />
  </svg>
);

const stretch = { preserveAspectRatio: 'none', 'aria-hidden': true } as const;

export const WordLoop = (p: P) => (
  <svg viewBox="0 0 240 80" {...stretch} {...p}>
    <path
      {...line}
      strokeWidth="2.5"
      vectorEffect="non-scaling-stroke"
      d="M40 18C90 4 196 6 226 26c20 14-30 38-110 44C52 74 8 62 12 42C16 22 70 10 132 10"
    />
  </svg>
);

export const Underline = (p: P) => (
  <svg viewBox="0 0 240 30" {...stretch} {...p}>
    <path
      {...line}
      strokeWidth="2.5"
      vectorEffect="non-scaling-stroke"
      d="M4 12C70 4 160 4 236 9"
    />
    <path
      {...line}
      strokeWidth="2.5"
      vectorEffect="non-scaling-stroke"
      d="M30 24c40-8 100-8 150-5"
    />
  </svg>
);

export const BoxScribble = (p: P) => (
  <svg viewBox="0 0 200 120" {...stretch} {...p}>
    <path
      {...line}
      strokeWidth="4"
      vectorEffect="non-scaling-stroke"
      d="M22 14C80 8 150 6 190 12c4 30 6 62 2 98c-60 4-120 6-182 2C6 80 4 46 8 10c30-3 60-2 84 0"
    />
  </svg>
);

export const Swoosh = (p: P) => (
  <svg viewBox="0 0 60 60" aria-hidden {...p}>
    <path {...line} strokeWidth="2.6" d="M8 34c6-12 14-20 26-24" />
    <path {...line} strokeWidth="2.6" d="M18 50c6-12 14-18 28-22" />
  </svg>
);

/** Text set around a circle. Decorative: the words are always said elsewhere too. */
export const RingText = ({
  id,
  text,
  className,
}: {
  id: string;
  text: string;
  className?: string;
}) => (
  <svg viewBox="0 0 200 200" className={className} aria-hidden>
    <defs>
      <path id={id} d="M100 100m-78 0a78 78 0 1 1 156 0a78 78 0 1 1-156 0" />
    </defs>
    <text fontWeight="900" fontSize="19" fill="currentColor" className="mk-ring-text">
      <textPath href={`#${id}`} textLength="485" lengthAdjust="spacing">
        {text}
      </textPath>
    </text>
  </svg>
);

/** Mulberry32: the same seed always draws the same blob, on the server and in the browser. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth closed splat: `lobes` arms, `depth` how deep the gaps between them go. */
export function blobPath(seed: number, lobes = 6, depth = 0.32, points = 48): string {
  const rand = random(seed);
  const phase = rand() * Math.PI * 2;
  const wobble = Array.from({ length: lobes }, () => 0.75 + rand() * 0.5);
  const at = Array.from({ length: points }, (_, i): [number, number] => {
    const a = (i / points) * Math.PI * 2;
    const lobe = Math.floor(((a + phase) / (Math.PI * 2)) * lobes) % lobes;
    const swell = Math.max(0, Math.sin((lobes * (a + phase)) / 2)) ** 0.8;
    const r = (100 * (1 - depth) + 100 * depth * swell * (wobble[lobe] ?? 1)) * 1.9;
    return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
  });
  const point = (i: number) => at[(i + points) % points] ?? [200, 200];
  const n = (v: number) => v.toFixed(1);
  // Catmull-Rom through the points, as cubic Béziers.
  const curves = at.map((p1, i) => {
    const [p0, p2, p3] = [point(i - 1), point(i + 1), point(i + 2)];
    return `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  });
  const first = point(0);
  return `M${n(first[0])} ${n(first[1])}${curves.join('')}Z`;
}

export const Blob = ({
  seed,
  lobes,
  depth,
  className,
}: {
  seed: number;
  lobes?: number;
  depth?: number;
  className?: string;
}) => (
  <svg viewBox="0 0 400 400" aria-hidden className={className}>
    <path d={blobPath(seed, lobes, depth)} fill="currentColor" />
  </svg>
);
