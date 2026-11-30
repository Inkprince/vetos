import { formatDate, formatMoney, titleCase } from '@vetos/utils';
import PDFDocument from 'pdfkit';

const INK = '#17211f';
const MUTED = '#55635f';
const LINE = '#d5dddb';

type Doc = InstanceType<typeof PDFDocument>;

function render(title: string, draw: (doc: Doc) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: title, Producer: 'VetOS' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc);
    doc.end();
  });
}

interface Column {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

/** Rows measure their tallest cell and repeat the header after a page break. */
function table(doc: Doc, columns: Column[], rows: string[][]): void {
  const left = doc.page.margins.left;
  const cells = (values: string[], y: number) => {
    let x = left;
    columns.forEach((col, i) => {
      doc.text(values[i] ?? '', x, y, { width: col.width - 8, align: col.align ?? 'left' });
      x += col.width;
    });
  };
  const header = () => {
    const y = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED);
    cells(
      columns.map((c) => c.label),
      y,
    );
    doc.y = y + 16;
    rule(doc);
    doc.font('Helvetica').fontSize(10).fillColor(INK);
  };
  header();
  for (const row of rows) {
    const height = Math.max(
      ...row.map((v, i) => doc.heightOfString(v || ' ', { width: (columns[i]?.width ?? 60) - 8 })),
    );
    if (doc.y + height > doc.page.height - doc.page.margins.bottom - 30) {
      doc.addPage();
      header();
    }
    const y = doc.y + 4;
    cells(row, y);
    doc.y = y + height + 4;
  }
  doc.x = left;
}

function rule(doc: Doc): void {
  const { left, right } = doc.page.margins;
  doc
    .moveTo(left, doc.y)
    .lineTo(doc.page.width - right, doc.y)
    .lineWidth(0.7)
    .strokeColor(LINE)
    .stroke();
  doc.y += 4;
}

const heading = (doc: Doc, text: string, size = 13) =>
  doc
    .moveDown(0.8)
    .font('Helvetica-Bold')
    .fontSize(size)
    .fillColor(INK)
    .text(text)
    .moveDown(0.3)
    .font('Helvetica')
    .fontSize(10);

export interface InvoiceDocument {
  clinic: { name: string; address: string | null; phone: string | null; colour: string };
  number: string;
  ownerName: string;
  patientName: string | null;
  issuedOn: string;
  dueDate: string;
  currency: string;
  lines: { description: string; quantity: number; unitPriceCents: number; totalCents: number }[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
}

export function invoicePdf(inv: InvoiceDocument): Promise<Buffer> {
  const money = (c: number) => formatMoney(c, inv.currency);
  return render(`Invoice ${inv.number}`, (doc) => {
    doc.rect(0, 0, doc.page.width, 8).fill(inv.clinic.colour);
    doc.y = 50;
    doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(inv.clinic.name);
    doc.font('Helvetica').fontSize(10).fillColor(MUTED);
    for (const line of [inv.clinic.address, inv.clinic.phone]) if (line) doc.text(line);
    heading(doc, `Tax invoice ${inv.number}`, 15);
    doc.fillColor(INK).text(`Billed to: ${inv.ownerName}`);
    if (inv.patientName) doc.text(`Patient: ${inv.patientName}`);
    doc
      .text(`Issued: ${formatDate(inv.issuedOn)}`)
      .text(`Due: ${formatDate(inv.dueDate)}`)
      .moveDown();
    table(
      doc,
      [
        { label: 'Description', width: 255 },
        { label: 'Qty', width: 50, align: 'right' },
        { label: 'Unit price', width: 95, align: 'right' },
        { label: 'Amount', width: 95, align: 'right' },
      ],
      inv.lines.map((l) => [
        l.description,
        String(l.quantity),
        money(l.unitPriceCents),
        money(l.totalCents),
      ]),
    );
    rule(doc);
    const totals: [string, number][] = [
      ['Subtotal', inv.subtotalCents],
      ['GST', inv.taxCents],
      ['Total', inv.totalCents],
      ['Paid', inv.paidCents],
      ['Balance due', inv.totalCents - inv.paidCents],
    ];
    for (const [label, value] of totals) {
      doc.font(label === 'Balance due' ? 'Helvetica-Bold' : 'Helvetica');
      doc.text(`${label}:  ${money(value)}`, { align: 'right' });
    }
  });
}

export interface PatientRecordDocument {
  clinicName: string;
  patient: {
    name: string;
    species: string;
    breed: string | null;
    dob: string | null;
    microchip: string | null;
    allergies: string[];
  };
  visits: { date: string; vet: string; summary: string; treatments: string[] }[];
  vaccinations: { vaccine: string; givenOn: string; dueOn: string | null }[];
}

/** The owner's copy: visit summaries and vaccinations, never the clinic's internal notes. */
export function patientRecordPdf(r: PatientRecordDocument): Promise<Buffer> {
  return render(`Records for ${r.patient.name}`, (doc) => {
    doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(`Records for ${r.patient.name}`);
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor(MUTED)
      .text(r.clinicName)
      .fillColor(INK)
      .moveDown(0.5);
    const { patient: p } = r;
    doc.text(`${titleCase(p.species)}${p.breed ? `, ${p.breed}` : ''}`);
    if (p.dob) doc.text(`Born ${formatDate(p.dob)}`);
    if (p.microchip) doc.text(`Microchip ${p.microchip}`);
    doc.text(`Allergies: ${p.allergies.length ? p.allergies.join(', ') : 'none recorded'}`);
    heading(doc, 'Vaccinations');
    if (r.vaccinations.length === 0) doc.text('No vaccinations recorded.');
    else
      table(
        doc,
        [
          { label: 'Vaccine', width: 215 },
          { label: 'Given', width: 140 },
          { label: 'Next due', width: 140 },
        ],
        r.vaccinations.map((v) => [
          v.vaccine,
          formatDate(v.givenOn),
          v.dueOn ? formatDate(v.dueOn) : 'Not set',
        ]),
      );
    heading(doc, 'Visits');
    if (r.visits.length === 0) doc.text('No visits recorded.');
    for (const v of r.visits) {
      doc
        .font('Helvetica-Bold')
        .text(`${formatDate(v.date)}, ${v.vet}`)
        .font('Helvetica')
        .text(v.summary);
      if (v.treatments.length)
        doc
          .fillColor(MUTED)
          .text(`Treatments: ${v.treatments.join(', ')}`)
          .fillColor(INK);
      doc.moveDown(0.6);
    }
  });
}

export interface ReportDocument {
  title: string;
  subtitle: string;
  headers: string[];
  rows: string[][];
}

export function reportPdf(r: ReportDocument): Promise<Buffer> {
  return render(r.title, (doc) => {
    doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(r.title);
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(r.subtitle).moveDown();
    if (r.rows.length === 0) {
      doc.fillColor(INK).text('There is no data for this period.');
      return;
    }
    const width = 495 / r.headers.length;
    table(
      doc,
      r.headers.map((label, i) => ({ label, width, align: i === 0 ? 'left' : 'right' })),
      r.rows,
    );
  });
}
