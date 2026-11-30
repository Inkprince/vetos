'use client';
import {
  ActivateClinicDocument,
  CreateClinicDocument,
  GroupOverviewDocument,
  SuspendClinicDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import { createTenantSchema } from '@vetos/validators';
import { useState } from 'react';
import { QueryBoundary, errorMessage } from '@/components/common';
import { useOrganisation } from './group-screen';

export const TIMEZONES = [
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Perth',
  'Australia/Hobart',
  'Pacific/Auckland',
];
const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

export function ClinicsScreen() {
  const { orgId, picker } = useOrganisation();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [suspending, setSuspending] = useState<{ id: string; name: string } | null>(null);
  const query = useGqlQuery(GroupOverviewDocument, { orgId }, { enabled: orgId !== null });
  const suspend = useGqlMutation(SuspendClinicDocument, {
    invalidates: [GroupOverviewDocument],
    onSuccess: () => {
      toast.success('Clinic suspended. Its staff are signed out.');
      setSuspending(null);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const activate = useGqlMutation(ActivateClinicDocument, {
    invalidates: [GroupOverviewDocument],
    onSuccess: () => toast.success('Clinic is active again.'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title="Clinics"
        actions={<Button onClick={() => setCreating(true)}>Add clinic</Button>}
      />
      {picker}
      <QueryBoundary query={query}>
        {({ organisationClinics }) => (
          <DataTable
            caption="Clinics"
            rows={organisationClinics}
            rowKey={(c) => c.id}
            empty={
              <EmptyState title="No clinics yet">Add the first clinic to this group.</EmptyState>
            }
            columns={[
              {
                id: 'name',
                header: 'Clinic',
                sortValue: (c) => c.name,
                cell: (c) => <span className="font-semibold">{c.name}</span>,
              },
              {
                id: 'address',
                header: 'Address',
                cell: (c) => c.address ?? '',
                hideOnMobile: true,
              },
              {
                id: 'timezone',
                header: 'Timezone',
                cell: (c) => c.timezone.split('/')[1]?.replace('_', ' ') ?? c.timezone,
              },
              {
                id: 'status',
                header: 'Status',
                cell: (c) => (
                  <Badge tone={c.status === 'active' ? 'good' : 'bad'}>
                    {c.status === 'active' ? 'Active' : 'Suspended'}
                  </Badge>
                ),
              },
              {
                id: 'action',
                header: 'Action',
                cell: (c) =>
                  c.status === 'active' ? (
                    <Button size="sm" variant="danger" onClick={() => setSuspending(c)}>
                      Suspend
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={activate.isPending}
                      onClick={() => activate.mutate({ id: c.id })}
                    >
                      Reactivate
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </QueryBoundary>
      {creating && <CreateDialog orgId={orgId} onClose={() => setCreating(false)} />}
      <ConfirmDialog
        open={suspending !== null}
        onClose={() => setSuspending(null)}
        title={`Suspend ${suspending?.name ?? 'clinic'}?`}
        message="Staff and pet owners lose access at once. No records are deleted."
        confirmLabel="Suspend clinic"
        loading={suspend.isPending}
        onConfirm={() => suspending && suspend.mutate({ id: suspending.id })}
      />
    </>
  );
}

function CreateDialog({ orgId, onClose }: { orgId: string | null; onClose: () => void }) {
  const toast = useToast();
  const f = useMutationForm({
    schema: createTenantSchema,
    defaults: { name: '', slug: '', timezone: 'Australia/Sydney', address: '' },
    document: CreateClinicDocument,
    variables: (input) => ({ input, orgId }),
    invalidates: [GroupOverviewDocument],
    onDone: ({ createClinic }) => {
      toast.success(`${createClinic.name} is ready. Invite its admin from Staff.`);
      onClose();
    },
  });
  const name = f.form.register('name');
  return (
    <Modal
      open
      onClose={onClose}
      title="Add clinic"
      footer={
        <Button type="submit" form="clinic" loading={f.pending}>
          Add clinic
        </Button>
      }
    >
      <form id="clinic" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input
          label="Clinic name"
          {...name}
          onChange={(e) => {
            void name.onChange(e);
            if (!f.form.formState.dirtyFields.slug)
              f.form.setValue('slug', slugify(e.target.value));
          }}
          error={f.error('name')}
        />
        <Input
          label="Web address"
          hint="Used in the client portal link"
          {...f.form.register('slug')}
          error={f.error('slug')}
        />
        <Select
          label="Timezone"
          {...f.form.register('timezone')}
          error={f.error('timezone')}
          options={TIMEZONES.map((t) => ({ value: t, label: t }))}
        />
        <Input
          label="Address"
          optional
          {...f.form.register('address')}
          error={f.error('address')}
        />
      </form>
    </Modal>
  );
}
