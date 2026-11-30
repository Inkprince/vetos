'use client';
import { OwnersDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Button, Input } from '@vetos/ui';
import { useState } from 'react';
import { useDebounced } from '@/components/common';

export interface PickedOwner {
  id: string;
  fullName: string;
}

export function OwnerPicker({
  value,
  onChange,
  error,
}: {
  value: PickedOwner | null;
  onChange: (o: PickedOwner | null) => void;
  error?: string | undefined;
}) {
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const query = useGqlQuery(
    OwnersDocument,
    { search, pagination: { first: 6 } },
    { enabled: search.length > 1, keepPrevious: true },
  );
  const matches = search.length > 1 ? (query.data?.owners.edges ?? []) : [];
  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-control border border-line-strong px-3 py-2">
        <span>
          To <strong>{value.fullName}</strong>
        </span>
        <Button size="sm" variant="secondary" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div>
      <Input
        label="To"
        type="search"
        hint="Owner name"
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={error}
        autoComplete="off"
      />
      {matches.length > 0 && (
        <ul className="mt-2 overflow-hidden rounded-control border border-line">
          {matches.map(({ node }) => (
            <li key={node.id} className="border-b border-line last:border-0">
              <button
                type="button"
                className="min-h-11 w-full px-3 text-left font-semibold hover:bg-surface-2"
                onClick={() => onChange(node)}
              >
                {node.fullName}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
