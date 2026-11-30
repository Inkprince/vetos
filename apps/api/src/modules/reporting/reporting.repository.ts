import { Injectable } from '@nestjs/common';
import { Repository } from '../../common/repository';
import type {
  ClinicComparison,
  DailyPoint,
  NamedValue,
  ReportExport,
  StaffUtilisation,
} from './reporting.types';

export interface ReportScope {
  tenantIds: string[];
  from: string;
  to: string;
}

const params = (s: ReportScope) => [s.tenantIds, s.from, s.to];
/** Dates are each clinic's own calendar days, so a Perth evening is never counted as tomorrow. */
const APPTS = `(SELECT a.*, (a.start_time AT TIME ZONE t.timezone)::date AS day, t.name AS clinic
  FROM appointments a JOIN tenants t ON t.id = a.tenant_id
  WHERE a.tenant_id = ANY($1::uuid[]) AND a.deleted_at IS NULL
    AND a.start_time >= ($2::date::timestamp AT TIME ZONE t.timezone)
    AND a.start_time < (($3::date + 1)::timestamp AT TIME ZONE t.timezone)) a`;
const PAYMENTS = `(SELECT p.*, (p.received_at AT TIME ZONE t.timezone)::date AS day
  FROM payments p JOIN tenants t ON t.id = p.tenant_id
  WHERE p.tenant_id = ANY($1::uuid[])
    AND p.received_at >= ($2::date::timestamp AT TIME ZONE t.timezone)
    AND p.received_at < (($3::date + 1)::timestamp AT TIME ZONE t.timezone)) p`;
const NO_SHOW_RATE = `COALESCE(count(*) FILTER (WHERE status = 'no_show')::float8
  / NULLIF(count(*) FILTER (WHERE status IN ('completed', 'no_show')), 0), 0)`;
const EXPORT = 'id, org_id, tenant_id, kind, format, params, status, error, created_at, file_key';

/** Every query takes explicit clinic ids, so one set of SQL serves a clinic and a whole group. */
@Injectable()
export class ReportingRepository extends Repository {
  totals(s: ReportScope) {
    return this.first<{
      appointments: number;
      completed: number;
      noShowRate: number;
      averageConsultMinutes: number | null;
      revenueCents: number;
    }>(
      `SELECT count(*) FILTER (WHERE status <> 'cancelled') AS appointments,
         count(*) FILTER (WHERE status = 'completed') AS completed, ${NO_SHOW_RATE} AS no_show_rate,
         avg(extract(epoch FROM completed_at - started_at) / 60) FILTER (WHERE status = 'completed')::float8 AS average_consult_minutes,
         (SELECT COALESCE(sum(amount_cents), 0)::bigint FROM ${PAYMENTS}) AS revenue_cents
       FROM ${APPTS}`,
      params(s),
    );
  }

  daily(s: ReportScope): Promise<DailyPoint[]> {
    return this.many(
      `SELECT d::date AS date, COALESCE(a.n, 0) AS appointments, COALESCE(p.n, 0)::bigint AS revenue_cents
       FROM generate_series($2::date, $3::date, interval '1 day') AS d
       LEFT JOIN (SELECT day, count(*) AS n FROM ${APPTS} WHERE status <> 'cancelled' GROUP BY day) a ON a.day = d::date
       LEFT JOIN (SELECT day, sum(amount_cents) AS n FROM ${PAYMENTS} GROUP BY day) p ON p.day = d::date
       ORDER BY d`,
      params(s),
    );
  }

  byType(s: ReportScope): Promise<NamedValue[]> {
    return this.many(
      `SELECT type AS name, count(*) AS count, 0 AS value_cents FROM ${APPTS}
       WHERE status <> 'cancelled' GROUP BY type ORDER BY count(*) DESC, type`,
      params(s),
    );
  }

  busiestDays(s: ReportScope): Promise<NamedValue[]> {
    return this.many(
      `SELECT to_char(day, 'FMDay') AS name, count(*) AS count, 0 AS value_cents FROM ${APPTS}
       WHERE status <> 'cancelled' GROUP BY 1, extract(isodow FROM day) ORDER BY extract(isodow FROM day)`,
      params(s),
    );
  }

