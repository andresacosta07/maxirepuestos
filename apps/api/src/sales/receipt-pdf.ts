import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import { BUSINESS, type ReceiptModel } from '@maxi/shared';

// Brand palette (apps/web/src/theme) and neutrals.
const RED = '#F8323F';
const BLUE = '#1134C3';
const INK = '#111827';
const MUTED = '#6B7280';
const LINE = '#E5E7EB';
const SOFT = '#F3F4F6';
const GREEN = '#15803D';

const PAGE = { width: 419.53, height: 595.28 }; // A5, like the paper receipts
const M = 30;
const CONTENT = PAGE.width - M * 2;
const FOOTER_TOP = PAGE.height - M - 38;
const LOGO_FILE = 'logo-horizontal-color.png';

let cachedLogo: Buffer | null | undefined;

/** The logo comes from the web's public folder (or LOGO_PATH). Without it the receipt still works, with the name in text. */
export function findLogo(): Buffer | null {
  if (cachedLogo !== undefined) return cachedLogo;
  const candidates: string[] = process.env.LOGO_PATH ? [resolve(process.env.LOGO_PATH)] : [];
  for (let dir = __dirname, i = 0; i < 7; i += 1, dir = dirname(dir))
    candidates.push(join(dir, 'apps', 'web', 'public', LOGO_FILE), join(dir, 'Img', LOGO_FILE));
  const found = candidates.find((file) => existsSync(file));
  cachedLogo = found ? readFileSync(found) : null;
  return cachedLogo;
}

type Doc = InstanceType<typeof PDFDocument>;

function label(doc: Doc, text: string, x: number, y: number, width: number, align: 'left' | 'right' | 'center' = 'left'): void {
  doc.font('Helvetica-Bold').fontSize(6.3).fillColor(MUTED).text(text.toUpperCase(), x, y, { width, align, lineBreak: false, characterSpacing: 0.4 });
}

function header(doc: Doc, model: ReceiptModel, logo: Buffer | null): number {
  if (logo) doc.image(logo, M, M + 2, { width: 205 });
  else doc.font('Helvetica-Bold').fontSize(20).fillColor(BLUE).text(BUSINESS.name, M, M, { lineBreak: false });

  const right = PAGE.width - M - 150;
  label(doc, model.title, right, M + 2, 150, 'right');
  doc
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(RED)
    .text(`N.º ${model.number}`, right, M + 13, { width: 150, align: 'right', lineBreak: false });
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor(MUTED)
    .text(model.dateText, right, M + 34, { width: 150, align: 'right', lineBreak: false });

  const tagY = M + 38;
  doc.font('Helvetica-Bold').fontSize(5.9).fillColor(MUTED).text(BUSINESS.tagline, M, tagY, { width: 215, characterSpacing: 0.2 });

  // Accent bar: red then blue, like the logo.
  const barY = M + 58;
  doc.rect(M, barY, CONTENT * 0.28, 2.4).fill(RED);
  doc.rect(M + CONTENT * 0.28, barY, CONTENT * 0.72, 2.4).fill(BLUE);
  return barY + 12;
}

function businessInfo(doc: Doc, top: number): number {
  const half = CONTENT / 2;
  const line = (text: string, x: number, y: number, bold = false) =>
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(7.2)
      .fillColor(INK)
      .text(text, x, y, { width: half - 8, lineBreak: false });

  line(`${BUSINESS.owner}  ·  NIT ${BUSINESS.nit}`, M, top, true);
  line(BUSINESS.address, M, top + 10);
  line(BUSINESS.city, M, top + 20);
  line(BUSINESS.phones.join('  ·  '), M, top + 30);

  const x = M + half;
  line(BUSINESS.email, x, top);
  line(`Facebook: ${BUSINESS.facebook}`, x, top + 10);
  line(`Instagram: @${BUSINESS.instagram}`, x, top + 20);
  doc
    .font('Helvetica-Bold')
    .fontSize(7.2)
    .fillColor(BLUE)
    .text(BUSINESS.brands.join('  ·  '), x, top + 30, { width: half, lineBreak: false });
  return top + 46;
}

