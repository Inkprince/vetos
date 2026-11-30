'use client';
import { useSession } from '@vetos/auth/react';
import {
  MarkThreadReadDocument,
  MessageThreadDocument,
  MessageThreadsDocument,
  SendMessageDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import { Alert, Button, PageHeader, TextArea, cn } from '@vetos/ui';
import { formatDateTime } from '@vetos/utils';
import { messageSchema } from '@vetos/validators';
import { useEffect } from 'react';
import { BackLink, QueryBoundary } from '@/components/common';

export function ThreadScreen({ id }: { id: string }) {
  const { timezone } = useSession();
  const query = useGqlQuery(MessageThreadDocument, { id }, { refetchInterval: 20_000 });
  const { mutate: markRead } = useGqlMutation(MarkThreadReadDocument, {
    invalidates: [MessageThreadsDocument],
  });
  const count = query.data?.messageThread.messages.length ?? 0;
  useEffect(() => {
    if (count > 0) markRead({ id });
  }, [count, id, markRead]);

  return (
    <QueryBoundary query={query}>
      {({ messageThread: t }) => (
        <div className="max-w-3xl">
          <PageHeader
            title={t.subject}
            description={t.owner?.fullName}
            back={<BackLink href="/messages">Messages</BackLink>}
          />
          <ol className="mb-6 flex flex-col gap-4" aria-label="Conversation">
            {t.messages.map((m) => (
              <li
                key={m.id}
                className={cn(
                  'max-w-[85%] rounded-card border border-line p-4',
                  m.fromOwner ? 'self-start bg-surface' : 'self-end bg-brand-soft',
                )}
              >
                <p className="mb-1 text-sm text-ink-2">
                  {m.senderName}, {formatDateTime(m.createdAt, timezone)}
                </p>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </li>
            ))}
          </ol>
          <Reply threadId={id} />
        </div>
      )}
    </QueryBoundary>
  );
}

function Reply({ threadId }: { threadId: string }) {
  const f = useMutationForm({
    schema: messageSchema,
    defaults: { threadId, body: '' },
    document: SendMessageDocument,
    variables: (input) => ({ input }),
    invalidates: [MessageThreadDocument, MessageThreadsDocument],
    onDone: () => f.reset(),
  });
  return (
    <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-3">
      {f.formError && <Alert tone="bad">{f.formError}</Alert>}
      <TextArea label="Reply" rows={4} {...f.form.register('body')} error={f.error('body')} />
      <Button type="submit" loading={f.pending} className="self-start">
        Send reply
      </Button>
    </form>
  );
}
