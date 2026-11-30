import { cn } from '@vetos/ui';

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 text-xl font-bold', className)}>
      <svg viewBox="0 0 32 32" aria-hidden className="size-8">
        <rect width="32" height="32" rx="8" fill="var(--brand)" />
        <path
          d="M8 9l8 15 8-15"
          fill="none"
          stroke="var(--on-brand)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="9" r="2.6" fill="var(--on-brand)" />
      </svg>
      <span className={cn(compact && 'max-sm:sr-only')}>VetOS</span>
    </span>
  );
}
