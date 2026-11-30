import {
  AddWalkInDocument,
  AppointmentsDocument,
  BillingSummaryDocument,
  PatientsDocument,
  RemoveWalkInDocument,
  StartWalkInDocument,
  UpdateAppointmentStatusDocument,
  VaccinationsDueDocument,
  VetsDocument,
  WalkInsDocument,
} from '@vetos/graphql-schema';
import {
  appointmentFixture,
  connection,
  mockFailure,
  mockOperation,
  patientFixture,
} from '@vetos/graphql-schema/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '../../../test/render';
import { server } from '../../../test/server';
import { TodayScreen } from './today-screen';

const walkIn = {
  id: 'w1',
  reason: 'Limping',
  priority: 'urgent',
  arrivedAt: new Date().toISOString(),
  position: 1,
  patient: { id: 'p2', name: 'Ziggy', species: 'dog' as const, owner: { fullName: 'Tom' } },
};
const P = '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f';
let status: 'confirmed' | 'checked_in' = 'confirmed';

beforeEach(() => {
  status = 'confirmed';
  server.use(
    mockOperation(AppointmentsDocument, () => ({
      appointments: connection([
        appointmentFixture({ status }),
        appointmentFixture({
          id: 'a2',
          patient: { ...patientFixture({ id: 'p3', name: 'Miso', allergies: [] }), owner: null },
          vet: { id: 'v2', fullName: 'Dr Amara', role: 'vet' },
        }),
      ]),
    })),
    mockOperation(BillingSummaryDocument, () => ({
      billingSummary: {
        outstandingCents: 1,
        overdueCents: 5000,
        overdueCount: 2,
        collectedTodayCents: 12_300,
        needsReviewCount: 0,
      },
    })),
    mockOperation(WalkInsDocument, () => ({ walkIns: [walkIn] })),
    mockOperation(VetsDocument, () => ({
      vets: [{ id: 'v1', fullName: 'Dr James', role: 'vet' }],
    })),
    mockOperation(VaccinationsDueDocument, () => ({
      vaccinationsDue: [
        {
          id: 'x',
          vaccine: 'C5',
          dueOn: '2020-01-01',
          patient: {
            id: 'p1',
            name: 'Biscuit',
            species: 'dog' as const,
            owner: { fullName: 'David', phone: null },
          },
        },
      ],
    })),
  );
});

describe('Today', () => {
  it('shows the schedule, allergies, money and what is due', async () => {
    renderScreen(<TodayScreen today="2026-11-30" />);
    expect(await screen.findByRole('article', { name: /Biscuit/ })).toHaveTextContent(
      'Allergic to Penicillin',
    );
    expect(await screen.findByText('$123.00')).toBeInTheDocument();
    expect(screen.getByText('2 invoices')).toBeInTheDocument();
    expect(await screen.findByText('Overdue', { selector: 'span' })).toBeInTheDocument();
  });

  it('moves a visit on in one click and shows it at once', async () => {
    let finish: () => void = () => undefined;
    server.use(
      mockOperation(UpdateAppointmentStatusDocument, async () => {
        await new Promise<void>((r) => (finish = r));
        status = 'checked_in';
        return { updateAppointmentStatus: appointmentFixture({ status: 'checked_in' }) };
      }),
    );
    renderScreen(<TodayScreen today="2026-11-30" />, 'receptionist');
    const card = await screen.findByRole('article', { name: /Biscuit/ });
    await userEvent.click(within(card).getByRole('button', { name: 'Check in' }));
    expect(await within(card).findByText('Checked in')).toBeInTheDocument();
    finish();
    expect(await within(card).findByRole('button', { name: 'Start visit' })).toBeInTheDocument();
  });

  it('puts the status back when the server refuses', async () => {
    server.use(
      mockFailure(UpdateAppointmentStatusDocument, {
        message: 'Already cancelled.',
        code: 'VALIDATION_ERROR',
      }),
    );
    renderScreen(<TodayScreen today="2026-11-30" />);
    const card = await screen.findByRole('article', { name: /Biscuit/ });
    await userEvent.click(within(card).getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('Already cancelled.')).toBeInTheDocument();
    expect(await within(card).findByText('Confirmed')).toBeInTheDocument();
  });

  it('opens on a vet’s own list', async () => {
    renderScreen(<TodayScreen today="2026-11-30" />, 'vet');
    expect(await screen.findByRole('article', { name: /Biscuit/ })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /Miso/ })).toBeNull();
    expect(screen.queryByText('Collected today')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(screen.getByRole('article', { name: /Miso/ })).toBeInTheDocument();
  });

  it('explains a failure and recovers', async () => {
    server.use(mockFailure(AppointmentsDocument, 'network'));
    renderScreen(<TodayScreen today="2026-11-30" />);
    expect(await screen.findByText('This could not be loaded')).toBeInTheDocument();
    server.use(mockOperation(AppointmentsDocument, () => ({ appointments: connection([]) })));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No appointments today')).toBeInTheDocument();
  });
});

describe('walk-ins', () => {
  it('adds one through search, validating first', async () => {
    const added = vi.fn(() => ({ addWalkIn: { id: 'w2', position: 2 } }));
    server.use(
      mockOperation(PatientsDocument, () => ({
        patients: connection([
          {
            ...patientFixture({ id: P }),
            owner: { id: 'o1', fullName: 'David Marsh', phone: null },
          },
        ]),
      })),
      mockOperation(AddWalkInDocument, added),
    );
    renderScreen(<TodayScreen today="2026-11-30" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add walk-in' }));
    const dialog = screen.getByRole('dialog', { name: 'Add walk-in' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to queue' }));
    expect(await within(dialog).findByText('Choose a patient.')).toBeInTheDocument();
    expect(within(dialog).getByText('Reason is required.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('searchbox', { name: 'Patient' }), 'bis');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Biscuit/ }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Fit');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Emergency' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to queue' }));
    expect(await screen.findByText('Added to the queue at number 2.')).toBeInTheDocument();
    expect(added).toHaveBeenCalledWith({
      input: { patientId: P, reason: 'Fit', priority: 'emergency' },
    });
  });

  it('starts and dismisses', async () => {
    server.use(
      mockOperation(StartWalkInDocument, () => ({ startWalkIn: { id: 'a9' } })),
      mockOperation(RemoveWalkInDocument, () => ({ removeWalkIn: true })),
    );
    renderScreen(<TodayScreen today="2026-11-30" />);
    await userEvent.click(await screen.findByRole('button', { name: 'See now' }));
    const dialog = screen.getByRole('dialog', { name: 'Who will see Ziggy?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check in' }));
    expect(await within(dialog).findByText('Choose a vet.')).toBeInTheDocument();
    await within(dialog).findByRole('option', { name: 'Dr James' });
    await userEvent.selectOptions(within(dialog).getByRole('combobox'), 'v1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('Ziggy is checked in.')).toBeInTheDocument();
    server.use(mockOperation(WalkInsDocument, () => ({ walkIns: [] })));
    await userEvent.click(screen.getByRole('button', { name: 'Left' }));
    await waitFor(() => expect(screen.getByText('Nobody is waiting.')).toBeInTheDocument());
  });
});
