'use client';
import { useSession } from '@vetos/auth/react';
import { ClinicDashboardDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { BarChart, Card, LineChart, Meter, PageHeader, StatTile } from '@vetos/ui';
import { formatDate, formatMoney, localDate, titleCase } from '@vetos/utils';
import { QueryBoundary } from '@/components/common';
import { DateRangePicker, useDateRange } from '@/components/date-range';
import { ExportPanel } from './export-panel';

export const shortDate = (d: string) => formatDate(d).replace(/ \d{4}$/, '');
export const percent = (v: number) => `${Math.round(v * 100)}%`;
export const dollars = (cents: number) =>
  cents >= 100_000
    ? `$${(cents / 100_000).toLocaleString('en-AU', { maximumFractionDigits: 1 })}K`
    : `$${Math.round(cents / 100)}`;

export function ReportsScreen() {
  const { tenantId, timezone } = useSession();
  const today = localDate(new Date(), timezone);
  const state = useDateRange(today);
  const query = useGqlQuery(
    ClinicDashboardDocument,
    { clinicId: tenantId ?? '', dateRange: state.range },
    { keepPrevious: true },
  );
  return (
    <>
      <PageHeader title="Reports" />
      <DateRangePicker today={today} state={state} />
      <QueryBoundary query={query}>
        {({ clinicDashboard: d }) => (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Revenue collected" value={formatMoney(d.revenueCents)} />
              <StatTile
                label="Appointments"
                value={d.appointments.toLocaleString('en-AU')}
                detail={`${d.completed.toLocaleString('en-AU')} completed`}
              />
              <StatTile label="No-show rate" value={percent(d.noShowRate)} />
              <StatTile
                label="Average consultation"
                value={
                  d.averageConsultMinutes === null
                    ? 'No data'
                    : `${Math.round(d.averageConsultMinutes)} min`
                }
              />
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <LineChart
                title="Revenue by day"
                headers={['Day', 'Collected']}
                points={d.daily.map((p) => ({ label: shortDate(p.date), value: p.revenueCents }))}
                format={(v) => formatMoney(v)}
                formatTick={dollars}
              />
              <LineChart
                title="Appointments by day"
                headers={['Day', 'Appointments']}
                points={d.daily.map((p) => ({ label: shortDate(p.date), value: p.appointments }))}
              />
              <BarChart
                title="Appointments by type"
                headers={['Type', 'Appointments']}
                points={d.byType.map((t) => ({ label: titleCase(t.name), value: t.count }))}
              />
              <Card as="section">
                <h2 className="mb-4 text-lg font-semibold">Rostered time booked</h2>
                {d.staff.length === 0 ? (
                  <p className="text-ink-2">No vets were rostered in this period.</p>
                ) : (
                  <div className="flex flex-col gap-4">
                    {d.staff.map((s) => (
                      <Meter
                        key={s.userId}
                        label={s.name}
                        value={s.utilisation}
                        text={`${percent(s.utilisation)} of ${Math.round(s.rosteredMinutes / 60)} hours`}
                      />
                    ))}
                  </div>
                )}
              </Card>
            </div>
            <ExportPanel range={state.range} />
          </div>
        )}
      </QueryBoundary>
    </>
  );
}
