'use client';
import { useSession } from '@vetos/auth/react';
import { ROLE_LABELS, type Role } from '@vetos/auth';
import {
  type StaffQuery,
  CreateStaffDocument,
  MeDocument,
  SetStaffActiveDocument,
  StaffDocument,
  UpdateStaffDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import { formatDate } from '@vetos/utils';
import { STAFF_ROLES, staffSchema } from '@vetos/validators';
import { useState } from 'react';
import { QueryBoundary, errorMessage } from '@/components/common';

type Member = StaffQuery['staff'][number];

export function StaffScreen() {
  const { timezone, userId } = useSession();
  const toast = useToast();
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const [toggling, setToggling] = useState<Member | null>(null);
  const query = useGqlQuery(
    StaffDocument,
    { includeInactive: showInactive },
    { keepPrevious: true },
  );
  const setActive = useGqlMutation(SetStaffActiveDocument, {
    invalidates: [StaffDocument],
    onSuccess: ({ setStaffActive: s }) => {
      toast.success(
        s.active ? 'Account reactivated.' : 'Account deactivated. They are signed out everywhere.',
      );
      setToggling(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setToggling(null);
    },
  });
  return (
    <>
      <PageHeader
        title="Staff"
        actions={<Button onClick={() => setEditing('new')}>Invite staff member</Button>}
      />
      <Checkbox
        label="Show deactivated accounts"
        checked={showInactive}
        onChange={(e) => setShowInactive(e.target.checked)}
        className="mb-4"
      />
      <QueryBoundary query={query}>
        {({ staff }) => (
          <DataTable
            caption="Staff"
            rows={staff}
            rowKey={(s) => s.id}
            empty={<EmptyState title="No staff yet" />}
            columns={[
              {
                id: 'name',
                header: 'Name',
                sortValue: (s) => s.fullName,
                cell: (s) => (
                  <span className="flex items-center gap-3">
                    <Avatar name={s.fullName} size="sm" />
                    <span>
                      <span className="font-semibold">{s.fullName}</span>
                      {!s.active && <Badge className="ml-2">Deactivated</Badge>}
                      <span className="block text-sm text-ink-2">{s.email}</span>
                    </span>
                  </span>
                ),
              },
              {
                id: 'role',
                header: 'Role',
                sortValue: (s) => s.role,
                cell: (s) => ROLE_LABELS[s.role as Role],
              },
              { id: 'title', header: 'Title', cell: (s) => s.title ?? '', hideOnMobile: true },
              {
                id: 'qualifications',
                header: 'Qualifications',
                cell: (s) => s.qualifications.join(', '),
                hideOnMobile: true,
              },
              {
                id: 'login',
                header: 'Last sign-in',
                sortValue: (s) => s.lastLoginAt,
                cell: (s) => (s.lastLoginAt ? formatDate(s.lastLoginAt, timezone) : 'Not yet'),
              },
              {
                id: 'actions',
                header: 'Actions',
                cell: (s) => (
                  <span className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Edit ${s.fullName}`}
                      onClick={() => setEditing(s)}
                    >
                      Edit
                    </Button>
                    {s.id !== userId && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${s.active ? 'Deactivate' : 'Reactivate'} ${s.fullName}`}
                        onClick={() => setToggling(s)}
                      >
                        {s.active ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    )}
                  </span>
                ),
              },
            ]}
          />
        )}
      </QueryBoundary>
      {editing && (
        <StaffDialog
          key={editing === 'new' ? 'new' : editing.id}
          member={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={toggling !== null}
        onClose={() => setToggling(null)}
        danger={toggling?.active ?? true}
        title={`${toggling?.active ? 'Deactivate' : 'Reactivate'} ${toggling?.fullName ?? ''}?`}
        message={
          toggling?.active
            ? 'They lose access at once. Their past work stays on record.'
            : 'They will be able to sign in again.'
        }
        confirmLabel={toggling?.active ? 'Deactivate account' : 'Reactivate account'}
        loading={setActive.isPending}
        onConfirm={() =>
          toggling && setActive.mutate({ id: toggling.id, active: !toggling.active })
        }
      />
    </>
  );
}

function StaffDialog({ member: m, onClose }: { member: Member | null; onClose: () => void }) {
  const toast = useToast();
  const { tenantId } = useSession();
  const me = useGqlQuery(MeDocument, {});
  const others = (me.data?.me.clinics ?? []).filter((c) => c.id !== tenantId);
  const [qualifications, setQualifications] = useState(m?.qualifications.join(', ') ?? '');
  const schema = staffSchema;
  const defaults = {
    fullName: m?.fullName ?? '',
    email: m?.email ?? '',
    role: (m?.role ?? 'nurse') as 'nurse',
    title: m?.title ?? '',
    qualifications: m?.qualifications ?? [],
    shiftPreferences: m?.shiftPreferences ?? '',
    assignedTenantIds: m?.assignedClinicIds ?? [],
  };
  const onDone = (message: string) => () => {
    toast.success(message);
    onClose();
  };
  const create = useMutationForm({
    schema,
    defaults,
    document: CreateStaffDocument,
    variables: (input) => ({ input }),
    invalidates: [StaffDocument],
    onDone: onDone('Invitation sent.'),
  });
  const update = useMutationForm({
    schema,
    defaults,
    document: UpdateStaffDocument,
    variables: (input) => ({ id: m?.id ?? '', input }),
    invalidates: [StaffDocument],
    onDone: onDone('Changes saved.'),
  });
  const f = m ? update : create;
  const assigned = f.form.watch('assignedTenantIds') ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title={m ? `Edit ${m.fullName}` : 'Invite staff member'}
      footer={
        <Button type="submit" form="staff" loading={f.pending}>
          {m ? 'Save changes' : 'Send invitation'}
        </Button>
      }
    >
      <form id="staff" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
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
          <Select
            label="Role"
            {...f.form.register('role')}
            error={f.error('role')}
            options={STAFF_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          />
          <Input
            label="Job title"
            optional
            {...f.form.register('title')}
            error={f.error('title')}
          />
        </div>
        <Input
          label="Qualifications"
          optional
          hint="Separate with commas"
          value={qualifications}
          onChange={(e) => {
            setQualifications(e.target.value);
            f.form.setValue(
              'qualifications',
              e.target.value
                .split(',')
                .map((q) => q.trim())
                .filter(Boolean),
            );
          }}
          error={f.error('qualifications')}
        />
        <Input
          label="Shift preferences"
          optional
          {...f.form.register('shiftPreferences')}
          error={f.error('shiftPreferences')}
        />
        {others.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">Also works at</legend>
            {others.map((c) => (
              <Checkbox
                key={c.id}
                label={c.name}
                checked={assigned.includes(c.id)}
                onChange={(e) =>
                  f.form.setValue(
                    'assignedTenantIds',
                    e.target.checked ? [...assigned, c.id] : assigned.filter((x) => x !== c.id),
                  )
                }
              />
            ))}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
