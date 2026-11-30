'use client';
import { useCan } from '@vetos/auth/react';
import {
  type TreatmentTemplatesQuery,
  DeleteTreatmentTemplateDocument,
  SaveTreatmentTemplateDocument,
  TreatmentTemplatesDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  TextArea,
  useToast,
} from '@vetos/ui';
import { formatMoney } from '@vetos/utils';
import { treatmentSchema, treatmentTemplateSchema } from '@vetos/validators';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray } from 'react-hook-form';
import { z } from 'zod';
import { QueryBoundary, errorMessage } from '@/components/common';
import { MoneyInput } from '@/features/patients/visit-screen';

type Template = TreatmentTemplatesQuery['treatmentTemplates'][number];
const parse = (t: unknown) => z.array(treatmentSchema).catch([]).parse(t);

export function TemplatesScreen() {
  const can = useCan();
  const toast = useToast();
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const [removing, setRemoving] = useState<Template | null>(null);
  const query = useGqlQuery(TreatmentTemplatesDocument, {});
  const remove = useGqlMutation(DeleteTreatmentTemplateDocument, {
    invalidates: [TreatmentTemplatesDocument],
    onSuccess: () => {
      toast.success('Template removed.');
      setRemoving(null);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Treatment templates"
        description="Vets apply these with one click, then adjust them for the patient."
        actions={
          can('records:write') && <Button onClick={() => setEditing('new')}>Add template</Button>
        }
      />
      <QueryBoundary query={query}>
        {({ treatmentTemplates }) =>
          treatmentTemplates.length === 0 ? (
            <EmptyState title="No templates yet" />
          ) : (
            <ul className="flex flex-col gap-4">
              {treatmentTemplates.map((t) => (
                <Card as="li" key={t.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h2 className="text-lg font-semibold">
                      {t.name} {!t.tenantId && <Badge>Shared by your group</Badge>}
                    </h2>
                    {t.tenantId && can('records:write') && (
                      <span className="flex gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`Edit ${t.name}`}
                          onClick={() => setEditing(t)}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${t.name}`}
                          onClick={() => setRemoving(t)}
                        >
                          Remove
                        </Button>
                      </span>
                    )}
                  </div>
                  {t.diagnosis && <p>{t.diagnosis}</p>}
                  <p className="mt-1 text-ink-2">
                    {parse(t.treatments)
                      .map((x) => `${x.name} ${formatMoney(x.costCents)}`)
                      .join(', ')}
                  </p>
                </Card>
              ))}
            </ul>
          )
        }
      </QueryBoundary>
      {editing && (
        <TemplateDialog
          template={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? ''}?`}
        message="Visits already recorded with it are not affected."
        confirmLabel="Remove template"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate({ id: removing.id })}
      />
    </div>
  );
}

function TemplateDialog({
  template: t,
  onClose,
}: {
  template: Template | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const f = useMutationForm({
    schema: treatmentTemplateSchema,
    defaults: {
      name: t?.name ?? '',
      notes: t?.notes ?? '',
      diagnosis: t?.diagnosis ?? '',
      treatments: t ? parse(t.treatments) : [{ name: '', costCents: 0, quantity: 1 }],
    },
    document: SaveTreatmentTemplateDocument,
    variables: (input) => ({ id: t?.id ?? null, input }),
    invalidates: [TreatmentTemplatesDocument],
    onDone: () => {
      toast.success('Template saved.');
      onClose();
    },
  });
  const rows = useFieldArray({ control: f.form.control, name: 'treatments' });
  return (
    <Modal
      open
      onClose={onClose}
      title={t ? `Edit ${t.name}` : 'Add template'}
      footer={
        <Button type="submit" form="template" loading={f.pending}>
          Save template
        </Button>
      }
    >
      <form id="template" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input label="Name" {...f.form.register('name')} error={f.error('name')} />
        <Input label="Diagnosis" optional {...f.form.register('diagnosis')} />
        <TextArea label="Notes" optional rows={4} {...f.form.register('notes')} />
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold">Treatments</legend>
          {f.error('treatments') && <p className="text-bad">{f.error('treatments')}</p>}
          {rows.fields.map((row, i) => (
            <div key={row.id} className="grid grid-cols-[1fr_7rem_auto] items-end gap-3">
              <Input
                label="Treatment"
                {...f.form.register(`treatments.${i}.name`)}
                error={f.error(`treatments.${i}.name`)}
              />
              <MoneyInput
                label="Price"
                cents={f.form.watch(`treatments.${i}.costCents`)}
                onChange={(c) => f.form.setValue(`treatments.${i}.costCents`, c)}
                error={f.error(`treatments.${i}.costCents`)}
              />
              <Button
                variant="ghost"
                aria-label="Remove treatment"
                icon={<Trash2 aria-hidden className="size-5" />}
                onClick={() => rows.remove(i)}
              />
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            onClick={() => rows.append({ name: '', costCents: 0, quantity: 1 })}
          >
            Add treatment
          </Button>
        </fieldset>
      </form>
    </Modal>
  );
}
