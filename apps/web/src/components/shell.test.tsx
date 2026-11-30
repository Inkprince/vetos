import { ROLE_PERMISSIONS, type Role } from '@vetos/auth';
import { MessageThreadsDocument, NotificationsDocument } from '@vetos/graphql-schema';
import { connection, mockOperation } from '@vetos/graphql-schema/testing';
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
  navFor((p) => ROLE_PERMISSIONS[role].includes(p), clinic, 0).flatMap((s) =>
    s.items.map((i) => i.label),
  );

describe('navigation by role', () => {
  it('offers only what each role can open', () => {
    expect(labels('receptionist')).toEqual([
      'Today',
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

  it('finds a patient from any page', async () => {
    renderScreen(<Shell clinics={[]}>x</Shell>);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a patient' }), ' bis {Enter}');
    expect(address()).toBe('/patients?q=bis');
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
