'use client';
import { MyInvoicesDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Card, EmptyState, InvoiceRow, PageHeader, buttonClass } from '@vetos/ui';
import Link from 'next/link';
import { QueryBoundary } from '@/components/common';

export function InvoicesScreen() {
  const query = useGqlQuery(MyInvoicesDocument, {});
  return (
    <div className="max-w-3xl">
      <PageHeader title="Invoices" />
      <QueryBoundary query={query}>
        {({ myInvoices }) =>
          myInvoices.length === 0 ? (
            <Card>
              <EmptyState title="No invoices yet" />
            </Card>
          ) : (
            <Card className="py-1">
              <ul>
                {[...myInvoices]
                  .sort((a, b) => Number(b.balanceCents > 0) - Number(a.balanceCents > 0))
                  .map((i) => (
                    <li key={i.id} className="border-b border-line last:border-0">
                      <InvoiceRow
                        {...i}
                        action={
                          <Link
                            href={`/invoices/${i.id}`}
                            className={buttonClass(
                              i.balanceCents > 0 ? 'primary' : 'secondary',
                              'sm',
                            )}
                            aria-label={`${i.balanceCents > 0 ? 'Pay' : 'View'} ${i.number}`}
                          >
                            {i.balanceCents > 0 ? 'Pay' : 'View'}
                          </Link>
                        }
                      />
                    </li>
                  ))}
              </ul>
            </Card>
          )
        }
      </QueryBoundary>
    </div>
  );
}
