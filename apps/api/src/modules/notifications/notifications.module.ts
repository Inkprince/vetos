import { Inject, Injectable, Module } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  InputType,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '@vetos/auth';
import { CurrentUser, RequirePermissions } from '@vetos/auth/nest';
import { DEFAULT_CHANNELS } from '@vetos/jobs';
import {
  AppError,
  NOTIFICATION_TYPES,
  type NotificationChannel,
  type NotificationType,
  type PageArgs,
} from '@vetos/utils';
import { type NotificationPreferenceInput, notificationPreferenceSchema } from '@vetos/validators';
import {
  ConnectionOf,
  NotificationChannelEnum,
  PaginationInput,
  ZodPipe,
} from '../../common/graphql';
import { Repository } from '../../common/repository';

@ObjectType()
export class Notification {
  @Field(() => ID) id: string;
  @Field(() => String) type: string;
  @Field(() => String) title: string;
  @Field(() => String) body: string;
  @Field(() => String, { nullable: true }) link: string | null;
  @Field(() => Date) createdAt: Date;
  @Field(() => Date, { nullable: true }) readAt: Date | null;
}

@ObjectType()
export class NotificationConnection extends ConnectionOf(Notification, 'Notification') {}

@ObjectType()
export class NotificationPreference {
  @Field(() => String) type: string;
  @Field(() => [NotificationChannelEnum]) channels: string[];
}

@InputType('NotificationPreferenceInput')
export class NotificationPreferenceInputType {
  @Field(() => String) type: string;
  @Field(() => [NotificationChannelEnum]) channels: string[];
}

@Injectable()
export class NotificationsRepository extends Repository {
  list(userId: string, page: PageArgs) {
    return this.page<Notification>(
      {
        select: `id, type, payload->>'title' AS title, payload->>'body' AS body, payload->>'link' AS link, created_at, read_at`,
        from: 'notifications',
        where: ['user_id = $1', `channel = 'in_app'`],
        params: [userId],
        sort: { expression: 'created_at', cast: 'timestamptz', direction: 'DESC' },
        idColumn: 'id',
      },
      page,
    );
  }

  async unread(userId: string): Promise<number> {
    const row = await this.first<{ n: number }>(
      `SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND channel = 'in_app' AND read_at IS NULL`,
      [userId],
    );
    return row.n;
  }

  async markRead(userId: string, ids: string[] | null): Promise<number> {
    const rows = await this.many(
      `UPDATE notifications SET read_at = now()
       WHERE user_id = $1 AND channel = 'in_app' AND read_at IS NULL AND ($2::uuid[] IS NULL OR id = ANY($2)) RETURNING id`,
      [userId, ids],
    );
    return rows.length;
  }

  preferences(userId: string): Promise<{ type: string; channels: NotificationChannel[] }[]> {
    return this.many('SELECT type, channels FROM notification_preferences WHERE user_id = $1', [
      userId,
    ]);
  }

  async savePreference(userId: string, type: string, channels: string[]): Promise<void> {
    await this.db.query(
      `INSERT INTO notification_preferences (tenant_id, user_id, type, channels) VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, user_id, type) DO UPDATE SET channels = EXCLUDED.channels`,
      [this.db.tenantId, userId, type, channels],
    );
  }
}

/** What each audience can be told about, so the settings page never lists irrelevant choices. */
const OWNER_TYPES: readonly NotificationType[] = [
  'appointment_reminder_24h',
  'appointment_reminder_1h',
  'appointment_booked',
  'appointment_rescheduled',
  'appointment_cancelled',
  'vaccination_due',
  'invoice_issued',
  'invoice_overdue',
  'payment_received',
  'message_received',
];
const STAFF_TYPES: readonly NotificationType[] = [
  'appointment_booked',
  'appointment_rescheduled',
  'appointment_cancelled',
  'message_received',
  'task_overdue',
];
const ADMIN_TYPES: readonly NotificationType[] = [
  ...STAFF_TYPES,
  'job_failed',
  'reconciliation_ready',
];

export const typesForRole = (role: AuthUser['role']): readonly NotificationType[] => {
  if (role === 'pet_owner') return OWNER_TYPES;
  return role === 'clinic_admin' ? ADMIN_TYPES : STAFF_TYPES;
};

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(NotificationsRepository) private readonly repository: NotificationsRepository,
  ) {}

  list(user: AuthUser, page: PageArgs) {
    return this.repository.list(user.userId, page);
  }

  unread(user: AuthUser) {
    return this.repository.unread(user.userId);
  }

  markRead(user: AuthUser, ids: string[] | null) {
    return this.repository.markRead(user.userId, ids);
  }

  async preferences(user: AuthUser): Promise<NotificationPreference[]> {
    const saved = new Map(
      (await this.repository.preferences(user.userId)).map((p) => [p.type, p.channels]),
    );
    return typesForRole(user.role).map((type) => ({
      type,
      channels: [...(saved.get(type) ?? DEFAULT_CHANNELS[type])],
    }));
  }

  async setPreference(
    user: AuthUser,
    input: NotificationPreferenceInput,
  ): Promise<NotificationPreference[]> {
    const isKnown = NOTIFICATION_TYPES.includes(input.type as NotificationType);
    if (!isKnown || !typesForRole(user.role).includes(input.type as NotificationType)) {
      throw AppError.validation('Choose a notification type.', 'type');
    }
    await this.repository.savePreference(user.userId, input.type, [...new Set(input.channels)]);
    return this.preferences(user);
  }
}

@Resolver(() => Notification)
export class NotificationsResolver {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @RequirePermissions('notifications:read')
  @Query(() => NotificationConnection, { name: 'notifications' })
  list(
    @CurrentUser() user: AuthUser,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.notifications.list(user, pagination ?? {});
  }

  @RequirePermissions('notifications:read')
  @Query(() => Int)
  unreadNotificationCount(@CurrentUser() user: AuthUser) {
    return this.notifications.unread(user);
  }

  @RequirePermissions('notifications:read')
  @Mutation(() => Int, { description: 'Marks the given notifications, or all of them, as read' })
  markNotificationsRead(
    @CurrentUser() user: AuthUser,
    @Args('ids', { type: () => [ID], nullable: true }) ids: string[] | null,
  ) {
    return this.notifications.markRead(user, ids ?? null);
  }

  @RequirePermissions('notifications:read')
  @Query(() => [NotificationPreference])
  notificationPreferences(@CurrentUser() user: AuthUser) {
    return this.notifications.preferences(user);
  }

  @RequirePermissions('notifications:read')
  @Mutation(() => [NotificationPreference])
  setNotificationPreference(
    @CurrentUser() user: AuthUser,
    @Args(
      'input',
      { type: () => NotificationPreferenceInputType },
      new ZodPipe(notificationPreferenceSchema),
    )
    input: NotificationPreferenceInput,
  ) {
    return this.notifications.setPreference(user, input);
  }
}

@Module({
  providers: [NotificationsRepository, NotificationsService, NotificationsResolver],
  exports: [NotificationsService],
})
export class NotificationsModule {}
