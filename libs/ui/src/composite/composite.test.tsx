import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  AppointmentCard,
  BarChart,
  Calendar,
  type CalendarEvent,
  DataTable,
  InvoiceRow,
  LineChart,
  Meter,
  PatientSummary,
  StatTile,
  layoutOverlaps,
  niceTicks,
} from '../index';

const rows = [
  { id: '1', name: 'Biscuit', age: 6 },
  { id: '2', name: 'Miso', age: null },
  { id: '3', name: 'Ziggy', age: 9 },
];
const columns = [
  {
    id: 'name',
    header: 'Name',
    cell: (r: (typeof rows)[0]) => r.name,
    sortValue: (r: (typeof rows)[0]) => r.name,
  },
  {
    id: 'age',
    header: 'Age',
    cell: (r: (typeof rows)[0]) => r.age ?? '',
    sortValue: (r: (typeof rows)[0]) => r.age,
    align: 'right' as const,
    hideOnMobile: true,
  },
  { id: 'x', header: 'Actions', cell: () => 'Open' },
];
const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]!.textContent);

describe('DataTable', () => {
  it('sorts up, down, then back, keeping blanks last', async () => {
    render(<DataTable caption="Patients" columns={columns} rows={rows} rowKey={(r) => r.id} />);
    const age = screen.getByRole('button', { name: 'Age' });
    await userEvent.click(age);
    expect(names()).toEqual(['Biscuit', 'Ziggy', 'Miso']);
    expect(screen.getByRole('columnheader', { name: 'Age' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await userEvent.click(age);
    expect(names()).toEqual(['Ziggy', 'Biscuit', 'Miso']);
    await userEvent.click(age);
    expect(names()).toEqual(['Biscuit', 'Miso', 'Ziggy']);
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()[0]).toBe('Biscuit');
  });

  it('filters and shows an empty state', async () => {
    render(
      <DataTable
        caption="Patients"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        filter={{ label: 'Filter', match: (r, q) => r.name.toLowerCase().includes(q) }}
      />,
    );
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter' }), 'MIS');
    expect(names()).toEqual(['Miso']);
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Nothing to show')).toBeInTheDocument();
  });

  it('pages and announces loading', async () => {
    const onNext = vi.fn();
    const onPrevious = vi.fn();
    const { rerender } = render(
      <DataTable
        caption="Patients"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        pagination={{ totalCount: 1, hasNext: true, hasPrevious: false, onNext, onPrevious }}
      />,
    );
    expect(screen.getByText('1 result')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onNext).toHaveBeenCalledOnce();
    rerender(
      <DataTable caption="Patients" columns={columns} rows={[]} rowKey={(r) => r.id} loading />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading patients');
  });
});

describe('cards', () => {
  it('puts allergies in front of the vet', () => {
    render(
      <AppointmentCard
        startTime="2026-11-30T00:00:00Z"
        endTime="2026-11-30T00:30:00Z"
        timezone="Australia/Sydney"
        status="confirmed"
        type="consultation"
        patientName="Biscuit"
        species="dog"
        ownerName="David"
        vetName="Dr James"
        reason="Limping"
        allergies={['Penicillin']}
        action={<button>Open</button>}
      />,
    );
    expect(screen.getByRole('article', { name: /Biscuit, 11:00/ })).toHaveTextContent(
      'Allergic to Penicillin',
    );
    expect(screen.getByText('Consultation, David, Dr James')).toBeInTheDocument();
  });

  it('summarises a patient and says when there are no allergies', () => {
    const { rerender } = render(
      <PatientSummary
        name="Biscuit"
        species="dog"
        breed="Collie"
        sex="male"
        desexed
        dob="2020-04-12"
        weightKg={19.4}
        microchip="956"
        allergies={[]}
        today="2026-11-30"
      />,
    );
    for (const t of [
      'Dog, Collie',
      'Male, desexed',
      '6 years',
      '19.4 kg',
      'Chip 956',
      'No allergies recorded',
    ])
      expect(screen.getByText(t)).toBeInTheDocument();
    rerender(
      <PatientSummary
        name="X"
        species="horse"
        sex="unknown"
        allergies={['Latex']}
        today="2026-11-30"
      />,
    );
    expect(screen.getByText('Allergic to Latex')).toBeInTheDocument();
  });

  it('shows what is owing only when part paid', () => {
    const { rerender } = render(
      <InvoiceRow
        number="INV-1"
        ownerName="David"
        issuedOn="2026-11-01"
        dueDate="2026-11-15"
        totalCents={10000}
        balanceCents={4000}
        status="partially_paid"
      />,
    );
    expect(screen.getByText('$40.00 owing')).toBeInTheDocument();
    expect(screen.getByText('David, due 15 Nov 2026')).toBeInTheDocument();
    rerender(
      <InvoiceRow
        number="INV-1"
        issuedOn="2026-11-01"
        dueDate="2026-11-15"
        totalCents={10000}
        balanceCents={0}
        status="paid"
        action="x"
      />,
    );
    expect(screen.getByText('issued 1 Nov 2026')).toBeInTheDocument();
  });
});

const TZ = 'Australia/Sydney';
const event = (
  id: string,
  start: string,
  minutes = 30,
  over: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id,
  startTime: start,
  endTime: new Date(Date.parse(start) + minutes * 60_000).toISOString(),
  title: id,
  status: 'scheduled',
  vetId: 'v1',
  ...over,
});
const vets = [
  { id: 'v1', name: 'Dr James' },
  { id: 'v2', name: 'Dr Amara' },
];
const base = { date: '2026-11-30', timezone: TZ, vets, onSelect: vi.fn(), onOpenDay: vi.fn() };

describe('layoutOverlaps', () => {
  it('shares width only among events that overlap', () => {
    const placed = layoutOverlaps([
      event('a', '2026-11-30T00:00:00.000Z', 60),
      event('b', '2026-11-30T00:30:00.000Z', 60),
      event('c', '2026-11-30T01:00:00.000Z', 30),
      event('d', '2026-11-30T03:00:00.000Z'),
    ]);
    expect(Object.fromEntries(placed.map((p) => [p.item.id, [p.lane, p.lanes]]))).toEqual({
      a: [0, 2],
      b: [1, 2],
      c: [0, 2],
      d: [0, 1],
    });
  });
});

describe('Calendar', () => {
  it('shows a column per vet and opens events', async () => {
    const onSelect = vi.fn();
    render(
      <Calendar
        {...base}
        view="day"
        events={[
          event('Biscuit', '2026-11-29T22:00:00.000Z', 30, { subtitle: 'David' }),
          event('Other', '2026-11-28T22:00:00.000Z'),
        ]}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByText('Dr Amara')).toBeInTheDocument();
    expect(screen.queryByText(/Other/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /9:00.*Biscuit.*Scheduled/ }));
    expect(onSelect).toHaveBeenCalledWith('Biscuit');
    onSelect.mockClear();
    screen.getByRole('button', { name: /Biscuit/ }).focus();
    await userEvent.keyboard('x{Enter} ');
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('books a free slot in clinic time', async () => {
    const onCreate = vi.fn();
    render(<Calendar {...base} view="day" events={[]} onCreate={onCreate} />);
    await userEvent.click(screen.getByRole('button', { name: /Book Dr Amara at 9:30/ }));
    expect(onCreate).toHaveBeenCalledWith({ startTime: '2026-11-29T22:30:00.000Z', vetId: 'v2' });
  });

  it('moves an appointment by dragging, keeping its length', () => {
    const onMove = vi.fn();
    render(
      <Calendar
        {...base}
        view="day"
        events={[
          event('Biscuit', '2026-11-29T22:00:00.000Z', 45),
          event('Done', '2026-11-30T01:00:00.000Z', 30, { status: 'completed' }),
        ]}
        onCreate={vi.fn()}
        onMove={onMove}
      />,
    );
    const card = screen.getByRole('button', { name: /Biscuit/ });
    expect(screen.getByRole('button', { name: /Done/ })).toHaveAttribute('draggable', 'false');
    const start = createEvent.dragStart(card);
    Object.defineProperty(start, 'dataTransfer', {
      value: { setData: vi.fn(), effectAllowed: '' },
    });
    const slot = screen.getByRole('button', { name: /Book Dr Amara at 2:00/ });
    fireEvent(card, start);
    fireEvent.dragOver(slot);
    fireEvent.drop(slot);
    expect(onMove).toHaveBeenCalledWith({
      id: 'Biscuit',
      vetId: 'v2',
      startTime: '2026-11-30T03:00:00.000Z',
      endTime: '2026-11-30T03:45:00.000Z',
    });
    onMove.mockClear();
    fireEvent(card, start);
    fireEvent.drop(screen.getByRole('button', { name: /Book Dr James at 9:00/ }));
    fireEvent.dragEnd(card);
    fireEvent.drop(slot);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('shows a Monday-first week that opens days', async () => {
    const onOpenDay = vi.fn();
    render(
      <Calendar
        {...base}
        view="week"
        events={[event('Biscuit', '2026-11-29T22:00:00.000Z')]}
        onOpenDay={onOpenDay}
      />,
    );
    const days = screen.getAllByRole('button', { name: /Mon|Tue|Wed|Thu|Fri|Sat|Sun/ });
    expect(days[0]).toHaveTextContent('Mon 30 Nov');
    await userEvent.click(days[1]!);
    expect(onOpenDay).toHaveBeenCalledWith('2026-12-01');
  });

  it('shows a month with counts and overflow', async () => {
    const onOpenDay = vi.fn();
    const onSelect = vi.fn();
    render(
      <Calendar
        {...base}
        view="month"
        onOpenDay={onOpenDay}
        onSelect={onSelect}
        events={['a', 'b', 'c', 'd'].map((n, i) => event(n, `2026-11-30T0${i}:00:00.000Z`))}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: '30 Nov 2026, 4 appointments' }));
    await userEvent.click(screen.getByRole('button', { name: '1 more' }));
    expect(onOpenDay.mock.calls).toEqual([['2026-11-30'], ['2026-11-30']]);
    await userEvent.click(screen.getByRole('button', { name: /11:00.*a/ }));
    expect(onSelect).toHaveBeenCalledWith('a');
  });

  it('explains itself when there are no vets', () => {
    render(<Calendar {...base} vets={[]} view="day" events={[]} />);
    expect(screen.getByText(/No vets are set up/)).toBeInTheDocument();
  });
});

describe('charts', () => {
  const points = [
    { label: '1 Nov', value: 10 },
    { label: '2 Nov', value: 40 },
    { label: '3 Nov', value: 25 },
  ];
  it('makes clean ticks', () => {
    expect(niceTicks(37)).toEqual([0, 10, 20, 30, 40]);
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(0.5).at(-1)).toBeGreaterThanOrEqual(0.5);
  });

  it('describes a line chart, offers its table and reads out points', () => {
    const { container } = render(
      <LineChart
        title="Revenue"
        headers={['Day', 'Amount']}
        points={points}
        format={(v) => `$${v}`}
      />,
    );
    expect(
      screen.getByRole('img', { name: 'Revenue. 3 points totalling $75. Highest: 2 Nov at $40.' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('row', { hidden: true })).toHaveLength(4);
    const svg = container.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, width: 560 }) as DOMRect;
    fireEvent.pointerMove(svg, { clientX: 300 });
    expect(screen.getAllByText('$40').length).toBeGreaterThan(1);
    fireEvent.pointerLeave(svg);
    expect(container.querySelector('circle')).toBeNull();
  });

  it('prints every bar value and handles no data', () => {
    const { rerender } = render(
      <BarChart title="By type" headers={['Type', 'Visits']} points={points} />,
    );
    expect(screen.getAllByText('40').length).toBeGreaterThan(0);
    rerender(<BarChart title="By type" headers={['Type', 'Visits']} points={[]} />);
    expect(screen.getByText('No data for this period')).toBeInTheDocument();
    rerender(<LineChart title="By day" headers={['Day', 'Visits']} points={[]} />);
    expect(
      screen.getByRole('img', { name: 'By day: no data for this period.' }),
    ).toBeInTheDocument();
    rerender(<LineChart title="By day" headers={['Day', 'Visits']} points={points.slice(0, 1)} />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('shows figures', () => {
    render(
      <>
        <StatTile label="Revenue" value="$1" detail="Up 4%" tone="good" />
        <Meter label="Dr James" value={1.4} text="140%" />
      </>,
    );
    expect(screen.getByText('Up 4%')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Dr James' })).toHaveAttribute('aria-valuenow', '100');
  });
});
