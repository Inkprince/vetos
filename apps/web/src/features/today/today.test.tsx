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
import { address, resetNavigation } from '../../../test/navigation';
import { renderScreen } from '../../../test/render';
import { server } from '../../../test/server';
import { QueueScreen } from './queue-screen';
import { TodayScreen } from './today-screen';
import { firstName, greeting, headline, nextVisit } from './waiting-room';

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
  resetNavigation();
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
    expect(
      await screen.findByRole('link', {
        name: /Billing.*\$123\.00 collected today, \$50\.00 overdue/,
      }),
    ).toHaveAttribute('href', '/billing');
    expect(await screen.findByRole('link', { name: /Vaccinations.*1 due/ })).toBeInTheDocument();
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
    // It moves to the group it now belongs to, and focus goes with it.
    const now = within(await screen.findByRole('region', { name: 'In the clinic now' }));
    const there = now.getByRole('article', { name: /Biscuit/ });
    expect(within(there).getByText('Checked in')).toBeInTheDocument();
    expect(there.closest('li')).toHaveFocus();
    finish();
    expect(await within(there).findByRole('button', { name: 'Start visit' })).toBeInTheDocument();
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
    expect(screen.queryByRole('link', { name: /Billing/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Messages/ })).toHaveAttribute('href', '/messages');
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(screen.getByRole('article', { name: /Miso/ })).toBeInTheDocument();
  });

  it('leads with whoever is waiting, walk-ins included', async () => {
    renderScreen(<TodayScreen today="2026-11-30" />);
    expect(await screen.findByText('1 animal is waiting')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Waiting room.*1 waiting/ })).toHaveAttribute(
      'href',
      '/queue',
    );
    expect(screen.getByRole('progressbar', { name: 'Visits finished' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
  });

  it('filters the day to one stage, kept in the address', async () => {
    renderScreen(<TodayScreen today="2026-11-30" />);
    await screen.findByRole('article', { name: /Biscuit/ });
    await userEvent.click(screen.getByRole('button', { name: /Finished/ }));
    expect(address()).toBe('/?stage=done');
    expect(screen.getByText('No visits here right now')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show every visit' }));
    expect(address()).toBe('/');
    expect(screen.getByRole('article', { name: /Biscuit/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Still to come/ }));
    expect(screen.getByRole('button', { name: /Still to come/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: /Still to come/ }));
    expect(address()).toBe('/');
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

describe('the waiting room page', () => {
  it('checks a walk-in in without leaving the row', async () => {
    const started = vi.fn(() => ({ startWalkIn: { id: 'a9' } }));
    server.use(mockOperation(StartWalkInDocument, started));
    renderScreen(<QueueScreen today="2026-11-30" />);
    const row = within(await screen.findByRole('region', { name: 'Walk-ins' }));
    expect(row.getByRole('link', { name: 'Ziggy' })).toHaveAttribute('href', '/patients/p2');
    expect(row.getByText('Urgent')).toBeInTheDocument();
    await userEvent.click(row.getByRole('button', { name: 'Check in' }));
    expect(row.getByText('Choose a vet first.')).toBeInTheDocument();
    await row.findByRole('option', { name: 'Dr James' });
    await userEvent.selectOptions(row.getByLabelText('Vet for Ziggy'), 'v1');
    expect(row.queryByText('Choose a vet first.')).toBeNull();
    await userEvent.click(row.getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('Ziggy is checked in.')).toBeInTheDocument();
    expect(started).toHaveBeenCalledWith({ id: 'w1', vetId: 'v1' });
    expect(screen.getByText('Nobody with a booking is waiting.')).toBeInTheDocument();
  });

  it('says why a walk-in could not be checked in or removed', async () => {
    server.use(
      mockFailure(StartWalkInDocument, { message: 'That vet is away.', code: 'VALIDATION_ERROR' }),
      mockFailure(RemoveWalkInDocument, { message: 'Already seen.', code: 'VALIDATION_ERROR' }),
    );
    renderScreen(<QueueScreen today="2026-11-30" />);
    await screen.findByRole('option', { name: 'Dr James' });
    await userEvent.selectOptions(screen.getByLabelText('Vet for Ziggy'), 'v1');
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('That vet is away.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ziggy left' }));
    expect(await screen.findByText('Already seen.')).toBeInTheDocument();
  });

  it('lists booked visits that have arrived', async () => {
    status = 'checked_in';
    renderScreen(<QueueScreen today="2026-11-30" />);
    const arrived = within(
      await screen.findByRole('region', { name: 'Checked in for a booked visit' }),
    );
    expect(await arrived.findByRole('link', { name: 'Biscuit' })).toBeInTheDocument();
    expect(arrived.getByRole('button', { name: 'Start visit' })).toBeInTheDocument();
  });

  it('is calm when nobody is waiting, and can still add someone', async () => {
    server.use(mockOperation(WalkInsDocument, () => ({ walkIns: [] })));
    renderScreen(<QueueScreen today="2026-11-30" />);
    expect(await screen.findByText('Nobody is waiting')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add walk-in' }));
    expect(screen.getByRole('dialog', { name: 'Add walk-in' })).toBeInTheDocument();
  });
});

describe('what the desk says', () => {
  const visit = (over: Parameters<typeof appointmentFixture>[0]) => appointmentFixture(over);
  const say = (
    day: Partial<Parameters<typeof headline>[0]>,
    next: Parameters<typeof headline>[1] = null,
  ) => headline({ emergencies: 0, waiting: 0, visits: [], ...day }, next, () => '1:30 pm');

  it('puts the most pressing thing first', () => {
    expect(say({ emergencies: 1, waiting: 4 })).toBe('1 emergency is waiting');
    expect(say({ emergencies: 2, waiting: 4 })).toBe('2 emergencies are waiting');
    expect(say({ waiting: 3 })).toBe('3 animals are waiting');
    expect(say({}, visit({}))).toBe('Biscuit is next at 1:30 pm');
    expect(say({ visits: [visit({ status: 'in_progress' })] })).toBe('The last visit is under way');
    expect(say({ visits: [visit({ status: 'completed' })] })).toBe('Every visit is finished');
    expect(say({})).toBe('Nothing is booked today');
  });

  it('finds the earliest visit still to come, for one vet or all', () => {
    const late = visit({ id: 'late', status: 'scheduled', startTime: '2026-11-30T03:00:00Z' });
    const early = visit({ id: 'early', status: 'confirmed', startTime: '2026-11-30T01:00:00Z' });
    const done = visit({ id: 'done', status: 'completed', startTime: '2026-11-30T00:00:00Z' });
    expect(nextVisit([late, done, early])?.id).toBe('early');
    expect(nextVisit([late], 'someone-else')).toBeNull();
  });

  it('greets people by first name and the time of day', () => {
    expect([8, 12, 17, 18].map(greeting)).toEqual([
      'Good morning',
      'Good afternoon',
      'Good afternoon',
      'Good evening',
    ]);
    expect(firstName('Dr James Whitlock')).toBe('James');
    expect(firstName('Sarah Lindqvist')).toBe('Sarah');
    expect(firstName('Dr')).toBe('Dr');
    expect(firstName('')).toBe('');
  });
});
