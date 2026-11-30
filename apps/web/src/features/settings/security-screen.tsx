'use client';
import { useSession } from '@vetos/auth/react';
import { MySessionsDocument, RevokeOtherSessionsDocument } from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Badge, Button, Card, PageHeader, useToast } from '@vetos/ui';
import { formatDateTime } from '@vetos/utils';
import { QueryBoundary, errorMessage } from '@/components/common';

/** "Chrome on Mac" rather than a 120-character user agent. */
export function describeDevice(userAgent: string): string {
  const browser = [
    ['Edg/', 'Edge'],
    ['Firefox/', 'Firefox'],
    ['Chrome/', 'Chrome'],
    ['Safari/', 'Safari'],
  ].find(([k]) => userAgent.includes(k as string))?.[1];
  const system = [
    ['iPhone', 'iPhone'],
    ['iPad', 'iPad'],
    ['Android', 'Android'],
    ['Mac OS', 'Mac'],
    ['Windows', 'Windows'],
    ['Linux', 'Linux'],
  ].find(([k]) => userAgent.includes(k as string))?.[1];
  if (!browser && !system) return 'Unknown device';
  return [browser, system].filter(Boolean).join(' on ');
}

export function SecurityScreen() {
  const { timezone } = useSession();
  const toast = useToast();
  const query = useGqlQuery(MySessionsDocument, {});
  const revoke = useGqlMutation(RevokeOtherSessionsDocument, {
    invalidates: [MySessionsDocument],
    onSuccess: () => toast.success('Every other device is signed out.'),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="My sign-ins"
        description="Devices signed in to your account in the last week."
      />
      <QueryBoundary query={query}>
        {({ mySessions }) => (
          <>
            <Card className="mb-5 p-0">
              <ul>
                {mySessions.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 last:border-0"
                  >
                    <span>
                      <span className="font-semibold">{describeDevice(s.device)}</span>
                      <span className="block text-ink-2">
                        Last active {formatDateTime(s.lastSeenAt, timezone)}
                      </span>
                    </span>
                    {s.current && <Badge tone="good">This device</Badge>}
                  </li>
                ))}
              </ul>
            </Card>
            {mySessions.length > 1 && (
              <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate({})}>
                Sign out every other device
              </Button>
            )}
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
