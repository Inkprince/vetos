'use client';
import { useCan, useSession } from '@vetos/auth/react';
import { InvoicesDocument, PatientsDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { type CommandItem, CommandMenu, type NavSection } from '@vetos/ui';
import { titleCase } from '@vetos/utils';
import { CalendarPlus, PawPrint, Plus, Receipt } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useDebounced } from './common';

const MIN = 2;

/** Finds a patient or an invoice, and jumps to any page this person can open. */
export function Command({ sections }: { sections: readonly NavSection[] }) {
  const router = useRouter();
  const can = useCan();
  const hasClinic = useSession().tenantId !== null;
  const [query, setQuery] = useState('');
  const text = query.trim();
  const search = useDebounced(text, 180);
  const ready = search.length >= MIN && text.length >= MIN;
  const findPatients = hasClinic && can('patients:read');
  const findInvoices = hasClinic && can('billing:read');
  const patients = useGqlQuery(
    PatientsDocument,
    { search, pagination: { first: 6 } },
    { enabled: ready && findPatients },
  );
  const invoices = useGqlQuery(
    InvoicesDocument,
    { filters: { search }, pagination: { first: 4 } },
    { enabled: ready && findInvoices },
  );

  const pages = useMemo<CommandItem[]>(() => {
    const go = sections.flatMap((s) =>
      s.items.map((i) => ({
        id: `go-${i.href}`,
        group: 'Go to',
        label: i.label,
        ...(s.title ? { hint: s.title } : {}),
        href: i.href,
        icon: i.icon,
      })),
    );
    const create: CommandItem[] = [];
    if (hasClinic && can('appointments:write'))
      create.push({
        id: 'new-appointment',
        group: 'Create',
        label: 'New appointment',
        href: '/calendar?new=1',
        icon: CalendarPlus,
      });
    if (hasClinic && can('patients:write'))
      create.push({
        id: 'new-patient',
        group: 'Create',
        label: 'Add patient',
        href: '/patients/new',
        icon: Plus,
      });
    return [...go, ...create];
  }, [sections, hasClinic, can]);

  const settled = ready && search === text;
  const found: CommandItem[] = settled
    ? [
        ...(patients.data?.patients.edges ?? []).map(({ node: p }) => ({
          id: p.id,
          group: 'Patients',
          label: p.name,
          hint: [titleCase(p.species), p.owner?.fullName].filter(Boolean).join(', '),
          href: `/patients/${p.id}`,
          icon: PawPrint,
        })),
        ...(invoices.data?.invoices.edges ?? []).map(({ node: i }) => ({
          id: i.id,
          group: 'Invoices',
          label: i.number,
          ...(i.owner ? { hint: i.owner.fullName } : {}),
          href: `/billing/${i.id}`,
          icon: Receipt,
        })),
      ]
    : [];
  const wanted = text.toLowerCase();
  const matches = wanted ? pages.filter((p) => p.label.toLowerCase().includes(wanted)) : pages;

  return (
    <CommandMenu
      className="w-full max-w-md"
      label={findPatients ? 'Find a patient or page' : 'Find a page'}
      placeholder={
        findInvoices
          ? 'Patient, owner, invoice number or page'
          : findPatients
            ? 'Patient, owner or page'
            : 'Page name'
      }
      query={query}
      onQuery={setQuery}
      items={[...found, ...matches]}
      loading={text.length >= MIN && (!settled || patients.isFetching || invoices.isFetching)}
      onChoose={(item) => router.push(item.href)}
    />
  );
}
