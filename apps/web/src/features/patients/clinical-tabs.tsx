'use client';
import { useCan } from '@vetos/auth/react';
import {
  AddLabResultDocument,
  AddVaccinationDocument,
  PatientDocument,
  PatientTimelineDocument,
  VaccinationsDueDocument,
} from '@vetos/graphql-schema';
import { useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  useToast,
} from '@vetos/ui';
import { addMonths, formatDate, titleCase } from '@vetos/utils';
import { labResultSchema, vaccinationSchema } from '@vetos/validators';
import { useState } from 'react';
import type { Patient } from './patient-screen';

export function VaccinationsTab({ patient, today }: { patient: Patient; today: string }) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  return (
    <>
      {can('clinical:write') && (
        <Button className="mb-4" onClick={() => setAdding(true)}>
          Record vaccination
        </Button>
      )}
      <DataTable
        caption="Vaccinations"
        rows={patient.vaccinations}
        rowKey={(v) => v.id}
        empty={<EmptyState title="No vaccinations recorded" />}
        columns={[
          {
            id: 'vaccine',
            header: 'Vaccine',
            cell: (v) => <span className="font-semibold">{v.vaccine}</span>,
            sortValue: (v) => v.vaccine,
          },
          {
            id: 'given',
            header: 'Given',
            cell: (v) => formatDate(v.administeredOn),
            sortValue: (v) => v.administeredOn,
          },
          {
            id: 'due',
            header: 'Next due',
            sortValue: (v) => v.dueOn,
            cell: (v) => {
              if (!v.dueOn) return 'Not set';
              if (v.superseded)
                return <span className="text-ink-2">{formatDate(v.dueOn)}, since given</span>;
              if (v.dueOn < today)
                return <Badge tone="bad">Overdue since {formatDate(v.dueOn)}</Badge>;
              return formatDate(v.dueOn);
            },
          },
          { id: 'batch', header: 'Batch', cell: (v) => v.batchNumber ?? '', hideOnMobile: true },
        ]}
      />
      {adding && (
        <VaccinationDialog patientId={patient.id} today={today} onClose={() => setAdding(false)} />
      )}
    </>
  );
}

function VaccinationDialog({
  patientId,
  today,
  onClose,
}: {
  patientId: string;
  today: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const f = useMutationForm({
    schema: vaccinationSchema,
    defaults: {
      patientId,
      vaccine: '',
      batchNumber: '',
      administeredOn: today,
      dueOn: addMonths(today, 12),
    },
    document: AddVaccinationDocument,
    variables: (input) => ({ input }),
    invalidates: [PatientDocument, VaccinationsDueDocument, PatientTimelineDocument],
    onDone: () => {
      toast.success('Vaccination recorded. The owner will be reminded when it is due.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Record vaccination"
      footer={
        <Button type="submit" form="vaccination" loading={f.pending}>
          Save vaccination
        </Button>
      }
    >
      <form id="vaccination" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input
          label="Vaccine"
          list="vaccines"
          {...f.form.register('vaccine')}
          error={f.error('vaccine')}
        />
        <datalist id="vaccines">
          {['C3', 'C5', 'F3', 'FeLV', 'FIV', 'Calicivirus', 'Heartworm'].map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <Input
          label="Batch number"
          optional
          {...f.form.register('batchNumber')}
          error={f.error('batchNumber')}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Date given"
            type="date"
            {...f.form.register('administeredOn')}
            error={f.error('administeredOn')}
          />
          <Input
            label="Booster due"
            optional
            type="date"
            {...f.form.register('dueOn')}
            error={f.error('dueOn')}
          />
        </div>
      </form>
    </Modal>
  );
}

const FLAG_TONE = { normal: 'neutral', low: 'warn', high: 'warn', critical: 'bad' } as const;

export function LabResultsTab({ patient, today }: { patient: Patient; today: string }) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  return (
    <>
      {can('clinical:write') && (
        <Button className="mb-4" onClick={() => setAdding(true)}>
          Add lab result
        </Button>
      )}
      <DataTable
        caption="Lab results"
        rows={patient.labResults ?? []}
        rowKey={(r) => r.id}
        empty={<EmptyState title="No lab results yet" />}
        columns={[
          {
            id: 'test',
            header: 'Test',
            cell: (r) => <span className="font-semibold">{r.testName}</span>,
            sortValue: (r) => r.testName,
          },
          {
            id: 'result',
            header: 'Result',
            cell: (r) => `${r.resultValue} ${r.unit ?? ''}`.trim(),
            align: 'right',
          },
          {
            id: 'range',
            header: 'Reference',
            cell: (r) => r.referenceRange ?? '',
            align: 'right',
            hideOnMobile: true,
          },
          {
            id: 'flag',
            header: 'Flag',
            cell: (r) => (
              <Badge tone={FLAG_TONE[r.flag as keyof typeof FLAG_TONE] ?? 'neutral'}>
                {titleCase(r.flag)}
              </Badge>
            ),
            sortValue: (r) => r.flag,
          },
          {
            id: 'date',
            header: 'Collected',
            cell: (r) => formatDate(r.collectedOn),
            sortValue: (r) => r.collectedOn,
          },
        ]}
      />
      {adding && (
        <LabDialog patientId={patient.id} today={today} onClose={() => setAdding(false)} />
      )}
    </>
  );
}

function LabDialog({
  patientId,
  today,
  onClose,
}: {
  patientId: string;
  today: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const f = useMutationForm({
    schema: labResultSchema,
    defaults: {
      patientId,
      testName: '',
      resultValue: '',
      unit: '',
      referenceRange: '',
      flag: 'normal',
      collectedOn: today,
    },
    document: AddLabResultDocument,
    variables: (input) => ({ input }),
    invalidates: [PatientDocument, PatientTimelineDocument],
    onDone: () => {
      toast.success('Lab result saved.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add lab result"
      footer={
        <Button type="submit" form="lab" loading={f.pending}>
          Save result
        </Button>
      }
    >
      <form id="lab" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input label="Test" {...f.form.register('testName')} error={f.error('testName')} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Result"
            {...f.form.register('resultValue')}
            error={f.error('resultValue')}
          />
          <Input label="Unit" optional {...f.form.register('unit')} error={f.error('unit')} />
          <Input
            label="Reference range"
            optional
            {...f.form.register('referenceRange')}
            error={f.error('referenceRange')}
          />
          <Select
            label="Flag"
            {...f.form.register('flag')}
            options={['normal', 'low', 'high', 'critical'].map((v) => ({
              value: v,
              label: titleCase(v),
            }))}
          />
          <Input
            label="Collected"
            type="date"
            {...f.form.register('collectedOn')}
            error={f.error('collectedOn')}
          />
        </div>
      </form>
    </Modal>
  );
}