  topServices(s: ReportScope): Promise<NamedValue[]> {
    return this.many(
      `SELECT l.description AS name, sum(l.quantity)::bigint AS count, sum(l.total_cents)::bigint AS value_cents
       FROM invoice_line_items l JOIN invoices i ON i.id = l.invoice_id AND i.tenant_id = l.tenant_id
       WHERE i.tenant_id = ANY($1::uuid[]) AND i.issued_on BETWEEN $2 AND $3 AND i.status <> 'void'
       GROUP BY l.description ORDER BY value_cents DESC, name LIMIT 8`,
      params(s),
    );
  }

  staff(s: ReportScope): Promise<StaffUtilisation[]> {
    return this.many(
      `WITH rostered AS (
         SELECT s.user_id, sum(extract(epoch FROM s.end_time - s.start_time) / 60) AS minutes
         FROM shifts s JOIN tenants t ON t.id = s.tenant_id
         WHERE s.tenant_id = ANY($1::uuid[]) AND (s.start_time AT TIME ZONE t.timezone)::date BETWEEN $2 AND $3
         GROUP BY s.user_id
       ), booked AS (
         SELECT a.vet_id, sum(extract(epoch FROM a.end_time - a.start_time) / 60) AS minutes
         FROM ${APPTS}
         WHERE a.status NOT IN ('cancelled', 'no_show')
           AND EXISTS (SELECT 1 FROM shifts s WHERE s.user_id = a.vet_id AND s.start_time <= a.start_time AND s.end_time >= a.end_time)
         GROUP BY a.vet_id
       )
       SELECT u.id AS user_id, u.full_name AS name, COALESCE(r.minutes, 0)::int AS rostered_minutes,
              COALESCE(b.minutes, 0)::int AS booked_minutes,
              COALESCE(b.minutes / NULLIF(r.minutes, 0), 0)::float8 AS utilisation
       FROM users u JOIN rostered r ON r.user_id = u.id LEFT JOIN booked b ON b.vet_id = u.id
       WHERE u.role = 'vet' ORDER BY utilisation DESC, u.full_name`,
      params(s),
    );
  }

  comparison(s: ReportScope): Promise<ClinicComparison[]> {
    return this.many(
      `SELECT t.id AS clinic_id, t.name,
         COALESCE(a.appointments, 0) AS appointments, COALESCE(a.no_show_rate, 0) AS no_show_rate,
         COALESCE(p.revenue, 0)::bigint AS revenue_cents, COALESCE(i.outstanding, 0)::bigint AS outstanding_cents,
         COALESCE(b.booked / NULLIF(r.rostered, 0), 0)::float8 AS utilisation,
         COALESCE(a.patients::float8 / NULLIF(u.staff, 0), 0) AS patients_per_staff,
         COALESCE(a.recorded::float8 / NULLIF(a.completed, 0), 1) AS record_compliance
       FROM tenants t
       LEFT JOIN (
         SELECT a.tenant_id, count(*) FILTER (WHERE status <> 'cancelled') AS appointments, ${NO_SHOW_RATE} AS no_show_rate,
           count(DISTINCT patient_id) FILTER (WHERE status = 'completed') AS patients,
           count(*) FILTER (WHERE status = 'completed') AS completed,
           count(*) FILTER (WHERE status = 'completed' AND EXISTS (SELECT 1 FROM medical_records m
             WHERE m.appointment_id = a.id AND m.tenant_id = a.tenant_id AND m.deleted_at IS NULL)) AS recorded
         FROM ${APPTS} GROUP BY a.tenant_id) a ON a.tenant_id = t.id
       LEFT JOIN (SELECT tenant_id, sum(amount_cents) AS revenue FROM ${PAYMENTS} GROUP BY tenant_id) p ON p.tenant_id = t.id
       LEFT JOIN (SELECT tenant_id, sum(total_cents - paid_cents) AS outstanding FROM invoices
         WHERE status IN ('issued', 'partially_paid', 'overdue') GROUP BY tenant_id) i ON i.tenant_id = t.id
       LEFT JOIN (SELECT s.tenant_id, sum(extract(epoch FROM s.end_time - s.start_time)) AS rostered
         FROM shifts s JOIN users su ON su.id = s.user_id AND su.role = 'vet' JOIN tenants st ON st.id = s.tenant_id
         WHERE (s.start_time AT TIME ZONE st.timezone)::date BETWEEN $2 AND $3 GROUP BY s.tenant_id) r ON r.tenant_id = t.id
       LEFT JOIN (SELECT a.tenant_id, sum(extract(epoch FROM a.end_time - a.start_time)) AS booked FROM ${APPTS}
         WHERE a.status NOT IN ('cancelled', 'no_show') AND EXISTS (SELECT 1 FROM shifts s
           WHERE s.user_id = a.vet_id AND s.start_time <= a.start_time AND s.end_time >= a.end_time)
         GROUP BY a.tenant_id) b ON b.tenant_id = t.id
       LEFT JOIN (SELECT tenant_id, count(*) AS staff FROM users
         WHERE role <> 'pet_owner' AND active AND deleted_at IS NULL GROUP BY tenant_id) u ON u.tenant_id = t.id
       WHERE t.id = ANY($1::uuid[]) ORDER BY revenue_cents DESC, t.name`,
      params(s),
    );
  }

