'use client';
import {
  type NotificationChannel,
  NotificationPreferencesDocument,
  SetNotificationPreferenceDocument,
} from '@vetos/graphql-schema';
import { patchQueries, useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Card, Checkbox, PageHeader, useToast } from '@vetos/ui';
import { titleCase } from '@vetos/utils';
import { QueryBoundary, errorMessage } from '@/components/common';

const CHANNELS: { id: NotificationChannel; label: string }[] = [
  { id: 'in_app', label: 'In VetOS' },
  { id: 'email', label: 'Email' },
  { id: 'sms', label: 'SMS' },
];

export function NotificationSettingsScreen() {
  const toast = useToast();
  const query = useGqlQuery(NotificationPreferencesDocument, {});
  const save = useGqlMutation(SetNotificationPreferenceDocument, {
    invalidates: [NotificationPreferencesDocument],
    optimistic: (client, { input }) =>
      patchQueries(client, NotificationPreferencesDocument, (d) => ({
        notificationPreferences: d.notificationPreferences.map((p) =>
          p.type === input.type ? { ...p, channels: input.channels as NotificationChannel[] } : p,
        ),
      })),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="max-w-3xl">
      <PageHeader title="My notifications" description="Changes save as you make them." />
      <QueryBoundary query={query}>
        {({ notificationPreferences }) => (
          <Card className="p-0">
            <ul>
              {notificationPreferences.map((p) => (
                <li key={p.type} className="border-b border-line p-4 last:border-0">
                  <fieldset className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
                    <legend className="float-left font-semibold">{titleCase(p.type)}</legend>
                    <div className="flex flex-wrap gap-6">
                      {CHANNELS.map((c) => (
                        <Checkbox
                          key={c.id}
                          label={c.label}
                          checked={p.channels.includes(c.id)}
                          onChange={(e) =>
                            save.mutate({
                              input: {
                                type: p.type,
                                channels: e.target.checked
                                  ? [...p.channels, c.id]
                                  : p.channels.filter((x) => x !== c.id),
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </fieldset>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </QueryBoundary>
    </div>
  );
}
