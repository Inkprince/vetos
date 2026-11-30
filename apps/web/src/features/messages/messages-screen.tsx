'use client';
import { useSession } from '@vetos/auth/react';
import { MessageThreadsDocument, SendMessageDocument } from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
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
  useToast,
} from '@vetos/ui';
import { formatDateTime } from '@vetos/utils';
import { messageSchema } from '@vetos/validators';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { QueryBoundary, TextLink } from '@/components/common';
import { OwnerPicker } from './owner-picker';

export function MessagesScreen() {
  const { timezone } = useSession();
  const [composing, setComposing] = useState(false);
  const query = useGqlQuery(
    MessageThreadsDocument,
    { pagination: { first: 50 } },
    { refetchInterval: 30_000 },
  );
  return (
    <>
      <PageHeader
        title="Messages"
        actions={<Button onClick={() => setComposing(true)}>New message</Button>}
      />
      <QueryBoundary query={query}>
        {({ messageThreads: t }) =>
          t.edges.length === 0 ? (
            <Card>
              <EmptyState title="No messages yet">Messages from pet owners appear here.</EmptyState>
            </Card>
          ) : (
            <Card className="p-0">
              <ul>
                {t.edges.map(({ node }) => (
                  <li
                    key={node.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line p-4 last:border-0"
                  >
                    <span className="min-w-0">
                      <TextLink href={`/messages/${node.id}`}>{node.subject}</TextLink>
                      <span className="block text-ink-2">{node.owner?.fullName}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      {node.unreadCount > 0 && <Badge tone="brand">{node.unreadCount} new</Badge>}
                      <span className="text-ink-2">
                        {formatDateTime(node.lastMessageAt, timezone)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )
        }
      </QueryBoundary>
      {composing && <ComposeDialog onClose={() => setComposing(false)} />}
    </>
  );
}

function ComposeDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [owner, setOwner] = useState<{ id: string; fullName: string } | null>(null);
  const f = useMutationForm({
    schema: messageSchema,
    defaults: { threadId: null, ownerId: null, subject: '', body: '' },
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
        <OwnerPicker
          value={owner}
          error={f.error('ownerId')}
          onChange={(o) => {
            setOwner(o);
            f.form.setValue('ownerId', o?.id ?? null);
          }}
        />
        <Input label="Subject" {...f.form.register('subject')} error={f.error('subject')} />
        <TextArea label="Message" rows={5} {...f.form.register('body')} error={f.error('body')} />
      </form>
    </Modal>
  );
}
