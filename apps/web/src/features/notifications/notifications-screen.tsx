'use client';
import { useSession } from '@vetos/auth/react';
import { MarkNotificationsReadDocument, NotificationsDocument } from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Button, Card, EmptyState, PageHeader, cn } from '@vetos/ui';
import { formatDateTime } from '@vetos/utils';
import { QueryBoundary, TextLink } from '@/components/common';

export function NotificationsScreen() {
  const { timezone } = useSession();
  const query = useGqlQuery(NotificationsDocument, { pagination: { first: 20 } });
  const markRead = useGqlMutation(MarkNotificationsReadDocument, {
    invalidates: [NotificationsDocument],
  });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Notifications"
        actions={
          (query.data?.unreadNotificationCount ?? 0) > 0 && (
            <Button
              variant="secondary"
              loading={markRead.isPending}
              onClick={() => markRead.mutate({})}
            >
              Mark all as read
            </Button>
          )
        }
      />
      <QueryBoundary query={query}>
        {({ notifications }) =>
          notifications.edges.length === 0 ? (
            <Card>
              <EmptyState title="Nothing new" />
            </Card>
          ) : (
            <Card className="p-0">
              <ul>
                {notifications.edges.map(({ node: n }) => (
                  <li
                    key={n.id}
                    className={cn(
                      'border-b border-line p-4 last:border-0',
                      !n.readAt && 'bg-brand-soft',
                    )}
                  >
                    <p className="font-semibold">
                      {n.title}
                      {!n.readAt && <span className="sr-only"> (unread)</span>}
                    </p>
                    <p>{n.body}</p>
                    <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-2">
                      {formatDateTime(n.createdAt, timezone)}
                      {n.link && <TextLink href={n.link}>Open</TextLink>}
                    </p>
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
