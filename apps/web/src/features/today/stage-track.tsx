'use client';
import { cn } from '@vetos/ui';
import { CalendarClock, CheckCheck, CircleSlash, Hourglass, Stethoscope } from 'lucide-react';
import { STAGES, type Visit, inStage } from './waiting-room';

const ICONS = {
  due: CalendarClock,
  arrived: Hourglass,
  'with-vet': Stethoscope,
  done: CheckCheck,
  missed: CircleSlash,
};

/** The day as a pipeline. Each step filters the list below to the visits standing there. */
export function StageTrack({
  labelledBy,
  visits,
  selected,
  onSelect,
}: {
  labelledBy: string;
  visits: readonly Visit[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const finished = visits.filter((a) => a.status === 'completed').length;
  const expected = visits.filter((a) => a.status !== 'no_show').length;
  const percent = expected ? Math.round((finished / expected) * 100) : 0;
  return (
    <div className="rounded-card border border-line bg-surface p-4 sm:p-5">
      <ol aria-labelledby={labelledBy} className="grid gap-1 sm:grid-cols-5 sm:gap-0">
        {STAGES.map((stage, i) => {
          const Icon = ICONS[stage.id];
          const n = visits.filter((a) => inStage(stage, a)).length;
          const on = selected === stage.id;
          return (
            <li key={stage.id} className="relative">
              {i < STAGES.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-8 left-1/2 hidden h-0.5 w-full bg-line sm:block"
                />
              )}
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onSelect(on ? null : stage.id)}
                className={cn(
                  'relative flex min-h-12 w-full items-center gap-3 rounded-control px-2 py-2 text-left transition duration-300 ease-out-soft hover:bg-surface-2 sm:flex-col sm:gap-2 sm:text-center',
                  on && 'bg-brand-soft',
                )}
              >
                <span
                  className={cn(
                    'relative flex size-12 shrink-0 items-center justify-center rounded-full border',
                    n > 0
                      ? 'border-brand bg-brand text-on-brand'
                      : 'border-line-strong bg-surface text-ink-2',
                  )}
                >
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="max-sm:flex-1">
                  <span className={cn('block', n > 0 ? 'font-semibold' : 'text-ink-2')}>
                    {stage.label}
                  </span>
                </span>
                <span className="money text-xl leading-none">{n}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex items-center gap-3 border-t border-line pt-4">
        <div
          role="progressbar"
          aria-label="Visits finished"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-700 ease-out-soft"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-sm text-ink-2 tabular-nums">
          {expected === 0 ? 'No visits yet' : `${finished} of ${expected} finished`}
        </p>
      </div>
    </div>
  );
}
