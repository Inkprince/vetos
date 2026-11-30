import { Inject, Injectable, Module } from '@nestjs/common';
import {
  Args,
  Context,
  Field,
  ID,
  InputType,
  Int,
  Mutation,
  ObjectType,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { type AuthUser, ROLES } from '@vetos/auth';
import { CurrentUser, Roles } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import { type JobQueuePort, createNotifications } from '@vetos/jobs';
import { AppError, type PageArgs } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import { type MessageInput, messageSchema } from '@vetos/validators';
import { ConnectionOf, PaginationInput, ZodPipe } from '../../common/graphql';
import type { GraphQLContext } from '../../common/loaders';
import { Repository } from '../../common/repository';
import { CIPHER, DATABASE, JOB_QUEUE } from '../../common/tokens';
import { PatientsModule } from '../patients/patients.module';
import { PatientsService } from '../patients/patients.service';
import { Owner } from '../patients/patients.types';

@ObjectType()
export class Message {
  @Field(() => ID) id: string;
  @Field(() => String) body: string;
  @Field(() => Boolean) fromOwner: boolean;
  @Field(() => String) senderName: string;
  @Field(() => Date) createdAt: Date;
  @Field(() => Date, { nullable: true }) readAt: Date | null;
}

@ObjectType()
export class MessageThread {
  @Field(() => ID) id: string;
  ownerId: string;
  @Field(() => String) subject: string;
  @Field(() => Date) lastMessageAt: Date;
  @Field(() => Int) unreadCount: number;
}

@ObjectType()
export class MessageThreadConnection extends ConnectionOf(MessageThread, 'MessageThread') {}

@InputType('MessageInput')
export class MessageInputType {
  @Field(() => ID, { nullable: true, description: 'Omit to start a new conversation' }) threadId?:
    string | null;
  @Field(() => ID, { nullable: true, description: 'Required when staff start a conversation' })
  ownerId?: string | null;
  @Field(() => String, { nullable: true }) subject?: string | null;
  @Field(() => String) body: string;
}

type MessageRow = Omit<Message, 'body'> & { bodyEnc: string };

@Injectable()
export class MessagingRepository extends Repository {
  /** Unread means written by the other side, so the count depends on who is asking. */
  threads(ownerId: string | null, forOwner: boolean, page: PageArgs) {
    return this.page<MessageThread>(
      {
        select: `t.id, t.owner_id, t.subject, t.last_message_at, (SELECT count(*) FROM messages m
          WHERE m.thread_id = t.id AND m.read_at IS NULL AND m.from_owner = ${forOwner ? 'false' : 'true'}) AS unread_count`,
        from: 'message_threads t',
        where: ownerId ? ['t.owner_id = $1::uuid'] : [],
        params: ownerId ? [ownerId] : [],
        sort: { expression: 't.last_message_at', cast: 'timestamptz', direction: 'DESC' },
        idColumn: 't.id',
      },
      page,
    );
  }

  thread(id: string) {
    return this.required<MessageThread>(
      'Conversation',
      'SELECT id, owner_id, subject, last_message_at, 0 AS unread_count FROM message_threads WHERE id = $1',
      [id],
    );
  }

  async createThread(ownerId: string, subject: string): Promise<string> {
    const row = await this.first<{ id: string }>(
      'INSERT INTO message_threads (tenant_id, owner_id, subject) VALUES ($1, $2, $3) RETURNING id',
      [this.db.tenantId, ownerId, subject],
    );
    return row.id;
  }

  messages(threadId: string): Promise<MessageRow[]> {
    return this.many(
      `SELECT m.id, m.body_enc, m.from_owner, COALESCE(u.full_name, 'Clinic team') AS sender_name, m.created_at, m.read_at
       FROM messages m LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.thread_id = $1 ORDER BY m.created_at, m.id LIMIT 500`,
      [threadId],
    );
  }

  async insertMessage(
    threadId: string,
    senderId: string,
    fromOwner: boolean,
    bodyEnc: string,
  ): Promise<string> {
    const row = await this.first<{ id: string }>(
      'INSERT INTO messages (tenant_id, thread_id, sender_id, from_owner, body_enc) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [this.db.tenantId, threadId, senderId, fromOwner, bodyEnc],
    );
    await this.db.query('UPDATE message_threads SET last_message_at = now() WHERE id = $1', [
      threadId,
    ]);
    return row.id;
  }

  async markRead(threadId: string, writtenByOwner: boolean): Promise<void> {
    await this.db.query(
      'UPDATE messages SET read_at = now() WHERE thread_id = $1 AND from_owner = $2 AND read_at IS NULL',
      [threadId, writtenByOwner],
    );
  }

  frontDesk(): Promise<{ id: string }[]> {
    return this.many(
      `SELECT id FROM users WHERE tenant_id = $1 AND role IN ('receptionist', 'clinic_admin') AND active AND deleted_at IS NULL`,
      [this.db.tenantId],
    );
  }
}

@Injectable()
export class MessagingService {
  constructor(
    @Inject(MessagingRepository) private readonly repository: MessagingRepository,
    @Inject(PatientsService) private readonly patients: PatientsService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CIPHER) private readonly cipher: FieldCipher,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
  ) {}

  /** Null for staff, who see every conversation in the clinic. */
  private async ownerScope(user: AuthUser): Promise<string | null> {
    if (user.role !== 'pet_owner') {
      if (!user.permissions.includes('messages:read')) throw AppError.forbidden();
      return null;
    }
    return (await this.patients.ownerByUser(user.userId)).id;
  }

  async threads(user: AuthUser, page: PageArgs) {
    const ownerId = await this.ownerScope(user);
    return this.repository.threads(ownerId, ownerId !== null, page);
  }

  async thread(user: AuthUser, id: string): Promise<MessageThread> {
    const ownerId = await this.ownerScope(user);
    const thread = await this.repository.thread(id);
    // Another owner's conversation must look exactly like one that does not exist.
    if (ownerId && thread.ownerId !== ownerId) throw AppError.notFound('Conversation');
    return thread;
  }

  async messages(user: AuthUser, threadId: string): Promise<Message[]> {
    await this.thread(user, threadId);
    return (await this.repository.messages(threadId)).map(({ bodyEnc, ...m }) => ({
      ...m,
      body: this.cipher.decrypt(bodyEnc),
    }));
  }

  async send(user: AuthUser, input: MessageInput): Promise<MessageThread> {
    const ownScope = await this.ownerScope(user);
    const fromOwner = ownScope !== null;
    return this.db.transaction(async () => {
      let threadId = input.threadId ?? null;
      let ownerId: string;
      if (threadId) {
        ownerId = (await this.thread(user, threadId)).ownerId;
      } else {
        if (!ownScope && !input.ownerId)
          throw AppError.validation('Choose who to write to.', 'ownerId');
        ownerId = ownScope ?? (await this.patients.owner(input.ownerId ?? '')).id;
        if (!input.subject) throw AppError.validation('Subject is required.', 'subject');
        threadId = await this.repository.createThread(ownerId, input.subject);
      }
      const messageId = await this.repository.insertMessage(
        threadId,
        user.userId,
        fromOwner,
        this.cipher.encrypt(input.body),
      );
      const owner = await this.patients.owner(ownerId);
      const recipients = fromOwner
        ? (await this.repository.frontDesk()).map((u) => u.id)
        : [owner.userId];
      await createNotifications(
        this.db,
        this.queue,
        // The body stays inside VetOS: email is not a secure channel.
        recipients.map((userId) => ({
          userId,
          type: 'message_received' as const,
          title: fromOwner ? `New message from ${owner.fullName}` : 'New message from your clinic',
          body: 'Sign in to read and reply.',
          link: `/messages/${threadId}`,
          dedupeKey: `message:${messageId}`,
        })),
      );
      return this.repository.thread(threadId);
    });
  }

  async markRead(user: AuthUser, threadId: string): Promise<boolean> {
    await this.thread(user, threadId);
    await this.repository.markRead(threadId, user.role !== 'pet_owner');
    return true;
  }
}

