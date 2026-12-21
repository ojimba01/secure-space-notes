// Read an electronic remittance advice (the payer's payment PDF) into a
// payment, its claims and one line per service period.
//
// Nothing here changes a claim. What comes out is a review queue that Billing
// checks line by line (src/lib/remittance/match.ts, outcome.ts).
//
// The reader works on the positioned words of the PDF's text layer, grouped
// into printed rows. Written against the Optum Pay layout: a claim header row
// (patient name/ID, subscriber ID, claim number), then for each service period
// a start date, an amounts row that begins with the procedure code, and the end
// date. A claim's lines can run onto the next page, and each claim ends with a
// row that repeats the whole period with "--" in every column, then Subtotal.

/** One word or phrase as the PDF places it. y grows up the page, as in PDF. */
export interface TextItem { page: number; x: number; y: number; str: string }

/** Amounts are whole cents. null means the payer printed "--" (not supplied). */
export type Cents = number | null;

export interface RemitLine {
  id: string;
  claimIndex: number;
  /** The page the amounts row is printed on. */
  page: number;
  serviceStart: string | null;
  serviceEnd: string | null;
  procedure: string;
  charged: Cents;
  claimAdjustment: Cents;
  providerAdjustment: Cents;
  allowed: Cents;
  deductible: Cents;
  paid: Cents;
  patientResponsibility: Cents;
  reasonCodes: string[];
  remarkCodes: string[];
  /** 'high' when every field was read and the line's amounts add up. */
  confidence: 'high' | 'low';
  problems: string[];
}

export interface RemitClaim {
  index: number;
  page: number;
  /** The name as printed. Shown to Billing; never used to match. */
  printedName: string | null;
  memberId: string | null;
  claimNumber: string | null;
  claimType: string | null;
  lines: RemitLine[];
  subtotalCharged: Cents;
  subtotalPaid: Cents;
  problems: string[];
}

export interface Remittance {
  payer: string | null;
  paymentDate: string | null;
  paymentNumber: string | null;
  paymentAmount: Cents;
  /** "Total Paid to Provider", printed after the last claim. */
  totalPaid: Cents;
  claims: RemitClaim[];
  /** The payer's own descriptions of its adjustment and remark codes. */
  codes: Record<string, string>;
  pageCount: number;
  problems: string[];
}

const DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const START_DATE = /^(\d{2}\/\d{2}\/\d{4})\s*-$/;
const MONEY = /^-?\$[\d,]+\.\d{2}$/;
const PROCEDURE = /^[A-Z]{2}:[A-Z0-9]+(?::[A-Z0-9]+)*$/;
const CLAIM_NUMBER = /^([A-Z]{1,3}\d{6,})(?:\/([A-Z0-9]+))?$/;
const NAME_ID = /^(.+?)\/\s*([A-Z0-9]{5,})$/;
const CODE_TEXT = /^([A-Z]{0,2}\d{1,4})\s+-\s+(.+)$/;
const PAGE_MARK = /^Page \d+ of \d+$/;

export function isoDate(s: string): string | null {
  const m = s.match(DATE);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
}

export function cents(s: string): Cents {
  const t = s.trim();
  if (t === '--' || t === '') return null;
  if (!MONEY.test(t)) return null;
  const neg = t.startsWith('-');
  const n = Math.round(parseFloat(t.replace(/[-$,]/g, '')) * 100);
  return neg ? -n : n;
}

const isAmountCell = (s: string) => s === '--' || MONEY.test(s);

/** Group positioned words into printed rows, top of page first. */
export function toRows(items: TextItem[], tolerance = 1.5): { page: number; y: number; cells: TextItem[] }[] {
  const sorted = items
    .filter((i) => i.str.trim())
    .map((i) => ({ ...i, str: i.str.trim() }))
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const rows: { page: number; y: number; cells: TextItem[] }[] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && last.page === it.page && Math.abs(last.y - it.y) <= tolerance) last.cells.push(it);
    else rows.push({ page: it.page, y: it.y, cells: [it] });
  }
  for (const r of rows) r.cells.sort((a, b) => a.x - b.x);
  return rows;
}

const sum = (xs: Cents[]) => xs.reduce<number>((t, x) => t + (x ?? 0), 0);

