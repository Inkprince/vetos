'use client';
import { Button, Input } from '@vetos/ui';
import { addDays, addMonths } from '@vetos/utils';
import { dateRangeSchema, toFieldErrors } from '@vetos/validators';
import { useUrlState } from './common';

const PRESETS: { label: string; from: (today: string) => string }[] = [
  { label: 'Last 7 days', from: (t) => addDays(t, -6) },
  { label: 'Last 30 days', from: (t) => addDays(t, -29) },
  { label: 'Last 3 months', from: (t) => addMonths(t, -3) },
];

/** The range lives in the address. An impossible one is explained and the default is used instead. */
export function useDateRange(today: string) {
  const { get, set } = useUrlState();
  const wanted = { from: get('from') ?? addDays(today, -29), to: get('to') ?? today };
  const parsed = dateRangeSchema.safeParse(wanted);
  return {
    range: parsed.success ? parsed.data : { from: addDays(today, -29), to: today },
    wanted,
    error: parsed.success ? undefined : toFieldErrors(parsed.error)[0]?.message,
    set,
  };
}

export function DateRangePicker({
  today,
  state,
}: {
  today: string;
  state: ReturnType<typeof useDateRange>;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-3">
      <Input
        label="From"
        type="date"
        max={today}
        value={state.wanted.from}
        onChange={(e) => state.set({ from: e.target.value })}
      />
      <Input
        label="To"
        type="date"
        max={today}
        value={state.wanted.to}
        onChange={(e) => state.set({ to: e.target.value })}
        error={state.error}
      />
      <div role="group" aria-label="Quick ranges" className="flex flex-wrap gap-2">
        {PRESETS.map((p) => {
          const active = state.range.from === p.from(today) && state.range.to === today;
          return (
            <Button
              key={p.label}
              variant={active ? 'primary' : 'secondary'}
              aria-pressed={active}
              onClick={() => state.set({ from: p.from(today), to: today })}
            >
              {p.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