function customerCard(doc: Doc, model: ReceiptModel, top: number): number {
  if (model.customer.length === 0) return top;
  const rows = Math.ceil(model.customer.length / 2);
  const height = rows * 24 + 10;
  doc.roundedRect(M, top, CONTENT, height, 6).fill(SOFT);
  const colW = CONTENT / 2;
  model.customer.forEach((field, i) => {
    const x = M + 12 + (i % 2) * colW;
    const y = top + 8 + Math.floor(i / 2) * 24;
    label(doc, field.label, x, y, colW - 20);
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor(INK)
      .text(field.value, x, y + 8, { width: colW - 20, lineBreak: false, ellipsis: true });
  });
  return top + height + 12;
}

const COLS = { qty: 36, unit: 72, total: 76 };
const DESC_W = CONTENT - COLS.qty - COLS.unit - COLS.total;

function tableHeader(doc: Doc, top: number): number {
  doc.rect(M, top, CONTENT, 18).fill(BLUE);
  const cell = (text: string, x: number, w: number, align: 'left' | 'right' | 'center') =>
    doc
      .font('Helvetica-Bold')
      .fontSize(6.8)
      .fillColor('#FFFFFF')
      .text(text, x, top + 6, { width: w, align, lineBreak: false, characterSpacing: 0.5 });
  cell('CANT.', M, COLS.qty, 'center');
  cell('DESCRIPCIÓN', M + COLS.qty + 6, DESC_W - 6, 'left');
  cell('VR. UNIT.', M + COLS.qty + DESC_W, COLS.unit - 6, 'right');
  cell('VALOR', M + COLS.qty + DESC_W + COLS.unit, COLS.total - 8, 'right');
  return top + 18;
}

