'use client';
import { AddWalkInDocument, WalkInsDocument } from '@vetos/graphql-schema';
import { useMutationForm } from '@vetos/graphql-schema/react';
import { Alert, Button, Input, Modal, RadioGroup, useToast } from '@vetos/ui';
import { walkInSchema } from '@vetos/validators';
import { useState } from 'react';
import { Controller } from 'react-hook-form';
import { PatientPicker, type PickedPatient } from '@/components/patient-picker';

export function WalkInDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const f = useMutationForm({
    schema: walkInSchema,
    defaults: { patientId: '', reason: '', priority: 'routine' },
    document: AddWalkInDocument,
    variables: (input) => ({ input }),
    invalidates: [WalkInsDocument],
    onDone: ({ addWalkIn }) => {
      toast.success(`Added to the queue at number ${addWalkIn.position}.`);
      close();
    },
  });
  const close = () => {
    f.reset();
    setPatient(null);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title="Add walk-in"
      footer={
        <Button type="submit" form="walk-in" loading={f.pending}>
          Add to queue
        </Button>
      }
    >
      <form id="walk-in" noValidate className="flex flex-col gap-5" onSubmit={f.onSubmit}>
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <PatientPicker
          value={patient}
          error={f.error('patientId') && 'Choose a patient.'}
          onChange={(p) => {
            setPatient(p);
            f.form.setValue('patientId', p?.id ?? '', { shouldValidate: p !== null });
          }}
        />
        <Input label="Reason" {...f.form.register('reason')} error={f.error('reason')} />
        <Controller
          control={f.form.control}
          name="priority"
          render={({ field }) => (
            <RadioGroup
              legend="How urgent is it?"
              name="priority"
              value={field.value ?? 'routine'}
              onChange={field.onChange}
              options={[
                { value: 'routine', label: 'Routine' },
                { value: 'urgent', label: 'Urgent', hint: 'Should be seen next' },
                { value: 'emergency', label: 'Emergency', hint: 'Needs a vet now' },
              ]}
            />
          )}
        />
      </form>
    </Modal>
  );
}
