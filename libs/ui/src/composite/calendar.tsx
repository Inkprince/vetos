'use client';
import { type DragEvent, useMemo, useState } from 'react';
import {
  type AppointmentStatus,
  addDays,
  formatDate,
  formatTime,
  localDate,
  localParts,
  monthGrid,
  startOfWeek,
  titleCase,
  zonedToUtc,
} from '@vetos/utils';
import { cn } from '../cn';

export type CalendarView = 'day' | 'week' | 'month';

export interface CalendarEvent {
  id: string;
  startTime: string;
  endTime: string;
  title: string;
  subtitle?: string;
  status: AppointmentStatus;
  vetId: string;
}

export interface CalendarVet {
  id: string;
  name: string;
}

export interface CalendarProps {
  view: CalendarView;
  /** The day in focus, YYYY-MM-DD in the clinic's timezone. */
  date: string;
  timezone: string;
  events: readonly CalendarEvent[];
  vets: readonly CalendarVet[];
  startHour?: number;
  endHour?: number;
  slotMinutes?: number;
  onSelect: (id: string) => void;
  /** A free slot was chosen: click or Enter. */
  onCreate?: (slot: { startTime: string; vetId: string | null }) => void;
  onMove?: (move: { id: string; startTime: string; endTime: string; vetId: string }) => void;
  onOpenDay: (date: string) => void;
  className?: string;
}

const HOUR_PX = 64;
const MOVABLE: readonly AppointmentStatus[] = ['scheduled', 'confirmed'];

const EVENT_STYLE: Record<AppointmentStatus, string> = {
  scheduled: 'bg-surface-2 border-line-strong',
  confirmed: 'bg-info-soft border-info',
  checked_in: 'bg-warn-soft border-warn',
  in_progress: 'bg-brand-soft border-brand',
  completed: 'bg-good-soft border-good',
  cancelled: 'bg-surface border-line line-through opacity-70',
  no_show: 'bg-bad-soft border-bad',
};

export interface Placed<T> {
  item: T;
  lane: number;
  lanes: number;
}

/** Side-by-side lanes for events that overlap; everything else gets the full width. */
export function layoutOverlaps<T extends { startTime: string; endTime: string }>(
  items: readonly T[],
): Placed<T>[] {
  const sorted = [...items].sort(
    (a, b) => a.startTime.localeCompare(b.startTime) || b.endTime.localeCompare(a.endTime),
  );
  const out: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let laneEnds: string[] = [];
  let clusterEnd = '';
  const flush = () => {
    for (const p of cluster) p.lanes = laneEnds.length;
    out.push(...cluster);
    cluster = [];
    laneEnds = [];
    clusterEnd = '';
  };
  for (const item of sorted) {
    if (cluster.length > 0 && item.startTime >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= item.startTime);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.endTime;
    if (item.endTime > clusterEnd) clusterEnd = item.endTime;
    cluster.push({ item, lane, lanes: 1 });
  }
  flush();
  return out;
}

interface ColumnSpec {
  key: string;
  label: string;
  sublabel?: string;
  date: string;
  vetId: string | null;
  isToday: boolean;
}

export function Calendar(props: CalendarProps) {
  const { view, date, timezone, events, vets } = props;
  const today = localDate(new Date(), timezone);
  if (view === 'month') return <MonthView {...props} today={today} />;

  const columns: ColumnSpec[] =
    view === 'day'
      ? vets.map((v) => ({ key: v.id, label: v.name, date, vetId: v.id, isToday: date === today }))
      : Array.from({ length: 7 }, (_, i) => {
          const d = addDays(startOfWeek(date), i);
          return {
            key: d,
            label: new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: 'UTC' }).format(
              new Date(`${d}T00:00:00Z`),
            ),
            sublabel: formatDate(d).replace(/ \d{4}$/, ''),
            date: d,
            vetId: null,
            isToday: d === today,
          };
        });
  return <TimeGrid {...props} events={events} columns={columns} />;
}

