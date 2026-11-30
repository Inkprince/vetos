'use client';
import { useCan } from '@vetos/auth/react';
import {
  AppointmentsDocument,
  RemoveWalkInDocument,
  StartWalkInDocument,
  VetsDocument,
  WalkInsDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Badge, Button, Card, Modal, Select, SpeciesIcon, useToast } from '@vetos/ui';
import { minutesBetween } from '@vetos/utils';
import { useState } from 'react';
import { QueryBoundary, errorMessage } from '@/components/common';

export const minutesWaiting = (since: string): number =>
  Math.max(0, minutesBetween(new Date(since), new Date()));

export const PriorityBadge = ({ priority }: { priority: string }) =>
  priority === 'routine' ? null : (
    <Badge tone={priority === 'emergency' ? 'bad' : 'warn'}>
      {priority === 'emergency' ? 'Emergency' : 'Urgent'}
    </Badge>
  );

export function WalkInQueue() {
  const can = useCan();
  const toast = useToast();
  const query = useGqlQuery(WalkInsDocument, {}, { refetchInterval: 30_000 });
  const [starting, setStarting] = useState<{ id: string; name: string } | null>(null);
  const remove = useGqlMutation(RemoveWalkInDocument, {
    invalidates: [WalkInsDocument],
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <section aria-labelledby="walk-ins">
      <h2 id="walk-ins" className="mb-3 heading text-xl">
        Walk-in queue
      </h2>
      <Card className="p-0">
        <QueryBoundary query={query}>
          {({ walkIns }) =>
            walkIns.length === 0 ? (
              <p className="p-5 text-ink-2">Nobody is waiting.</p>
            ) : (
              <ol>
                {walkIns.map((w) => (
                  <li
                    key={w.id}
                    className="flex flex-col gap-2 border-b border-line p-4 last:border-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="flex items-center gap-2 font-semibold">
                          <SpeciesIcon
                            species={w.patient?.species ?? 'other'}
                            className="text-ink-2"
                          />
                          {w.patient?.name}
                        </p>
                        <p className="text-ink-2">{w.reason}</p>
                        <p className="text-sm text-ink-2">
                          Waiting {minutesWaiting(w.arrivedAt)} min
                        </p>
                      </div>
                      <PriorityBadge priority={w.priority} />
                    </div>
                    {can('appointments:write') && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => setStarting({ id: w.id, name: w.patient?.name ?? '' })}
                        >
                          See now
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={remove.isPending && remove.variables.id === w.id}
                          onClick={() => remove.mutate({ id: w.id })}
                        >
                          Left
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )
          }
        </QueryBoundary>
      </Card>
      {starting && <StartWalkIn {...starting} onClose={() => setStarting(null)} />}
    </section>
  );
}

function StartWalkIn({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const toast = useToast();
  const vets = useGqlQuery(VetsDocument, {});
  const [vetId, setVetId] = useState('');
  const [error, setError] = useState<string>();
  const start = useGqlMutation(StartWalkInDocument, {
    invalidates: [WalkInsDocument, AppointmentsDocument],
    onSuccess: () => {
      toast.success(`${name} is checked in.`);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Who will see ${name}?`}
      footer={
        <Button
          loading={start.isPending}
          onClick={() => (vetId ? start.mutate({ id, vetId }) : setError('Choose a vet.'))}
        >
          Check in
        </Button>
      }
    >
      <Select
        label="Vet"
        placeholder="Choose a vet"
        value={vetId}
        onChange={(e) => setVetId(e.target.value)}
        error={error}
        options={(vets.data?.vets ?? []).map((v) => ({ value: v.id, label: v.fullName }))}
      />
    </Modal>
  );
}
