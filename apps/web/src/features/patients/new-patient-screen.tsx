'use client';
import {
  CreateOwnerDocument,
  CreatePatientDocument,
  OwnersDocument,
  PatientsDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import { Alert, Button, Card, Input, PageHeader, useToast } from '@vetos/ui';
import { createPatientSchema, ownerSchema } from '@vetos/validators';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BackLink, useDebounced } from '@/components/common';
import { PatientFields } from './patient-fields';

interface PickedOwner {
  id: string;
  fullName: string;
}

export function NewPatientScreen() {
  const [owner, setOwner] = useState<PickedOwner | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <div className="max-w-3xl">
      <PageHeader title="New patient" back={<BackLink href="/patients">Patients</BackLink>} />
      <Card as="section" className="mb-6">
        <h2 className="mb-4 text-xl font-semibold">1. Owner</h2>
        {owner ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-semibold">{owner.fullName}</p>
            <Button variant="secondary" size="sm" onClick={() => setOwner(null)}>
              Change owner
            </Button>
          </div>
        ) : adding ? (
          <NewOwnerForm
            onDone={(o) => {
              setOwner(o);
              setAdding(false);
            }}
            onBack={() => setAdding(false)}
          />
        ) : (
          <OwnerSearch onPick={setOwner} onAdd={() => setAdding(true)} />
        )}
      </Card>
      {owner && (
        <Card as="section">
          <h2 className="mb-4 text-xl font-semibold">2. Patient</h2>
          <NewPatientForm key={owner.id} ownerId={owner.id} />
        </Card>
      )}
    </div>
  );
}

function OwnerSearch({ onPick, onAdd }: { onPick: (o: PickedOwner) => void; onAdd: () => void }) {
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const query = useGqlQuery(
    OwnersDocument,
    { search, pagination: { first: 8 } },
    { enabled: search.length > 1, keepPrevious: true },
  );
  const matches = search.length > 1 ? (query.data?.owners.edges ?? []) : [];
  return (
    <>
      <Input
        label="Find an owner"
        hint="Name or full email address"
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {matches.length > 0 && (
        <ul className="mt-3 overflow-hidden rounded-control border border-line">
          {matches.map(({ node }) => (
            <li key={node.id} className="border-b border-line last:border-0">
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left hover:bg-surface-2"
                onClick={() => onPick(node)}
              >
                <span className="font-semibold">{node.fullName}</span>
                <span className="text-ink-2">{node.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {search.length > 1 && query.data && matches.length === 0 && (
        <p className="mt-3 text-ink-2">No owner matches.</p>
      )}
      <Button variant="secondary" className="mt-4" onClick={onAdd}>
        Add a new owner
      </Button>
    </>
  );
}

function NewOwnerForm({
  onDone,
  onBack,
}: {
  onDone: (o: PickedOwner) => void;
  onBack: () => void;
}) {
  const f = useMutationForm({
    schema: ownerSchema,
    defaults: { fullName: '', email: '', phone: '', address: '' },
    document: CreateOwnerDocument,
    variables: (input) => ({ input }),
    invalidates: [OwnersDocument],
    onDone: ({ createOwner }) => onDone(createOwner),
  });
  return (
    <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
      {f.formError && <Alert tone="bad">{f.formError}</Alert>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Input
          label="Full name"
          autoComplete="off"
          {...f.form.register('fullName')}
          error={f.error('fullName')}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="off"
          {...f.form.register('email')}
          error={f.error('email')}
        />
        <Input
          label="Phone"
          type="tel"
          autoComplete="off"
          {...f.form.register('phone')}
          error={f.error('phone')}
        />
        <Input
          label="Address"
          optional
          autoComplete="off"
          {...f.form.register('address')}
          error={f.error('address')}
        />
      </div>
      <div className="flex gap-3">
        <Button type="submit" loading={f.pending}>
          Save owner
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Back to search
        </Button>
      </div>
    </form>
  );
}

function NewPatientForm({ ownerId }: { ownerId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [allergies, setAllergies] = useState('');
  const f = useMutationForm({
    schema: createPatientSchema,
    defaults: {
      ownerId,
      name: '',
      breed: '',
      sex: 'unknown',
      desexed: false,
      dob: '',
      weightKg: null,
      microchip: '',
      colour: '',
      allergies: [],
    },
    document: CreatePatientDocument,
    variables: (input) => ({ input }),
    invalidates: [PatientsDocument],
    onDone: ({ createPatient }) => {
      toast.success(`${createPatient.name} was added.`);
      router.push(`/patients/${createPatient.id}`);
    },
  });
  return (
    <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
      {f.formError && <Alert tone="bad">{f.formError}</Alert>}
      <PatientFields register={f.form.register as never} error={f.error} />
      <Input
        label="Allergies"
        optional
        hint="Separate with commas"
        value={allergies}
        onChange={(e) => {
          setAllergies(e.target.value);
          f.form.setValue('allergies', parseAllergies(e.target.value));
        }}
      />
      <Button type="submit" loading={f.pending} className="self-start">
        Save patient
      </Button>
    </form>
  );
}

export const parseAllergies = (text: string): string[] =>
  text
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
