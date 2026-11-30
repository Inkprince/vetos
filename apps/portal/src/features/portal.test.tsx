import {
  AddMyPetDocument,
  BookAppointmentDocument,
  BookableSlotsDocument,
  BookableVetsDocument,
  CancelMyAppointmentDocument,
  CompletePetPhotoDocument,
  ExportPetRecordsDocument,
  MarkThreadReadDocument,
  MessageThreadDocument,
  MessageThreadsDocument,
  MyAppointmentsDocument,
  MyInvoiceDocument,
  MyInvoicePdfDocument,
  MyInvoicesDocument,
  MyPetDocument,
  NotificationPreferencesDocument,
  PayMyInvoiceDocument,
  PortalHomeDocument,
  RequestPetPhotoDocument,
  SendMessageDocument,
  SetNotificationPreferenceDocument,
  UpdateMyPetDocument,
  UpdateMyProfileDocument,
} from '@vetos/graphql-schema';
import {
  connection,
  invoiceFixture,
  mockFailure,
  mockOperation,
  patientFixture,
} from '@vetos/graphql-schema/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { address, visit } from '../../test/navigation';
import { renderScreen } from '../../test/render';
import { server } from '../../test/server';
import { Shell } from '../components/shell';
import { AppointmentsScreen } from './appointments-screen';
import { BookScreen } from './book-screen';
import { HomeScreen } from './home-screen';
import { InvoiceScreen } from './invoice-screen';
import { InvoicesScreen } from './invoices-screen';
import { MessagesScreen, ThreadScreen } from './messages-screen';
import { NewPetScreen } from './pet-form';
import { PetScreen } from './pet-screen';
import { PetsScreen } from './pets-screen';
import { ProfileScreen } from './profile-screen';
import { splitAppointments } from './shared';

const PET = '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f';
const pet = (over: object = {}) => ({
  ...patientFixture({ id: PET }),
  sex: 'male',
  desexed: true,
  microchip: null,
  colour: null,
  vaccinations: [
    {
      id: 'v',
      vaccine: 'C5',
      batchNumber: null,
      administeredOn: '2020-01-01',
      dueOn: '2021-01-01',
      superseded: false,
    },
  ],
  ...over,
});
const home = (pets: object[] = [pet()]) =>
  ({
    myClinic: {
      id: 'c1',
      name: 'Bondi Harbour Vets',
      timezone: 'Australia/Sydney',
      phone: '+61255501001',
      address: null,
      primaryColour: '#0f6b5c',
    },
    myProfile: {
      id: 'o1',
      fullName: 'David Marsh',
      email: 'd@x.io',
      phone: '+61400111222',
      address: null,
    },
    myPets: pets,
  }) as never;
const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
const visitOf = (over: object = {}) => ({
  id: 'a1',
  startTime: future,
  endTime: future,
  status: 'confirmed' as const,
  type: 'consultation' as const,
  reason: 'Limp',
  patient: { id: PET, name: 'Biscuit', species: 'dog' as const },
  vet: { id: 'v', fullName: 'Dr James', role: 'vet' },
  medicalRecord: null,
  ...over,
});
const past = visitOf({
  id: 'a2',
  status: 'completed',
  startTime: '2026-01-01T00:00:00Z',
  medicalRecord: {
    id: 'r',
    visitSummary: 'A healthy check-up.',
    treatments: [{ id: 't', name: 'C5', instructions: 'Rest today' }],
  },
});

beforeEach(() => {
  server.use(
    mockOperation(PortalHomeDocument, () => home()),
    mockOperation(MyAppointmentsDocument, () => ({ myAppointments: [visitOf(), past] })),
    mockOperation(MyInvoicesDocument, () => ({
      myInvoices: [
        invoiceFixture({ id: 'paid', number: 'INV-1', status: 'paid', balanceCents: 0 }),
        invoiceFixture({ id: 'due', number: 'INV-2', status: 'overdue' }),
      ],
    })),
    mockOperation(MessageThreadsDocument, () => ({
      messageThreads: connection([
        {
          id: 't1',
          subject: 'Ear drops',
          lastMessageAt: '2026-11-30T00:00:00Z',
          unreadCount: 1,
          owner: null,
        },
      ]),
    })),
  );
});

