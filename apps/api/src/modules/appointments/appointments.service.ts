import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '@vetos/auth';
import { Database } from '@vetos/db';
import { type JobQueuePort, createNotifications } from '@vetos/jobs';
import {
  APPOINTMENT_DURATIONS,
  AppError,
  type AppointmentStatus,
  type AppointmentType,
  type Connection,
  type PageArgs,
  addDays,
  availableSlots,
  canTransition,
  formatDateTime,
  localDate,
  localTime,
  recurrenceDates,
  titleCase,
  weekday,
  zonedToUtc,
} from '@vetos/utils';
import type {
  BookAppointmentInput,
  CreateAppointmentInput,
  DateRangeInput,
  TimeSlotInput,
  WalkInInput,
} from '@vetos/validators';
import { CLOCK, DATABASE, JOB_QUEUE } from '../../common/tokens';
import { AuditService } from '../audit/audit.module';
import { PatientsRepository } from '../patients/patients.repository';
import { TenancyService } from '../tenancy/tenancy.service';
import { AppointmentsRepository } from './appointments.repository';
import type { Appointment, AvailableSlot, WalkIn } from './appointments.types';

type Change = 'booked' | 'rescheduled' | 'cancelled';

@Injectable()
export class AppointmentsService {
  constructor(
    @Inject(AppointmentsRepository) private readonly repository: AppointmentsRepository,
    @Inject(PatientsRepository) private readonly patients: PatientsRepository,
    @Inject(TenancyService) private readonly tenancy: TenancyService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
    @Inject(CLOCK) private readonly clock: () => Date,
  ) {}

  async list(
    f: { clinicId: string; range: DateRangeInput; status: string | null; vetId: string | null },
    page: PageArgs,
  ): Promise<Connection<Appointment>> {
    // RLS would return nothing anyway; a wrong clinic should say so rather than look empty.
    if (f.clinicId !== this.db.tenantId)
      throw AppError.forbidden('You do not have access to this clinic.');
    const { timezone } = await this.tenancy.current();
    return this.repository.list(
      {
        start: zonedToUtc(f.range.from, '00:00', timezone),
        end: zonedToUtc(addDays(f.range.to, 1), '00:00', timezone),
        status: f.status,
        vetId: f.vetId,
      },
      page,
    );
  }

  find(id: string): Promise<Appointment> {
    return this.repository.find(id);
  }

  byPatients(patientIds: readonly string[]): Promise<Appointment[]> {
    return patientIds.length ? this.repository.byPatients(patientIds) : Promise.resolve([]);
  }

  private async requireVet(vetId: string): Promise<void> {
    if (!(await this.repository.isActiveVet(vetId)))
      throw AppError.validation('Choose an available vet.', 'vetId');
  }

  /** Books one visit, or a whole series that succeeds or fails together. */
  async create(user: AuthUser, input: CreateAppointmentInput): Promise<Appointment> {
    const { timezone } = await this.tenancy.current();
    return this.db.transaction(async () => {
      await this.patients.find(input.patientId);
      await this.requireVet(input.vetId);
      const start = new Date(input.startTime);
      const duration = Date.parse(input.endTime) - start.getTime();
      const base = {
        patientId: input.patientId,
        vetId: input.vetId,
        type: input.type,
        reason: input.reason,
        source: 'staff' as const,
      };

      if (!input.recurrence) {
        const appointment = await this.repository.insert({
          ...base,
          startTime: start,
          endTime: new Date(start.getTime() + duration),
        });
        await this.afterChange('booked', appointment, user, timezone);
        return appointment;
      }

      const { unit, interval, count } = input.recurrence;
      const seriesId = await this.repository.insertSeries(input.patientId, input.recurrence);
      // Repeats keep the clinic's wall-clock time, so a 9:00 visit stays at 9:00 across daylight saving.
      const time = localTime(start, timezone);
      let first: Appointment | null = null;
      for (const date of recurrenceDates(localDate(start, timezone), unit, interval, count)) {
        const startTime = zonedToUtc(date, time, timezone);
        let appointment: Appointment;
        try {
          appointment = await this.repository.insert({
            ...base,
            startTime,
            endTime: new Date(startTime.getTime() + duration),
            seriesId,
          });
        } catch (error) {
          throw this.explainConflict(
            error,
            `The visit on ${date} clashes with another appointment.`,
          );
        }
        first ??= appointment;
      }
      if (!first) throw new Error('A series always has at least two visits');
      await this.afterChange('booked', first, user, timezone);
      return first;
    });
  }

