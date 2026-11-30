import {
  ActivateClinicDocument,
  AddUnavailabilityDocument,
  AuditLogsDocument,
  ClinicDashboardDocument,
  ClinicSettingsDocument,
  CreateClinicDocument,
  CreateOrganisationDocument,
  CreateShiftDocument,
  CreateStaffDocument,
  DeleteShiftDocument,
  DeleteTreatmentTemplateDocument,
  DismissDeadLetterDocument,
  GroupDashboardDocument,
  GroupOverviewDocument,
  JobMonitorDocument,
  MarkNotificationsReadDocument,
  MarkThreadReadDocument,
  MeDocument,
  MessageThreadDocument,
  MessageThreadsDocument,
  MySessionsDocument,
  NotificationPreferencesDocument,
  NotificationsDocument,
  OrganisationsDocument,
  OwnersDocument,
  RemoveUnavailabilityDocument,
  ReportExportsDocument,
  RequestReportDocument,
  RetryDeadLetterDocument,
  RevokeOtherSessionsDocument,
  RosterDocument,
  SaveServiceItemDocument,
  SaveTreatmentTemplateDocument,
  SendMessageDocument,
  ServiceItemsDocument,
  SetNotificationPreferenceDocument,
  SetStaffActiveDocument,
  StaffDocument,
  SuspendClinicDocument,
  TreatmentTemplatesDocument,
  UpdateClinicDocument,
  UpdateClinicSettingsDocument,
  UpdateGroupSettingsDocument,
  UpdateStaffDocument,
} from '@vetos/graphql-schema';
import { connection, mockFailure, mockOperation } from '@vetos/graphql-schema/testing';
import { DEFAULT_SETTINGS } from '@vetos/utils';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { address, visit } from '../../test/navigation';
import { renderScreen } from '../../test/render';
import { server } from '../../test/server';
import { ClinicsScreen } from './group/clinics-screen';
import { GroupScreen } from './group/group-screen';
import { PlatformScreen } from './group/platform-screen';
import { PoliciesScreen } from './group/policies-screen';
import { MessagesScreen } from './messages/messages-screen';
import { ThreadScreen } from './messages/thread-screen';
import { NotificationsScreen } from './notifications/notifications-screen';
import { ReportsScreen, dollars } from './reports/reports-screen';
import { RosterScreen } from './roster/roster-screen';
import { AuditScreen, describeDiff } from './settings/audit-screen';
import { ClinicSettingsScreen } from './settings/clinic-settings-screen';
import { JobsScreen } from './settings/jobs-screen';
import { NotificationSettingsScreen } from './settings/notification-settings-screen';
import { PricesScreen } from './settings/prices-screen';
import { SecurityScreen, describeDevice } from './settings/security-screen';
import { StaffScreen } from './settings/staff-screen';
import { TemplatesScreen } from './settings/templates-screen';

const U = '31000000-0000-4000-8000-000000000001';
const daily = [
  { date: '2026-11-29', appointments: 2, revenueCents: 10_000 },
  { date: '2026-11-30', appointments: 4, revenueCents: 250_000 },
];

