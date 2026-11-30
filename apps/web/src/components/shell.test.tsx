import { ROLE_PERMISSIONS, type Role } from '@vetos/auth';
import {
  AppointmentsDocument,
  InvoicesDocument,
  MessageThreadsDocument,
  NotificationsDocument,
  PatientsDocument,
  WalkInsDocument,
} from '@vetos/graphql-schema';
import {
  appointmentFixture,
  connection,
  mockOperation,
  patientFixture,
} from '@vetos/graphql-schema/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { address } from '../../test/navigation';
import { renderScreen } from '../../test/render';
import { server } from '../../test/server';
import ErrorPage from '../app/error';
import { Shell, navFor } from './shell';

const labels = (role: Role, clinic = true) =>
  navFor((p) => ROLE_PERMISSIONS[role].includes(p), clinic, {
    unread: 0,
    waiting: 0,
    emergencies: 0,
  }).flatMap((s) => s.items.map((i) => i.label));

describe('navigation by role', () => {
  it('offers only what each role can open', () => {
    expect(labels('receptionist')).toEqual([
      'Today',
      'Waiting room',
      'Calendar',
      'Patients',
      'Billing',
      'Messages',
      'Roster',
      'My notifications',
      'My sign-ins',
    ]);
    expect(labels('vet')).toContain('Treatment templates');
    expect(labels('nurse')).not.toContain('Treatment templates');
    expect(labels('clinic_admin')).not.toContain('Group dashboard');
    expect(labels('group_admin', false)).toEqual([
      'Group dashboard',
      'Clinics',
      'Group policies',
      'My sign-ins',
    ]);
    expect(labels('super_admin', false)).toContain('Organisations');
  });
});

