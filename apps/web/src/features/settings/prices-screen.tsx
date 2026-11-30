'use client';
import {
  type ServiceItemsQuery,
  SaveServiceItemDocument,
  ServiceItemsDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  useToast,
} from '@vetos/ui';
import { formatMoney } from '@vetos/utils';
import { serviceItemSchema } from '@vetos/validators';
import { useState } from 'react';
import { QueryBoundary } from '@/components/common';
import { MoneyInput } from '@/features/patients/visit-screen';

type Item = ServiceItemsQuery['serviceItems'][number];

export function PricesScreen() {
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const query = useGqlQuery(ServiceItemsDocument, { includeInactive: true });
  return (
    <>
      <PageHeader
        title="Price list"
        description="Group prices apply until you set your own."
        actions={<Button onClick={() => setEditing('new')}>Add service</Button>}
      />
      <QueryBoundary query={query}>
        {({ serviceItems }) => (
          <DataTable
            caption="Services"
            rows={serviceItems}
            rowKey={(s) => s.id}
            filter={{
              label: 'Find a service',
              match: (s, q) => `${s.name} ${s.code} ${s.category}`.toLowerCase().includes(q),
            }}
            empty={<EmptyState title="No services match" />}
            columns={[
              {
                id: 'name',
                header: 'Service',
                sortValue: (s) => s.name,
                cell: (s) => <span className="font-semibold">{s.name}</span>,
              },
              {
                id: 'code',
                header: 'Code',
                sortValue: (s) => s.code,
                cell: (s) => s.code,
                hideOnMobile: true,
              },
              {
                id: 'category',
                header: 'Category',
                sortValue: (s) => s.category,
                cell: (s) => s.category,
              },
              {
                id: 'price',
                header: 'Price before GST',
                align: 'right',
                sortValue: (s) => s.unitPriceCents,
                cell: (s) => formatMoney(s.unitPriceCents),
              },
              {
                id: 'gst',
                header: 'GST',
                align: 'right',
                cell: (s) => `${s.taxRateBp / 100}%`,
                hideOnMobile: true,
              },
              {
                id: 'source',
                header: 'Set by',
                cell: (s) =>
                  !s.active ? (
                    <Badge>Not offered</Badge>
                  ) : s.tenantId ? (
                    <Badge tone="brand">This clinic</Badge>
                  ) : (
                    <Badge>Group</Badge>
                  ),
              },
              {
                id: 'edit',
                header: 'Change',
                cell: (s) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`${s.tenantId ? 'Edit' : 'Set own price'}, ${s.name}`}
                    onClick={() => setEditing(s)}
                  >
                    {s.tenantId ? 'Edit' : 'Set own price'}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </QueryBoundary>
      {editing && (
        <PriceDialog item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function PriceDialog({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const toast = useToast();
  const f = useMutationForm({
    schema: serviceItemSchema,
    defaults: {
      code: item?.code ?? '',
      name: item?.name ?? '',
      category: item?.category ?? '',
      unitPriceCents: item?.unitPriceCents ?? 0,
      taxRateBp: item?.taxRateBp ?? 1000,
      active: item?.active ?? true,
    },
    document: SaveServiceItemDocument,
    variables: (input) => ({ input }),
    invalidates: [ServiceItemsDocument],
    onDone: () => {
      toast.success('Price saved.');
      onClose();
    },
  });
  const tax = f.form.watch('taxRateBp');
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={item ? item.name : 'Add service'}
      footer={
        <Button type="submit" form="price" loading={f.pending}>
          Save price
        </Button>
      }
    >
      <form id="price" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input label="Name" {...f.form.register('name')} error={f.error('name')} />
        <Input
          label="Code"
          readOnly={item !== null}
          {...f.form.register('code')}
          error={f.error('code')}
          {...(item ? { hint: 'Codes cannot be changed' } : {})}
        />
        <Input label="Category" {...f.form.register('category')} error={f.error('category')} />
        <MoneyInput
          label="Price before GST"
          cents={f.form.watch('unitPriceCents')}
          onChange={(c) => f.form.setValue('unitPriceCents', c)}
          error={f.error('unitPriceCents')}
        />
        <Checkbox
          label="GST applies"
          checked={tax > 0}
          onChange={(e) => f.form.setValue('taxRateBp', e.target.checked ? 1000 : 0)}
        />
        <Checkbox label="Offered at this clinic" {...f.form.register('active')} />
      </form>
    </Modal>
  );
}
