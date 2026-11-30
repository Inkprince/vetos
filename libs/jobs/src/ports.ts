import type { JobName, JobPayload } from './definitions';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { name: string; type: string; content: Buffer }[];
}

export interface EmailPort {
  send(message: OutgoingEmail, idempotencyKey: string): Promise<void>;
}

export interface SmsPort {
  send(to: string, body: string, idempotencyKey: string): Promise<void>;
}

export interface StoragePort {
  /** A short-lived URL the browser PUTs the file to. Uploads land in quarantine. */
  signUpload(key: string, contentType: string): Promise<string>;
  signDownload(key: string, fileName: string, contentType: string): Promise<string>;
  read(area: 'quarantine' | 'clean', key: string): Promise<Buffer>;
  write(key: string, content: Buffer, contentType: string): Promise<void>;
  /** Promotes a scanned file out of quarantine. */
  promote(key: string): Promise<void>;
  /** Deletes a file that has not been promoted. */
  discard(key: string): Promise<void>;
  /** Deletes a stored file. Idempotent. */
  remove(key: string): Promise<void>;
  exists(area: 'quarantine' | 'clean', key: string): Promise<boolean>;
}

export interface ScannerPort {
  scan(content: Buffer): Promise<{ clean: boolean; signature?: string }>;
}

export interface CrmPort {
  upsertContact(contact: { externalId: string; name: string; clinic: string }): Promise<string>;
}

export interface EnqueueOptions {
  /** Enqueuing the same id twice is a no-op while the first job is retained. */
  jobId?: string;
  delayMs?: number;
}

export interface JobQueuePort {
  enqueue<N extends JobName>(
    name: N,
    payload: JobPayload<N>,
    options?: EnqueueOptions,
  ): Promise<void>;
}

export interface InvoiceGeneratorPort {
  /** Must run inside the tenant scope. Returns the existing invoice if one is already there. */
  generateForAppointment(appointmentId: string): Promise<{ id: string }>;
  markForReview(appointmentId: string): Promise<void>;
}

export interface ReportBuilderPort {
  build(exportId: string): Promise<void>;
  fail(exportId: string, message: string): Promise<void>;
}

/** Injectable so tests can move through time. */
export type Clock = () => Date;
