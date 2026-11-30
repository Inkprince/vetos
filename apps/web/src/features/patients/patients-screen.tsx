'use client';
import { useCan } from '@vetos/auth/react';
import { PatientsDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Badge,
  DataTable,
  EmptyState,
  Input,
  PageHeader,
  SpeciesIcon,
  buttonClass,
} from '@vetos/ui';
import { ageFromDob, titleCase } from '@vetos/utils';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  QueryBoundary,
  TextLink,
  useCursorPaging,
  useDebounced,
  useUrlState,
} from '@/components/common';

export function PatientsScreen() {
  const can = useCan();
  const url = useUrlState();
  const [text, setText] = useState(url.get('q') ?? '');
  const search = useDebounced(text.trim());
  const paging = useCursorPaging();
  const { set } = url;
  const current = url.get('q') ?? '';
  const [seen, setSeen] = useState(current);
  if (current !== seen) {
    // The top bar searched while this page was open.
    setSeen(current);
    if (current !== search) setText(current);
  }
  useEffect(() => {
    // A new search starts from its first page.
    if (text.trim() === search && search !== current) set({ q: search, after: null, before: null });
  }, [text, search, current, set]);

  const query = useGqlQuery(
    PatientsDocument,
    { search, pagination: paging.pagination },
    { keepPrevious: true },
  );
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader
        title="Patients"
        actions={
          can('patients:write') && (
            <Link href="/patients/new" className={buttonClass()}>
              <Plus aria-hidden className="size-5" />
              Add patient
            </Link>
          )
        }
      />
      <Input
        label="Search patients"
        hint="Pet, owner or microchip"
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="mb-5 max-w-md"
      />
      <QueryBoundary query={query}>
        {({ patients }) => (
          <DataTable
            caption="Patients"
            rows={patients.edges.map((e) => e.node)}
            rowKey={(p) => p.id}
            pagination={paging.controls(patients.pageInfo, patients.totalCount)}
            empty={
              <EmptyState title={search ? `No patients match “${search}”` : 'No patients yet'}>
                {search
                  ? 'Try part of the name, or the owner.'
                  : 'Add the first patient to start their record.'}
              </EmptyState>
            }
            columns={[
              {
                id: 'name',
                header: 'Patient',
                sortValue: (p) => p.name,
                cell: (p) => (
                  <span className="flex items-center gap-3">
                    <SpeciesIcon species={p.species} className="text-ink-2" />
                    <TextLink href={`/patients/${p.id}`}>{p.name}</TextLink>
                  </span>
                ),
              },
              {
                id: 'breed',
                header: 'Species and breed',
                cell: (p) => [titleCase(p.species), p.breed].filter(Boolean).join(', '),
              },
              {
                id: 'age',
                header: 'Age',
                sortValue: (p) => p.dob,
                cell: (p) => (p.dob ? ageFromDob(p.dob, today) : 'Unknown'),
              },
              {
                id: 'owner',
                header: 'Owner',
                sortValue: (p) => p.owner?.fullName ?? null,
                cell: (p) => p.owner?.fullName ?? '',
              },
              {
                id: 'phone',
                header: 'Phone',
                cell: (p) => p.owner?.phone ?? '',
                hideOnMobile: true,
              },
              {
                id: 'allergies',
                header: 'Allergies',
                cell: (p) =>
                  p.allergies.length ? <Badge tone="bad">{p.allergies.join(', ')}</Badge> : 'None',
              },
            ]}
          />
        )}
      </QueryBoundary>
    </>
  );
}
