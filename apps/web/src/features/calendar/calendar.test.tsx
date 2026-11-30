import {
  AppointmentDocument,
  AppointmentsDocument,
  AvailableSlotsDocument,
  CancelAppointmentDocument,
  CreateAppointmentDocument,
  GenerateInvoiceDocument,
  PatientsDocument,
  RescheduleAppointmentDocument,
  UpdateAppointmentStatusDocument,
  VetsDocument,
} from '@vetos/graphql-schema';
import {
  appointmentFixture,
  connection,
  invoiceFixture,
  mockFailure,
  mockOperation,
  patientFixture,
} from '@vetos/graphql-schema/testing';
import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { address, visit } from '../../../test/navigation';
import { renderScreen } from '../../../test/render';
import { server } from '../../../test/server';
import { AppointmentPanel } from './appointment-panel';
import { CalendarScreen, rangeFor, step } from './calendar-screen';

const detail = (over: object = {}) => ({
  appointment: { ...appointmentFixture(), medicalRecord: null, invoice: null, ...over },
});
let listVariables: any[] = [];

beforeEach(() => {
  listVariables = [];
  visit('/calendar?date=2026-11-30&view=day');
  server.use(
    mockOperation(VetsDocument, () => ({
      vets: [
        { id: 'v1', fullName: 'Dr James', role: 'vet' },
        { id: 'v2', fullName: 'Dr Amara', role: 'vet' },
      ],
    })),
    mockOperation(AppointmentsDocument, (v) => {
      listVariables.push(v);
      return { appointments: connection([appointmentFixture()]) };
    }),
    mockOperation(AvailableSlotsDocument, () => ({
      availableSlots: [
        {
          vetId: 'v2',
          vetName: 'Dr Amara',
          startTime: '2026-12-01T00:00:00.000Z',
          endTime: '2026-12-01T00:30:00.000Z',
        },
      ],
    })),
  );
});

