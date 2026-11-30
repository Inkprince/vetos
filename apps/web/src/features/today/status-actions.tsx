'use client';
import { useCan } from '@vetos/auth/react';
import {
  type AppointmentFieldsFragment,
  type AppointmentStatus,
  AppointmentDocument,
  AppointmentsDocument,
  UpdateAppointmentStatusDocument,
} from '@vetos/graphql-schema';
import { patchQueries, useGqlMutation } from '@vetos/graphql-schema/react';
import { Button, useToast } from '@vetos/ui';
import { errorMessage } from '@/components/common';

const NEXT: Partial<Record<AppointmentStatus, { status: AppointmentStatus; label: string }>> = {
  scheduled: { status: 'checked_in', label: 'Check in' },
  confirmed: { status: 'checked_in', label: 'Check in' },
  checked_in: { status: 'in_progress', label: 'Start visit' },
  in_progress: { status: 'completed', label: 'Finish visit' },
};

/** One tap to the next step of the visit. The list updates before the server answers. */
export function NextStatusButton({
  appointment,
  size = 'sm',
  onMove,
}: {
  appointment: Pick<AppointmentFieldsFragment, 'id' | 'status'>;
  size?: 'sm' | 'md';
  onMove?: () => void;
}) {
  const can = useCan();
  const toast = useToast();
  const mutation = useGqlMutation(UpdateAppointmentStatusDocument, {
    invalidates: [AppointmentsDocument, AppointmentDocument],
    optimistic: (client, { id, status }) =>
      patchQueries(client, AppointmentsDocument, (d) => ({
        appointments: {
          ...d.appointments,
          edges: d.appointments.edges.map((e) =>
            e.node.id === id ? { ...e, node: { ...e.node, status } } : e,
          ),
        },
      })),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const next = NEXT[appointment.status];
  if (!next || !can('appointments:write')) return null;
  return (
    <Button
      size={size}
      loading={mutation.isPending}
      onClick={() => {
        onMove?.();
        mutation.mutate({ id: appointment.id, status: next.status });
      }}
    >
      {next.label}
    </Button>
  );
}