@Resolver(() => MessageThread)
export class MessagingResolver {
  constructor(@Inject(MessagingService) private readonly messaging: MessagingService) {}

  @Roles(...ROLES)
  @Query(() => MessageThreadConnection)
  messageThreads(
    @CurrentUser() user: AuthUser,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.messaging.threads(user, pagination ?? {});
  }

  @Roles(...ROLES)
  @Query(() => MessageThread)
  messageThread(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.messaging.thread(user, id);
  }

  @Roles(...ROLES)
  @Mutation(() => MessageThread)
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => MessageInputType }, new ZodPipe(messageSchema))
    input: MessageInput,
  ) {
    return this.messaging.send(user, input);
  }

  @Roles(...ROLES)
  @Mutation(() => Boolean)
  markThreadRead(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.messaging.markRead(user, id);
  }

  @ResolveField(() => Owner, { nullable: true })
  owner(@Parent() t: MessageThread, @Context() { loaders }: GraphQLContext) {
    return loaders.owner.load(t.ownerId);
  }

  @ResolveField(() => [Message])
  messages(@Parent() t: MessageThread, @Context() { req }: GraphQLContext) {
    if (!req.user) throw AppError.unauthenticated();
    return this.messaging.messages(req.user, t.id);
  }
}

@Module({
  imports: [PatientsModule],
  providers: [MessagingRepository, MessagingService, MessagingResolver],
  exports: [MessagingService],
})
export class MessagingModule {}