describe('home', () => {
  it('leads with money owing, next visits and overdue vaccinations', async () => {
    renderScreen(<HomeScreen />);
    expect(screen.getByRole('heading', { name: /Hello,\s*David/, level: 1 })).toBeInTheDocument();
    expect(await screen.findByText('$110.00 to pay')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay invoice' })).toHaveAttribute(
      'href',
      '/invoices/due',
    );
    expect(await screen.findByText('Vaccination overdue')).toBeInTheDocument();
    expect(await screen.findByText('Biscuit, consultation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '+61255501001' })).toHaveAttribute(
      'href',
      'tel:+61255501001',
    );
  });

  it('invites a first booking', async () => {
    server.use(
      mockOperation(MyAppointmentsDocument, () => ({ myAppointments: [] })),
      mockOperation(MyInvoicesDocument, () => ({ myInvoices: [] })),
    );
    renderScreen(<HomeScreen />);
    expect(await screen.findByText('Nothing booked')).toBeInTheDocument();
  });

  it('recovers from a network failure', async () => {
    server.use(mockFailure(PortalHomeDocument, 'network'));
    renderScreen(<PetsScreen />);
    expect(await screen.findByText(/could not reach VetOS/)).toBeInTheDocument();
    server.use(mockOperation(PortalHomeDocument, () => home()));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Biscuit' })).toBeInTheDocument();
  });
});

describe('booking', () => {
  const slot = (startTime: string, vetId = 'v') => ({
    vetId,
    vetName: 'Dr',
    startTime,
    endTime: startTime,
  });
  beforeEach(() => {
    server.use(
      mockOperation(BookableVetsDocument, () => ({
        bookableVets: [
          { id: '31000000-0000-4000-8000-000000000002', fullName: 'Dr James', role: 'vet' },
        ],
      })),
      mockOperation(BookableSlotsDocument, () => ({
        bookableSlots: [
          slot('2026-12-01T00:00:00.000Z'),
          slot('2026-12-01T00:00:00.000Z', 'w'),
          slot('2026-11-30T23:00:00.000Z'),
        ],
      })),
    );
  });

  it('offers each time once, books it and confirms', async () => {
    const booked = vi.fn((_: any) => ({
      bookAppointment: {
        id: 'n',
        startTime: '2026-11-30T23:00:00.000Z',
        status: 'confirmed' as const,
        vet: { fullName: 'Dr James' },
      },
    }));
    server.use(mockOperation(BookAppointmentDocument, booked));
    renderScreen(<BookScreen />);
    const times = await screen.findAllByRole('button', { name: /am$/ });
    expect(times).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Book visit' }));
    expect(await screen.findByText('Choose a time.')).toBeInTheDocument();
    await userEvent.click(times[1]!);
    await userEvent.type(screen.getByLabelText(/Anything the vet/), 'Limping');
    await userEvent.click(screen.getByRole('button', { name: /^Book Tue/ }));
    expect(await screen.findByRole('heading', { name: 'You are booked in' })).toBeInTheDocument();
    expect(booked.mock.calls[0]![0].input).toEqual({
      patientId: PET,
      vetId: null,
      startTime: '2026-11-30T23:00:00.000Z',
      type: 'consultation',
      reason: 'Limping',
    });
  });

  it('explains when someone else took the time', async () => {
    server.use(
      mockFailure(BookAppointmentDocument, {
        message: 'x',
        code: 'VALIDATION_ERROR',
        validationErrors: [
          { field: 'startTime', message: 'That time has just been taken. Please choose another.' },
        ],
      }),
    );
    renderScreen(<BookScreen />);
    await userEvent.click((await screen.findAllByRole('button', { name: /am$/ }))[0]!);
    await userEvent.click(screen.getByRole('button', { name: /^Book Tue/ }));
    expect(await screen.findByText(/just been taken/)).toBeInTheDocument();
  });

  it('clears the time when the choice changes, and tries the next day', async () => {
    renderScreen(<BookScreen />);
    await userEvent.click((await screen.findAllByRole('button', { name: /am$/ }))[0]!);
    await userEvent.selectOptions(
      screen.getByLabelText('Vet'),
      '31000000-0000-4000-8000-000000000002',
    );
    expect(screen.getByRole('button', { name: 'Book visit' })).toBeInTheDocument();
    server.use(mockOperation(BookableSlotsDocument, () => ({ bookableSlots: [] })));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2099-01-01' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Try the next day' }));
    expect(screen.getByLabelText('Date')).toHaveValue('2099-01-02');
  });

  it('asks for a pet first', async () => {
    server.use(mockOperation(PortalHomeDocument, () => home([])));
    renderScreen(<BookScreen />);
    expect(await screen.findByText('Add your pet first')).toBeInTheDocument();
  });
});

