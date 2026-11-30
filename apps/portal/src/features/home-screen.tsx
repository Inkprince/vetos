'use client';
import { useSession } from '@vetos/auth/react';
import {
  MyAppointmentsDocument,
  MyInvoicesDocument,
  PortalHomeDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Alert, Avatar, Badge, Card, EmptyState, buttonClass } from '@vetos/ui';
import { formatDate, formatDateTime, formatMoney, localDate, titleCase } from '@vetos/utils';
import Link from 'next/link';
import { QueryBoundary, TextLink } from '@/components/common';
import { splitAppointments } from './shared';

export function HomeScreen() {
  const { timezone, name } = useSession();
  const home = useGqlQuery(PortalHomeDocument, {});
  const appointments = useGqlQuery(MyAppointmentsDocument, {});
  const invoices = useGqlQuery(MyInvoicesDocument, {});
  const today = localDate(new Date(), timezone);
  const owing = (invoices.data?.myInvoices ?? []).filter((i) => i.balanceCents > 0);
  const overdue = owing.filter((i) => i.status === 'overdue');

  return (
    <>
      <h1 className="display mb-6 text-4xl sm:text-5xl">
        Hello, <span className="voice">{name.split(' ')[0] ?? name}</span>
      </h1>
      {owing.length > 0 && (
        <Alert
          tone={overdue.length > 0 ? 'bad' : 'info'}
          className="mb-6"
          title={`${formatMoney(owing.reduce((n, i) => n + i.balanceCents, 0))} to pay`}
          action={
            <Link
              href={owing.length === 1 ? `/invoices/${owing[0]?.id ?? ''}` : '/invoices'}
              className={buttonClass('secondary', 'sm')}
            >
              {owing.length === 1 ? 'Pay invoice' : 'See invoices'}
            </Link>
          }
        >
          {overdue.length > 0
            ? `${overdue.length} of ${owing.length} invoices are overdue.`
            : `${owing.length === 1 ? 'One invoice is' : `${owing.length} invoices are`} due.`}
        </Alert>
      )}
      <div className="grid gap-8 lg:grid-cols-2">
        <section className="min-w-0">
          <h2 className="mb-3 heading text-xl">Next visits</h2>
          <QueryBoundary query={appointments}>
            {({ myAppointments }) => {
              const { upcoming } = splitAppointments(myAppointments);
              return upcoming.length === 0 ? (
                <Card>
                  <EmptyState
                    title="Nothing booked"
                    action={
                      <Link href="/book" className={buttonClass()}>
                        Book a visit
                      </Link>
                    }
                  />
                </Card>
              ) : (
                <Card className="p-0">
                  <ul>
                    {upcoming.slice(0, 3).map((a) => (
                      <li key={a.id} className="border-b border-line p-4 last:border-0">
                        <p className="font-semibold">
                          {a.patient?.name}, {titleCase(a.type).toLowerCase()}
                        </p>
                        <p>{formatDateTime(a.startTime, timezone)}</p>
                        <p className="text-ink-2">{a.vet?.fullName}</p>
                      </li>
                    ))}
                  </ul>
                  <p className="border-t border-line p-4">
                    <TextLink href="/appointments">All appointments</TextLink>
                  </p>
                </Card>
              );
            }}
          </QueryBoundary>
        </section>
        <section className="min-w-0">
          <h2 className="mb-3 heading text-xl">Pets</h2>
          <QueryBoundary query={home}>
            {({ myPets, myClinic }) => (
              <>
                <Card className="p-0">
                  <ul>
                    {myPets.map((p) => {
                      const due = p.vaccinations.filter(
                        (v) => !v.superseded && v.dueOn && v.dueOn < today,
                      );
                      const next = p.vaccinations.find(
                        (v) => !v.superseded && v.dueOn && v.dueOn >= today,
                      );
                      return (
                        <li
                          key={p.id}
                          className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line p-4"
                        >
                          <Avatar name={p.name} src={p.photoUrl} />
                          <span className="min-w-32 flex-1">
                            <TextLink href={`/pets/${p.id}`}>{p.name}</TextLink>
                            <span className="block text-ink-2">
                              {[titleCase(p.species), p.breed].filter(Boolean).join(', ')}
                            </span>
                          </span>
                          {due.length > 0 ? (
                            <Badge tone="bad">Vaccination overdue</Badge>
                          ) : next?.dueOn ? (
                            <span className="text-sm text-ink-2">
                              Booster {formatDate(next.dueOn)}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="p-4">
                    <TextLink href="/pets/new">Add a pet</TextLink>
                  </p>
                </Card>
                {myClinic.phone && (
                  <p className="mt-4 text-ink-2">
                    In an emergency call {myClinic.name} on{' '}
                    <a
                      className="font-semibold text-brand-ink underline underline-offset-4"
                      href={`tel:${myClinic.phone}`}
                    >
                      {myClinic.phone}
                    </a>
                    .
                  </p>
                )}
              </>
            )}
          </QueryBoundary>
        </section>
      </div>
    </>
  );
}
