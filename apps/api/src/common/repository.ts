import { Inject, Injectable } from '@nestjs/common';
import { Database, type SqlParam } from '@vetos/db';
import {
  AppError,
  type Connection,
  type CursorKey,
  type PageArgs,
  buildConnection,
  resolvePage,
} from '@vetos/utils';
import { DATABASE } from './tokens';

const camelKey = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** snake_case columns to camelCase properties. JSON values are left untouched. */
export const toCamel = <T>(row: object): T =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [camelKey(k), v])) as T;

export interface PageQuery {
  select: string;
  from: string;
  where: string[];
  params: SqlParam[];
  /** A SQL expression cast to text gives the cursor; `cast` turns it back for comparison. */
  sort: { expression: string; cast: string; direction: 'ASC' | 'DESC' };
  idColumn: string;
}

@Injectable()
export abstract class Repository {
  constructor(@Inject(DATABASE) protected readonly db: Database) {}

  protected async many<T>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return (await this.db.query(sql, params)).map((r) => toCamel<T>(r));
  }

  protected async one<T>(sql: string, params: readonly SqlParam[] = []): Promise<T | null> {
    return (await this.many<T>(sql, params))[0] ?? null;
  }

  /** For statements that always return a row, such as INSERT ... RETURNING. */
  protected async first<T>(sql: string, params: readonly SqlParam[] = []): Promise<T> {
    const row = await this.one<T>(sql, params);
    if (!row) throw new Error('Expected the statement to return a row');
    return row;
  }

  protected async required<T>(
    entity: string,
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<T> {
    const row = await this.one<T>(sql, params);
    if (!row) throw AppError.notFound(entity);
    return row;
  }

  /** Groups children by parent in input order: the shape DataLoader needs, from one query. */
  protected async groupedBy<T>(
    ids: readonly string[],
    sql: string,
    key: keyof T,
    extra: readonly SqlParam[] = [],
  ): Promise<T[][]> {
    const rows = await this.many<T>(sql, [[...ids], ...extra]);
    const groups = new Map<unknown, T[]>();
    for (const row of rows) {
      const list = groups.get(row[key]);
      if (list) list.push(row);
      else groups.set(row[key], [row]);
    }
    return ids.map((id) => groups.get(id) ?? []);
  }

  protected async byIds<T extends { id: string }>(
    ids: readonly string[],
    sql: string,
  ): Promise<(T | null)[]> {
    const rows = new Map((await this.many<T>(sql, [[...ids]])).map((r) => [r.id, r]));
    return ids.map((id) => rows.get(id) ?? null);
  }

  /** Keyset pagination: cost does not grow with page depth, and inserts never shift a page. */
  protected async page<T extends { id: string }>(
    q: PageQuery,
    args: PageArgs,
  ): Promise<Connection<T>> {
    const page = resolvePage(args);
    const { expression, cast, direction } = q.sort;
    const ascending = (direction === 'ASC') !== page.backward;
    const order = ascending ? 'ASC' : 'DESC';
    const where = [...q.where];
    const params = [...q.params];
    if (page.cursor) {
      params.push(page.cursor.sort, page.cursor.id);
      where.push(
        `(${expression}, ${q.idColumn}) ${ascending ? '>' : '<'} ($${params.length - 1}::${cast}, $${params.length}::uuid)`,
      );
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await this.many<T & { cursorSort: string }>(
      `SELECT ${q.select}, (${expression})::text AS cursor_sort FROM ${q.from} ${filter}
       ORDER BY ${expression} ${order}, ${q.idColumn} ${order} LIMIT ${page.limit + 1}`,
      params,
    );
    const baseFilter = q.where.length ? `WHERE ${q.where.join(' AND ')}` : '';
    const total = await this.first<{ n: number }>(
      `SELECT count(*) AS n FROM ${q.from} ${baseFilter}`,
      q.params,
    );
    return buildConnection<T>(rows, page, total.n, (r): CursorKey => ({
      sort: (r as T & { cursorSort: string }).cursorSort,
      id: r.id,
    }));
  }
}
