'use client';
import { PatientsDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Button, Input, SpeciesIcon, cn } from '@vetos/ui';
import { useState } from 'react';
import { useDebounced } from './common';

export interface PickedPatient {
  id: string;
  name: string;
}

/** Search by pet, owner or microchip, then choose from the matches. */
export function PatientPicker({
  value,
  onChange,
  error,
}: {
  value: PickedPatient | null;
  onChange: (p: PickedPatient | null) => void;
  error?: string | undefined;
}) {
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const query = useGqlQuery(
    PatientsDocument,
    { search, pagination: { first: 8 } },
    { enabled: search.length > 1, keepPrevious: true },
  );
  const matches = search.length > 1 ? (query.data?.patients.edges ?? []) : [];

  if (value) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-semibold">Patient</p>
        <div className="flex items-center justify-between gap-3 rounded-control border border-line-strong px-3 py-2">
          <span className="font-semibold">{value.name}</span>
          <Button size="sm" variant="secondary" onClick={() => onChange(null)}>
            Change
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Input
        label="Patient"
        type="search"
        placeholder=""
        hint="Search by pet, owner or microchip"
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={error}
        autoComplete="off"
      />
      <div aria-live="polite" className="sr-only">
        {search.length > 1 && query.data ? `${matches.length} matches` : ''}
      </div>
      {matches.length > 0 && (
        <ul className="mt-2 overflow-hidden rounded-control border border-line">
          {matches.map(({ node }) => (
            <li key={node.id} className="border-b border-line last:border-0">
              <button
                type="button"
                onClick={() => onChange({ id: node.id, name: node.name })}
                className={cn(
                  'flex min-h-11 w-full items-center gap-3 px-3 text-left hover:bg-surface-2',
                )}
              >
                <SpeciesIcon species={node.species} className="text-ink-2" />
                <span className="font-semibold">{node.name}</span>
                <span className="text-ink-2">{node.owner?.fullName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {search.length > 1 && query.data && matches.length === 0 && (
        <p className="mt-2 text-ink-2">
          No patient matches. Check the spelling, or add them from Patients.
        </p>
      )}
    </div>
  );
}
