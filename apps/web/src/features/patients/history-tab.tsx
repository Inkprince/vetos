'use client';
import { useSession } from '@vetos/auth/react';
import { MedicalHistoryDocument, PatientTimelineDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Button, Card, EmptyState } from '@vetos/ui';
import { formatDate, titleCase } from '@vetos/utils';
import { FlaskConical, NotebookPen, Paperclip, Pill, Syringe } from 'lucide-react';
import { useState } from 'react';
import { QueryBoundary } from '@/components/common';

export function HistoryTab({ patientId }: { patientId: string }) {
  const [view, setView] = useState<'visits' | 'timeline'>('visits');
  return (
    <>
      <div role="group" aria-label="History view" className="mb-5 flex gap-2">
        <Button
          size="sm"
          variant={view === 'visits' ? 'primary' : 'secondary'}
          aria-pressed={view === 'visits'}
          onClick={() => setView('visits')}
        >
          Visit notes
        </Button>
        <Button
          size="sm"
          variant={view === 'timeline' ? 'primary' : 'secondary'}
          aria-pressed={view === 'timeline'}
          onClick={() => setView('timeline')}
        >
          Everything by date
        </Button>
      </div>
      {view === 'visits' ? <Visits patientId={patientId} /> : <Timeline patientId={patientId} />}
    </>
  );
}

function Visits({ patientId }: { patientId: string }) {
  const { timezone } = useSession();
  const [count, setCount] = useState(10);
  const query = useGqlQuery(
    MedicalHistoryDocument,
    { patientId, pagination: { first: count } },
    { keepPrevious: true },
  );
  return (
    <QueryBoundary query={query}>
      {({ medicalHistory: h }) =>
        h.edges.length === 0 ? (
          <EmptyState title="No visits recorded yet" />
        ) : (
          <>
            <ol className="flex flex-col gap-4">
              {h.edges.map(({ node: r }) => (
                <Card as="li" key={r.id}>
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
                    <h3 className="text-lg font-semibold">{r.diagnosis ?? titleCase(r.kind)}</h3>
                    <p className="text-ink-2">
                      {formatDate(r.createdAt, timezone)}, {r.vet?.fullName}
                    </p>
                  </div>
                  <p className="max-w-prose whitespace-pre-wrap">{r.notes}</p>
                  {r.treatments.length > 0 && (
                    <ul className="mt-3 list-disc pl-5 text-ink-2">
                      {r.treatments.map((t) => (
                        <li key={t.id}>
                          {[t.name, t.dosage, t.instructions].filter(Boolean).join(', ')}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              ))}
            </ol>
            {h.pageInfo.hasNextPage && (
              <Button
                variant="secondary"
                className="mt-4"
                loading={query.isFetching}
                onClick={() => setCount((n) => Math.min(100, n + 20))}
              >
                Show older visits
              </Button>
            )}
          </>
        )
      }
    </QueryBoundary>
  );
}

const ICONS = {
  visit: NotebookPen,
  treatment: Pill,
  vaccination: Syringe,
  lab_result: FlaskConical,
  attachment: Paperclip,
};

function Timeline({ patientId }: { patientId: string }) {
  const query = useGqlQuery(PatientTimelineDocument, { patientId });
  return (
    <QueryBoundary query={query}>
      {({ patientTimeline }) =>
        patientTimeline.length === 0 ? (
          <EmptyState title="Nothing recorded yet" />
        ) : (
          <ol className="relative ml-4 border-l border-line">
            {patientTimeline.map((e) => {
              const Icon = ICONS[e.kind as keyof typeof ICONS] ?? NotebookPen;
              return (
                <li key={`${e.kind}-${e.id}`} className="relative pb-5 pl-8">
                  <span
                    aria-hidden
                    className="absolute top-0 -left-4 flex size-8 items-center justify-center rounded-full bg-brand-soft text-brand-ink"
                  >
                    <Icon className="size-4" />
                  </span>
                  <p className="font-semibold">{e.title}</p>
                  <p className="text-ink-2">
                    {formatDate(e.occurredOn)}, {titleCase(e.kind).toLowerCase()}
                    {e.detail ? `, ${e.detail}` : ''}
                  </p>
                </li>
              );
            })}
          </ol>
        )
      }
    </QueryBoundary>
  );
}
