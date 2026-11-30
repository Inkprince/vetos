'use client';
import { useSession } from '@vetos/auth/react';
import { GroupDashboardDocument, OrganisationsDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import {
  BarChart,
  Checkbox,
  DataTable,
  EmptyState,
  LineChart,
  PageHeader,
  Select,
  StatTile,
} from '@vetos/ui';
import { formatMoney, localDate } from '@vetos/utils';
import { useState } from 'react';
import { QueryBoundary, useUrlState } from '@/components/common';
import { DateRangePicker, useDateRange } from '@/components/date-range';
import { ExportPanel } from '@/features/reports/export-panel';
import { dollars, percent, shortDate } from '@/features/reports/reports-screen';

/** Super admins have no organisation of their own, so they choose one. */
export function useOrganisation() {
  const { orgId, role } = useSession();
  const url = useUrlState();
  const orgs = useGqlQuery(OrganisationsDocument, {}, { enabled: role === 'super_admin' });
  const list = orgs.data?.organisations ?? [];
  const selected = orgId ?? url.get('org') ?? list[0]?.id ?? null;
  const picker =
    role === 'super_admin' ? (
      <Select
        label="Organisation"
        className="mb-5 max-w-sm"
        value={selected ?? ''}
        onChange={(e) => url.set({ org: e.target.value })}
        options={list.map((o) => ({ value: o.id, label: o.name }))}
      />
    ) : null;
  return { orgId: selected, picker };
}

export function GroupScreen() {
  const { timezone } = useSession();
  const { orgId, picker } = useOrganisation();
  const today = localDate(new Date(), timezone);
  const state = useDateRange(today);
  const query = useGqlQuery(
    GroupDashboardDocument,
    { orgId: orgId ?? '', dateRange: state.range },
    { enabled: orgId !== null, keepPrevious: true },
  );
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  return (
    <>
      <PageHeader title="Group dashboard" />
      {picker}
      <DateRangePicker today={today} state={state} />
      <QueryBoundary query={query}>
        {({ groupDashboard: g }) => {
          const shown = g.clinics.filter((c) => !hidden.has(c.clinicId));
          const visits = shown.reduce((n, c) => n + c.appointments, 0);
          return (
            <div className="flex flex-col gap-6">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile label="Revenue, all clinics" value={formatMoney(g.revenueCents)} />
                <StatTile
                  label="Appointments, all clinics"
                  value={g.appointments.toLocaleString('en-AU')}
                />
                <StatTile
                  label="Outstanding"
                  value={formatMoney(g.clinics.reduce((n, c) => n + c.outstandingCents, 0))}
                />
                <StatTile label="Clinics" value={String(g.clinics.length)} />
              </div>
              <section>
                <h2 className="mb-3 text-xl font-semibold">Compare clinics</h2>
                <fieldset className="mb-4 flex flex-wrap gap-x-6 gap-y-2">
                  <legend className="sr-only">Clinics to compare</legend>
                  {g.clinics.map((c) => (
                    <Checkbox
                      key={c.clinicId}
                      label={c.name}
                      checked={!hidden.has(c.clinicId)}
                      onChange={(e) =>
                        setHidden((h) => {
                          const next = new Set(h);
                          if (e.target.checked) next.delete(c.clinicId);
                          else next.add(c.clinicId);
                          return next;
                        })
                      }
                    />
                  ))}
                </fieldset>
                <DataTable
                  caption="Clinics compared"
                  rows={shown}
                  rowKey={(c) => c.clinicId}
                  empty={<EmptyState title="Choose at least one clinic" />}
                  columns={[
                    {
                      id: 'name',
                      header: 'Clinic',
                      sortValue: (c) => c.name,
                      cell: (c) => <span className="font-semibold">{c.name}</span>,
                    },
                    {
                      id: 'revenue',
                      header: 'Revenue',
                      align: 'right',
                      sortValue: (c) => c.revenueCents,
                      cell: (c) => formatMoney(c.revenueCents),
                    },
                    {
                      id: 'visits',
                      header: 'Appointments',
                      align: 'right',
                      sortValue: (c) => c.appointments,
                      cell: (c) =>
                        `${c.appointments.toLocaleString('en-AU')}${visits ? `, ${percent(c.appointments / visits)}` : ''}`,
                    },
                    {
                      id: 'noshow',
                      header: 'No-shows',
                      align: 'right',
                      sortValue: (c) => c.noShowRate,
                      cell: (c) => percent(c.noShowRate),
                    },
                    {
                      id: 'use',
                      header: 'Vet time booked',
                      align: 'right',
                      sortValue: (c) => c.utilisation,
                      cell: (c) => percent(c.utilisation),
                    },
                    {
                      id: 'ratio',
                      header: 'Patients per staff',
                      align: 'right',
                      sortValue: (c) => c.patientsPerStaff,
                      cell: (c) => c.patientsPerStaff.toFixed(1),
                    },
                    {
                      id: 'compliance',
                      header: 'Records complete',
                      align: 'right',
                      sortValue: (c) => c.recordCompliance,
                      cell: (c) => percent(c.recordCompliance),
                    },
                    {
                      id: 'owing',
                      header: 'Outstanding',
                      align: 'right',
                      sortValue: (c) => c.outstandingCents,
                      cell: (c) => formatMoney(c.outstandingCents),
                    },
                  ]}
                />
              </section>
              <div className="grid gap-6 xl:grid-cols-2">
                <BarChart
                  title="Revenue by clinic"
                  headers={['Clinic', 'Revenue']}
                  points={shown.map((c) => ({ label: c.name, value: c.revenueCents }))}
                  format={(v) => formatMoney(v)}
                />
                <LineChart
                  title="Group revenue by day"
                  headers={['Day', 'Collected']}
                  points={g.daily.map((d) => ({ label: shortDate(d.date), value: d.revenueCents }))}
                  format={(v) => formatMoney(v)}
                  formatTick={dollars}
                />
                <BarChart
                  title="Busiest days"
                  headers={['Day', 'Appointments']}
                  points={g.busiestDays.map((d) => ({ label: d.name, value: d.count }))}
                />
                <BarChart
                  title="Top services"
                  headers={['Service', 'Invoiced']}
                  points={g.topServices.map((s) => ({ label: s.name, value: s.valueCents }))}
                  format={(v) => formatMoney(v)}
                />
              </div>
              <ExportPanel range={state.range} tenantIds={shown.map((c) => c.clinicId)} />
            </div>
          );
        }}
      </QueryBoundary>
    </>
  );
}
