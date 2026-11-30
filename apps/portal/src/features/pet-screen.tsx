'use client';
import { useSession } from '@vetos/auth/react';
import {
  CompletePetPhotoDocument,
  ExportPetRecordsDocument,
  MyPetDocument,
  RequestPetPhotoDocument,
} from '@vetos/graphql-schema';
import { gqlKey, useGqlMutation, useGqlQuery, useRequester } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  PatientSummary,
  buttonClass,
  useToast,
} from '@vetos/ui';
import { formatDate, localDate } from '@vetos/utils';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, Download } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { BackLink, QueryBoundary, errorMessage } from '@/components/common';
import { EditPetDialog, type Pet } from './pet-form';

export function PetScreen({ id }: { id: string }) {
  const query = useGqlQuery(MyPetDocument, { id });
  return <QueryBoundary query={query}>{({ myPet }) => <PetDetails pet={myPet} />}</QueryBoundary>;
}

function PetDetails({ pet }: { pet: Pet }) {
  const { timezone } = useSession();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const today = localDate(new Date(), timezone);
  const exportRecords = useGqlMutation(ExportPetRecordsDocument, {
    onSuccess: ({ exportPetRecords }) => window.location.assign(exportPetRecords),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <>
      <PageHeader
        title={pet.name}
        back={<BackLink href="/pets">Pets</BackLink>}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit details
            </Button>
            <Link href={`/book?pet=${pet.id}`} className={buttonClass()}>
              Book a visit
            </Link>
          </>
        }
      />
      <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-4">
            <PatientSummary {...pet} today={today} />
            <PhotoUpload pet={pet} />
          </Card>
          <Card>
            <h2 className="mb-2 text-lg font-semibold">Records</h2>
            <p className="mb-3 text-ink-2">
              A PDF of visit summaries and vaccinations, for travel or another clinic.
            </p>
            <Button
              variant="secondary"
              loading={exportRecords.isPending}
              icon={<Download aria-hidden className="size-5" />}
              onClick={() => exportRecords.mutate({ petId: pet.id })}
            >
              Download records
            </Button>
          </Card>
        </div>
        <section>
          <h2 className="mb-3 text-xl font-semibold">Vaccinations</h2>
          <DataTable
            caption="Vaccinations"
            rows={pet.vaccinations}
            rowKey={(v) => v.id}
            empty={<EmptyState title="No vaccinations recorded" />}
            columns={[
              {
                id: 'vaccine',
                header: 'Vaccine',
                cell: (v) => <span className="font-semibold">{v.vaccine}</span>,
              },
              { id: 'given', header: 'Given', cell: (v) => formatDate(v.administeredOn) },
              {
                id: 'due',
                header: 'Next due',
                cell: (v) => {
                  if (!v.dueOn || v.superseded) return 'Up to date';
                  return v.dueOn < today ? (
                    <Badge tone="bad">Overdue since {formatDate(v.dueOn)}</Badge>
                  ) : (
                    formatDate(v.dueOn)
                  );
                },
              },
            ]}
          />
        </section>
      </div>
      {editing && <EditPetDialog pet={pet} onClose={() => setEditing(false)} />}
    </>
  );
}

function PhotoUpload({ pet }: { pet: Pet }) {
  const toast = useToast();
  const request = useRequester();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const { requestPetPhoto: ticket } = await request(RequestPetPhotoDocument, {
        input: { petId: pet.id, fileName: file.name, fileType: file.type, sizeBytes: file.size },
      });
      const response = await fetch(ticket.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'content-type': file.type, 'x-ms-blob-type': 'BlockBlob' },
      });
      if (!response.ok) throw new Error('interrupted');
      await request(CompletePetPhotoDocument, { attachmentId: ticket.attachment.id });
      toast.success('Photo uploaded. It will appear in a moment.');
      setTimeout(() => void client.invalidateQueries({ queryKey: gqlKey(MyPetDocument) }), 3_000);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <Alert tone="bad">{error}</Alert>}
      <input
        ref={input}
        type="file"
        className="sr-only"
        aria-label="Pet photo"
        tabIndex={-1}
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
      />
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        loading={busy}
        icon={<Camera aria-hidden className="size-4" />}
        onClick={() => input.current?.click()}
      >
        {pet.photoUrl ? 'Change photo' : 'Add a photo'}
      </Button>
    </>
  );
}
