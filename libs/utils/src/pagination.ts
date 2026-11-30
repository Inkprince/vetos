import { AppError } from './errors';

export interface PageArgs {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
}

export interface PageInfo {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  startCursor: string | null;
  endCursor: string | null;
}

export interface Edge<T> {
  cursor: string;
  node: T;
}

export interface Connection<T> {
  edges: Edge<T>[];
  pageInfo: PageInfo;
  totalCount: number;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** A keyset position: the sort value plus the id that breaks ties. */
export interface CursorKey {
  sort: string;
  id: string;
}

export function encodeCursor(key: CursorKey): string {
  return Buffer.from(JSON.stringify([key.sort, key.id]), 'utf8').toString('base64url');
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function decodeCursor(cursor: string): CursorKey {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string' &&
      UUID.test(parsed[1])
    ) {
      return { sort: parsed[0], id: parsed[1] };
    }
  } catch {
    // Falls through to the validation error below.
  }
  throw AppError.validation('That page link is no longer valid.', 'cursor');
}

export interface ResolvedPage {
  limit: number;
  backward: boolean;
  cursor: CursorKey | null;
}

export function resolvePage(args: PageArgs = {}): ResolvedPage {
  const { first, after, last, before } = args;
  if (first != null && last != null) {
    throw AppError.validation('Use either first or last, not both.', 'first');
  }
  const backward = last != null;
  const size = (backward ? last : first) ?? DEFAULT_PAGE_SIZE;
  if (!Number.isInteger(size) || size < 1 || size > MAX_PAGE_SIZE) {
    throw AppError.validation(`Page size must be between 1 and ${MAX_PAGE_SIZE}.`, 'first');
  }
  const raw = backward ? before : after;
  return { limit: size, backward, cursor: raw ? decodeCursor(raw) : null };
}

/** Expects up to limit + 1 rows in query order; the extra row proves another page exists. */
export function buildConnection<T>(
  rows: T[],
  page: ResolvedPage,
  totalCount: number,
  keyOf: (row: T) => CursorKey,
): Connection<T> {
  const hasExtra = rows.length > page.limit;
  const slice = hasExtra ? rows.slice(0, page.limit) : [...rows];
  if (page.backward) slice.reverse();
  const edges = slice.map((node) => ({ cursor: encodeCursor(keyOf(node)), node }));
  return {
    edges,
    totalCount,
    pageInfo: {
      hasNextPage: page.backward ? page.cursor !== null : hasExtra,
      hasPreviousPage: page.backward ? hasExtra : page.cursor !== null,
      startCursor: edges[0]?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  };
}
