'use client';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { cn } from '../cn';
import { Button } from '../primitives/button';
import { EmptyState, LoadingState } from '../primitives/display';
import { Input } from '../primitives/field';

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable, within the rows on screen. */
  sortValue?: (row: T) => string | number | null;
  align?: 'left' | 'right';
  /** Left out of the stacked layout on small screens. */
  hideOnMobile?: boolean;
}

export interface TablePagination {
  totalCount: number;
  hasNext: boolean;
  hasPrevious: boolean;
  onNext: () => void;
  onPrevious: () => void;
}

export interface DataTableProps<T> {
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  empty?: ReactNode;
  /** Filters the rows on screen. For server-side search, render your own box above the table. */
  filter?: { label: string; match: (row: T, query: string) => boolean };
  pagination?: TablePagination;
  className?: string;
}

type Sort = { id: string; direction: 'asc' | 'desc' } | null;

const compare = (a: string | number | null, b: string | number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).localeCompare(String(b));
};

/** A real table on wide screens, and one labelled block per row on narrow ones. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading,
  empty,
  filter,
  pagination,
  className,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<Sort>(null);
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = filter && q ? rows.filter((r) => filter.match(r, q)) : [...rows];
    const column = columns.find((c) => c.id === sort?.id);
    if (!sort || !column?.sortValue) return filtered;
    const value = column.sortValue;
    const sign = sort.direction === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      // Blanks stay at the end in both directions.
      return x === null || y === null ? compare(x, y) : sign * compare(x, y);
    });
  }, [rows, query, filter, columns, sort]);

  const toggle = (id: string) =>
    setSort((s) => {
      if (s?.id !== id) return { id, direction: 'asc' };
      return s.direction === 'asc' ? { id, direction: 'desc' } : null;
    });

  return (
    <div className={className}>
      {filter && (
        <Input
          label={filter.label}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="mb-4 max-w-sm"
        />
      )}
      <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {loading ? (
          <LoadingState className="p-4" label={`Loading ${caption.toLowerCase()}`} />
        ) : visible.length === 0 ? (
          (empty ?? <EmptyState title="Nothing to show" />)
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">{caption}</caption>
              <thead className="hidden border-b border-line sm:table-header-group">
                <tr>
                  {columns.map((c) => {
                    const active = sort?.id === c.id ? sort.direction : null;
                    const Icon =
                      active === 'asc' ? ArrowUp : active === 'desc' ? ArrowDown : ArrowUpDown;
                    return (
                      <th
                        key={c.id}
                        scope="col"
                        aria-sort={
                          active ? (active === 'asc' ? 'ascending' : 'descending') : undefined
                        }
                        className={cn(
                          'px-4 py-2.5 align-middle text-sm font-medium text-ink-2 first:pl-5 last:pr-5',
                          // Wide tables wrap their headings instead of scrolling sideways.
                          columns.length < 7 && 'whitespace-nowrap',
                          c.align === 'right' && 'text-right',
                        )}
                      >
                        {c.sortValue ? (
                          <button
                            type="button"
                            onClick={() => toggle(c.id)}
                            className={cn(
                              'inline-flex min-h-8 items-center gap-1.5 rounded-control hover:text-ink',
                              c.align === 'right' ? 'text-right' : 'text-left',
                            )}
                          >
                            {c.header}
                            <Icon aria-hidden className="size-3.5 shrink-0" />
                          </button>
                        ) : (
                          c.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className="block border-b border-line px-4 py-3 transition-colors last:border-0 hover:bg-surface-2/60 sm:table-row sm:p-0"
                  >
                    {columns.map((c, i) => (
                      <td
                        key={c.id}
                        className={cn(
                          'flex items-baseline justify-between gap-4 py-0.5 sm:table-cell sm:px-4 sm:py-3.5 sm:first:pl-5 sm:last:pr-5',
                          i === 0 && 'block pb-1 sm:table-cell',
                          c.align === 'right' && 'tabular-nums sm:text-right',
                          c.hideOnMobile && 'hidden sm:table-cell',
                        )}
                      >
                        {i > 0 && <span className="text-sm text-ink-2 sm:hidden">{c.header}</span>}
                        {c.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {pagination && !loading && (
        <nav
          aria-label={`${caption} pages`}
          className="mt-3 flex items-center justify-between gap-3"
        >
          <p className="text-ink-2">
            {pagination.totalCount.toLocaleString('en-AU')}{' '}
            {pagination.totalCount === 1 ? 'result' : 'results'}
          </p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!pagination.hasPrevious}
              onClick={pagination.onPrevious}
              icon={<ChevronLeft aria-hidden className="size-4" />}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!pagination.hasNext}
              onClick={pagination.onNext}
            >
              Next
              <ChevronRight aria-hidden className="size-4" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
