import {
  AddLabResultDocument,
  AddVaccinationDocument,
  CompleteUploadDocument,
  CreateMedicalRecordDocument,
  CreateOwnerDocument,
  CreatePatientDocument,
  DeleteAttachmentDocument,
  DeletePatientDocument,
  MedicalHistoryDocument,
  OwnersDocument,
  PatientDocument,
  PatientTimelineDocument,
  PatientsDocument,
  RequestUploadDocument,
  ServiceItemsDocument,
  TreatmentTemplatesDocument,
  UpdatePatientDocument,
} from '@vetos/graphql-schema';
import {
  connection,
  mockFailure,
  mockOperation,
  patientFixture,
} from '@vetos/graphql-schema/testing';
import { act, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { address, visit } from '../../../test/navigation';
import { renderScreen } from '../../../test/render';
import { server } from '../../../test/server';
import { NewPatientScreen, parseAllergies } from './new-patient-screen';
import { PatientScreen } from './patient-screen';
import { PatientsScreen } from './patients-screen';
import { useDictation } from './use-dictation';
import { VisitScreen } from './visit-screen';

const ID = '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f';
const attachment = (over: object = {}) => ({
  id: 'f1',
  category: 'xray',
  fileName: 'chest.pdf',
  fileType: 'application/pdf',
  sizeBytes: 10,
  status: 'ready',
  createdAt: '2026-11-01T00:00:00Z',
  downloadUrl: 'https://files/x',
  ...over,
});
const full = (over: object = {}) => ({
  patient: {
    ...patientFixture({ id: ID }),
    sex: 'male',
    desexed: true,
    microchip: '956000012340001',
    colour: 'Black',
    createdAt: '2020-01-01T00:00:00Z',
    owner: {
      id: 'o1',
      fullName: 'David Marsh',
      email: 'd@x.io',
      phone: '+61400',
      address: '4 Example Street',
    },
    vaccinations: [
      {
        id: 'v1',
        vaccine: 'C5',
        batchNumber: 'B1',
        administeredOn: '2024-01-01',
        dueOn: '2025-01-01',
        superseded: false,
      },
      {
        id: 'v2',
        vaccine: 'C3',
        batchNumber: null,
        administeredOn: '2020-01-01',
        dueOn: '2021-01-01',
        superseded: true,
      },
      {
        id: 'v3',
        vaccine: 'KC',
        batchNumber: null,
        administeredOn: '2026-01-01',
        dueOn: null,
        superseded: false,
      },
    ],
    labResults: [
      {
        id: 'l1',
        testName: 'ALT',
        resultValue: '168',
        unit: 'U/L',
        referenceRange: '10-125',
        flag: 'high',
        collectedOn: '2026-10-30',
      },
    ],
    attachments: [
      attachment(),
      attachment({ id: 'f2', fileName: 'bad.pdf', status: 'infected', downloadUrl: null }),
    ],
    ...over,
  } as never,
});
const history = {
  medicalHistory: connection(
    [
      {
        id: 'r1',
        kind: 'consultation',
        notes: 'Clinical detail',
        diagnosis: 'Strain',
        visitSummary: null,
        createdAt: '2026-11-01T00:00:00Z',
        vet: { id: 'v', fullName: 'Dr James', role: 'vet' },
        treatments: [
          {
            id: 't',
            name: 'Meloxicam',
            dosage: '1 mL',
            instructions: null,
            quantity: 1,
            costCents: 1,
          },
        ],
      },
    ],
    { hasNextPage: true },
  ),
};

beforeEach(() => {
  visit(`/patients/${ID}`);
  server.use(
    mockOperation(PatientDocument, () => full()),
    mockOperation(MedicalHistoryDocument, () => history),
    mockOperation(PatientTimelineDocument, () => ({
      patientTimeline: [
        { id: 'e1', kind: 'vaccination', title: 'C5', detail: 'B1', occurredOn: '2026-01-01' },
        { id: 'e2', kind: 'mystery', title: 'Other', detail: null, occurredOn: '2025-01-01' },
      ],
    })),
  );
});

describe('patient list', () => {
  it('searches as you type, keeps it in the address, and pages', async () => {
    const seen: any[] = [];
    visit('/patients');
    server.use(
      mockOperation(PatientsDocument, (v) => {
        seen.push(v);
        return {
          patients: connection(
            [{ ...patientFixture(), owner: { id: 'o', fullName: 'David', phone: '1' } }],
            { hasNextPage: true, endCursor: 'c1' } as never,
          ),
        };
      }),
    );
    renderScreen(<PatientsScreen />);
    expect(await screen.findByRole('link', { name: 'Biscuit' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(address()).toContain('after=c1');
    await userEvent.type(screen.getByRole('searchbox'), 'bis');
    await waitFor(() => expect(address()).toBe('/patients?q=bis'));
    await waitFor(() =>
      expect(seen.at(-1)).toMatchObject({ search: 'bis', pagination: { first: 25 } }),
    );
  });

  it('follows a search made from the top bar', async () => {
    visit('/patients');
    server.use(mockOperation(PatientsDocument, () => ({ patients: connection([]) })));
    renderScreen(<PatientsScreen />);
    await screen.findByText('No patients yet');
    act(() => visit('/patients?q=miso'));
    await waitFor(() => expect(screen.getByRole('searchbox')).toHaveValue('miso'));
    expect(await screen.findByText('No patients match “miso”')).toBeInTheDocument();
    expect(address()).toBe('/patients?q=miso');
  });

  it('explains an empty result', async () => {
    visit('/patients?q=zzz');
    server.use(mockOperation(PatientsDocument, () => ({ patients: connection([]) })));
    renderScreen(<PatientsScreen />, 'vet');
    expect(await screen.findByText('No patients match “zzz”')).toBeInTheDocument();
  });
});

describe('new patient', () => {
  beforeEach(() => visit('/patients/new'));

  it('adds an owner, then the patient', async () => {
    const created = vi.fn((_: any) => ({ createPatient: { id: 'created', name: 'Pip' } }));
    server.use(
      mockOperation(OwnersDocument, () => ({ owners: { totalCount: 0, edges: [] } })),
      mockOperation(CreateOwnerDocument, () => ({ createOwner: { id: ID, fullName: 'Kim Vale' } })),
      mockOperation(CreatePatientDocument, created),
    );
    renderScreen(<NewPatientScreen />);
    await userEvent.type(screen.getByRole('searchbox'), 'kim');
    expect(await screen.findByText('No owner matches.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add a new owner' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save owner' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Full name'), 'Kim Vale');
    await userEvent.type(screen.getByLabelText('Email'), 'kim@x.io');
    await userEvent.type(screen.getByLabelText('Phone'), '0400 111 222');
    await userEvent.click(screen.getByRole('button', { name: 'Save owner' }));
    await userEvent.type(await screen.findByLabelText('Name'), 'Pip');
    await userEvent.selectOptions(screen.getByLabelText('Species'), 'cat');
    await userEvent.type(screen.getByLabelText(/Allergies/), 'Latex, , Eggs');
    await userEvent.click(screen.getByRole('button', { name: 'Save patient' }));
    await waitFor(() => expect(address()).toBe('/patients/created'));
    expect(created.mock.calls[0]![0].input).toMatchObject({
      ownerId: ID,
      name: 'Pip',
      species: 'cat',
      allergies: ['Latex', 'Eggs'],
      weightKg: null,
      dob: null,
    });
  });

  it('shows a duplicate email from the server beside the field', async () => {
    server.use(
      mockFailure(CreateOwnerDocument, {
        message: 'x',
        code: 'VALIDATION_ERROR',
        validationErrors: [{ field: 'email', message: 'Someone with this email already exists.' }],
      }),
    );
    renderScreen(<NewPatientScreen />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a new owner' }));
    await userEvent.type(screen.getByLabelText('Full name'), 'Kim');
    await userEvent.type(screen.getByLabelText('Email'), 'kim@x.io');
    await userEvent.type(screen.getByLabelText('Phone'), '0400111222');
    await userEvent.click(screen.getByRole('button', { name: 'Save owner' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
        'Someone with this email already exists.',
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Back to search' }));
    server.use(
      mockOperation(OwnersDocument, () => ({
        owners: {
          totalCount: 1,
          edges: [{ node: { id: 'o', fullName: 'Kim Vale', email: null, phone: '1' } }],
        },
      })),
    );
    await userEvent.type(screen.getByRole('searchbox'), 'kim');
    await userEvent.click(await screen.findByRole('button', { name: /Kim Vale/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Change owner' }));
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });

  it('parses allergies', () => expect(parseAllergies(' a ,, b')).toEqual(['a', 'b']));
});

describe('patient record', () => {
  it('leads with allergies, notes and contact details', async () => {
    renderScreen(<PatientScreen id={ID} />, 'vet');
    expect(await screen.findByText('Clinical detail')).toBeInTheDocument();
    expect(screen.getByText('Allergic to Penicillin')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'd@x.io' })).toHaveAttribute('href', 'mailto:d@x.io');
    await userEvent.click(screen.getByRole('button', { name: 'Show older visits' }));
    await userEvent.click(screen.getByRole('button', { name: 'Everything by date' }));
    expect(await screen.findByText(/vaccination, B1/)).toBeInTheDocument();
  });

  it('hides clinical tabs and writing from a receptionist', async () => {
    renderScreen(<PatientScreen id={ID} />, 'receptionist');
    expect(
      await screen.findByRole('tab', { name: 'Vaccinations', selected: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Record a visit' })).toBeNull();
  });

  it('edits only what changed on screen', async () => {
    const saved = vi.fn((_: any) => ({ updatePatient: { id: ID, name: 'Biscuit' } }));
    server.use(mockOperation(UpdatePatientDocument, saved));
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Biscuit' });
    await userEvent.clear(within(dialog).getByLabelText(/Weight/));
    await userEvent.type(within(dialog).getByLabelText(/Weight/), '20.1');
    await userEvent.clear(within(dialog).getByLabelText(/Allergies/));
    await userEvent.type(within(dialog).getByLabelText(/Allergies/), 'Penicillin, Latex');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Details saved.')).toBeInTheDocument();
    expect(saved.mock.calls[0]![0].input).toMatchObject({
      weightKg: 20.1,
      sex: 'male',
      desexed: true,
      allergies: ['Penicillin', 'Latex'],
    });
  });

  it('removes a patient after confirming, or says why not', async () => {
    server.use(
      mockFailure(DeletePatientDocument, {
        message: 'Cancel this patient’s upcoming appointments first.',
        code: 'VALIDATION_ERROR',
      }),
    );
    renderScreen(<PatientScreen id={ID} />);
    const remove = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Remove patient' }));
      await userEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove patient' }),
      );
    };
    await remove();
    expect(await screen.findByText(/upcoming appointments first/)).toBeInTheDocument();
    server.use(mockOperation(DeletePatientDocument, () => ({ deletePatient: true })));
    await remove();
    await waitFor(() => expect(address()).toBe('/patients'));
  });
});

describe('vaccinations and lab results', () => {
  it('flags overdue boosters and records new ones', async () => {
    visit(`/patients/${ID}?tab=vaccinations`);
    const added = vi.fn((_: any) => ({ addVaccination: { id: 'n' } }));
    server.use(mockOperation(AddVaccinationDocument, added));
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    expect(await screen.findByText('Overdue since 1 Jan 2025')).toBeInTheDocument();
    expect(screen.getByText('1 Jan 2021, since given')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Record vaccination' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save vaccination' }));
    expect(await within(dialog).findByText('Vaccine is required.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Vaccine'), 'C5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save vaccination' }));
    expect(await screen.findByText(/Vaccination recorded/)).toBeInTheDocument();
    expect(added.mock.calls[0]![0].input).toMatchObject({ patientId: ID, vaccine: 'C5' });
  });

  it('adds a lab result', async () => {
    visit(`/patients/${ID}?tab=labs`);
    server.use(mockOperation(AddLabResultDocument, () => ({ addLabResult: { id: 'n' } })));
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    expect(await screen.findByText('High')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add lab result' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Test'), 'T4');
    await userEvent.type(within(dialog).getByLabelText('Result'), '60');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save result' }));
    expect(await screen.findByText('Lab result saved.')).toBeInTheDocument();
  });
});

describe('files', () => {
  const choose = async (file: File) =>
    userEvent.upload(await screen.findByLabelText('File to upload'), file, { applyAccept: false });
  beforeEach(() => visit(`/patients/${ID}?tab=files`));

  it('uploads to storage, then asks for a scan', async () => {
    const put = vi.fn(() => new HttpResponse(null, { status: 201 }));
    const completed = vi.fn(() => ({ completeUpload: attachment({ status: 'scanning' }) }));
    server.use(
      mockOperation(RequestUploadDocument, () => ({
        requestUpload: { uploadUrl: 'https://storage.test/f', attachment: { id: 'f9' } },
      })),
      http.put('https://storage.test/f', put),
      mockOperation(CompleteUploadDocument, completed as never),
    );
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    await choose(new File(['%PDF'], 'lab.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText(/lab.pdf uploaded/)).toBeInTheDocument();
    expect(put).toHaveBeenCalledOnce();
    expect(completed).toHaveBeenCalledWith({ id: 'f9' });
  });

  it('refuses a bad file before any upload and reports an interrupted one', async () => {
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    await choose(new File(['x'], 'x.exe', { type: 'application/x-msdownload' }));
    expect(
      await screen.findByText('Upload a PDF, JPEG, PNG, WebP or DICOM file.'),
    ).toBeInTheDocument();
    server.use(
      mockOperation(RequestUploadDocument, () => ({
        requestUpload: { uploadUrl: 'https://storage.test/f', attachment: { id: 'f9' } },
      })),
      http.put('https://storage.test/f', () => HttpResponse.error()),
    );
    await choose(new File(['%PDF'], 'lab.pdf', { type: 'application/pdf' }));
    expect(
      await screen.findByText('The upload was interrupted. Please try again.'),
    ).toBeInTheDocument();
  });

  it('links clean files only and removes after confirming', async () => {
    server.use(mockOperation(DeleteAttachmentDocument, () => ({ deleteAttachment: true })));
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    expect(await screen.findByRole('link', { name: 'chest.pdf' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'bad.pdf' })).toBeNull();
    expect(screen.getByText('Rejected, unsafe file')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove chest.pdf' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove file' }),
    );
    expect(await screen.findByText('File removed.')).toBeInTheDocument();
  });

  it('rechecks while a scan is running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    server.use(
      mockOperation(PatientDocument, () => {
        calls += 1;
        return full({ attachments: [attachment({ status: 'scanning', downloadUrl: null })] });
      }),
    );
    renderScreen(<PatientScreen id={ID} />, 'nurse');
    expect(await screen.findByText('Checking for viruses')).toBeInTheDocument();
    const before = calls;
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });
});

describe('visit notes', () => {
  beforeEach(() => {
    visit(`/patients/${ID}/visit?appointment=31000000-0000-4000-8000-000000000001`);
    server.use(
      mockOperation(TreatmentTemplatesDocument, () => ({
        treatmentTemplates: [
          {
            id: 't1',
            tenantId: null,
            name: 'Otitis',
            notes: 'Ear red',
            diagnosis: 'Otitis externa',
            treatments: [{ name: 'Ear flush', costCents: 4500, quantity: 1 }],
          },
        ],
      })),
      mockOperation(ServiceItemsDocument, () => ({
        serviceItems: [
          {
            id: '10000000-0000-4000-8000-000000000001',
            tenantId: null,
            code: 'NAIL',
            name: 'Nail trim',
            category: 'Grooming',
            unitPriceCents: 2500,
            taxRateBp: 1000,
            active: true,
          },
        ],
      })),
    );
  });

  it('applies a template in one step, adds a service and saves', async () => {
    const saved = vi.fn((_: any) => ({ createMedicalRecord: { id: 'r' } }));
    server.use(mockOperation(CreateMedicalRecordDocument, saved));
    renderScreen(<VisitScreen id={ID} />, 'vet');
    expect(await screen.findByText('Allergic to Penicillin')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'Otitis' });
    await userEvent.selectOptions(screen.getByLabelText(/Use a template/), 't1');
    expect(screen.getByLabelText('Clinical notes')).toHaveValue('Ear red');
    expect(screen.getByLabelText('Diagnosis')).toHaveValue('Otitis externa');
    await userEvent.selectOptions(
      screen.getByLabelText('Add from the price list'),
      '10000000-0000-4000-8000-000000000001',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add other' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove treatment' }));
    await userEvent.clear(screen.getAllByLabelText('Price')[0]!);
    await userEvent.type(screen.getAllByLabelText('Price')[0]!, '$50');
    await userEvent.click(screen.getByRole('button', { name: 'Save visit notes' }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    const { input } = saved.mock.calls[0]![0];
    expect(input).toMatchObject({
      appointmentId: '31000000-0000-4000-8000-000000000001',
      diagnosis: 'Otitis externa',
      weightKg: 19.4,
    });
    expect(input.treatments.map((t: any) => [t.name, t.costCents])).toEqual([
      ['Ear flush', 5000],
      ['Nail trim', 2500],
    ]);
    await waitFor(() => expect(address()).toBe(`/patients/${ID}`));
  });

  it('will not save an unreadable price or missing notes', async () => {
    renderScreen(<VisitScreen id={ID} />, 'vet');
    await userEvent.click(await screen.findByRole('button', { name: 'Add other' }));
    await userEvent.clear(screen.getByLabelText('Price'));
    await userEvent.type(screen.getByLabelText('Price'), 'lots');
    expect(screen.getByText('Enter an amount such as 49.50.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save visit notes' }));
    expect(await screen.findByText('Notes is required.')).toBeInTheDocument();
  });
});

describe('dictation', () => {
  it('is hidden where unsupported, and appends final text where it is', () => {
    const text = vi.fn();
    expect(renderHook(() => useDictation(text)).result.current.supported).toBe(false);
    let instance: any;
    class Fake {
      onresult: any;
      onend: any;
      start = vi.fn();
      stop = vi.fn(() => this.onend());
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the test drives the fake from outside
        instance = this;
      }
    }
    vi.stubGlobal('webkitSpeechRecognition', Fake);
    const { result } = renderHook(() => useDictation(text));
    expect(result.current.supported).toBe(true);
    act(() => result.current.toggle());
    expect(result.current.listening).toBe(true);
    act(() =>
      instance.onresult({
        resultIndex: 0,
        results: [
          { isFinal: true, 0: { transcript: ' lame on left fore ' } },
          { isFinal: false, 0: { transcript: 'x' } },
        ],
      }),
    );
    expect(text).toHaveBeenCalledWith('lame on left fore');
    act(() => result.current.toggle());
    expect(result.current.listening).toBe(false);
    vi.unstubAllGlobals();
  });
});
