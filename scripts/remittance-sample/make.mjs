// Draws a made-up electronic remittance advice in the Optum Pay layout, for
// tests and screenshots of the Payments review. Every name, ID and number is
// invented. Never put a real remittance in the repository.
//
//   node scripts/remittance-sample/make.mjs out.pdf      writes sampleSpec()
import { PDFDocument, StandardFonts } from 'pdf-lib';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const W = 794, H = 842;
const usd = (c) => (c === null || c === undefined ? '--' : `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
const mdY = (iso) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

/**
 * A fixed, fictional payment with repeated members, partial and zero-paid
 * lines, a 60-day line, a member ID no client has, and a claim that runs onto
 * the next page.
 */
export function sampleSpec() {
  const L = (start, end, paid, o = {}) => ({ start, end, charged: o.charged ?? 32000, paid, ...o });
  return {
    payer: 'Sample Health Plan of New Jersey',
    paymentDate: '2026-12-15',
    paymentNumber: 'SAMPLE0000123',
    claims: [
      { name: 'AVERY QUINN', memberId: '900000101', claimNumber: 'ZZ1000000101', lines: [L('2026-07-06', '2026-08-04', 32000)] },
      { name: 'JORDAN BLAKE', memberId: '900000102', claimNumber: 'ZZ1000000102', claimType: 'N54', lines: [
        L('2026-06-22', '2026-07-21', 16000, { provAdj: -16000, reason: '198', remark: 'N54' }),
        L('2026-07-22', '2026-08-20', null, { provAdj: -32000, reason: '198', remark: 'N54' }),
        L('2026-08-21', '2026-10-19', null, { provAdj: -32000, reason: '198', remark: 'N54' }),
      ] },
      { name: 'RILEY MORGAN', memberId: '900000103', claimNumber: 'ZZ1000000103', claimType: 'N640', lines: [
        L('2026-04-22', '2026-05-21', null, { claimAdj: -32000, reason: '29' }),
        L('2026-05-22', '2026-06-20', 6400, { provAdj: -25600, reason: '119', remark: 'N640' }),
        L('2026-06-21', '2026-07-20', 3200, { provAdj: -28800, reason: '119', remark: 'N640' }),
        L('2026-07-21', '2026-08-19', 3200, { provAdj: -28800, reason: '119', remark: 'N640' }),
        L('2026-08-20', '2026-09-18', 3200, { provAdj: -28800, reason: '119', remark: 'N640' }),
      ] },
      { name: 'CASEY REED', memberId: '900000104', claimNumber: 'ZZ1000000104', claimType: 'N640', lines: [
        L('2026-04-18', '2026-05-17', null, { claimAdj: -32000, reason: '29' }),
        L('2026-05-18', '2026-06-16', 6400, { provAdj: -25600, reason: '119', remark: 'N640' }),
        L('2026-06-17', '2026-07-16', 6400, { provAdj: -25600, reason: '119', remark: 'N640' }),
        L('2026-07-17', '2026-08-15', 6400, { provAdj: -25600, reason: '119', remark: 'N640', endOnNextPage: true }),
      ] },
      { name: 'JORDAN BLAKE', memberId: '900000102', claimNumber: 'ZZ1000000105', claimType: 'N54', lines: [
        L('2026-04-23', '2026-05-22', null, { claimAdj: -32000, reason: '29' }),
        L('2026-05-23', '2026-06-21', 9600, { provAdj: -22400, reason: '198', remark: 'N54' }),
      ] },
      { name: 'SAM TAYLOR', memberId: '900000199', claimNumber: 'ZZ1000000106', lines: [L('2026-10-01', '2026-10-30', 32000)] },
      // Same printed name as the first claim, a different member.
      { name: 'AVERY QUINN', memberId: '900000107', claimNumber: 'ZZ1000000107', lines: [L('2026-09-09', '2026-10-08', 32000)] },
    ],
    codes: {
      '29': 'The time limit for filing has expired.',
      '119': 'Benefit maximum for this time period or occurrence has been reached.',
      '198': 'Precertification/notification/authorization/pre-treatment exceeded.',
      N54: 'Claim information is inconsistent with pre-certified/authorized services.',
      N640: 'Exceeds number/frequency approved/allowed within time period.',
    },
  };
}

/** spec.paymentAmount and spec.totalPaid default to the sum of the paid lines. */
export async function makeRemittancePdf(spec) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const amount = spec.paymentAmount ?? spec.claims.flatMap((c) => c.lines).reduce((t, l) => t + (l.paid ?? 0), 0);
  const pages = [];
  let page;
  let y;
  const text = (s, x, yy, size = 7) => page.drawText(String(s), { x, y: yy, size, font });
  const newPage = () => {
    page = pdf.addPage([W, H]);
    pages.push(page);
    text(spec.payer, 584, 799); text('PO Box 1000', 584, 787.8); text('Trenton NJ 08600', 584, 776.6);
    text(`Payment Date: ${mdY(spec.paymentDate)}`, 584, 754.2);
    text(`Payment Number: ${spec.paymentNumber}`, 584, 720.6);
    text(`Payment Amount: ${usd(amount)}`, 584, 709.4);
    text('Sample Pay', 76, 739.8); text('EXAMPLE CARE AGENCY', 78, 723.5);
    text('Electronic Provider Remittance Advice', 303, 698.5, 9);
    text('Patient Name/ Patient ID', 203, 661.6); text('Subscriber ID/', 383, 666.4); text('Claim #/Claim Type', 586, 661.6);
    text('Date(s) of', 83, 630.8); text('Service', 87, 621.2); text('Amount Charged', 217, 626);
    text('Claim / Service Adj', 292, 626); text('Prov Adj', 373, 630.8); text('Amount', 417, 630.8); text('Allowed', 417, 621.2);
    text('Paid to', 525, 630.8); text('Reason', 571, 626); text('Code', 575, 616.4); text('RMK', 614, 630.8); text('Patient', 647, 630.8);
    y = 590;
  };
  const need = (h) => { if (y - h < 40) newPage(); };
  const amountsRow = (yy, cells) => {
    const xs = [235, 312, 373, 418, 479, 524];
    cells.forEach((c, i) => text(c, xs[i], yy));
  };
  newPage();
  for (const c of spec.claims) {
    need(30);
    text(c.name.replace(/\s/g, '').slice(0, 10), 73, y + 4.8);
    text(`${c.name}/ ${c.memberId}`, 191, y);
    text(c.memberId, 391, y);
    text(c.claimType ? `${c.claimNumber}/${c.claimType}` : c.claimNumber, 595, y);
    y -= 26;
    for (const l of c.lines) {
      need(0);
      text(`${mdY(l.start)} -`, 79, y + 4.8);
      text('HC:H0044:U1', 146, y);
      const allowed = l.charged + (l.claimAdj ?? 0) + (l.provAdj ?? 0);
      amountsRow(y, [usd(l.charged), usd(l.claimAdj ?? null), usd(l.provAdj ?? null), allowed ? usd(allowed) : '--', '--', usd(l.paid)]);
      if (l.reason) text(l.reason, 581, y);
      if (l.remark) text(l.remark, 613, y);
      text('--', 658, y);
      // As on the payer's own PDFs, the end date can fall onto the next page.
      if (y - 4.8 < 44 || l.endOnNextPage) newPage();
      text(mdY(l.end), 81, y - 4.8);
      y -= 26;
    }
    need(40);
    text(`${mdY(c.lines[0].start)} -`, 79, y + 4.8);
    amountsRow(y, ['--', '--', '--', '--', '--', '--']);
    text('--', 658, y);
    text(mdY(c.lines[c.lines.length - 1].end), 81, y - 4.8);
    y -= 22;
    const sum = (f) => c.lines.reduce((t, l) => t + (f(l) ?? 0), 0);
    text('Subtotal', 85, y);
    amountsRow(y, [usd(sum((l) => l.charged)), usd(sum((l) => l.claimAdj)), usd(sum((l) => l.provAdj)),
      usd(sum((l) => l.charged + (l.claimAdj ?? 0) + (l.provAdj ?? 0))), '$0.00', usd(sum((l) => l.paid))]);
    text('$0.00', 650, y);
    y -= 26;
  }
  need(80);
  text('"--" indicates payer has not supplied this information.', 74, y);
  text(`Total Paid to Provider : ${usd(spec.totalPaid ?? amount)}`, 460, y);
  y -= 20;
  for (const [code, desc] of Object.entries(spec.codes)) { need(14); text(`${code} - ${desc}`, 74, y); y -= 12; }
  pages.forEach((p, i) => { page = p; text(`Page ${i + 1} of ${pages.length}`, 715, 827); text(`Page ${i + 1} of ${pages.length}`, 715, 20); });
  return pdf.save();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2] ?? 'sample-remittance.pdf';
  fs.writeFileSync(out, await makeRemittancePdf(sampleSpec()));
  console.log(`Wrote ${out}`);
}
