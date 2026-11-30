'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  DeleteAttachmentDocument,
  PatientDocument,
  PatientTimelineDocument,
} from '@vetos/graphql-schema';
import { gqlKey, useGqlMutation, useRequester } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Select,
  useToast,
} from '@vetos/ui';
import { formatDate, titleCase } from '@vetos/utils';
import type { UploadInput } from '@vetos/validators';
import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/components/common';
import type { Patient } from './patient-screen';
import { uploadFile } from './upload';

const CATEGORIES = [
  { value: 'xray', label: 'X-ray' },
  { value: 'lab_report', label: 'Lab report' },
  { value: 'referral', label: 'Referral letter' },
  { value: 'consent', label: 'Consent form' },
  { value: 'photo', label: 'Photo' },
  { value: 'other', label: 'Other' },
];
const STATUS: Record<string, { label: string; tone: 'neutral' | 'warn' | 'bad' }> = {
  pending: { label: 'Uploading', tone: 'neutral' },
  scanning: { label: 'Checking for viruses', tone: 'warn' },
  infected: { label: 'Rejected, unsafe file', tone: 'bad' },
  failed: { label: 'Upload failed', tone: 'bad' },
};

export function FilesTab({ patient }: { patient: Patient }) {
  const { timezone } = useSession();
  const can = useCan();
  const toast = useToast();
  const request = useRequester();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<UploadInput['category']>('xray');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; fileName: string } | null>(null);
  const files = patient.attachments ?? [];
  const scanning = files.some((f) => f.status === 'scanning');

  useEffect(() => {
    if (!scanning) return undefined;
    const timer = setInterval(
      () => void client.invalidateQueries({ queryKey: gqlKey(PatientDocument) }),
      4_000,
    );
    return () => clearInterval(timer);
  }, [scanning, client]);

  const remove = useGqlMutation(DeleteAttachmentDocument, {
    invalidates: [PatientDocument, PatientTimelineDocument],
    onSuccess: () => {
      toast.success('File removed.');
      setRemoving(null);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      await uploadFile(request, { patientId: patient.id, category, file });
      toast.success(`${file.name} uploaded. It will open once it has been checked.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
      await client.invalidateQueries({ queryKey: gqlKey(PatientDocument) });
    }
  };

  return (
    <>
      {can('clinical:write') && (
        <div className="mb-5 flex flex-wrap items-end gap-3">
          <Select
            label="Kind of file"
            value={category}
            onChange={(e) => setCategory(e.target.value as UploadInput['category'])}
            options={CATEGORIES}
            className="w-52"
          />
          <input
            ref={input}
            type="file"
            className="sr-only"
            aria-label="File to upload"
            tabIndex={-1}
            accept="application/pdf,image/jpeg,image/png,image/webp,application/dicom"
            onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
          />
          <Button
            loading={busy}
            icon={<Upload aria-hidden className="size-5" />}
            onClick={() => input.current?.click()}
          >
            Upload file
          </Button>
          <p className="text-sm text-ink-2">PDF, JPEG, PNG or WebP to 25 MB. DICOM to 100 MB.</p>
        </div>
      )}
      {error && (
        <Alert tone="bad" className="mb-4">
          {error}
        </Alert>
      )}
      <DataTable
        caption="Files"
        rows={files}
        rowKey={(f) => f.id}
        empty={<EmptyState title="No files yet" />}
        columns={[
          {
            id: 'name',
            header: 'File',
            sortValue: (f) => f.fileName,
            cell: (f) =>
              f.downloadUrl ? (
                <a
                  href={f.downloadUrl}
                  className="font-semibold text-brand-ink underline-offset-4 hover:underline"
                >
                  {f.fileName}
                </a>
              ) : (
                <span className="font-semibold">{f.fileName}</span>
              ),
          },
          {
            id: 'category',
            header: 'Kind',
            cell: (f) =>
              CATEGORIES.find((c) => c.value === f.category)?.label ?? titleCase(f.category),
            sortValue: (f) => f.category,
          },
          {
            id: 'date',
            header: 'Added',
            cell: (f) => formatDate(f.createdAt, timezone),
            sortValue: (f) => f.createdAt,
          },
          {
            id: 'status',
            header: 'Status',
            cell: (f) => {
              const s = STATUS[f.status];
              return s ? <Badge tone={s.tone}>{s.label}</Badge> : <Badge tone="good">Ready</Badge>;
            },
          },
          ...(can('clinical:write')
            ? [
                {
                  id: 'remove',
                  header: 'Remove',
                  cell: (f: (typeof files)[number]) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setRemoving(f)}
                      aria-label={`Remove ${f.fileName}`}
                    >
                      Remove
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove this file?"
        message={`${removing?.fileName ?? 'The file'} will no longer appear on this record.`}
        confirmLabel="Remove file"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate({ id: removing.id })}
      />
    </>
  );
}
