'use client';
import { CreateOrganisationDocument, OrganisationsDocument } from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  DataTable,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import { titleCase } from '@vetos/utils';
import { requiredText } from '@vetos/validators';
import { useState } from 'react';
import { z } from 'zod';
import { QueryBoundary, TextLink } from '@/components/common';

const schema = z.object({
  name: requiredText('Name', 120),
  subscriptionTier: z.enum(['standard', 'professional', 'enterprise']),
});

export function PlatformScreen() {
  const [creating, setCreating] = useState(false);
  const query = useGqlQuery(OrganisationsDocument, {});
  return (
    <>
      <PageHeader
        title="Organisations"
        actions={<Button onClick={() => setCreating(true)}>Add organisation</Button>}
      />
      <QueryBoundary query={query}>
        {({ organisations }) => (
          <DataTable
            caption="Organisations"
            rows={organisations}
            rowKey={(o) => o.id}
            empty={<EmptyState title="No organisations yet" />}
            columns={[
              {
                id: 'name',
                header: 'Organisation',
                sortValue: (o) => o.name,
                cell: (o) => <TextLink href={`/group/clinics?org=${o.id}`}>{o.name}</TextLink>,
              },
              {
                id: 'tier',
                header: 'Plan',
                sortValue: (o) => o.subscriptionTier,
                cell: (o) => titleCase(o.subscriptionTier),
              },
              {
                id: 'clinics',
                header: 'Clinics',
                align: 'right',
                sortValue: (o) => o.clinicCount,
                cell: (o) => o.clinicCount,
              },
            ]}
          />
        )}
      </QueryBoundary>
      {creating && <CreateDialog onClose={() => setCreating(false)} />}
    </>
  );
}

function CreateDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const f = useMutationForm({
    schema,
    defaults: { name: '', subscriptionTier: 'standard' },
    document: CreateOrganisationDocument,
    variables: (input) => ({ input }),
    invalidates: [OrganisationsDocument],
    onDone: ({ createOrganisation }) => {
      toast.success(`${createOrganisation.name} was added.`);
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Add organisation"
      footer={
        <Button type="submit" form="org" loading={f.pending}>
          Add organisation
        </Button>
      }
    >
      <form id="org" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input label="Name" {...f.form.register('name')} error={f.error('name')} />
        <Select
          label="Plan"
          {...f.form.register('subscriptionTier')}
          options={['standard', 'professional', 'enterprise'].map((v) => ({
            value: v,
            label: titleCase(v),
          }))}
        />
      </form>
    </Modal>
  );
}
