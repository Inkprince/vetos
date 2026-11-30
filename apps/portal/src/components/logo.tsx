import { cn } from '@vetos/ui';

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2.5 text-xl font-extrabold tracking-[-0.04em]',
        className,
      )}
    >
      <svg viewBox="0 0 32 32" aria-hidden className="size-8">
        <rect width="32" height="32" rx="9" fill="#0f3d2e" />
        <path
          d="M8 9l8 15 8-15"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="9" r="2.8" fill="#a8e86b" />
      </svg>
      <span className={cn(compact && 'max-sm:sr-only')}>VetOS</span>
    </span>
  );
}