/** The table can run onto more pages; the header is drawn again on each. Returns the y after the last row. */
function table(doc: Doc, model: ReceiptModel, top: number): number {
  let y = tableHeader(doc, top);
  model.rows.forEach((row, i) => {
    const descWidth = DESC_W - 12;
    // El nombre del repuesto en grande y, debajo, marca y referencia más pequeñas y en gris.
    const nameHeight = doc.font('Helvetica').fontSize(8.6).heightOfString(row.description, { width: descWidth });
    const detailHeight = row.detail ? doc.fontSize(7).heightOfString(row.detail, { width: descWidth }) + 1 : 0;
    const height = Math.max(20, nameHeight + detailHeight + 10);
    if (y + height > FOOTER_TOP - 118) {
      doc.addPage();
      y = tableHeader(doc, M);
    }
    if (i % 2 === 1) doc.rect(M, y, CONTENT, height).fill(SOFT);
    const textY = y + (height - 9) / 2;
    doc.font('Helvetica-Bold').fontSize(8.6).fillColor(INK).text(row.quantity, M, textY, { width: COLS.qty, align: 'center', lineBreak: false });
    doc
      .font('Helvetica')
      .fontSize(8.6)
      .text(row.description, M + COLS.qty + 6, y + 5, { width: descWidth });
    if (row.detail) {
      doc
        .fontSize(7)
        .fillColor(MUTED)
        .text(row.detail, M + COLS.qty + 6, y + 5 + nameHeight + 1, { width: descWidth });
      doc.fontSize(8.6);
    }
    doc.fillColor(MUTED).text(row.unitPrice, M + COLS.qty + DESC_W, textY, { width: COLS.unit - 6, align: 'right', lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fillColor(INK)
      .text(row.total, M + COLS.qty + DESC_W + COLS.unit, textY, { width: COLS.total - 8, align: 'right', lineBreak: false });
    y += height;
  });
  doc
    .moveTo(M, y)
    .lineTo(M + CONTENT, y)
    .lineWidth(0.6)
    .strokeColor(LINE)
    .stroke();
  return y + 12;
}

function totals(doc: Doc, model: ReceiptModel, top: number): void {
  const boxW = 160;
  const x = M + CONTENT - boxW;
  doc.roundedRect(x, top, boxW, 40, 7).fill(BLUE);
  doc
    .font('Helvetica-Bold')
    .fontSize(7)
    .fillColor('#FFFFFF')
    .text('TOTAL', x + 12, top + 9, { lineBreak: false, characterSpacing: 1 });
  doc
    .font('Helvetica-Bold')
    .fontSize(17)
    .fillColor('#FFFFFF')
    .text(model.totalText, x + 12, top + 17, { width: boxW - 24, align: 'right', lineBreak: false });

  let y = top + 48;
  for (const row of model.balanceRows) {
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(row.warn ? RED : MUTED)
      .text(row.label, x + 4, y, { lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(8.6)
      .fillColor(row.warn ? RED : INK)
      .text(row.value, x, y, { width: boxW - 4, align: 'right', lineBreak: false });
    y += 13;
  }
  if (model.fullyPaid) {
    doc.roundedRect(x + boxW - 58, y - 1, 58, 15, 7).fill(GREEN);
    doc
      .font('Helvetica-Bold')
      .fontSize(7.4)
      .fillColor('#FFFFFF')
      .text('PAGADO', x + boxW - 58, y + 3.5, { width: 58, align: 'center', lineBreak: false, characterSpacing: 0.8 });
  }

  // Notes on the left, side by side with the total.
  const notesW = CONTENT - boxW - 14;
  doc.roundedRect(M, top, notesW, 62, 6).lineWidth(0.8).strokeColor(LINE).stroke();
  label(doc, 'Observaciones', M + 10, top + 8, notesW - 20);
  if (model.notes)
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(INK)
      .text(model.notes, M + 10, top + 19, { width: notesW - 20, height: 38, ellipsis: true });
}

function signature(doc: Doc, top: number): void {
  const w = 150;
  const x = M + CONTENT - w;
  doc
    .moveTo(x, top)
    .lineTo(x + w, top)
    .lineWidth(0.7)
    .strokeColor(MUTED)
    .stroke();
  label(doc, 'Firma autorizada', x, top + 4, w, 'center');
}

function footer(doc: Doc, model: ReceiptModel): void {
  doc
    .moveTo(M, FOOTER_TOP)
    .lineTo(M + CONTENT, FOOTER_TOP)
    .lineWidth(1.4)
    .strokeColor(RED)
    .stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(6.3)
    .fillColor(MUTED)
    .text(model.footer.toUpperCase(), M, FOOTER_TOP + 7, { width: CONTENT, align: 'center', characterSpacing: 0.2 });
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor(BLUE)
    .text(`¡Gracias por tu compra!  ·  ${BUSINESS.name}`, M, FOOTER_TOP + 22, { width: CONTENT, align: 'center', lineBreak: false });
}

function watermark(doc: Doc): void {
  doc.save();
  doc.rotate(-32, { origin: [PAGE.width / 2, PAGE.height / 2] });
  doc
    .fillOpacity(0.16)
    .font('Helvetica-Bold')
    .fontSize(78)
    .fillColor(RED)
    .text('ANULADA', 0, PAGE.height / 2 - 40, { width: PAGE.width, align: 'center', lineBreak: false });
  doc.restore();
}

/** The receipt as a PDF (half-letter). Everything printed comes from the receipt model, which never has costs or the mechanic's share. */
export function buildReceiptPdf(model: ReceiptModel, logo: Buffer | null = findLogo()): Promise<Buffer> {
  const doc = new PDFDocument({
    size: [PAGE.width, PAGE.height],
    margin: 0,
    bufferPages: true,
    info: { Title: `${model.title} ${model.number}`, Author: BUSINESS.name, Producer: BUSINESS.name },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolveDone, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolveDone(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  let y = header(doc, model, logo);
  y = businessInfo(doc, y);
  y = customerCard(doc, model, y);
  y = table(doc, model, y);
  totals(doc, model, y);
  signature(doc, Math.min(y + 100, FOOTER_TOP - 14));

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    footer(doc, model);
    if (model.voided) watermark(doc);
  }
  doc.end();
  return done;
}
