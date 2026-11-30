'use client';
import {
  type NotificationChannel,
  type PortalHomeQuery,
  NotificationPreferencesDocument,
  PortalHomeDocument,
  SetNotificationPreferenceDocument,
  UpdateMyProfileDocument,
} from '@vetos/graphql-schema';
import {
  patchQueries,
  useGqlMutation,
  useGqlQuery,
  useMutationForm,
} from '@vetos/graphql-schema/react';
import { Alert, Button, Card, Checkbox, Input, PageHeader, useToast } from '@vetos/ui';
import { ownerSchema } from '@vetos/validators';
import { QueryBoundary, errorMessage } from '@/components/common';

export function ProfileScreen() {
  const query = useGqlQuery(PortalHomeDocument, {});
  return (
    <div className="max-w-3xl">
      <PageHeader title="My details" />
      <QueryBoundary query={query}>
        {({ myProfile }) => <ProfileForm profile={myProfile} />}
      </QueryBoundary>
      <h2 className="mt-10 mb-3 text-xl font-semibold">How we contact you</h2>
      <Preferences />
    </div>
  );
}

function ProfileForm({ profile: p }: { profile: PortalHomeQuery['myProfile'] }) {
  const toast = useToast();
  const f = useMutationForm({
    schema: ownerSchema,
    defaults: {
      fullName: p.fullName,
      email: p.email ?? '',
      phone: p.phone ?? '',
      address: p.address ?? '',
    },
    document: UpdateMyProfileDocument,
    variables: (input) => ({ input }),
    invalidates: [PortalHomeDocument],
    onDone: () => toast.success('Details saved.'),
  });
  return (
    <Card>
      <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Full name"
            autoComplete="name"
            {...f.form.register('fullName')}
            error={f.error('fullName')}
          />
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            {...f.form.register('email')}
            error={f.error('email')}
          />
          <Input
            label="Phone"
            type="tel"
            autoComplete="tel"
            hint="For SMS reminders"
            {...f.form.register('phone')}
            error={f.error('phone')}
          />
          <Input
            label="Address"
            optional
            autoComplete="street-address"
            {...f.form.register('address')}
            error={f.error('address')}
          />
        </div>
        <Button type="submit" loading={f.pending} className="self-start">
          Save details
        </Button>
      </form>
    </Card>
  );
}

const LABELS: Record<string, string> = {
  appointment_reminder_24h: 'Reminder the day before a visit',
  appointment_reminder_1h: 'Reminder an hour before a visit',
  appointment_booked: 'Visit booked',
  appointment_rescheduled: 'Visit moved',
  appointment_cancelled: 'Visit cancelled',
  vaccination_due: 'Vaccination due',
  invoice_issued: 'New invoice',
  invoice_overdue: 'Invoice overdue',
  payment_received: 'Payment received',
  message_received: 'New message from the clinic',
};
const CHANNELS: { id: NotificationChannel; label: string }[] = [
  { id: 'email', label: 'Email' },
  { id: 'sms', label: 'SMS' },
];

function Preferences() {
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
    <QueryBoundary query={query}>
      {({ notificationPreferences }) => (
        <Card className="p-0">
          <ul>
            {notificationPreferences.map((p) => (
              <li key={p.type} className="border-b border-line p-4 last:border-0">
                <fieldset className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
                  <legend className="float-left">{LABELS[p.type] ?? p.type}</legend>
                  <div className="flex gap-6">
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
  );
}
