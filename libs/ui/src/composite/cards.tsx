import { Bird, Cat, Dog, PawPrint, Rabbit, TriangleAlert, Turtle } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import {
  type AppointmentStatus,
  type InvoiceStatus,
  type Species,
  ageFromDob,
  formatDate,
  formatMoney,
  formatTime,
  titleCase,
} from '@vetos/utils';
import { cn } from '../cn';
import { Avatar, Badge, type Tone } from '../primitives/display';

const SPECIES_ICON: Partial<Record<Species, ComponentType<{ className?: string }>>> = {
  dog: Dog,
  cat: Cat,
  rabbit: Rabbit,
  bird: Bird,
  reptile: Turtle,
};

export function SpeciesIcon({ species, className }: { species: Species; className?: string }) {
  const Icon = SPECIES_ICON[species] ?? PawPrint;
  return <Icon aria-hidden className={cn('size-5', className)} />;
}

const APPOINTMENT_TONE: Record<AppointmentStatus, Tone> = {
  scheduled: 'neutral',
  confirmed: 'info',
  checked_in: 'warn',
  in_progress: 'brand',
  completed: 'good',
  cancelled: 'neutral',
  no_show: 'bad',
};

export const StatusBadge = ({ status }: { status: AppointmentStatus }) => (
  <Badge tone={APPOINTMENT_TONE[status]}>{titleCase(status)}</Badge>
);

const INVOICE_TONE: Record<InvoiceStatus, Tone> = {
  draft: 'neutral',
  issued: 'info',
  partially_paid: 'warn',
  paid: 'good',
  overdue: 'bad',
  void: 'neutral',
  needs_review: 'warn',
};

export const InvoiceStatusBadge = ({ status }: { status: InvoiceStatus }) => (
  <Badge tone={INVOICE_TONE[status]}>{titleCase(status)}</Badge>
);

export interface AppointmentCardProps {
  startTime: string;
  endTime: string;
  timezone: string;
  status: AppointmentStatus;
  type: string;
  patientName: string;
  species: Species;
  ownerName?: string | null;
  vetName?: string | null;
  reason?: string | null;
  allergies?: readonly string[];
  action?: ReactNode;
  className?: string;
}

export function AppointmentCard(p: AppointmentCardProps) {
  const cancelled = p.status === 'cancelled' || p.status === 'no_show';
  return (
    <article
      aria-label={`${p.patientName}, ${formatTime(p.startTime, p.timezone)}`}
      className={cn(
        'flex flex-wrap items-start gap-x-4 gap-y-2 rounded-card border border-line bg-surface p-4',
        p.className,
      )}
    >
      <div className="w-24 shrink-0">
        <p className="font-semibold tabular-nums">{formatTime(p.startTime, p.timezone)}</p>
        <p className="text-sm whitespace-nowrap text-ink-2 tabular-nums">
          to {formatTime(p.endTime, p.timezone)}
        </p>
      </div>
      <div className="min-w-40 flex-1">
        <p className={cn('flex items-center gap-2 font-semibold', cancelled && 'line-through')}>
          <SpeciesIcon species={p.species} className="text-ink-2" />
          {p.patientName}
        </p>
        <p className="text-ink-2">
          {[titleCase(p.type), p.ownerName, p.vetName].filter(Boolean).join(', ')}
        </p>
        {p.reason && <p className="mt-1">{p.reason}</p>}
        {p.allergies && p.allergies.length > 0 && (
          <AllergyNotice allergies={p.allergies} className="mt-2" />
        )}
      </div>
      <div className="flex items-center gap-3">
        <StatusBadge status={p.status} />
        {p.action}
      </div>
    </article>
  );
}

export function AllergyNotice({
  allergies,
  className,
}: {
  allergies: readonly string[];
  className?: string;
}) {
  return (
    <p
      className={cn(
        'inline-flex items-center gap-1.5 rounded-control bg-bad-soft px-2.5 py-1 text-sm font-semibold text-bad',
        className,
      )}
    >
      <TriangleAlert aria-hidden className="size-4 shrink-0" />
      Allergic to {allergies.join(', ')}
    </p>
  );
}

export interface PatientSummaryProps {
  name: string;
  species: Species;
  breed?: string | null;
  sex?: string | null;
  desexed?: boolean;
  dob?: string | null;
  weightKg?: number | null;
  microchip?: string | null;
  allergies?: readonly string[];
  photoUrl?: string | null;
  today: string;
  className?: string;
}

export function PatientSummary(p: PatientSummaryProps) {
  const sex =
    p.sex && p.sex !== 'unknown' ? `${titleCase(p.sex)}${p.desexed ? ', desexed' : ''}` : null;
  const facts = [
    [titleCase(p.species), p.breed].filter(Boolean).join(', '),
    sex,
    p.dob ? ageFromDob(p.dob, p.today) : null,
    p.weightKg ? `${p.weightKg} kg` : null,
    p.microchip ? `Chip ${p.microchip}` : null,
  ].filter((f): f is string => Boolean(f));
  return (
    <div className={cn('flex items-start gap-4', p.className)}>
      <Avatar name={p.name} src={p.photoUrl ?? null} size="lg" />
      <div className="min-w-0">
        <p className="heading text-xl">{p.name}</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-ink-2">
          {facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        {p.allergies && p.allergies.length > 0 ? (
          <AllergyNotice allergies={p.allergies} className="mt-2" />
        ) : (
          <p className="mt-2 text-sm text-ink-2">No allergies recorded</p>
        )}
      </div>
    </div>
  );
}

export interface InvoiceRowProps {
  number: string;
  ownerName?: string | null;
  issuedOn: string;
  dueDate: string;
  totalCents: number;
  balanceCents: number;
  currency?: string;
  status: InvoiceStatus;
  action?: ReactNode;
  className?: string;
}

export function InvoiceRow(p: InvoiceRowProps) {
  const money = (c: number) => formatMoney(c, p.currency ?? 'AUD');
  return (
    <div className={cn('flex flex-wrap items-center gap-x-6 gap-y-2 py-3', p.className)}>
      <div className="min-w-40 flex-1">
        <p className="font-semibold">{p.number}</p>
        <p className="text-sm text-ink-2">
          {p.ownerName ? `${p.ownerName}, ` : ''}
          {p.balanceCents > 0 ? `due ${formatDate(p.dueDate)}` : `issued ${formatDate(p.issuedOn)}`}
        </p>
      </div>
      <div className="text-right tabular-nums">
        <p className="font-semibold">{money(p.totalCents)}</p>
        {p.balanceCents > 0 && p.balanceCents < p.totalCents && (
          <p className="text-sm text-ink-2">{money(p.balanceCents)} owing</p>
        )}
      </div>
      <InvoiceStatusBadge status={p.status} />
      {p.action}
    </div>
  );
}