describe('messages', () => {
  const thread = {
    id: 't1',
    subject: 'Limp',
    lastMessageAt: '2026-11-30T00:00:00Z',
    unreadCount: 2,
    owner: { id: U, fullName: 'David Marsh' },
  };

  it('lists and composes', async () => {
    const sent = vi.fn((_: any) => ({ sendMessage: { id: 't9' } }));
    server.use(
      mockOperation(MessageThreadsDocument, () => ({ messageThreads: connection([thread]) })),
      mockOperation(OwnersDocument, () => ({
        owners: {
          totalCount: 1,
          edges: [{ node: { id: U, fullName: 'David Marsh', email: null, phone: null } }],
        },
      })),
      mockOperation(SendMessageDocument, sent),
    );
    renderScreen(<MessagesScreen />);
    expect(await screen.findByText('2 new')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New message' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('searchbox', { name: 'To' }), 'dav');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'David Marsh' }));
    await userEvent.type(within(dialog).getByLabelText('Subject'), 'Results');
    await userEvent.type(within(dialog).getByLabelText('Message'), 'All clear');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(address()).toBe('/messages/t9'));
    expect(sent.mock.calls[0]![0].input).toMatchObject({
      ownerId: U,
      subject: 'Results',
      body: 'All clear',
    });
  });

  it('marks a conversation read and replies', async () => {
    const read = vi.fn(() => ({ markThreadRead: true }));
    const T = '60000000-0000-4000-8000-000000000001';
    server.use(
      mockOperation(MessageThreadDocument, () => ({
        messageThread: {
          id: T,
          subject: 'Limp',
          owner: { id: U, fullName: 'David' },
          messages: [
            {
              id: 'm1',
              body: 'He limps',
              fromOwner: true,
              senderName: 'David',
              createdAt: '2026-11-30T00:00:00Z',
            },
          ],
        },
      })),
      mockOperation(MarkThreadReadDocument, read),
      mockOperation(SendMessageDocument, () => ({ sendMessage: { id: T } })),
    );
    renderScreen(<ThreadScreen id={T} />);
    expect(await screen.findByText('He limps')).toBeInTheDocument();
    await waitFor(() => expect(read).toHaveBeenCalledWith({ id: T }));
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Message is required.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Reply'), 'Bring him in');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(screen.getByLabelText('Reply')).toHaveValue(''));
  });
});

describe('notifications', () => {
  it('reads all and links onward', async () => {
    const read = vi.fn(() => ({ markNotificationsRead: 1 }));
    server.use(
      mockOperation(NotificationsDocument, () => ({
        unreadNotificationCount: 1,
        notifications: connection([
          {
            id: 'n',
            type: 'x',
            title: 'Report ready',
            body: 'b',
            link: '/billing',
            createdAt: '2026-11-30T00:00:00Z',
            readAt: null,
          },
        ]),
      })),
      mockOperation(MarkNotificationsReadDocument, read),
    );
    renderScreen(<NotificationsScreen />);
    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href', '/billing');
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(read).toHaveBeenCalled());
  });

  it('saves preferences at once and restores them on failure', async () => {
    server.use(
      mockOperation(NotificationPreferencesDocument, () => ({
        notificationPreferences: [{ type: 'task_overdue', channels: ['in_app'] }],
      })),
      mockFailure(SetNotificationPreferenceDocument, {
        message: 'Not saved.',
        code: 'INTERNAL_ERROR',
      }),
    );
    renderScreen(<NotificationSettingsScreen />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Email' }));
    expect(await screen.findByText('Not saved.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Email' })).not.toBeChecked();
  });
});