  private explainConflict(error: unknown, message: string): unknown {
    const isConflict =
      error instanceof Error &&
      (error as { constraint?: string }).constraint === 'appointments_no_vet_overlap';
    return isConflict ? AppError.validation(message, 'startTime') : error;
  }

  async reschedule(user: AuthUser, id: string, slot: TimeSlotInput): Promise<Appointment> {
    const { timezone } = await this.tenancy.current();
    return this.db.transaction(async () => {
      const before = await this.repository.lock(id);
      if (before.status !== 'scheduled' && before.status !== 'confirmed') {
        throw AppError.validation('Only upcoming appointments can be moved.');
      }
      const vetId = slot.vetId ?? before.vetId;
      if (vetId !== before.vetId) await this.requireVet(vetId);
      const after = await this.repository.move(
        id,
        new Date(slot.startTime),
        new Date(slot.endTime),
        vetId,
      );
      await this.afterChange('rescheduled', after, user, timezone);
      return after;
    });
  }

  async cancel(user: AuthUser, id: string, reason: string | null): Promise<Appointment> {
    const { timezone } = await this.tenancy.current();
    return this.db.transaction(async () => {
      const before = await this.repository.lock(id);
      if (!canTransition(before.status as AppointmentStatus, 'cancelled')) {
        throw AppError.validation(
          `A ${titleCase(before.status).toLowerCase()} appointment cannot be cancelled.`,
        );
      }
      const after = await this.repository.setStatus(id, 'cancelled', reason);
      await this.afterChange('cancelled', after, user, timezone);
      return after;
    });
  }

  async setStatus(id: string, status: AppointmentStatus): Promise<Appointment> {
    if (status === 'cancelled') throw AppError.validation('Use cancel so the owner is told.');
    return this.db.transaction(async () => {
      const before = await this.repository.lock(id);
      if (!canTransition(before.status as AppointmentStatus, status)) {
        throw AppError.validation(
          `An appointment cannot go from ${titleCase(before.status).toLowerCase()} to ${titleCase(status).toLowerCase()}.`,
        );
      }
      const after = await this.repository.setStatus(id, status);
      await this.audit.record('status', 'appointment', id, {
        status: { from: before.status, to: status },
      });
      if (status === 'completed') {
        const { tenantId } = this.db;
        await this.db.afterCommit(() =>
          this.queue.enqueue(
            'invoice.generate',
            { tenantId, appointmentId: id },
            { jobId: `invoice-${id}` },
          ),
        );
      }
      return after;
    });
  }

  private async afterChange(
    change: Change,
    a: Appointment,
    user: AuthUser,
    timezone: string,
  ): Promise<void> {
    await this.audit.record(change === 'booked' ? 'create' : change, 'appointment', a.id, {
      startTime: a.startTime.toISOString(),
      type: a.type,
    });
    const patient = await this.patients.find(a.patientId);
    const owner = await this.patients.owner(patient.ownerId);
    const when = formatDateTime(a.startTime, timezone);
    const type = `appointment_${change}` as const;
    const request = (userId: string, title: string, body: string, link: string) => ({
      userId,
      type,
      title,
      body,
      link,
      dedupeKey: `${type}:${a.id}:${a.startTime.toISOString()}`,
    });
    const wording: Record<Change, string> = {
      booked: `${patient.name} is booked in for ${when}.`,
      rescheduled: `${patient.name}'s appointment has moved to ${when}.`,
      cancelled: `${patient.name}'s appointment on ${when} has been cancelled.`,
    };
    const title = `Appointment ${change}: ${patient.name}`;
    // The person who made the change already knows about it.
    const recipients = [
      request(owner.userId, title, wording[change], '/appointments'),
      request(a.vetId, title, wording[change], `/calendar?appointment=${a.id}`),
    ].filter((r) => r.userId !== user.userId);
    await createNotifications(this.db, this.queue, recipients);
  }

