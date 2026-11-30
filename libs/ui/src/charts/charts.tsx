'use client';
import { type ReactNode, useId, useMemo, useState } from 'react';
import { cn } from '../cn';

/** Round axis ticks from zero to just above the largest value. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

export interface ChartPoint {
  label: string;
  value: number;
}

interface ChartFrameProps {
  title: string;
  /** Says what the chart shows, for people who cannot see it. */
  summary: string;
  headers: readonly [string, string];
  points: readonly ChartPoint[];
  format: (value: number) => string;
  children: ReactNode;
  className?: string | undefined;
}

/** Every chart carries its data as a table, so nothing depends on seeing colour or hovering. */
function ChartFrame({
  title,
  summary,
  headers,
  points,
  format,
  children,
  className,
}: ChartFrameProps) {
  const id = useId();
  return (
    <figure
      className={cn('rounded-card border border-line bg-surface p-5 shadow-card', className)}
      aria-labelledby={id}
    >
      <figcaption id={id} className="heading mb-4 text-lg">
        {title}
      </figcaption>
      <div role="img" aria-label={summary}>
        {children}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold text-brand-ink">
          Show as table
        </summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className="py-1 text-ink-2">
                  {headers[0]}
                </th>
                <th scope="col" className="py-1 text-right text-ink-2">
                  {headers[1]}
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.label} className="border-t border-line">
                  <td className="py-1">{p.label}</td>
                  <td className="py-1 text-right tabular-nums">{format(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export interface ChartProps {
  title: string;
  points: readonly ChartPoint[];
  headers: readonly [string, string];
  format?: (value: number) => string;
  /** Compact form for axis ticks. */
  formatTick?: (value: number) => string;
  className?: string;
}

const plain = (v: number) => v.toLocaleString('en-AU');
const W = 560;
const H = 220;
const PAD = { top: 12, right: 16, bottom: 28, left: 56 };

const summarise = (
  title: string,
  points: readonly ChartPoint[],
  format: (v: number) => string,
): string => {
  if (points.length === 0) return `${title}: no data for this period.`;
  const top = points.reduce((a, b) => (b.value > a.value ? b : a));
  const total = points.reduce((n, p) => n + p.value, 0);
  return `${title}. ${points.length} points totalling ${format(total)}. Highest: ${top.label} at ${format(top.value)}.`;
};

function Axis({
  ticks,
  y,
  formatTick,
}: {
  ticks: number[];
  y: (v: number) => number;
  formatTick: (v: number) => string;
}) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" />
          <text
            x={PAD.left - 8}
            y={y(t)}
            dy="0.32em"
            textAnchor="end"
            className="fill-ink-2 text-[14px] tabular-nums"
          >
            {formatTick(t)}
          </text>
        </g>
      ))}
    </g>
  );
}

