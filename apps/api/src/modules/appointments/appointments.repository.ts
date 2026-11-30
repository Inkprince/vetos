import { Injectable } from '@nestjs/common';
import type { AppointmentStatus, PageArgs } from '@vetos/utils';
import { Repository } from '../../common/repository';
import type { Appointment, WalkIn } from './appointments.types';

const APPOINTMENT = `a.id, a.patient_id, a.vet_id, a.series_id, a.start_time, a.end_time, a.status, a.type, a.reason,
  a.cancel_reason, a.source, a.started_at, a.completed_at`;
const WALK_IN = `w.id, w.patient_id, w.reason, w.priority, w.status, w.arrived_at,
  row_number() OVER (ORDER BY array_position(ARRAY['emergency', 'urgent', 'routine'], w.priority), w.arrived_at) AS position`;

export interface Interval {
  vetId: string;
  startTime: Date;
  endTime: Date;
}

export interface NewAppointment {
  patientId: string;
  vetId: string;
  startTime: Date;
  endTime: Date;
  type: string;
  reason: string | null;
  source: 'staff' | 'portal' | 'walk_in';
  status?: AppointmentStatus;
  seriesId?: string | null;
}

@Injectable()
export class AppointmentsRepository extends Repository {
  list(f: { start: Date; end: Date; status: string | null; vetId: string | null }, page: PageArgs) {
    const where = ['a.start_time < $2', 'a.end_time > $1', 'a.deleted_at IS NULL'];
    const params: (Date | string)[] = [f.start, f.end];
    if (f.status) where.push(`a.status = $${params.push(f.status)}`);
    if (f.vetId) where.push(`a.vet_id = $${params.push(f.vetId)}::uuid`);
    return this.page<Appointment>(
      {
        select: APPOINTMENT,
        from: 'appointments a',
        where,
        params,
        sort: { expression: 'a.start_time', cast: 'timestamptz', direction: 'ASC' },
        idColumn: 'a.id',
      },
      page,
    );
  }

  find(id: string): Promise<Appointment> {
    return this.required(
      'Appointment',
      `SELECT ${APPOINTMENT} FROM appointments a WHERE a.id = $1 AND a.deleted_at IS NULL`,
      [id],
    );
  }

  /** Locks the row, so two people changing one appointment are serialised. */
  lock(id: string): Promise<Appointment> {
    return this.required(
      'Appointment',
      `SELECT ${APPOINTMENT} FROM appointments a WHERE a.id = $1 AND a.deleted_at IS NULL FOR UPDATE`,
      [id],
    );
  }

  byPatients(patientIds: readonly string[]): Promise<Appointment[]> {
    return this.many(
      `SELECT ${APPOINTMENT} FROM appointments a WHERE a.patient_id = ANY($1::uuid[]) AND a.deleted_at IS NULL
       ORDER BY a.start_time DESC LIMIT 200`,
      [[...patientIds]],
    );
  }

  insert(a: NewAppointment): Promise<Appointment> {
    return this.first(
      `INSERT INTO appointments AS a (tenant_id, patient_id, vet_id, start_time, end_time, type, reason, source, status, series_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${APPOINTMENT}`,
      [
        this.db.tenantId,
        a.patientId,
        a.vetId,
        a.startTime,
        a.endTime,
        a.type,
        a.reason,
        a.source,
        a.status ?? 'scheduled',
        a.seriesId ?? null,
      ],
    );
  }

  async insertSeries(
    patientId: string,
    r: { unit: string; interval: number; count: number },
  ): Promise<string> {
    const row = await this.first<{ id: string }>(
      `INSERT INTO appointment_series (tenant_id, patient_id, unit, "interval", count) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [this.db.tenantId, patientId, r.unit, r.interval, r.count],
    );
    return row.id;
  }

  move(id: string, start: Date, end: Date, vetId: string): Promise<Appointment> {
    return this.first(
      `UPDATE appointments a SET start_time = $2, end_time = $3, vet_id = $4 WHERE a.id = $1 RETURNING ${APPOINTMENT}`,
      [id, start, end, vetId],
    );
  }

  setStatus(
    id: string,
    status: AppointmentStatus,
    cancelReason: string | null = null,
  ): Promise<Appointment> {
    return this.first(
      `UPDATE appointments a SET status = $2, cancel_reason = COALESCE($3, cancel_reason),
         started_at = CASE WHEN $2 = 'in_progress' THEN now() ELSE started_at END,
         completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END
       WHERE a.id = $1 RETURNING ${APPOINTMENT}`,
      [id, status, cancelReason],
    );
  }

  isActiveVet(id: string) {
    return this.one(
      `SELECT 1 FROM users WHERE id = $1 AND role = 'vet' AND active AND deleted_at IS NULL`,
      [id],
    );
  }

  /** Everything needed to compute availability: shifts give open time, the rest takes it away. */
  async availability(
    from: Date,
    to: Date,
  ): Promise<{ shifts: (Interval & { vetName: string })[]; busy: Interval[] }> {
    const shifts = await this.many<Interval & { vetName: string }>(
      `SELECT s.user_id AS vet_id, u.full_name AS vet_name, s.start_time, s.end_time FROM shifts s
       JOIN users u ON u.id = s.user_id AND u.role = 'vet' AND u.active AND u.deleted_at IS NULL
       JOIN tenants t ON t.id = s.tenant_id
       WHERE s.start_time < $2 AND s.end_time > $1
         AND NOT EXISTS (SELECT 1 FROM staff_unavailability x WHERE x.user_id = s.user_id
           AND (s.start_time AT TIME ZONE t.timezone)::date BETWEEN x.from_date AND x.to_date)
       ORDER BY u.full_name, s.start_time`,
      [from, to],
    );
    const busy = await this.many<Interval>(
      `SELECT vet_id, start_time, end_time FROM appointments
       WHERE start_time < $2 AND end_time > $1 AND deleted_at IS NULL AND status NOT IN ('cancelled', 'no_show')`,
      [from, to],
    );
    return { shifts, busy };
  }

  walkIns(): Promise<WalkIn[]> {
    return this.many(
      `SELECT ${WALK_IN} FROM walk_ins w WHERE w.status = 'waiting' ORDER BY position`,
    );
  }

  async insertWalkIn(i: { patientId: string; reason: string; priority: string }): Promise<WalkIn> {
    const row = await this.first<{ id: string }>(
      'INSERT INTO walk_ins (tenant_id, patient_id, reason, priority) VALUES ($1, $2, $3, $4) RETURNING id',
      [this.db.tenantId, i.patientId, i.reason, i.priority],
    );
    return this.required(
      'Walk-in',
      `SELECT * FROM (SELECT ${WALK_IN} FROM walk_ins w WHERE w.status = 'waiting') q WHERE q.id = $1`,
      [row.id],
    );
  }

  claimWalkIn(id: string, status: 'seen' | 'left') {
    return this.required<{ patientId: string; reason: string; priority: string }>(
      'Walk-in',
      `UPDATE walk_ins SET status = $2 WHERE id = $1 AND status = 'waiting' RETURNING patient_id, reason, priority`,
      [id, status],
    );
  }

  async linkWalkIn(id: string, appointmentId: string): Promise<void> {
    await this.db.query('UPDATE walk_ins SET appointment_id = $2 WHERE id = $1', [
      id,
      appointmentId,
    ]);
  }
}