  async slots(o: {
    date: string;
    type: AppointmentType;
    vetId: string | null;
  }): Promise<AvailableSlot[]> {
    const [{ timezone }, settings] = [await this.tenancy.current(), await this.tenancy.settings()];
    const now = this.clock();
    const today = localDate(now, timezone);
    if (o.date < today || o.date > addDays(today, settings.bookingHorizonDays)) return [];
    const hours = settings.openingHours[weekday(o.date)];
    if (!hours) return [];
    const open = zonedToUtc(o.date, hours.open, timezone);
    const close = zonedToUtc(o.date, hours.close, timezone);
    const { shifts, busy } = await this.repository.availability(open, close);

    const slots: AvailableSlot[] = [];
    for (const shift of shifts) {
      if (o.vetId && shift.vetId !== o.vetId) continue;
      const window = {
        start: new Date(Math.max(open.getTime(), shift.startTime.getTime())),
        end: new Date(Math.min(close.getTime(), shift.endTime.getTime())),
      };
      for (const slot of availableSlots({
        open: [window],
        busy: busy
          .filter((b) => b.vetId === shift.vetId)
          .map((b) => ({ start: b.startTime, end: b.endTime })),
        durationMinutes: APPOINTMENT_DURATIONS[o.type],
        stepMinutes: settings.slotMinutes,
        notBefore: new Date(now.getTime() + settings.bookingLeadHours * 3_600_000),
      })) {
        slots.push({
          vetId: shift.vetId,
          vetName: shift.vetName,
          startTime: slot.start,
          endTime: slot.end,
        });
      }
    }
    return slots.sort(
      (a, b) => a.startTime.getTime() - b.startTime.getTime() || a.vetName.localeCompare(b.vetName),
    );
  }

  /** Self-service booking: only offered slots are accepted, so the rules cannot be bypassed. */
  async book(user: AuthUser, input: BookAppointmentInput): Promise<Appointment> {
    const { timezone } = await this.tenancy.current();
    const start = new Date(input.startTime);
    const slots = await this.slots({
      date: localDate(start, timezone),
      type: input.type,
      vetId: input.vetId ?? null,
    });
    const slot = slots.find((s) => s.startTime.getTime() === start.getTime());
    if (!slot)
      throw AppError.validation(
        'That time has just been taken. Please choose another.',
        'startTime',
      );
    return this.db.transaction(async () => {
      const appointment = await this.repository.insert({
        patientId: input.patientId,
        vetId: slot.vetId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        type: input.type,
        reason: input.reason,
        source: 'portal',
        status: 'confirmed',
      });
      await this.afterChange('booked', appointment, user, timezone);
      return appointment;
    });
  }

  walkIns(): Promise<WalkIn[]> {
    return this.repository.walkIns();
  }

  async addWalkIn(input: WalkInInput): Promise<WalkIn> {
    return this.db.transaction(async () => {
      await this.patients.find(input.patientId);
      const walkIn = await this.repository.insertWalkIn(input);
      await this.audit.record('create', 'walk_in', walkIn.id, { priority: input.priority });
      return walkIn;
    });
  }

  async startWalkIn(id: string, vetId: string): Promise<Appointment> {
    return this.db.transaction(async () => {
      await this.requireVet(vetId);
      const walkIn = await this.repository.claimWalkIn(id, 'seen');
      const start = this.clock();
      const type: AppointmentType = walkIn.priority === 'emergency' ? 'emergency' : 'consultation';
      let appointment: Appointment;
      try {
        appointment = await this.repository.insert({
          patientId: walkIn.patientId,
          vetId,
          startTime: start,
          endTime: new Date(start.getTime() + APPOINTMENT_DURATIONS[type] * 60_000),
          type,
          reason: walkIn.reason,
          source: 'walk_in',
          status: 'checked_in',
        });
      } catch (error) {
        const message = 'This vet has an appointment in the next few minutes. Choose another vet.';
        const conflict = this.explainConflict(error, message);
        throw conflict instanceof AppError ? AppError.validation(message, 'vetId') : conflict;
      }
      await this.repository.linkWalkIn(id, appointment.id);
      await this.audit.record('start', 'walk_in', id, { appointmentId: appointment.id });
      return appointment;
    });
  }

  async removeWalkIn(id: string): Promise<boolean> {
    await this.db.transaction(async () => {
      await this.repository.claimWalkIn(id, 'left');
      await this.audit.record('leave', 'walk_in', id);
    });
    return true;
  }
}
