'use client';
import { PortalHomeDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Avatar, Card, EmptyState, PageHeader, buttonClass } from '@vetos/ui';
import { ageFromDob, titleCase } from '@vetos/utils';
import Link from 'next/link';
import { QueryBoundary, TextLink } from '@/components/common';

export function PetsScreen() {
  const query = useGqlQuery(PortalHomeDocument, {});
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader
        title="Pets"
        actions={
          <Link href="/pets/new" className={buttonClass()}>
            Add a pet
          </Link>
        }
      />
      <QueryBoundary query={query}>
        {({ myPets }) =>
          myPets.length === 0 ? (
            <Card>
              <EmptyState title="No pets yet">Add your first pet to book a visit.</EmptyState>
            </Card>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {myPets.map((p) => (
                <Card as="li" key={p.id} className="flex items-center gap-4">
                  <Avatar name={p.name} src={p.photoUrl} size="lg" />
                  <span>
                    <span className="text-lg">
                      <TextLink href={`/pets/${p.id}`}>{p.name}</TextLink>
                    </span>
                    <span className="block text-ink-2">
                      {[titleCase(p.species), p.breed].filter(Boolean).join(', ')}
                    </span>
                    {p.dob && <span className="block text-ink-2">{ageFromDob(p.dob, today)}</span>}
                  </span>
                </Card>
              ))}
            </ul>
          )
        }
      </QueryBoundary>
    </>
  );
}
