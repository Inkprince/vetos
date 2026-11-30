import { CompleteUploadDocument, RequestUploadDocument } from '@vetos/graphql-schema';
import type { Requester } from '@vetos/graphql-schema/react';
import { type UploadInput, toFieldErrors, uploadSchema } from '@vetos/validators';

/** Validates, uploads straight to quarantine storage, then asks the API to scan. */
export async function uploadFile(
  request: Requester,
  input: { patientId: string; category: UploadInput['category']; file: File },
  put: typeof fetch = fetch,
): Promise<void> {
  const { file, patientId, category } = input;
  const parsed = uploadSchema.safeParse({
    patientId,
    category,
    fileName: file.name,
    fileType: file.type,
    sizeBytes: file.size,
  });
  if (!parsed.success)
    throw new Error(toFieldErrors(parsed.error)[0]?.message ?? 'That file cannot be uploaded.');
  const { requestUpload } = await request(RequestUploadDocument, { input: parsed.data });
  const response = await put(requestUpload.uploadUrl, {
    method: 'PUT',
    body: file,
    headers: { 'content-type': file.type, 'x-ms-blob-type': 'BlockBlob' },
  }).catch(() => null);
  if (!response?.ok) throw new Error('The upload was interrupted. Please try again.');
  await request(CompleteUploadDocument, { id: requestUpload.attachment.id });
}