function TimeGrid({
  columns,
  events,
  timezone,
  startHour = 7,
  endHour = 19,
  slotMinutes = 30,
  onSelect,
  onCreate,
  onMove,
  onOpenDay,
  view,
  className,
}: CalendarProps & { columns: ColumnSpec[] }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const height = (endHour - startHour) * HOUR_PX;
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const slots = Array.from(
    { length: ((endHour - startHour) * 60) / slotMinutes },
    (_, i) => startHour * 60 + i * slotMinutes,
  );

  const byColumn = useMemo(() => {
    const map = new Map<string, Placed<CalendarEvent>[]>();
    for (const c of columns) {
      const mine = events.filter(
        (e) =>
          localDate(new Date(e.startTime), timezone) === c.date &&
          (c.vetId === null || e.vetId === c.vetId),
      );
      map.set(c.key, layoutOverlaps(mine));
    }
    return map;
  }, [columns, events, timezone]);

  const position = (e: CalendarEvent) => {
    const start = localParts(new Date(e.startTime), timezone);
    const minutes = start.hour * 60 + start.minute - startHour * 60;
    const length = (Date.parse(e.endTime) - Date.parse(e.startTime)) / 60_000;
    return {
      top: Math.max(0, (minutes / 60) * HOUR_PX),
      height: Math.max(26, (length / 60) * HOUR_PX - 2),
    };
  };

  const instant = (column: ColumnSpec, minutes: number) =>
    zonedToUtc(
      column.date,
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      timezone,
    );

  const drop = (e: DragEvent, column: ColumnSpec, minutes: number) => {
    e.preventDefault();
    const event = events.find((x) => x.id === (dragId ?? e.dataTransfer?.getData('text/plain')));
    setDragId(null);
    setTarget(null);
    if (!event || !onMove) return;
    const start = instant(column, minutes);
    const vetId = column.vetId ?? event.vetId;
    if (start.toISOString() === new Date(event.startTime).toISOString() && vetId === event.vetId)
      return;
    const duration = Date.parse(event.endTime) - Date.parse(event.startTime);
    onMove({
      id: event.id,
      startTime: start.toISOString(),
      endTime: new Date(start.getTime() + duration).toISOString(),
      vetId,
    });
  };

  if (columns.length === 0)
    return (
      <p className="rounded-card border border-line bg-surface p-6">
        No vets are set up for this clinic yet.
      </p>
    );

  return (
    <div
      className={cn(
        'overflow-x-auto rounded-card border border-line bg-surface shadow-card',
        className,
      )}
    >
      <div className="min-w-[44rem]">
        <div className="sticky top-0 z-10 flex border-b border-line bg-surface pl-16">
          {columns.map((c) => (
            <div
              key={c.key}
              className={cn(
                'flex-1 border-l border-line px-2 py-2 text-center',
                c.isToday && 'bg-brand-soft',
              )}
            >
              {view === 'week' ? (
                <button
                  type="button"
                  onClick={() => onOpenDay(c.date)}
                  className="rounded-control px-2 font-semibold underline-offset-4 hover:underline"
                >
                  {c.label} <span className="font-normal text-ink-2">{c.sublabel}</span>
                  {c.isToday && <span className="sr-only"> (today)</span>}
                </button>
              ) : (
                <span className="font-semibold">{c.label}</span>
              )}
            </div>
          ))}
        </div>
        <div className="flex">
          <div className="relative w-16 shrink-0" style={{ height }} aria-hidden>
            {hours.map((h, i) => (
              <span
                key={h}
                className="absolute right-2 -translate-y-1/2 text-sm text-ink-2 tabular-nums"
                style={{ top: i === 0 ? 10 : i * HOUR_PX }}
              >
                {h % 12 === 0 ? 12 : h % 12} {h < 12 ? 'am' : 'pm'}
              </span>
            ))}
          </div>
          {columns.map((c) => (
            <div key={c.key} className="relative flex-1 border-l border-line" style={{ height }}>
              {slots.map((m) => {
                const key = `${c.key}-${m}`;
                const time = instant(c, m);
                const shared = {
                  style: {
                    top: ((m - startHour * 60) / 60) * HOUR_PX,
                    height: (slotMinutes / 60) * HOUR_PX,
                  },
                  className: cn(
                    'absolute inset-x-0 border-t',
                    m % 60 === 0 ? 'border-line' : 'border-line/50',
                    target === key && 'bg-brand-soft',
                    onCreate && 'hover:bg-surface-2',
                  ),
                  onDragOver: (e: DragEvent) => {
                    e.preventDefault();
                    setTarget(key);
                  },
                  onDrop: (e: DragEvent) => drop(e, c, m),
                };
                return onCreate ? (
                  <button
                    key={key}
                    type="button"
                    // Reachable by mouse and screen reader; Tab goes to the New appointment button instead of 170 slots.
                    tabIndex={-1}
                    aria-label={`Book ${c.label} at ${formatTime(time, timezone)}`}
                    onClick={() => onCreate({ startTime: time.toISOString(), vetId: c.vetId })}
                    {...shared}
                  />
                ) : (
                  <div key={key} aria-hidden {...shared} />
                );
              })}
              {(byColumn.get(c.key) ?? []).map(({ item: e, lane, lanes }) => {
                const box = position(e);
                const movable = Boolean(onMove) && MOVABLE.includes(e.status);
                return (
                  // Not a <button>: Firefox cannot drag one.
                  <div
                    key={e.id}
                    role="button"
                    tabIndex={0}
                    draggable={movable}
                    onDragStart={(ev) => {
                      ev.dataTransfer.effectAllowed = 'move';
                      ev.dataTransfer.setData('text/plain', e.id);
                      setDragId(e.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setTarget(null);
                    }}
                    onClick={() => onSelect(e.id)}
                    onKeyDown={(ev) => {
                      if (ev.key !== 'Enter' && ev.key !== ' ') return;
                      ev.preventDefault();
                      onSelect(e.id);
                    }}
                    style={{
                      ...box,
                      left: `calc(${(lane / lanes) * 100}% + 3px)`,
                      width: `calc(${100 / lanes}% - 6px)`,
                    }}
                    className={cn(
                      'absolute overflow-hidden rounded-control border border-l-4 px-2 py-0.5 text-left text-sm leading-tight text-ink',
                      EVENT_STYLE[e.status],
                      movable && 'cursor-grab',
                      dragId === e.id && 'opacity-50',
                    )}
                  >
                    <span className="block truncate font-semibold">
                      {formatTime(e.startTime, timezone)} {e.title}
                    </span>
                    {/* A half-hour block fits one line; the rest is in the details panel. */}
                    {e.subtitle && box.height >= 44 && (
                      <span className="block truncate text-ink-2">{e.subtitle}</span>
                    )}
                    <span className="sr-only">, {titleCase(e.status)}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MonthView({
  date,
  events,
  timezone,
  onSelect,
  onOpenDay,
  today,
  className,
}: CalendarProps & { today: string }) {
  const month = date.slice(0, 7);
  const days = monthGrid(date);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of [...events].sort((a, b) => a.startTime.localeCompare(b.startTime))) {
      const d = localDate(new Date(e.startTime), timezone);
      map.set(d, [...(map.get(d) ?? []), e]);
    }
    return map;
  }, [events, timezone]);

  return (
    <div
      className={cn(
        'overflow-hidden rounded-card border border-line bg-surface shadow-card',
        className,
      )}
    >
      <div
        aria-hidden
        className="grid grid-cols-7 border-b border-line bg-surface-2 text-center text-sm font-semibold text-ink-2"
      >
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <span key={d} className="py-2">
            {d}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          return (
            <li
              key={d}
              className={cn(
                'min-h-24 border-r border-b border-line p-1.5 [&:nth-child(7n)]:border-r-0',
                !d.startsWith(month) && 'bg-surface-2 text-ink-2',
              )}
            >
              <button
                type="button"
                onClick={() => onOpenDay(d)}
                aria-label={`${formatDate(d)}, ${list.length} ${list.length === 1 ? 'appointment' : 'appointments'}`}
                aria-current={d === today ? 'date' : undefined}
                className={cn(
                  'flex size-8 items-center justify-center rounded-full text-sm font-semibold hover:bg-surface-2',
                  d === today && 'bg-brand text-on-brand hover:bg-brand-strong',
                )}
              >
                {Number(d.slice(8))}
              </button>
              <ul className="mt-1 hidden flex-col gap-0.5 md:flex">
                {list.slice(0, 3).map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(e.id)}
                      className={cn(
                        'w-full truncate rounded border-l-4 px-1.5 text-left text-sm text-ink',
                        EVENT_STYLE[e.status],
                      )}
                    >
                      {formatTime(e.startTime, timezone)} {e.title}
                    </button>
                  </li>
                ))}
                {list.length > 3 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenDay(d)}
                      className="px-1.5 text-sm font-semibold text-brand-ink underline-offset-4 hover:underline"
                    >
                      {list.length - 3} more
                    </button>
                  </li>
                )}
              </ul>
              {list.length > 0 && (
                <span
                  aria-hidden
                  className="mt-1 block text-center text-sm font-semibold text-brand-ink md:hidden"
                >
                  {list.length}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