  orgTenants(orgId: string): Promise<{ id: string; name: string }[]> {
    return this.many(`SELECT id, name FROM tenants WHERE org_id = $1 ORDER BY name`, [orgId]);
  }

  appointmentRows(s: ReportScope) {
    return this.many<{
      clinic: string;
      day: string;
      type: string;
      status: string;
      vet: string;
      source: string;
    }>(
      `SELECT a.clinic, a.day, a.type, a.status, u.full_name AS vet, a.source
       FROM ${APPTS} JOIN users u ON u.id = a.vet_id ORDER BY a.clinic, a.start_time LIMIT 20000`,
      params(s),
    );
  }

  /** Owners appear by name only. Contact details never leave through a report. */
  outstandingRows(s: ReportScope) {
    return this.many<{
      clinic: string;
      number: string;
      owner: string;
      issuedOn: string;
      dueDate: string;
      balanceCents: number;
    }>(
      `SELECT t.name AS clinic, i.number, u.full_name AS owner, i.issued_on, i.due_date, i.total_cents - i.paid_cents AS balance_cents
       FROM invoices i JOIN tenants t ON t.id = i.tenant_id
       JOIN owners o ON o.id = i.owner_id JOIN users u ON u.id = o.user_id
       WHERE i.tenant_id = ANY($1::uuid[]) AND i.issued_on BETWEEN $2 AND $3
         AND i.status IN ('issued', 'partially_paid', 'overdue')
       ORDER BY t.name, i.due_date LIMIT 20000`,
      params(s),
    );
  }

  revenueRows(s: ReportScope) {
    return this.many<{ clinic: string; day: string; method: string; amountCents: number }>(
      `SELECT t.name AS clinic, p.day, p.method, sum(p.amount_cents)::bigint AS amount_cents
       FROM ${PAYMENTS} JOIN tenants t ON t.id = p.tenant_id GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 LIMIT 20000`,
      params(s),
    );
  }

  insertExport(e: {
    orgId: string;
    tenantId: string | null;
    userId: string;
    kind: string;
    format: string;
    params: object;
  }) {
    return this.first<ReportExport>(
      `INSERT INTO report_exports (org_id, tenant_id, requested_by, kind, format, params)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${EXPORT}`,
      [e.orgId, e.tenantId, e.userId, e.kind, e.format, JSON.stringify(e.params)],
    );
  }

  findExport(id: string): Promise<ReportExport> {
    return this.required('Report', `SELECT ${EXPORT} FROM report_exports WHERE id = $1`, [id]);
  }

  exports(userId: string): Promise<ReportExport[]> {
    return this.many(
      `SELECT ${EXPORT} FROM report_exports WHERE requested_by = $1 ORDER BY created_at DESC LIMIT 30`,
      [userId],
    );
  }

  async finishExport(
    id: string,
    status: 'ready' | 'failed',
    fileKey: string | null,
    error: string | null,
  ): Promise<void> {
    await this.db.query(
      'UPDATE report_exports SET status = $2, file_key = $3, error = $4 WHERE id = $1',
      [id, status, fileKey, error],
    );
  }
}
