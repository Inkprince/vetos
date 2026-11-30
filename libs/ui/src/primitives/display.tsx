'use client';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { cn } from '../cn';

export type Tone = 'neutral' | 'brand' | 'good' | 'warn' | 'bad' | 'info';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-2',
  brand: 'bg-brand-soft text-brand-ink',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export const initials = (name: string): string =>
  name
    .replace(/^Dr\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

const AVATAR_TONES = [
  'var(--tag-1)',
  'var(--tag-2)',
  'var(--tag-3)',
  'var(--tag-4)',
  'var(--tag-5)',
];

/** The same name always gets the same pastel. */
export const avatarTone = (name: string): string => {
  let sum = 0;
  for (const c of name) sum = (sum * 31 + (c.codePointAt(0) ?? 0)) % 9973;
  return AVATAR_TONES[sum % AVATAR_TONES.length] ?? 'var(--tag-1)';
};

const AVATAR = { sm: 'size-8 text-sm', md: 'size-10 text-sm', lg: 'size-16 text-xl' };

/** Decorative beside a visible name, so it is hidden from screen readers unless `label` is set. */
export function Avatar({
  name,
  src,
  size = 'md',
  label,
  className,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof AVATAR;
  label?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const shared = cn(
    'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-[#0c1c15]',
    AVATAR[size],
    className,
  );
  if (src && !failed) {
    // Signed, short-lived URLs: an optimising proxy would cache them past their expiry.
    return (
      <img
        src={src}
        alt={label ?? ''}
        className={cn(shared, 'object-cover')}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className={shared}
      style={{ background: avatarTone(name) }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {initials(name)}
    </span>
  );
}

/** Shown on hover and focus, dismissed with Escape. Holds extra detail, never the only copy. */
export function Tooltip({
  text,
  children,
  className,
}: {
  text: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- listens for events bubbling from its focusable child
    <span
      className={cn('relative inline-flex', className)}
      aria-describedby={open ? id : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      {children}
      <span
        id={id}
        role="tooltip"
        hidden={!open}
        className="absolute bottom-full left-1/2 z-30 mb-2 w-max max-w-64 -translate-x-1/2 rounded-control bg-ink px-2.5 py-1.5 text-sm text-canvas shadow-overlay"
      >
        {text}
      </span>
    </span>
  );
}

const ALERT_ICON = { info: Info, good: CircleCheck, warn: TriangleAlert, bad: CircleAlert };

export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof ALERT_ICON;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = ALERT_ICON[tone];
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-card border border-current/25 p-4',
        TONES[tone],
        className,
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-40 flex-1 text-ink">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-base">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Card({
  className,
  children,
  as: Tag = 'div',
}: {
  className?: string;
  children: ReactNode;
  as?: 'div' | 'section' | 'article' | 'li';
}) {
  return (
    <Tag className={cn('rounded-card border border-line bg-surface p-5 shadow-card', className)}>
      {children}
    </Tag>
  );
}

export function EmptyState({
  title,
  children,
  action,
  icon,
  heading: Tag = 'p',
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  /** Use h1 when this is the whole page. */
  heading?: 'p' | 'h1' | 'h2';
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-4 py-12 text-center', className)}>
      {icon && (
        <span aria-hidden className="text-ink-2">
          {icon}
        </span>
      )}
      <Tag className="heading text-lg">{title}</Tag>
      {children && <div className="max-w-md text-ink-2">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('block animate-pulse rounded-control bg-surface-2', className)}
    />
  );
}

export function LoadingState({
  label = 'Loading',
  rows = 4,
  className,
}: {
  label?: string;
  rows?: number;
  className?: string;
}) {
  return (
    <div role="status" className={cn('flex flex-col gap-3', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

export function DescriptionList({
  items,
  className,
}: {
  items: readonly { term: string; value: ReactNode }[];
  className?: string;
}) {
  return (
    <dl className={cn('grid grid-cols-[auto_1fr] gap-x-6 gap-y-2', className)}>
      {items.map((i) => (
        <div key={i.term} className="contents">
          <dt className="text-ink-2">{i.term}</dt>
          <dd className="min-w-0 break-words">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