export function readRemittance(items: TextItem[]): Remittance {
  const out: Remittance = {
    payer: null, paymentDate: null, paymentNumber: null, paymentAmount: null, totalPaid: null,
    claims: [], codes: {}, pageCount: items.reduce((n, i) => Math.max(n, i.page), 0), problems: [],
  };

  // The payment details print in the header of every page; take the first.
  for (const it of items) {
    const s = it.str.trim();
    let m: RegExpMatchArray | null;
    if (!out.paymentDate && (m = s.match(/^Payment Date:\s*(\S+)/))) out.paymentDate = isoDate(m[1]);
    else if (!out.paymentNumber && (m = s.match(/^Payment Number:\s*(\S+)/))) out.paymentNumber = m[1];
    else if (out.paymentAmount === null && (m = s.match(/^Payment Amount:\s*(\S+)/))) out.paymentAmount = cents(m[1]);
  }
  // The payer's name is the line above its PO Box or street in the header.
  const first = items.filter((i) => i.page === 1);
  const box = first.find((i) => /^(PO Box|P\.O\. Box)\b/i.test(i.str.trim()));
  if (box) {
    const above = first
      .filter((i) => Math.abs(i.x - box.x) < 4 && i.y > box.y && i.y - box.y < 16)
      .sort((a, b) => a.y - b.y)[0];
    out.payer = above?.str.trim() ?? null;
  }

  // Each page's body starts below its column headings.
  const headingY = new Map<number, number>();
  for (const it of items) if (it.str.trim() === 'Date(s) of') headingY.set(it.page, it.y);
  const rows = toRows(items).filter((r) => {
    const top = headingY.get(r.page);
    if (top === undefined || r.y >= top - 20) return false;
    return !r.cells.every((c) => PAGE_MARK.test(c.str));
  });

  let claim: RemitClaim | null = null;
  let pendingStart: string | null = null;
  /** The line still waiting for its end date, or 'total' for the claim's period row. */
  let awaitingEnd: RemitLine | 'total' | null = null;
  let inCodes = false;
  let lastCode: string | null = null;
  let lineNo = 0;

  for (const row of rows) {
    const strs = row.cells.map((c) => c.str);
    const text = strs.join(' ');

    if (/^Total Paid to Provider/.test(text) || strs.some((s) => /^Total Paid to Provider/.test(s))) {
      const m = text.match(/Total Paid to Provider\s*:\s*(\S+)/);
      if (m) out.totalPaid = cents(m[1]);
      inCodes = true;
      // The first code can sit on the same row as the footnote about "--".
    }
    if (inCodes) {
      for (const s of strs) {
        const m = s.match(CODE_TEXT);
        if (m && !/^Total Paid/.test(s)) { out.codes[m[1]] = m[2].trim(); lastCode = m[1]; }
        else if (lastCode && !/Total Paid|indicates payer/.test(s)) out.codes[lastCode] += ` ${s}`;
      }
      continue;
    }

    // A claim header: "NAME/ ID" with a claim number on the same row.
    const nameCell = strs.find((s) => NAME_ID.test(s) && /[A-Z]{2}/.test(s));
    const claimCell = strs.find((s) => CLAIM_NUMBER.test(s));
    if (nameCell && claimCell) {
      const nm = nameCell.match(NAME_ID)!;
      const cm = claimCell.match(CLAIM_NUMBER)!;
      const ids = strs.filter((s) => /^[A-Z0-9]{5,}$/.test(s) && /\d/.test(s) && s !== cm[0]);
      claim = {
        index: out.claims.length, page: row.page,
        printedName: nm[1].trim(), memberId: ids[0] ?? nm[2], claimNumber: cm[1], claimType: cm[2] ?? null,
        lines: [], subtotalCharged: null, subtotalPaid: null, problems: [],
      };
      out.claims.push(claim);
      pendingStart = null; awaitingEnd = null;
      continue;
    }

    if (strs[0] === 'Subtotal') {
      if (claim) {
        const money = strs.slice(1).filter(isAmountCell);
        claim.subtotalCharged = cents(money[0] ?? '');
        claim.subtotalPaid = cents(money[5] ?? '');
      }
      continue;
    }

    // A row can hold the start date, the amounts, or both.
    let cells = strs;
    const sm = cells[0]?.match(START_DATE);
    if (sm) { pendingStart = isoDate(sm[1]); cells = cells.slice(1); if (!cells.length) continue; }

    if (cells.length === 1 && DATE.test(cells[0])) {
      const end = isoDate(cells[0]);
      if (awaitingEnd && awaitingEnd !== 'total') awaitingEnd.serviceEnd = end;
      awaitingEnd = null;
      continue;
    }

    const p = cells.findIndex((s) => PROCEDURE.test(s));
    if (p >= 0) {
      if (!claim) { out.problems.push(`A service line on page ${row.page} has no claim above it.`); continue; }
      const after = cells.slice(p + 1);
      const amounts = after.slice(0, 6);
      const rest = after.slice(6);
      const problems: string[] = [];
      if (amounts.length < 6 || !amounts.every(isAmountCell)) problems.push('Some amounts could not be read.');
      const resp = rest.length && isAmountCell(rest[rest.length - 1]) ? rest[rest.length - 1] : '--';
      const codes = rest.filter((s) => !isAmountCell(s));
      const line: RemitLine = {
        id: `${claim.index}-${lineNo++}`, claimIndex: claim.index, page: row.page,
        serviceStart: pendingStart, serviceEnd: null, procedure: cells[p],
        charged: cents(amounts[0] ?? ''), claimAdjustment: cents(amounts[1] ?? ''),
        providerAdjustment: cents(amounts[2] ?? ''), allowed: cents(amounts[3] ?? ''),
        deductible: cents(amounts[4] ?? ''), paid: cents(amounts[5] ?? ''),
        patientResponsibility: cents(resp),
        reasonCodes: codes.filter((s) => /^\d{1,4}$/.test(s)),
        remarkCodes: codes.filter((s) => /^[A-Z]{1,2}\d{1,4}$/.test(s)),
        confidence: 'high', problems,
      };
      if (!pendingStart) problems.push('The start date could not be read.');
      claim.lines.push(line);
      pendingStart = null;
      awaitingEnd = line;
      continue;
    }

    // The claim's whole-period row: dashes only.
    if (cells.length && cells.every((s) => s === '--')) {
      pendingStart = null;
      awaitingEnd = 'total';
      continue;
    }
  }

  // Checks that need the whole document.
  for (const c of out.claims) {
    for (const l of c.lines) {
      if (!l.serviceEnd) l.problems.push('The end date could not be read.');
      if (l.serviceStart && l.serviceEnd && l.serviceEnd < l.serviceStart) l.problems.push('The end date is before the start date.');
      if (l.charged === null) l.problems.push('The charged amount is missing.');
      else {
        const allowed = l.charged + (l.claimAdjustment ?? 0) + (l.providerAdjustment ?? 0);
        const paid = (l.allowed ?? 0) - (l.deductible ?? 0);
        if (allowed !== (l.allowed ?? 0) || paid !== (l.paid ?? 0)) l.problems.push('The amounts on this line do not add up.');
      }
      l.confidence = l.problems.length ? 'low' : 'high';
    }
    if (!c.memberId) c.problems.push('The member ID could not be read.');
    if (!c.claimNumber) c.problems.push('The claim number could not be read.');
    if (c.subtotalPaid !== null && sum(c.lines.map((l) => l.paid)) !== c.subtotalPaid)
      c.problems.push('The paid lines do not add up to the claim subtotal.');
    if (c.subtotalCharged !== null && sum(c.lines.map((l) => l.charged)) !== c.subtotalCharged)
      c.problems.push('The charged lines do not add up to the claim subtotal.');
    if (!c.lines.length) c.problems.push('No service lines were read for this claim.');
  }
  if (out.paymentAmount === null) out.problems.push('The payment amount could not be read.');
  if (!out.claims.length) out.problems.push('No claims were found. This may not be a remittance advice.');
  return out;
}

export const allLines = (r: Remittance) => r.claims.flatMap((c) => c.lines);

export interface Reconciliation {
  linesPaid: number;
  paymentAmount: Cents;
  totalPaid: Cents;
  /** Payment amount minus the paid lines. 0 when they agree. */
  difference: number | null;
  balanced: boolean;
}

/** The paid lines must add up to the payment before anything is confirmed. */
export function reconcile(r: Remittance): Reconciliation {
  const linesPaid = sum(allLines(r).map((l) => l.paid));
  const difference = r.paymentAmount === null ? null : r.paymentAmount - linesPaid;
  const totalAgrees = r.totalPaid === null || r.totalPaid === r.paymentAmount;
  return {
    linesPaid, paymentAmount: r.paymentAmount, totalPaid: r.totalPaid, difference,
    balanced: difference === 0 && totalAgrees,
  };
}
