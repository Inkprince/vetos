'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  type PatientQuery,
  DeletePatientDocument,
  PatientDocument,
  PatientsDocument,
  UpdatePatientDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DescriptionList,
  Input,
  Modal,
  PageHeader,
  PatientSummary,
  TabGroup,
  buttonClass,
  useToast,
} from '@vetos/ui';
import { localDate } from '@vetos/utils';
import { updatePatientSchema } from '@vetos/validators';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BackLink, QueryBoundary, errorMessage, useUrlState } from '@/components/common';
import { FilesTab } from './files-tab';
import { HistoryTab } from './history-tab';
import { LabResultsTab, VaccinationsTab } from './clinical-tabs';
import { PatientFields } from './patient-fields';
import { parseAllergies } from './new-patient-screen';

export type Patient = PatientQuery['patient'];

export function PatientScreen({ id }: { id: string }) {
  const query = useGqlQuery(PatientDocument, { id });
  return (
    <QueryBoundary query={query}>{({ patient }) => <Record patient={patient} />}</QueryBoundary>
  );
}

function Record({ patient }: { patient: Patient }) {
  const { timezone } = useSession();
  const can = useCan();
  const url = useUrlState();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const today = localDate(new Date(), timezone);

  const tabs = [
    ...(can('records:read')
      ? [{ id: 'history', label: 'History', content: <HistoryTab patientId={patient.id} /> }]
      : []),
    {
      id: 'vaccinations',
      label: 'Vaccinations',
      content: <VaccinationsTab patient={patient} today={today} />,
    },
    ...(can('records:read')
      ? [
          {
            id: 'labs',
            label: 'Lab results',
            content: <LabResultsTab patient={patient} today={today} />,
          },
          { id: 'files', label: 'Files', content: <FilesTab patient={patient} /> },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={patient.name}
        back={<BackLink href="/patients">Patients</BackLink>}
        actions={
          <>
            {can('patients:write') && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
            {can('appointments:write') && (
              <Link
                href={`/calendar?new=1&patient=${patient.id}&patientName=${encodeURIComponent(patient.name)}`}
                className={buttonClass('secondary')}
              >
                Book appointment
              </Link>
            )}
            {can('records:write') && (
              <Link href={`/patients/${patient.id}/visit`} className={buttonClass()}>
                Record a visit
              </Link>
            )}
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="order-2 min-w-0 xl:order-1">
          <TabGroup
            label="Patient record"
            tabs={tabs}
            value={url.get('tab') ?? tabs[0]?.id ?? ''}
            onChange={(tab) => url.set({ tab })}
          />
        </div>
        <aside className="order-1 flex flex-col gap-4 xl:order-2">
          <Card>
            <PatientSummary {...patient} today={today} />
          </Card>
          <Card as="section">
            <h2 className="mb-3 text-lg font-semibold">Owner</h2>
            {patient.owner ? (
              <DescriptionList
                items={[
                  { term: 'Name', value: patient.owner.fullName },
                  {
                    term: 'Phone',
                    value: patient.owner.phone ? (
                      <a
                        className="text-brand-ink underline underline-offset-4"
                        href={`tel:${patient.owner.phone}`}
                      >
                        {patient.owner.phone}
                      </a>
                    ) : (
                      'Not recorded'
                    ),
                  },
                  {
                    term: 'Email',
                    value: patient.owner.email ? (
                      <a
                        className="text-brand-ink underline underline-offset-4"
                        href={`mailto:${patient.owner.email}`}
                      >
                        {patient.owner.email}
                      </a>
                    ) : (
                      'Not recorded'
                    ),
                  },
                  ...(patient.owner.address
                    ? [{ term: 'Address', value: patient.owner.address }]
                    : []),
                ]}
              />
            ) : (
              <p className="text-ink-2">No owner recorded.</p>
            )}
          </Card>
          {can('clinic:manage') && (
            <Button
              variant="danger"
              size="sm"
              className="self-start"
              onClick={() => setRemoving(true)}
            >
              Remove patient
            </Button>
          )}
        </aside>
      </div>
      {editing && <EditDialog patient={patient} onClose={() => setEditing(false)} />}
      <RemoveDialog patient={patient} open={removing} onClose={() => setRemoving(false)} />
    </>
  );
}

function EditDialog({ patient: p, onClose }: { patient: Patient; onClose: () => void }) {
  const toast = useToast();
  const [allergies, setAllergies] = useState(p.allergies.join(', '));
  const f = useMutationForm({
    schema: updatePatientSchema,
    defaults: {
      name: p.name,
      species: p.species,
      breed: p.breed ?? '',
      sex: p.sex as 'male',
      desexed: p.desexed,
      dob: p.dob ?? '',
      weightKg: p.weightKg,
      microchip: p.microchip ?? '',
      colour: p.colour ?? '',
      allergies: p.allergies,
    },
    document: UpdatePatientDocument,
    variables: (input) => ({ id: p.id, input }),
    invalidates: [PatientDocument, PatientsDocument],
    onDone: () => {
      toast.success('Details saved.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${p.name}`}
      footer={
        <Button type="submit" form="edit-patient" loading={f.pending}>
          Save details
        </Button>
      }
    >
      <form id="edit-patient" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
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
      </form>
    </Modal>
  );
}

function RemoveDialog({
  patient,
  open,
  onClose,
}: {
  patient: Patient;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const remove = useGqlMutation(DeletePatientDocument, {
    invalidates: [PatientsDocument],
    onSuccess: () => {
      toast.success(`${patient.name} was removed. The record is kept for audit.`);
      router.push('/patients');
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={`Remove ${patient.name}?`}
      message="They will no longer appear in lists or searches. The medical record is kept."
      confirmLabel="Remove patient"
      loading={remove.isPending}
      onConfirm={() => remove.mutate({ id: patient.id })}
    />
  );
}
