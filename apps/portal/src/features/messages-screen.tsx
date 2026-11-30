'use client';
import { useSession } from '@vetos/auth/react';
import {
  MarkThreadReadDocument,
  MessageThreadDocument,
  MessageThreadsDocument,
  SendMessageDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  TextArea,
  cn,
  useToast,
} from '@vetos/ui';
import { formatDateTime } from '@vetos/utils';
import { messageSchema } from '@vetos/validators';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BackLink, QueryBoundary, TextLink } from '@/components/common';

export function MessagesScreen() {
  const { timezone, tenantName } = useSession();
  const [composing, setComposing] = useState(false);
  const query = useGqlQuery(MessageThreadsDocument, { pagination: { first: 50 } });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Messages"
        description={`Private messages with ${tenantName ?? 'your clinic'}. For emergencies, please call.`}
        actions={<Button onClick={() => setComposing(true)}>New message</Button>}
      />
      <QueryBoundary query={query}>
        {({ messageThreads: t }) =>
          t.edges.length === 0 ? (
            <Card>
              <EmptyState title="No messages yet">
                Ask the clinic a question and the reply will appear here.
              </EmptyState>
            </Card>
          ) : (
            <Card className="p-0">
              <ul>
                {t.edges.map(({ node }) => (
                  <li
                    key={node.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 last:border-0"
                  >
                    <TextLink href={`/messages/${node.id}`}>{node.subject}</TextLink>
                    <span className="flex items-center gap-3 text-ink-2">
                      {node.unreadCount > 0 && <Badge tone="brand">{node.unreadCount} new</Badge>}
                      {formatDateTime(node.lastMessageAt, timezone)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )
        }
      </QueryBoundary>
      {composing && <Compose onClose={() => setComposing(false)} />}
    </div>
  );
}

function Compose({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const f = useMutationForm({
    schema: messageSchema,
    defaults: { subject: '', body: '' },
    document: SendMessageDocument,
    variables: (input) => ({ input }),
    invalidates: [MessageThreadsDocument],
    onDone: ({ sendMessage }) => {
      toast.success('Message sent.');
      router.push(`/messages/${sendMessage.id}`);
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="New message"
      footer={
        <Button type="submit" form="compose" loading={f.pending}>
          Send message
        </Button>
      }
    >
      <form id="compose" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input label="Subject" {...f.form.register('subject')} error={f.error('subject')} />
        <TextArea label="Message" rows={5} {...f.form.register('body')} error={f.error('body')} />
      </form>
    </Modal>
  );
}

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
          <PageHeader title={t.subject} back={<BackLink href="/messages">Messages</BackLink>} />
          <ol className="mb-6 flex flex-col gap-4" aria-label="Conversation">
            {t.messages.map((m) => (
              <li
                key={m.id}
                className={cn(
                  'max-w-[85%] rounded-card border border-line p-4',
                  m.fromOwner ? 'self-end bg-brand-soft' : 'self-start bg-surface',
                )}
              >
                <p className="mb-1 text-sm text-ink-2">
                  {m.fromOwner ? 'You' : m.senderName}, {formatDateTime(m.createdAt, timezone)}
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
