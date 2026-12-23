/**
 * FR-15: renders a Report as an A4 PDF with PDFKit (built-in Helvetica, no
 * font files needed). Layout: header band, summary grid, then each table
 * with a repeated header row on every new page and page numbers in the footer.
 */
import PDFDocument from 'pdfkit';
import type { Report, ReportTable } from './reports.service.js';

const RED = '#b91c1c';
const GREY = '#6b7280';
const LINE = '#e5e7eb';
const MARGIN = 40;

function pdfToBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

export async function renderReportPdf(report: Report, bankName: string, generatedBy: string): Promise<Buffer> {
  const wide = report.tables.some((t) => t.columns.length > 7);
  const doc = new PDFDocument({
    size: 'A4',
    layout: wide ? 'landscape' : 'portrait',
    margins: { top: MARGIN, bottom: MARGIN + 10, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: { Title: `${report.title} ${report.from} to ${report.to}`, Author: bankName, Creator: 'Blood Bank Management System' },
  });
  const done = pdfToBuffer(doc);
  const width = doc.page.width - MARGIN * 2;

  // Header
  doc.rect(0, 0, doc.page.width, 70).fill(RED);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text(report.title, MARGIN, 18, { width });
  doc.font('Helvetica').fontSize(10).text(`${bankName}  |  ${report.from} to ${report.to}`, MARGIN, 44, { width });
  doc.fillColor(GREY).fontSize(8).text(`Generated ${report.generatedAt.replace('T', ' ').slice(0, 16)} UTC by ${generatedBy}`, MARGIN, 80, { width });
  doc.moveDown(1.2);

  // Summary
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(12).text('Summary', MARGIN);
  doc.moveDown(0.3);
  const cols = 3;
  const cellW = width / cols;
  let y = doc.y;
  report.summary.forEach((s, i) => {
    const x = MARGIN + (i % cols) * cellW;
    if (i > 0 && i % cols === 0) y += 34;
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(s.label, x, y, { width: cellW - 8 });
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#111827').text(String(s.value), x, y + 11, { width: cellW - 8 });
  });
  doc.y = y + 40;
  doc.x = MARGIN;

  if (report.empty) {
    doc.font('Helvetica-Oblique').fontSize(11).fillColor(GREY).text(report.emptyMessage, MARGIN, doc.y, { width });
  }
  for (const table of report.tables) drawTable(doc, table, width);

  // Footer with page numbers
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // writing inside the bottom margin must not start a new page
    const bottom = doc.page.height - MARGIN + 5;
    doc.font('Helvetica').fontSize(8).fillColor(GREY);
    doc.text(`${report.title}  |  ${report.from} to ${report.to}`, MARGIN, bottom, { width, align: 'left', lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, MARGIN, bottom, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

function drawTable(doc: PDFKit.PDFDocument, table: ReportTable, width: number) {
  const bottomLimit = () => doc.page.height - MARGIN - 25;
  const rowH = 16;
  const colW = width / table.columns.length;
  /** One line per cell: cut long text with an ellipsis so it never wraps into the next row. */
  const cellText = (v: unknown) => {
    let text = v === null || v === undefined || v === '' ? '-' : String(v);
    const max = colW - 8;
    if (doc.widthOfString(text) <= max) return text;
    while (text.length > 1 && doc.widthOfString(`${text}...`) > max) text = text.slice(0, -1);
    return `${text}...`;
  };

  if (doc.y + 60 > bottomLimit()) doc.addPage();
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#111827').text(table.title, MARGIN, doc.y, { width });
  doc.moveDown(0.3);

  const header = () => {
    const y = doc.y;
    doc.rect(MARGIN, y, width, rowH).fill('#f3f4f6');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
    table.columns.forEach((c, i) => {
      doc.text(cellText(c.label), MARGIN + i * colW + 4, y + 4, { width: colW - 8, align: c.align ?? 'left', lineBreak: false });
    });
    doc.y = y + rowH;
  };
  header();
  if (table.rows.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(9).fillColor(GREY).text('No rows.', MARGIN + 4, doc.y + 4);
    doc.y += rowH;
  }
  doc.font('Helvetica').fontSize(8);
  for (const row of table.rows) {
    if (doc.y + rowH > bottomLimit()) {
      doc.addPage();
      doc.y = MARGIN;
      header();
    }
    const y = doc.y;
    doc.font('Helvetica').fontSize(8).fillColor('#111827');
    table.columns.forEach((c, i) => {
      doc.text(cellText(row[c.key]), MARGIN + i * colW + 4, y + 4, { width: colW - 8, align: c.align ?? 'left', lineBreak: false });
    });
    doc.moveTo(MARGIN, y + rowH).lineTo(MARGIN + width, y + rowH).strokeColor(LINE).lineWidth(0.5).stroke();
    doc.y = y + rowH;
  }
  if (table.note) {
    doc.moveDown(0.3);
    doc.font('Helvetica-Oblique').fontSize(8).fillColor(GREY).text(table.note, MARGIN, doc.y, { width });
  }
  doc.x = MARGIN;
}