describe('Shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.cookie = 'vetos_web_csrf=tok';
    server.use(
      mockOperation(NotificationsDocument, () => ({
        unreadNotificationCount: 4,
        notifications: connection([]),
      })),
      mockOperation(MessageThreadsDocument, () => ({
        messageThreads: connection([
          { id: 't', subject: 's', lastMessageAt: '', unreadCount: 3, owner: null },
        ]),
      })),
      mockOperation(AppointmentsDocument, () => ({
        appointments: connection([
          appointmentFixture({ id: 'a1', status: 'checked_in' }),
          appointmentFixture({
            id: 'a2',
            status: 'confirmed',
            vet: { id: 'v2', fullName: 'Dr Amara', role: 'vet' },
            patient: { ...patientFixture({ id: 'p3', name: 'Miso' }), owner: null },
          }),
        ]),
      })),
      mockOperation(WalkInsDocument, () => ({
        walkIns: [
          {
            id: 'w1',
            reason: 'Collapsed',
            priority: 'emergency',
            arrivedAt: new Date().toISOString(),
            position: 1,
            patient: null,
          },
        ],
      })),
    );
  });

  it('shows unread counts, who is signed in and where', async () => {
    renderScreen(<Shell clinics={[{ id: 'c1', name: 'Bondi' }]}>content</Shell>);
    expect(
      await screen.findByRole('link', { name: /Notifications\s*4 unread/ }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Messages\s*3 unread/ })).toBeInTheDocument();
    expect(screen.getByText('Clinic admin, Bondi Harbour Vets')).toBeInTheDocument();
    expect(screen.queryByLabelText('Clinic')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' }).closest('form')).toHaveAttribute(
      'action',
      '/api/auth/logout',
    );
    await waitFor(() =>
      expect(document.querySelector<HTMLInputElement>('input[name="csrf"]')!.value).toBe('tok'),
    );
  });

  it('shows who is waiting and the next visit on every page', async () => {
    renderScreen(<Shell clinics={[]}>x</Shell>);
    const queue = await screen.findByRole('link', { name: /Waiting room\s*2 waiting/ });
    expect(queue).toHaveAttribute('href', '/queue');
    expect(screen.getByRole('link', { name: /Miso/ })).toHaveAttribute('href', '/patients/p3');
  });

  it('shows a vet only their own next visit', async () => {
    renderScreen(<Shell clinics={[]}>x</Shell>, 'vet');
    await screen.findByRole('link', { name: /2 waiting/ });
    expect(screen.queryByRole('link', { name: /Miso/ })).toBeNull();
  });

  it('keeps settings folded until asked, and remembers', async () => {
    const { unmount } = renderScreen(<Shell clinics={[]}>x</Shell>);
    const group = screen.getByRole('button', { name: 'Settings' });
    expect(screen.queryByRole('link', { name: 'Price list' })).toBeNull();
    await userEvent.click(group);
    expect(screen.getByRole('link', { name: 'Price list' })).toBeInTheDocument();
    unmount();
    renderScreen(<Shell clinics={[]}>x</Shell>);
    expect(await screen.findByRole('link', { name: 'Price list' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByRole('link', { name: 'Price list' })).toBeNull();
  });

  it('finds a patient, an invoice or a page from anywhere', async () => {
    server.use(
      mockOperation(PatientsDocument, () => ({
        patients: connection([
          { ...patientFixture({ id: 'p1' }), owner: { id: 'o', fullName: 'David', phone: null } },
        ]),
      })),
      mockOperation(InvoicesDocument, () => ({ invoices: connection([]) })),
    );
    renderScreen(<Shell clinics={[]}>x</Shell>);
    await userEvent.keyboard('{Control>}k{/Control}');
    const field = screen.getByRole('combobox', { name: 'Find a patient or page' });
    expect(screen.getByRole('option', { name: /Today/ })).toBeInTheDocument();
    await userEvent.type(field, 'bis');
    expect(await screen.findByRole('option', { name: /Biscuit.*David/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await userEvent.keyboard('{Enter}');
    expect(address()).toBe('/patients/p1');
    expect(screen.queryByRole('combobox', { name: 'Find a patient or page' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /Find a patient or page/ }));
    await userEvent.type(screen.getByRole('combobox', { name: /Find/ }), 'roster');
    await userEvent.click(await screen.findByRole('option', { name: /Roster/ }));
    expect(address()).toBe('/roster');
  });

  it('offers a group admin pages only, and searches nothing', async () => {
    renderScreen(<Shell clinics={[]}>x</Shell>, 'group_admin', { tenantId: null });
    await userEvent.click(screen.getByRole('button', { name: /Find a page/ }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Find a page' }), 'polic');
    expect(screen.getByRole('option', { name: /Group policies/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull();
  });

  it('switches clinic with a full reload, and says when it cannot', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    let csrf: string | null = null;
    server.use(
      http.post('*/api/auth/clinic', ({ request }) => {
        csrf = request.headers.get('x-csrf-token');
        return HttpResponse.json({ ok: true });
      }),
    );
    renderScreen(
      <Shell
        clinics={[
          { id: 'c1', name: 'Bondi' },
          { id: 'c2', name: 'Perth' },
        ]}
      >
        x
      </Shell>,
      'group_admin',
    );
    await userEvent.selectOptions(screen.getByLabelText('Clinic'), 'c2');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(csrf).toBe('tok');
    vi.unstubAllGlobals();
    server.use(http.post('*/api/auth/clinic', () => new HttpResponse(null, { status: 403 })));
    renderScreen(
      <Shell
        clinics={[
          { id: 'c1', name: 'Bondi' },
          { id: 'c2', name: 'Perth' },
        ]}
      >
        x
      </Shell>,
      'vet',
    );
    await userEvent.selectOptions(screen.getAllByLabelText('Clinic')[1]!, 'c2');
    expect(await screen.findByText(/could not be changed/)).toBeInTheDocument();
  });
});

describe('error page', () => {
  it('offers a retry and a reference', async () => {
    const reset = vi.fn();
    renderScreen(
      <ErrorPage error={Object.assign(new Error('x'), { digest: '42' })} reset={reset} />,
    );
    expect(screen.getByText(/reference 42/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledOnce();
  });
});
