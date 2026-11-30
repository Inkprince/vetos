export const SPECIES = ['dog', 'cat', 'rabbit', 'bird', 'reptile', 'horse', 'other'] as const;
export type Species = (typeof SPECIES)[number];

export const APPOINTMENT_STATUSES = [
  'scheduled',
  'confirmed',
  'checked_in',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_TYPES = [
  'consultation',
  'vaccination',
  'follow_up',
  'surgery',
  'dental',
  'grooming',
  'emergency',
] as const;
export type AppointmentType = (typeof APPOINTMENT_TYPES)[number];

export const APPOINTMENT_DURATIONS: Record<AppointmentType, number> = {
  consultation: 30,
  vaccination: 15,
  follow_up: 15,
  surgery: 120,
  dental: 60,
  grooming: 60,
  emergency: 45,
};

/** Legal appointment transitions. Anything not listed is rejected by the service layer. */
const TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  scheduled: ['confirmed', 'checked_in', 'cancelled', 'no_show'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['in_progress', 'cancelled', 'no_show'],
  in_progress: ['completed'],
  completed: [],
  cancelled: [],
  no_show: ['scheduled'],
};

export const canTransition = (from: AppointmentStatus, to: AppointmentStatus): boolean =>
  TRANSITIONS[from].includes(to);

export const nextStatuses = (from: AppointmentStatus): readonly AppointmentStatus[] =>
  TRANSITIONS[from];

export const INVOICE_STATUSES = [
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'overdue',
  'void',
  'needs_review',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = ['card', 'cash', 'eftpos', 'bank_transfer', 'online'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_KINDS = ['payment', 'deposit', 'refund'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

/** Status follows from the numbers, so it can never disagree with the ledger. */
export function invoiceStatusFor(o: {
  totalCents: number;
  paidCents: number;
  dueDate: string;
  today: string;
}): InvoiceStatus {
  if (o.paidCents >= o.totalCents) return 'paid';
  if (o.dueDate < o.today) return 'overdue';
  return o.paidCents > 0 ? 'partially_paid' : 'issued';
}

export const NOTIFICATION_CHANNELS = ['email', 'sms', 'in_app'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_TYPES = [
  'appointment_reminder_24h',
  'appointment_reminder_1h',
  'appointment_booked',
  'appointment_cancelled',
  'appointment_rescheduled',
  'vaccination_due',
  'invoice_issued',
  'invoice_overdue',
  'payment_received',
  'message_received',
  'task_overdue',
  'job_failed',
  'reconciliation_ready',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const titleCase = (value: string): string => {
  const words = value.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