describe('appointments', () => {
  it('sorts upcoming soonest first and past newest first', () => {
    const a = (id: string, startTime: string, status = 'confirmed') =>
      visitOf({ id, startTime, status }) as never;
    const { upcoming, past: gone } = splitAppointments(
      [
        a('late', '2030-02-01T00:00:00Z'),
        a('soon', '2030-01-01T00:00:00Z'),
        a('old', '2020-01-01T00:00:00Z', 'completed'),
        a('off', '2030-01-01T00:00:00Z', 'cancelled'),
      ],
      new Date('2029-12-31T00:00:00Z'),
    );
    expect([upcoming.map((x) => x.id), gone.map((x) => x.id)]).toEqual([
      ['soon', 'late'],
      ['off', 'old'],
    ]);
  });

  it('shows summaries and cancels after confirming', async () => {
    const cancelled = vi.fn(() => ({
      cancelMyAppointment: { id: 'a1', status: 'cancelled' as const },
    }));
    server.use(mockOperation(CancelMyAppointmentDocument, cancelled));
    renderScreen(<AppointmentsScreen />);
    expect(await screen.findByText('A healthy check-up.')).toBeInTheDocument();
    expect(screen.getByText('C5. Rest today')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Cancel Biscuit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit' }));
    expect(await screen.findByText('Your appointment is cancelled.')).toBeInTheDocument();
    expect(cancelled).toHaveBeenCalledWith({ id: 'a1' });
  });

  it('says to call when it is too late', async () => {
    server.use(
      mockFailure(CancelMyAppointmentDocument, {
        message: 'Please call the clinic to cancel within two hours of the visit.',
        code: 'VALIDATION_ERROR',
      }),
    );
    renderScreen(<AppointmentsScreen />);
    await userEvent.click(await screen.findByRole('button', { name: /^Cancel Biscuit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit' }));
    expect(await screen.findByText(/Please call the clinic/)).toBeInTheDocument();
  });
});

describe('invoices', () => {
  const ID = '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f';

  it('puts what is owing first', async () => {
    renderScreen(<InvoicesScreen />);
    const links = await screen.findAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual(['Pay INV-2', 'View INV-1']);
  });

  it('sends the browser to pay', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    server.use(
      mockOperation(MyInvoiceDocument, () => ({
        myInvoice: invoiceFixture({
          id: ID,
          instalments: [{ id: 'i', sequence: 1, dueDate: '2026-12-14', amountCents: 5500 }],
          payments: [
            {
              id: 'p',
              amountCents: 100,
              method: 'card',
              kind: 'deposit',
              reference: null,
              receivedAt: '2026-11-01T00:00:00Z',
            },
          ],
        }),
      })),
      mockOperation(PayMyInvoiceDocument, () => ({ payMyInvoice: 'https://pay.test/x' })),
      mockOperation(MyInvoicePdfDocument, () => ({ myInvoicePdf: 'https://files.test/x' })),
    );
    renderScreen(<InvoiceScreen id={ID} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Pay $110.00' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pay.test/x'));
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.test/x'));
    expect(screen.getByText('$55.00 by 14 Dec 2026')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('waits for confirmation after paying, and cannot pay twice', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    visit(`/invoices/${ID}?paid=1`);
    let paid = false;
    server.use(
      mockOperation(MyInvoiceDocument, () => ({
        myInvoice: paid
          ? invoiceFixture({ id: ID, status: 'paid', paidCents: 11_000, balanceCents: 0 })
          : invoiceFixture({ id: ID }),
      })),
    );
    renderScreen(<InvoiceScreen id={ID} />);
    expect(await screen.findByText('Confirming your payment')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
    paid = true;
    await vi.advanceTimersByTimeAsync(3_500);
    expect(await screen.findByText('Paid, thank you')).toBeInTheDocument();
  });

  it('hides somebody else’s invoice', async () => {
    server.use(mockFailure(MyInvoiceDocument, { message: 'x', code: 'NOT_FOUND' }));
    renderScreen(<InvoiceScreen id={ID} />);
    expect(await screen.findByText('We could not find that')).toBeInTheDocument();
  });
});

describe('pets', () => {
  it('adds one and goes on to book', async () => {
    const added = vi.fn((_: any) => ({ addMyPet: { id: 'n1' } }));
    server.use(mockOperation(AddMyPetDocument, added));
    renderScreen(<NewPetScreen />);
    await userEvent.click(screen.getByRole('button', { name: 'Add pet' }));
    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Name'), 'Fig');
    await userEvent.selectOptions(screen.getByLabelText('Species'), 'rabbit');
    await userEvent.click(screen.getByRole('button', { name: 'Add pet' }));
    await waitFor(() => expect(address()).toBe('/book?pet=n1'));
    expect(added.mock.calls[0]![0].input).not.toHaveProperty('allergies');
  });

  it('edits, exports and changes the photo', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const saved = vi.fn((_: any) => ({ updateMyPet: { id: PET } }));
    const completed = vi.fn(() => ({ completePetPhoto: { id: 'f', status: 'scanning' } }));
    server.use(
      mockOperation(MyPetDocument, () => ({ myPet: pet() }) as never),
      mockOperation(UpdateMyPetDocument, saved),
      mockOperation(ExportPetRecordsDocument, () => ({
        exportPetRecords: 'https://files.test/records',
      })),
      mockOperation(RequestPetPhotoDocument, () => ({
        requestPetPhoto: { uploadUrl: 'https://storage.test/p', attachment: { id: 'f' } },
      })),
      mockOperation(CompletePetPhotoDocument, completed),
      http.put('https://storage.test/p', () => new HttpResponse(null, { status: 201 })),
    );
    renderScreen(<PetScreen id={PET} />);
    expect(await screen.findByText('Overdue since 1 Jan 2021')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download records' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.test/records'));
    vi.unstubAllGlobals();
    await userEvent.upload(
      screen.getByLabelText('Pet photo'),
      new File(['x'], 'p.png', { type: 'image/png' }),
    );
    expect(await screen.findByText(/Photo uploaded/)).toBeInTheDocument();
    expect(completed).toHaveBeenCalledWith({ attachmentId: 'f' });
    await userEvent.click(screen.getByRole('button', { name: 'Edit details' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Details saved.')).toBeInTheDocument();
    expect(saved.mock.calls[0]![0].input).toMatchObject({
      name: 'Biscuit',
      sex: 'male',
      desexed: true,
    });
  });

  it('shows why a photo was refused', async () => {
    server.use(
      mockOperation(MyPetDocument, () => ({ myPet: pet({ vaccinations: [] }) }) as never),
      mockFailure(RequestPetPhotoDocument, {
        message: 'Choose a photo under 10 MB.',
        code: 'VALIDATION_ERROR',
      }),
    );
    renderScreen(<PetScreen id={PET} />);
    await userEvent.upload(
      await screen.findByLabelText('Pet photo'),
      new File(['x'], 'p.png', { type: 'image/png' }),
    );
    expect(await screen.findByText('Choose a photo under 10 MB.')).toBeInTheDocument();
  });

  it('lists pets, or invites the first', async () => {
    server.use(mockOperation(PortalHomeDocument, () => home([])));
    renderScreen(<PetsScreen />);
    expect(await screen.findByText('No pets yet')).toBeInTheDocument();
  });
});

describe('messages', () => {
  it('starts a conversation and replies', async () => {
    const T = '60000000-0000-4000-8000-000000000001';
    const sent = vi.fn(() => ({ sendMessage: { id: T } }));
    server.use(
      mockOperation(SendMessageDocument, sent),
      mockOperation(MarkThreadReadDocument, () => ({ markThreadRead: true })),
      mockOperation(MessageThreadDocument, () => ({
        messageThread: {
          id: T,
          subject: 'Ear drops',
          owner: null,
          messages: [
            {
              id: '1',
              body: 'How long?',
              fromOwner: true,
              senderName: 'David',
              createdAt: '2026-11-30T00:00:00Z',
            },
            {
              id: '2',
              body: 'Seven days',
              fromOwner: false,
              senderName: 'Grace Pham',
              createdAt: '2026-11-30T01:00:00Z',
            },
          ],
        },
      })),
    );
    const { unmount } = renderScreen(<MessagesScreen />);
    expect(await screen.findByText('1 new')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New message' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Subject'), 'Limp');
    await userEvent.type(within(dialog).getByLabelText('Message'), 'He limps');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(address()).toBe(`/messages/${T}`));
    unmount();
    renderScreen(<ThreadScreen id={T} />);
    expect(await screen.findByText(/^You,/)).toBeInTheDocument();
    expect(screen.getByText(/^Grace Pham,/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Reply'), 'Thanks');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(screen.getByLabelText('Reply')).toHaveValue(''));
  });

  it('starts empty', async () => {
    server.use(mockOperation(MessageThreadsDocument, () => ({ messageThreads: connection([]) })));
    renderScreen(<MessagesScreen />);
    expect(await screen.findByText('No messages yet')).toBeInTheDocument();
  });
});

describe('profile', () => {
  it('saves details and contact choices', async () => {
    const chosen = vi.fn((_: any) => ({ setNotificationPreference: [] }));
    server.use(
      mockOperation(NotificationPreferencesDocument, () => ({
        notificationPreferences: [{ type: 'vaccination_due', channels: ['email'] }],
      })),
      mockOperation(UpdateMyProfileDocument, () => ({
        updateMyProfile: { id: 'o1', fullName: 'David' },
      })),
      mockOperation(SetNotificationPreferenceDocument, chosen),
    );
    renderScreen(<ProfileScreen />);
    await userEvent.clear(await screen.findByLabelText('Phone'));
    await userEvent.type(screen.getByLabelText('Phone'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText(/Enter a phone number/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Phone'));
    await userEvent.type(screen.getByLabelText('Phone'), '0400 111 222');
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Details saved.')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'SMS' }));
    await waitFor(() =>
      expect(chosen.mock.calls[0]?.[0].input).toEqual({
        type: 'vaccination_due',
        channels: ['email', 'sms'],
      }),
    );
  });
});

describe('Shell', () => {
  it('marks the current page and opens the same menu on a phone', async () => {
    visit('/pets/1');
    document.cookie = 'vetos_portal_csrf=tok';
    renderScreen(<Shell>content</Shell>);
    expect(screen.getAllByRole('link', { current: 'page' })[0]).toHaveTextContent('Pets');
    expect(await screen.findByRole('link', { name: /Messages\s*1 unread/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    await userEvent.click(within(menu).getByRole('link', { name: 'Invoices' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull());
  });
});
