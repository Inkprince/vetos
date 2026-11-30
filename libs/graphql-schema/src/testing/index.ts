import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { AnyDocument } from '../react/query';
import { HttpResponse, delay, http } from 'msw';
import type {
  AppointmentFieldsFragment,
  InvoiceDetailFragment,
  PatientCardFragment,
} from '../index';

type Resolver<TData, TVariables> = (variables: TVariables) => TData | Promise<TData>;

interface GqlBody {
  operationName: string;
  variables: unknown;
}

const nameOf = (document: AnyDocument): string => {
  for (const d of document.definitions)
    if (d.kind === 'OperationDefinition' && d.name) return d.name.value;
  throw new Error('Operation has no name');
};

/** An MSW handler for one operation, typed from the schema: a response of the wrong shape will not compile. */
export function mockOperation<TData, TVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  resolve: Resolver<TData, TVariables>,
  options: { url?: string; delayMs?: number } = {},
) {
  return http.post(options.url ?? '*/api/graphql', async ({ request }) => {
    const body = (await request.clone().json()) as GqlBody;
    if (body.operationName !== nameOf(document)) return undefined;
    if (options.delayMs) await delay(options.delayMs);
    return HttpResponse.json({ data: await resolve(body.variables as TVariables) } as never);
  });
}

export interface MockError {
  message: string;
  code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
  validationErrors?: { field: string; message: string }[];
}

export function mockFailure(
  document: AnyDocument,
  error: MockError | 'network',
  options: { url?: string } = {},
) {
  return http.post(options.url ?? '*/api/graphql', async ({ request }) => {
    const body = (await request.clone().json()) as GqlBody;
    if (body.operationName !== nameOf(document)) return undefined;
    if (error === 'network') return HttpResponse.error();
    const { message, code, validationErrors } = error;
    return HttpResponse.json({
      errors: [
        { message, extensions: { code, ...(validationErrors ? { validationErrors } : {}) } },
      ],
    });
  });
}

/* ------------------------------------------ Fixtures ------------------------------------------ */

export const patientFixture = (over: Partial<PatientCardFragment> = {}): PatientCardFragment => ({
  id: 'p1',
  name: 'Biscuit',
  species: 'dog',
  breed: 'Border Collie',
  dob: '2020-04-12',
  weightKg: 19.4,
  allergies: ['Penicillin'],
  photoUrl: null,
  ...over,
});

export const appointmentFixture = (
  over: Partial<AppointmentFieldsFragment> = {},
): AppointmentFieldsFragment => ({
  id: 'a1',
  seriesId: null,
  startTime: '2026-11-30T00:00:00.000Z',
  endTime: '2026-11-30T00:30:00.000Z',
  status: 'confirmed',
  type: 'consultation',
  reason: 'Limping',
  cancelReason: null,
  source: 'staff',
  patient: { ...patientFixture(), owner: { id: 'o1', fullName: 'David Marsh' } },
  vet: { id: 'v1', fullName: 'Dr James Whitlock', role: 'vet' },
  ...over,
});

export const invoiceFixture = (
  over: Partial<InvoiceDetailFragment> = {},
): InvoiceDetailFragment => ({
  id: 'i1',
  number: 'INV-00001',
  status: 'issued',
  currency: 'AUD',
  subtotalCents: 10_000,
  taxCents: 1_000,
  totalCents: 11_000,
  paidCents: 0,
  balanceCents: 11_000,
  issuedOn: '2026-11-20',
  dueDate: '2099-12-04',
  appointmentId: 'a1',
  owner: { id: 'o1', fullName: 'David Marsh' },
  items: [
    {
      id: 'l1',
      description: 'Consultation',
      quantity: 1,
      unitPriceCents: 10_000,
      totalCents: 10_000,
    },
  ],
  payments: [],
  instalments: [],
  ...over,
});

export const pageInfoFixture = {
  hasNextPage: false,
  hasPreviousPage: false,
  startCursor: null,
  endCursor: null,
};

export const connection = <T>(nodes: readonly T[], over: Partial<typeof pageInfoFixture> = {}) => ({
  totalCount: nodes.length,
  edges: nodes.map((node) => ({ node })),
  pageInfo: { ...pageInfoFixture, ...over },
});