describe('ranges', () => {
  it('covers what each view shows', () => {
    expect(rangeFor('day', '2026-11-30')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(rangeFor('week', '2026-12-02')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(rangeFor('month', '2026-11-30')).toEqual({ from: '2026-10-26', to: '2026-12-06' });
    expect([
      step('day', '2026-11-30', 1),
      step('week', '2026-11-30', -1),
      step('month', '2026-01-31', 1),
    ]).toEqual(['2026-12-01', '2026-11-23', '2026-02-28']);
  });
});

describe('Calendar', () => {
  it('keeps the view, date and vet in the address', async () => {
    renderScreen(<CalendarScreen />);
    await screen.findByRole('button', { name: /Biscuit/ });
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(address()).toContain('date=2026-12-01');
    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Vet' }), 'v2');
    expect(address()).toMatch(/view=week.*vet=v2/);
    await waitFor(() =>
      expect(listVariables.at(-1)).toMatchObject({
        dateRange: { from: '2026-11-30', to: '2026-12-06' },
        vetId: 'v2',
      }),
    );
  });

  it('opens an appointment over the calendar', async () => {
    renderScreen(<CalendarScreen />);
    await userEvent.click(await screen.findByRole('button', { name: /Biscuit/ }));
    expect(address()).toContain('/calendar/appointment/a1?view=day&date=2026-11-30');
  });

  const drag = async (target: RegExp) => {
    const card = await screen.findByRole('button', { name: /Biscuit/ });
    const start = createEvent.dragStart(card);
    Object.defineProperty(start, 'dataTransfer', {
      value: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent(card, start);
    fireEvent.drop(screen.getByRole('button', { name: target }));
  };

  it('reschedules by dragging', async () => {
    const moved = vi.fn(() => ({ rescheduleAppointment: appointmentFixture() }));
    server.use(mockOperation(RescheduleAppointmentDocument, moved));
    renderScreen(<CalendarScreen />);
    await screen.findByText('Dr Amara', { selector: 'span' });
    await drag(/Book Dr Amara at 2:00/);
    expect(await screen.findByText(/Appointment moved/)).toBeInTheDocument();
    expect(moved).toHaveBeenCalledWith({
      id: 'a1',
      newSlot: {
        startTime: '2026-11-30T03:00:00.000Z',
        endTime: '2026-11-30T03:30:00.000Z',
        vetId: 'v2',
      },
    });
  });

  it('puts the appointment back and says why on a conflict', async () => {
    server.use(
      mockFailure(RescheduleAppointmentDocument, {
        message: 'This vet already has an appointment at that time.',
        code: 'VALIDATION_ERROR',
      }),
    );
    renderScreen(<CalendarScreen />);
    await screen.findByText('Dr Amara', { selector: 'span' });
    await drag(/Book Dr Amara at 2:00/);
    expect(
      await screen.findByText('This vet already has an appointment at that time.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /11:00.*Biscuit/ })).toBeInTheDocument();
  });

  it('is read-only without permission to book', async () => {
    renderScreen(<CalendarScreen />, 'vet', { permissions: ['appointments:read'] });
    await screen.findByRole('button', { name: /Biscuit/ });
    expect(screen.queryByRole('button', { name: 'New appointment' })).toBeNull();
  });
});

describe('booking', () => {
  const open = async () => {
    renderScreen(<CalendarScreen />);
    await screen.findByText('Dr Amara', { selector: 'span' });
    await userEvent.click(screen.getByRole('button', { name: /Book Dr Amara at 9:30/ }));
    return screen.getByRole('dialog', { name: 'New appointment' });
  };
  beforeEach(() => {
    server.use(
      mockOperation(PatientsDocument, () => ({
        patients: connection([
          {
            ...patientFixture({ id: '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f' }),
            owner: { id: 'o1', fullName: 'David', phone: null },
          },
        ]),
      })),
    );
  });
  const choose = async (dialog: HTMLElement) => {
    await userEvent.type(within(dialog).getByRole('searchbox', { name: 'Patient' }), 'bis');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Biscuit/ }));
  };

  it('starts from the clicked slot and validates', async () => {
    const dialog = await open();
    expect(within(dialog).getByLabelText('Start time')).toHaveValue('09:30');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book appointment' }));
    expect(await within(dialog).findByText('Choose a patient.')).toBeInTheDocument();
  });

  const V = '31000000-0000-4000-8000-000000000003';
  const useVet = () =>
    server.use(
      mockOperation(VetsDocument, () => ({ vets: [{ id: V, fullName: 'Dr Amara', role: 'vet' }] })),
    );

  it('books at a suggested free time', async () => {
    useVet();
    const booked = vi.fn((_: any) => ({ createAppointment: appointmentFixture() }));
    server.use(mockOperation(CreateAppointmentDocument, booked));
    const dialog = await open();
    await choose(dialog);
    await userEvent.click(await within(dialog).findByRole('button', { name: /11:00/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book appointment' }));
    expect(await screen.findByText(/Biscuit booked for/)).toBeInTheDocument();
    expect(booked.mock.calls[0]![0].input).toMatchObject({
      vetId: V,
      startTime: '2026-11-30T00:00:00.000Z',
      endTime: '2026-11-30T00:30:00.000Z',
      reason: null,
    });
    expect(address()).not.toContain('new=');
  });

  it('shows a server conflict beside the time', async () => {
    useVet();
    server.use(
      mockFailure(CreateAppointmentDocument, {
        message: 'x',
        code: 'VALIDATION_ERROR',
        validationErrors: [
          { field: 'startTime', message: 'This vet already has an appointment at that time.' },
        ],
      }),
    );
    const dialog = await open();
    await choose(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book appointment' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Start time')).toHaveAccessibleDescription(
        'This vet already has an appointment at that time.',
      ),
    );
  });

  it('repeats a visit', async () => {
    useVet();
    const booked = vi.fn((_: any) => ({ createAppointment: appointmentFixture() }));
    server.use(mockOperation(CreateAppointmentDocument, booked));
    const dialog = await open();
    await choose(dialog);
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Repeat this appointment' }),
    );
    await userEvent.clear(within(dialog).getByLabelText('Visits in total'));
    await userEvent.type(within(dialog).getByLabelText('Visits in total'), '4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book appointment' }));
    await waitFor(() =>
      expect(booked.mock.calls[0]?.[0].input.recurrence).toEqual({
        unit: 'week',
        interval: 2,
        count: 4,
      }),
    );
  });
});

describe('appointment panel', () => {
  beforeEach(() => visit('/calendar/appointment/a1?view=day'));

  it('shows details and closes back to the same calendar', async () => {
    server.use(
      mockOperation(AppointmentDocument, () => detail({ source: 'portal', seriesId: 's1' })),
    );
    renderScreen(<AppointmentPanel id="a1" />);
    expect(await screen.findByText('Booked online')).toBeInTheDocument();
    expect(screen.getByText('Allergic to Penicillin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(address()).toBe('/calendar?view=day');
  });

  it('moves by form, for keyboard and touch', async () => {
    const moved = vi.fn((_: any) => ({ rescheduleAppointment: appointmentFixture() }));
    server.use(
      mockOperation(AppointmentDocument, () => detail()),
      mockOperation(RescheduleAppointmentDocument, moved),
    );
    renderScreen(<AppointmentPanel id="a1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Move' }));
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '15:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Move appointment' }));
    await waitFor(() =>
      expect(moved.mock.calls[0]?.[0].newSlot).toMatchObject({
        startTime: '2026-11-30T04:00:00.000Z',
        endTime: '2026-11-30T04:30:00.000Z',
      }),
    );
  });

  it('cancels with a reason after confirming', async () => {
    const cancelled = vi.fn(() => ({
      cancelAppointment: appointmentFixture({ status: 'cancelled' }),
    }));
    server.use(
      mockOperation(AppointmentDocument, () => detail()),
      mockOperation(CancelAppointmentDocument, cancelled),
    );
    renderScreen(<AppointmentPanel id="a1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel appointment' }));
    const dialog = screen.getByRole('dialog', { name: 'Cancel this appointment?' });
    await userEvent.type(within(dialog).getByRole('textbox'), 'Away');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel appointment' }));
    expect(await screen.findByText(/Appointment cancelled/)).toBeInTheDocument();
    expect(cancelled).toHaveBeenCalledWith({ id: 'a1', reason: 'Away' });
  });

  it('marks a no-show once the time has passed', async () => {
    const marked = vi.fn(() => ({ updateAppointmentStatus: appointmentFixture() }));
    server.use(
      mockOperation(AppointmentDocument, () => detail({ startTime: '2020-01-01T00:00:00Z' })),
      mockOperation(UpdateAppointmentStatusDocument, marked),
    );
    renderScreen(<AppointmentPanel id="a1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Did not arrive' }));
    await waitFor(() => expect(marked).toHaveBeenCalledWith({ id: 'a1', status: 'no_show' }));
  });

  it('invoices a finished visit and shows its notes', async () => {
    server.use(
      mockOperation(AppointmentDocument, () =>
        detail({
          status: 'completed',
          medicalRecord: {
            id: 'r',
            notes: 'Fine',
            diagnosis: 'Healthy',
            visitSummary: null,
            treatments: [{ id: 't', name: 'C5' }],
          },
        }),
      ),
      mockOperation(GenerateInvoiceDocument, () => ({ generateInvoice: invoiceFixture() })),
    );
    renderScreen(<AppointmentPanel id="a1" />);
    expect(await screen.findByText('Healthy')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create invoice' }));
    expect(await screen.findByText('Invoice INV-00001 created.')).toBeInTheDocument();
  });

  it('says when an appointment is gone or off limits', async () => {
    server.use(mockFailure(AppointmentDocument, { message: 'x', code: 'NOT_FOUND' }));
    const { unmount } = renderScreen(<AppointmentPanel id="a1" />);
    expect(await screen.findByText('We could not find that')).toBeInTheDocument();
    unmount();
    server.use(mockFailure(AppointmentDocument, { message: 'No access.', code: 'FORBIDDEN' }));
    renderScreen(<AppointmentPanel id="a1" />);
    expect(await screen.findByText('You do not have access to this')).toBeInTheDocument();
  });
});