export function LineChart({
  title,
  points,
  headers,
  format = plain,
  formatTick = format,
  className,
}: ChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const geometry = useMemo(() => {
    const ticks = niceTicks(Math.max(0, ...points.map((p) => p.value)));
    const max = ticks.at(-1) ?? 1;
    const x = (i: number) =>
      PAD.left + (points.length <= 1 ? 0.5 : i / (points.length - 1)) * (W - PAD.left - PAD.right);
    const y = (v: number) => H - PAD.bottom - (Math.max(0, v) / max) * (H - PAD.top - PAD.bottom);
    const line = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
      .join('');
    return { ticks, x, y, line };
  }, [points]);
  const { ticks, x, y, line } = geometry;
  const last = points.length - 1;
  const labelled = [...new Set([0, Math.floor(last / 2), last])].filter((i) => i >= 0);
  const active = hover === null ? undefined : points[hover];

  return (
    <ChartFrame
      {...{ title, summary: summarise(title, points, format), headers, points, format, className }}
    >
      {points.length === 0 ? (
        <p className="py-16 text-center text-ink-2">No data for this period</p>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="block w-full"
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const px = ((e.clientX - box.left) / box.width) * W;
              const ratio = (px - PAD.left) / (W - PAD.left - PAD.right);
              setHover(Math.min(last, Math.max(0, Math.round(ratio * last))));
            }}
            onPointerLeave={() => setHover(null)}
          >
            <Axis ticks={ticks} y={y} formatTick={formatTick} />
            <path
              d={`${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`}
              fill="var(--chart-1)"
              opacity="0.1"
            />
            <path
              d={line}
              fill="none"
              stroke="var(--chart-1)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {hover !== null && active && (
              <g>
                <line
                  x1={x(hover)}
                  x2={x(hover)}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  stroke="var(--line-strong)"
                />
                <circle
                  cx={x(hover)}
                  cy={y(active.value)}
                  r="5"
                  fill="var(--chart-1)"
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              </g>
            )}
            {labelled.map((i) => (
              <text
                key={i}
                x={x(i)}
                y={H - 8}
                textAnchor={
                  i === 0 && last > 0 ? 'start' : i === last && last > 0 ? 'end' : 'middle'
                }
                className="fill-ink-2 text-[14px]"
              >
                {points[i]?.label}
              </text>
            ))}
          </svg>
          {hover !== null && active && (
            <div
              className="pointer-events-none absolute top-0 rounded-control border border-line bg-surface px-3 py-1.5 text-sm shadow-overlay"
              style={{
                left: `${(x(hover) / W) * 100}%`,
                transform: `translateX(${hover > last / 2 ? 'calc(-100% - 10px)' : '10px'})`,
              }}
            >
              <span className="block font-semibold tabular-nums">{format(active.value)}</span>
              <span className="text-ink-2">{active.label}</span>
            </div>
          )}
        </div>
      )}
    </ChartFrame>
  );
}

/** Horizontal bars: long names stay readable and every value is printed at its tip. */
export function BarChart({ title, points, headers, format = plain, className }: ChartProps) {
  const max = Math.max(1, ...points.map((p) => p.value));
  return (
    <ChartFrame
      {...{ title, summary: summarise(title, points, format), headers, points, format, className }}
    >
      {points.length === 0 ? (
        <p className="py-16 text-center text-ink-2">No data for this period</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {points.map((p) => (
            <li
              key={p.label}
              className="group grid grid-cols-[minmax(6rem,10rem)_1fr] items-center gap-3"
              title={`${p.label}: ${format(p.value)}`}
            >
              <span className="truncate text-right text-ink-2">{p.label}</span>
              <span className="flex items-center gap-2">
                <span
                  className="block h-5 min-w-0.5 rounded-r-[4px] bg-[var(--chart-1)] transition-opacity group-hover:opacity-80"
                  style={{ width: `calc((100% - 6rem) * ${Math.max(0, p.value) / max})` }}
                />
                <span className="font-semibold tabular-nums">{format(p.value)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </ChartFrame>
  );
}

/** Headline figures in a row. Two across on phones that fit them, one on the narrowest. */
export function StatGrid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function StatTile({
  label,
  value,
  detail,
  tone = 'neutral',
  className,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: 'neutral' | 'bad' | 'good';
  className?: string;
}) {
  return (
    <div
      className={cn('rounded-card border border-line bg-surface p-4 shadow-card sm:p-5', className)}
    >
      <p className="text-sm font-medium text-ink-2">{label}</p>
      <p className="money mt-2 text-xl leading-none sm:text-3xl">{value}</p>
      {detail && (
        <p
          className={cn(
            'mt-2 text-sm',
            tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : 'text-ink-2',
          )}
        >
          {detail}
        </p>
      )}
    </div>
  );
}

export function Meter({
  label,
  value,
  text,
  className,
}: {
  label: string;
  value: number;
  text: string;
  className?: string;
}) {
  const clamped = Math.min(1, Math.max(0, value));
  return (
    <div className={className}>
      <div className="mb-1 flex justify-between gap-3">
        <span>{label}</span>
        <span className="font-semibold tabular-nums">{text}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuenow={Math.round(clamped * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={text}
        className="h-2 overflow-hidden rounded-full bg-brand-soft"
      >
        <div
          className="h-full rounded-full bg-[var(--chart-1)]"
          style={{ width: `${clamped * 100}%` }}
        />
      </div>
    </div>
  );
}
