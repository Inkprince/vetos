'use client';
import { GroupOverviewDocument, UpdateGroupSettingsDocument } from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Alert, Button, Card, Checkbox, PageHeader, useToast } from '@vetos/ui';
import type { GroupSettings, SettingKey } from '@vetos/utils';
import { groupSettingsSchema, toFieldErrors } from '@vetos/validators';
import { useState } from 'react';
import { QueryBoundary, errorMessage } from '@/components/common';
import { SETTING_FIELDS, SettingControl } from '@/features/settings/setting-fields';
import { useOrganisation } from './group-screen';

export function PoliciesScreen() {
  const { orgId, picker } = useOrganisation();
  const query = useGqlQuery(GroupOverviewDocument, { orgId }, { enabled: orgId !== null });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Group policies"
        description="Every clinic starts from these. Lock a policy to stop clinics changing it."
      />
      {picker}
      <QueryBoundary query={query}>
        {({ organisation }) => (
          <PolicyForm
            key={organisation.id}
            orgId={organisation.id}
            settings={organisation.settings as GroupSettings}
          />
        )}
      </QueryBoundary>
    </div>
  );
}

function PolicyForm({ orgId, settings }: { orgId: string; settings: GroupSettings }) {
  const toast = useToast();
  const [values, setValues] = useState<Record<string, unknown>>({ ...settings.values });
  const [locked, setLocked] = useState<ReadonlySet<string>>(new Set(settings.locked ?? []));
  const [error, setError] = useState<string | null>(null);
  const save = useGqlMutation(UpdateGroupSettingsDocument, {
    invalidates: [GroupOverviewDocument],
    onSuccess: () => toast.success('Policies saved. They apply to every clinic now.'),
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = () => {
    const parsed = groupSettingsSchema.safeParse({ values, locked: [...locked] });
    if (!parsed.success)
      return setError(toFieldErrors(parsed.error)[0]?.message ?? 'Check the values.');
    setError(null);
    return save.mutate({
      orgId,
      input: { values: parsed.data.values, locked: parsed.data.locked },
    });
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error && <Alert tone="bad">{error}</Alert>}
      {SETTING_FIELDS.map((field) => {
        const isSet = values[field.key] !== undefined;
        return (
          <Card key={field.key} className="flex flex-col gap-3 p-4">
            <Checkbox
              label={<strong>{field.label}</strong>}
              hint={isSet ? 'Set for the group' : 'Not set, so VetOS defaults apply'}
              checked={isSet}
              onChange={(e) => {
                const on = e.target.checked;
                setValues((v) => {
                  const { [field.key]: _removed, ...rest } = v;
                  return on ? { ...rest, [field.key]: field.fallback } : rest;
                });
                if (!on) setLocked((l) => new Set([...l].filter((k) => k !== field.key)));
              }}
            />
            {isSet && (
              <div className="flex flex-wrap items-end gap-6 pl-8">
                <SettingControl
                  field={field}
                  value={values[field.key]}
                  onChange={(v) => setValues((x) => ({ ...x, [field.key]: v }))}
                />
                <Checkbox
                  label="Lock for all clinics"
                  checked={locked.has(field.key)}
                  onChange={(e) =>
                    setLocked((l) => {
                      const next = new Set<string>(l);
                      if (e.target.checked) next.add(field.key satisfies SettingKey);
                      else next.delete(field.key);
                      return next;
                    })
                  }
                />
              </div>
            )}
          </Card>
        );
      })}
      <Button type="submit" loading={save.isPending} className="self-start">
        Save policies
      </Button>
    </form>
  );
}