describe('roster', () => {
  beforeEach(() => {
    visit('/roster?week=2026-11-30');
    server.use(
      mockOperation(RosterDocument, () => ({
        shifts: [
          {
            id: 's1',
            userId: U,
            userName: 'Dr James',
            role: 'vet',
            startTime: '2026-11-29T22:00:00Z',
            endTime: '2026-11-30T06:00:00Z',
            notes: null,
          },
        ],
        unavailability: [
          {
            id: 'l1',
            userId: 'v1',
            userName: 'Noah',
            fromDate: '2026-12-01',
            toDate: '2026-12-01',
            reason: 'Study',
          },
        ],
      })),
      mockOperation(StaffDocument, () => ({
        staff: [
          {
            id: U,
            fullName: 'Dr James',
            role: 'vet',
            email: null,
            active: true,
            title: null,
            qualifications: [],
            shiftPreferences: null,
            lastLoginAt: null,
            assignedClinicIds: [],
          },
        ],
      })),
    );
  });

  it('shows the week, adds and removes shifts', async () => {
    const created = vi.fn((_: any) => ({ createShift: { id: 'n' } }));
    const deleted = vi.fn(() => ({ deleteShift: true }));
    server.use(
      mockOperation(CreateShiftDocument, created),
      mockOperation(DeleteShiftDocument, deleted),
    );
    renderScreen(<RosterScreen />);
    expect(await screen.findByText('Dr James')).toBeInTheDocument();
    expect(screen.getByText('Noah on leave')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add shift' }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Dr James' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add shift' }));
    expect(await within(dialog).findByText('Choose a person.')).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText('Person'), U);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add shift' }));
    expect(await screen.findByText('Shift added.')).toBeInTheDocument();
    expect(created.mock.calls[0]![0].input).toMatchObject({ userId: U, startTime: '08:00' });
    await userEvent.click(screen.getByRole('button', { name: /Remove Dr James/ }));
    await waitFor(() => expect(deleted).toHaveBeenCalledWith({ id: 's1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(address()).toContain('week=2026-12-07');
  });

  it('lets a vet add and remove only their own leave', async () => {
    server.use(
      mockOperation(AddUnavailabilityDocument, () => ({ addUnavailability: { id: 'n' } })),
      mockOperation(RemoveUnavailabilityDocument, () => ({ removeUnavailability: true })),
    );
    renderScreen(<RosterScreen />, 'vet', { userId: U });
    await screen.findByText('Dr James');
    expect(screen.queryByRole('button', { name: 'Add shift' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove Noah/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add leave' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Add leave' }),
    );
    expect(await screen.findByText(/Leave added/)).toBeInTheDocument();
  });
});

describe('reports', () => {
  beforeEach(() => {
    server.use(
      mockOperation(ClinicDashboardDocument, () => ({
        clinicDashboard: {
          appointments: 158,
          completed: 149,
          revenueCents: 1_732_885,
          noShowRate: 0.06,
          averageConsultMinutes: 20.4,
          daily,
          byType: [{ name: 'dental', count: 3 }],
          staff: [
            {
              userId: U,
              name: 'Dr James',
              rosteredMinutes: 600,
              bookedMinutes: 300,
              utilisation: 0.5,
            },
          ],
        },
      })),
      mockOperation(ReportExportsDocument, () => ({
        reportExports: [
          {
            id: '1',
            kind: 'revenue',
            format: 'csv',
            params: {},
            status: 'ready',
            error: null,
            createdAt: '2026-11-30T00:00:00Z',
            downloadUrl: 'https://files/r',
          },
          {
            id: '2',
            kind: 'custom',
            format: 'pdf',
            params: {},
            status: 'failed',
            error: 'Try again',
            createdAt: '2026-11-30T00:00:00Z',
            downloadUrl: null,
          },
          {
            id: '3',
            kind: 'revenue',
            format: 'pdf',
            params: {},
            status: 'queued',
            error: null,
            createdAt: '2026-11-30T00:00:00Z',
            downloadUrl: null,
          },
        ],
      })),
    );
  });

  it('shows figures, charts and utilisation for the chosen range', async () => {
    renderScreen(<ReportsScreen />);
    expect(await screen.findByText('$17,328.85')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Revenue by day/ })).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Dr James' })).toHaveAttribute(
      'aria-valuetext',
      '50% of 10 hours',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(address()).toMatch(/from=.*to=/);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2099-01-01' } });
    expect(
      await screen.findByText('End date must be on or after the start date.'),
    ).toBeInTheDocument();
  });

  it('exports and lists results', async () => {
    const asked = vi.fn((_: any) => ({ requestReport: { id: 'x', status: 'queued' } }));
    server.use(mockOperation(RequestReportDocument, asked));
    renderScreen(<ReportsScreen />);
    expect(await screen.findByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      'https://files/r',
    );
    expect(screen.getByText('Try again')).toBeInTheDocument();
    expect(screen.getByText('Preparing')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'pdf');
    await userEvent.click(screen.getByRole('button', { name: /^Export/ }));
    expect(await screen.findByText(/Report started/)).toBeInTheDocument();
    expect(asked.mock.calls[0]![0].input).toMatchObject({ kind: 'revenue', format: 'pdf' });
  });

  it('abbreviates axis money', () =>
    expect([dollars(150_000), dollars(5_000)]).toEqual(['$1.5K', '$50']));
});

describe('group', () => {
  const clinic = (id: string, name: string) => ({
    clinicId: id,
    name,
    appointments: 10,
    revenueCents: 100_000,
    outstandingCents: 500,
    noShowRate: 0.1,
    utilisation: 0.4,
    patientsPerStaff: 2.5,
    recordCompliance: 0.98,
  });

  it('compares clinics and drops the ones left out', async () => {
    server.use(
      mockOperation(GroupDashboardDocument, () => ({
        groupDashboard: {
          revenueCents: 200_000,
          appointments: 20,
          clinics: [clinic('a', 'Bondi'), clinic('b', 'Fremantle')],
          daily,
          busiestDays: [{ name: 'Monday', count: 9 }],
          topServices: [{ name: 'Consult', count: 2, valueCents: 900 }],
        },
      })),
      mockOperation(ReportExportsDocument, () => ({ reportExports: [] })),
    );
    renderScreen(<GroupScreen />, 'group_admin', { tenantId: null });
    const table = await screen.findByRole('table', { name: 'Clinics compared' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Fremantle' }));
    expect(within(table).queryByText('Fremantle')).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bondi' }));
    expect(screen.getByText('Choose at least one clinic')).toBeInTheDocument();
  });

  const overview = (over: object = {}) => ({
    organisation: {
      id: 'o',
      name: 'Harbour',
      subscriptionTier: 'enterprise',
      settings: { values: { invoiceDueDays: 14 }, locked: ['invoiceDueDays'] },
    },
    organisationClinics: [
      {
        id: 'c1',
        name: 'Bondi',
        slug: 'bondi',
        status: 'active',
        timezone: 'Australia/Sydney',
        address: null,
      },
      {
        id: 'c2',
        name: 'Perth',
        slug: 'perth',
        status: 'suspended',
        timezone: 'Australia/Perth',
        address: 'x',
      },
    ],
    ...over,
  });

  it('suspends after confirming and reactivates', async () => {
    const suspended = vi.fn(() => ({ suspendClinic: { id: 'c1', status: 'suspended' } }));
    server.use(
      mockOperation(GroupOverviewDocument, () => overview()),
      mockOperation(SuspendClinicDocument, suspended),
      mockOperation(ActivateClinicDocument, () => ({
        activateClinic: { id: 'c2', status: 'active' },
      })),
    );
    renderScreen(<ClinicsScreen />, 'group_admin');
    await userEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    expect(suspended).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Suspend clinic' }));
    expect(await screen.findByText(/Clinic suspended/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    expect(await screen.findByText('Clinic is active again.')).toBeInTheDocument();
  });

  it('suggests a web address and reports one already taken', async () => {
    server.use(
      mockOperation(GroupOverviewDocument, () => overview()),
      mockFailure(CreateClinicDocument, {
        message: 'x',
        code: 'VALIDATION_ERROR',
        validationErrors: [{ field: 'slug', message: 'This web address is already taken.' }],
      }),
    );
    renderScreen(<ClinicsScreen />, 'group_admin');
    await userEvent.click(await screen.findByRole('button', { name: 'Add clinic' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Clinic name'), 'Manly Vets!');
    expect(within(dialog).getByLabelText('Web address')).toHaveValue('manly-vets');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add clinic' }));
    expect(
      await within(dialog).findByText('This web address is already taken.'),
    ).toBeInTheDocument();
  });

  it('sets, locks and clears policies', async () => {
    const saved = vi.fn((_: any) => ({ updateGroupSettings: { id: 'o', settings: {} } }));
    server.use(
      mockOperation(GroupOverviewDocument, () => overview()),
      mockOperation(UpdateGroupSettingsDocument, saved),
    );
    renderScreen(<PoliciesScreen />, 'group_admin');
    await userEvent.click(
      await screen.findByRole('checkbox', { name: 'Require a diagnosis for every visit' }),
    );
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Require a diagnosis for every visit: on' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save policies' }));
    expect(await screen.findByText(/Policies saved/)).toBeInTheDocument();
    expect(saved.mock.calls[0]![0].input).toMatchObject({
      values: { invoiceDueDays: 14, mandatoryDiagnosis: true },
      locked: ['invoiceDueDays'],
    });
  });

  it('lets a super admin choose and add organisations', async () => {
    server.use(
      mockOperation(OrganisationsDocument, () => ({
        organisations: [
          { id: 'o1', name: 'Harbour', subscriptionTier: 'enterprise', clinicCount: 2 },
        ],
      })),
      mockOperation(CreateOrganisationDocument, () => ({
        createOrganisation: { id: 'o2', name: 'North' },
      })),
      mockOperation(GroupOverviewDocument, () => overview()),
    );
    const { unmount } = renderScreen(<PlatformScreen />, 'super_admin', { orgId: null });
    await userEvent.click(screen.getByRole('button', { name: 'Add organisation' }));
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText('Name'), 'North');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Add organisation' }),
    );
    expect(await screen.findByText('North was added.')).toBeInTheDocument();
    unmount();
    renderScreen(<ClinicsScreen />, 'super_admin', { orgId: null });
    await screen.findByRole('option', { name: 'Harbour' });
    expect(screen.getByLabelText('Organisation')).toHaveValue('o1');
  });
});

describe('clinic settings', () => {
  const settings = () => ({
    clinic: {
      id: 'c1',
      name: 'Bondi',
      timezone: 'Australia/Sydney',
      phone: '+61255501001',
      address: 'x',
      branding: { primaryColour: '#0f6b5c', logoUrl: null, tagline: null },
    },
    clinicSettings: Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({
      key,
      value,
      source: key === 'slotMinutes' ? 'clinic' : key === 'mandatoryDiagnosis' ? 'group' : 'default',
      locked: key === 'mandatoryDiagnosis',
    })),
  });
  beforeEach(() => server.use(mockOperation(ClinicSettingsDocument, settings)));

  it('saves details', async () => {
    const saved = vi.fn((_: any) => ({ updateClinic: { id: 'c1', name: 'Bondi' } }));
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    server.use(mockOperation(UpdateClinicDocument, saved));
    renderScreen(<ClinicSettingsScreen />);
    await userEvent.clear(await screen.findByLabelText('Clinic name'));
    await userEvent.type(screen.getByLabelText('Clinic name'), 'Bondi Vets');
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() =>
      expect(saved.mock.calls[0]?.[0].input).toMatchObject({ name: 'Bondi Vets' }),
    );
    await waitFor(() => expect(reload).toHaveBeenCalled());
    vi.unstubAllGlobals();
  });

  it('opens and closes days', async () => {
    visit('/settings?tab=hours');
    const saved = vi.fn((_: any) => ({ updateClinicSettings: [] }));
    server.use(mockOperation(UpdateClinicSettingsDocument, saved));
    renderScreen(<ClinicSettingsScreen />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Sunday' }));
    fireEvent.change(screen.getByLabelText('Monday opens'), { target: { value: '07:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save hours' }));
    expect(await screen.findByText('Opening hours saved.')).toBeInTheDocument();
    const { openingHours } = saved.mock.calls[0]![0].values;
    expect([openingHours[0], openingHours[1].open]).toEqual([
      { open: '08:00', close: '18:00' },
      '07:00',
    ]);
    fireEvent.change(screen.getByLabelText('Monday closes'), { target: { value: '06:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save hours' }));
    expect(await screen.findByText('Closing time must be after opening time.')).toBeInTheDocument();
  });

  it('shows where each rule comes from and resets to the group', async () => {
    visit('/settings?tab=rules');
    const saved = vi.fn((_: any) => ({ updateClinicSettings: [] }));
    server.use(mockOperation(UpdateClinicSettingsDocument, saved));
    renderScreen(<ClinicSettingsScreen />);
    expect(await screen.findByText('Managed by your group')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use group value' }));
    await waitFor(() =>
      expect(saved.mock.calls[0]?.[0]).toEqual({ values: {}, reset: ['slotMinutes'] }),
    );
    const gst = screen.getByLabelText('GST rate');
    expect(gst).toHaveValue(10);
    fireEvent.change(gst, { target: { value: '12.5' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() => expect(saved.mock.calls[1]?.[0].values).toEqual({ taxRateBp: 1250 }));
  });
});

describe('staff', () => {
  const member = {
    id: U,
    fullName: 'Noah Tran',
    role: 'nurse',
    email: 'n@x.io',
    active: true,
    title: 'Nurse',
    qualifications: ['Cert IV'],
    shiftPreferences: null,
    lastLoginAt: null,
    assignedClinicIds: [],
  };
  beforeEach(() => {
    server.use(
      mockOperation(StaffDocument, () => ({ staff: [member] })),
      mockOperation(MeDocument, () => ({
        me: {
          id: 'v1',
          name: 'Sarah',
          role: 'clinic_admin',
          permissions: [],
          orgId: 'o',
          clinic: null,
          clinics: [
            { id: 'c1', name: 'Bondi' },
            { id: '20000000-0000-4000-8000-000000000002', name: 'Fremantle' },
          ],
        },
      })),
    );
  });

  it('invites with qualifications and a second clinic', async () => {
    const created = vi.fn((_: any) => ({ createStaff: { id: 'n' } }));
    server.use(mockOperation(CreateStaffDocument, created));
    renderScreen(<StaffScreen />);
    await userEvent.click(screen.getByRole('button', { name: 'Invite staff member' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Sam');
    await userEvent.type(within(dialog).getByLabelText('Email'), 's@x.io');
    await userEvent.type(within(dialog).getByLabelText(/Qualifications/), 'BVSc, MANZCVS');
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: 'Fremantle' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText('Invitation sent.')).toBeInTheDocument();
    expect(created.mock.calls[0]![0].input).toMatchObject({
      qualifications: ['BVSc', 'MANZCVS'],
      assignedTenantIds: ['20000000-0000-4000-8000-000000000002'],
    });
  });

  it('edits and deactivates', async () => {
    server.use(
      mockOperation(UpdateStaffDocument, () => ({ updateStaff: { id: U } })),
      mockOperation(SetStaffActiveDocument, () => ({ setStaffActive: { id: U, active: false } })),
    );
    renderScreen(<StaffScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Noah Tran' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }),
    );
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Noah Tran' }));
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate account' }));
    expect(await screen.findByText(/Account deactivated/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show deactivated accounts' }));
  });
});

describe('price list', () => {
  it('overrides a group price', async () => {
    const saved = vi.fn((_: any) => ({ saveServiceItem: { id: 'n' } }));
    server.use(
      mockOperation(ServiceItemsDocument, () => ({
        serviceItems: [
          {
            id: 's1',
            tenantId: null,
            code: 'NAIL',
            name: 'Nail trim',
            category: 'Grooming',
            unitPriceCents: 2500,
            taxRateBp: 1000,
            active: true,
          },
          {
            id: 's2',
            tenantId: 'c1',
            code: 'X',
            name: 'X-ray',
            category: 'Imaging',
            unitPriceCents: 100,
            taxRateBp: 0,
            active: false,
          },
        ],
      })),
      mockOperation(SaveServiceItemDocument, saved),
    );
    renderScreen(<PricesScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Set own price, Nail trim' }));
    const dialog = screen.getByRole('dialog', { name: 'Nail trim' });
    expect(within(dialog).getByLabelText('Code')).toHaveAttribute('readonly');
    await userEvent.clear(within(dialog).getByLabelText('Price before GST'));
    await userEvent.type(within(dialog).getByLabelText('Price before GST'), '30');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'GST applies' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save price' }));
    await waitFor(() =>
      expect(saved.mock.calls[0]?.[0].input).toMatchObject({ unitPriceCents: 3000, taxRateBp: 0 }),
    );
    expect(screen.getByText('Not offered')).toBeInTheDocument();
  });
});

describe('templates', () => {
  it('protects group templates and edits the clinic’s own', async () => {
    const saved = vi.fn((_: any) => ({ saveTreatmentTemplate: { id: 't2', name: 'Mine' } }));
    server.use(
      mockOperation(TreatmentTemplatesDocument, () => ({
        treatmentTemplates: [
          {
            id: 't1',
            tenantId: null,
            name: 'Shared',
            notes: null,
            diagnosis: null,
            treatments: 'corrupt',
          },
          {
            id: 't2',
            tenantId: 'c1',
            name: 'Mine',
            notes: null,
            diagnosis: 'D',
            treatments: [{ name: 'Flush', costCents: 4500 }],
          },
        ],
      })),
      mockOperation(SaveTreatmentTemplateDocument, saved),
      mockOperation(DeleteTreatmentTemplateDocument, () => ({ deleteTreatmentTemplate: true })),
    );
    renderScreen(<TemplatesScreen />, 'vet');
    expect(await screen.findByText('Shared by your group')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Shared' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Mine' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add treatment' }));
    await userEvent.type(screen.getAllByLabelText('Treatment')[1]!, 'Drops');
    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));
    await waitFor(() =>
      expect(saved.mock.calls[0]?.[0]).toMatchObject({
        id: 't2',
        input: {
          treatments: [
            { name: 'Flush', costCents: 4500 },
            { name: 'Drops', costCents: 0 },
          ],
        },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove Mine' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove template' }));
    expect(await screen.findByText('Template removed.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add template' }));
    expect(screen.getByRole('dialog', { name: 'Add template' })).toBeInTheDocument();
  });
});

describe('audit trail', () => {
  it('filters by person and type, and describes changes', async () => {
    visit('/settings/audit');
    const seen: any[] = [];
    server.use(
      mockOperation(AuditLogsDocument, (v) => {
        seen.push(v);
        return {
          auditLogs: connection([
            {
              id: '1',
              actorName: 'Noah Tran',
              action: 'update',
              entityType: 'patient',
              entityId: null,
              diff: { weightKg: { from: 7.1, to: 7.4 } },
              createdAt: '2026-11-30T00:00:00Z',
            },
          ]),
        };
      }),
    );
    renderScreen(<AuditScreen />);
    expect(await screen.findByText('Weight kg: 7.1 to 7.4')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Record type'), 'patient');
    await userEvent.type(screen.getByLabelText('Person'), 'Noah');
    await waitFor(() =>
      expect(seen.at(-1)).toMatchObject({ search: 'Noah', entityType: 'patient' }),
    );
    expect([describeDiff(null), describeDiff({ job: 'x', n: 2 })]).toEqual(['', 'Job: x, N: 2']);
  });
});

describe('background jobs', () => {
  it('retries and dismisses failures', async () => {
    const letter = (id: string, resolvedAt: string | null) => ({
      id,
      jobName: 'notification.deliver',
      error: 'Provider down',
      attempts: 4,
      createdAt: '2026-11-30T00:00:00Z',
      resolvedAt,
    });
    server.use(
      mockOperation(JobMonitorDocument, () => ({
        queueStatistics: [
          { queue: 'default', waiting: 2, active: 1, delayed: 6, failed: 1, completed: 9 },
        ],
        deadLetters: [letter('d1', null), letter('d2', '2026-11-30T00:00:00Z')],
      })),
      mockOperation(RetryDeadLetterDocument, () => ({
        retryDeadLetter: { id: 'd1', resolvedAt: 'x' },
      })),
      mockOperation(DismissDeadLetterDocument, () => ({
        dismissDeadLetter: { id: 'd1', resolvedAt: 'x' },
      })),
    );
    renderScreen(<JobsScreen />);
    expect(await screen.findByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByText('Resolved')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }));
    expect(await screen.findByText('Queued to run again.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[0]!);
    expect(await screen.findByText('Dismissed.')).toBeInTheDocument();
  });
});

describe('sign-ins', () => {
  it('names devices and signs the others out', async () => {
    const chrome =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
    server.use(
      mockOperation(MySessionsDocument, () => ({
        mySessions: [
          { id: '1', device: chrome, lastSeenAt: '2026-11-30T00:00:00Z', current: true },
          { id: '2', device: 'curl', lastSeenAt: '2026-11-29T00:00:00Z', current: false },
        ],
      })),
      mockOperation(RevokeOtherSessionsDocument, () => ({ revokeOtherSessions: 1 })),
    );
    renderScreen(<SecurityScreen />);
    expect(await screen.findByText('Chrome on Mac')).toBeInTheDocument();
    expect(describeDevice('Mozilla/5.0 (iPhone) Safari/604')).toBe('Safari on iPhone');
    expect(screen.getByText('Unknown device')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out every other device' }));
    expect(await screen.findByText('Every other device is signed out.')).toBeInTheDocument();
  });
});
