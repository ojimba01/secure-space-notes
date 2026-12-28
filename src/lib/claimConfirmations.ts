// Claims already filed before the app tracked them.
//
// Staff filed claims on Availity by hand and saved Availity's "Claim
// Submitted" page as a PDF in the client's folder. The bulk import brought
// those pages in as Claim Confirmation documents and read their dates of
// service, submission date and total charges, but nothing marked the matching
// billing period as billed. This works out which period each confirmation
// belongs to, so an admin can record it.
//
// The agency's matching rule for billing: member ID and dates of service,
// never a name. Nothing is recorded without an admin pressing Record.
import type { BillingCycle } from '@/lib/billing';

export const CONFIRMATION_FORM_TYPE = 'Claim Confirmation';

/** How far a period's start or end may sit from the dates of service and still match. */
export const DATE_TOLERANCE_DAYS = 3;

export interface ConfirmationDoc {
  id: string;
  client_id: string;
  field_member_id: string | null;
  field_service_start: string | null;
  field_service_end: string | null;
  field_submission_date: string | null;
  field_total_charges: number | string | null;
  extracted_text: string | null;
  file_path: string | null;
  source_filename: string | null;
}

export interface ConfirmationClient {
  id: string;
  member_id: string | null;
}

/** What Availity printed on the page beyond the fields already read. */
export interface ConfirmationReading {
  transactionId: string | null;
  patientAccountNumber: string | null;
  payer: string | null;
}

export function readConfirmation(text: string | null | undefined): ConfirmationReading {
  const t = text ?? '';
  const after = (label: RegExp) => t.match(label)?.[1]?.trim() || null;
  return {
    transactionId: after(/Transaction ID[:\s]+([A-Z0-9-]+)/i),
    patientAccountNumber: after(/Patient Account Number[:\s]+([A-Z0-9-]+)/i),
    payer: after(/submitted to\s+(.+?)\s+for further processing/i),
  };
}

export type ConfirmationOutcome =
  /** One billing period fits: ready to record. `daysOff` is 0 for an exact match. */
  | { kind: 'ready'; cycle: BillingCycle; daysOff: number }
  /** The period it fits is already billed or paid. */
  | { kind: 'already_billed'; cycle: BillingCycle }
  /** Another confirmation for the same period was submitted earlier. */
  | { kind: 'duplicate'; cycle: BillingCycle; ofId: string }
  /** The member ID on the page is not the client's member ID. */
  | { kind: 'member_id_differs' }
  /** The page has no dates of service. */
  | { kind: 'missing_dates' }
  /** No billing period on the client lines up with the dates of service. */
  | { kind: 'no_period' };

export interface ConfirmationRow {
  doc: ConfirmationDoc;
  reading: ConfirmationReading;
  outcome: ConfirmationOutcome;
}

const normId = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000);

const isFiled = (c: BillingCycle) => c.billing_status === 'Submitted' || c.payment_status === 'Paid';

/** The period whose start and end are both closest to the dates of service, within the tolerance. */
function closestCycle(start: string, end: string, cycles: BillingCycle[]) {
  let best: { cycle: BillingCycle; daysOff: number } | null = null;
  for (const cycle of cycles) {
    const offStart = Math.abs(dayNumber(cycle.cycle_start) - dayNumber(start));
    const offEnd = Math.abs(dayNumber(cycle.cycle_end) - dayNumber(end));
    if (offStart > DATE_TOLERANCE_DAYS || offEnd > DATE_TOLERANCE_DAYS) continue;
    const daysOff = Math.max(offStart, offEnd);
    if (!best || daysOff < best.daysOff) best = { cycle, daysOff };
  }
  return best;
}

export function matchConfirmations(
  docs: ConfirmationDoc[],
  clients: ConfirmationClient[],
  cycles: BillingCycle[],
): ConfirmationRow[] {
  const memberIds = new Map(clients.map((c) => [c.id, normId(c.member_id)]));
  const cyclesByClient = new Map<string, BillingCycle[]>();
  for (const c of cycles) {
    if (c.is_active === false) continue;
    const list = cyclesByClient.get(c.client_id) ?? [];
    list.push(c);
    cyclesByClient.set(c.client_id, list);
  }

  const rows: ConfirmationRow[] = docs.map((doc) => {
    const reading = readConfirmation(doc.extracted_text);
    const clientMemberId = memberIds.get(doc.client_id) ?? '';
    if (!clientMemberId || normId(doc.field_member_id) !== clientMemberId) {
      return { doc, reading, outcome: { kind: 'member_id_differs' } };
    }
    if (!doc.field_service_start || !doc.field_service_end) {
      return { doc, reading, outcome: { kind: 'missing_dates' } };
    }
    const hit = closestCycle(doc.field_service_start, doc.field_service_end, cyclesByClient.get(doc.client_id) ?? []);
    if (!hit) return { doc, reading, outcome: { kind: 'no_period' } };
    if (isFiled(hit.cycle)) return { doc, reading, outcome: { kind: 'already_billed', cycle: hit.cycle } };
    return { doc, reading, outcome: { kind: 'ready', cycle: hit.cycle, daysOff: hit.daysOff } };
  });

  // A claim resubmitted for the same period is recorded once, from the
  // earliest submission.
  const firstByCycle = new Map<string, ConfirmationRow>();
  const submitted = (r: ConfirmationRow) => r.doc.field_submission_date ?? '9999-12-31';
  for (const row of rows) {
    if (row.outcome.kind !== 'ready') continue;
    const prior = firstByCycle.get(row.outcome.cycle.id);
    if (!prior || submitted(row) < submitted(prior)) firstByCycle.set(row.outcome.cycle.id, row);
  }
  return rows.map((row) => {
    if (row.outcome.kind !== 'ready') return row;
    const first = firstByCycle.get(row.outcome.cycle.id)!;
    return first === row ? row : { ...row, outcome: { kind: 'duplicate', cycle: row.outcome.cycle, ofId: first.doc.id } };
  });
}

const toAmount = (v: number | string | null) => {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v;
  return n != null && Number.isFinite(n) && n > 0 ? n : null;
};

/** What recording a confirmation writes on its billing period. */
export function recordedPatch(row: ConfirmationRow): Partial<BillingCycle> {
  if (row.outcome.kind !== 'ready') throw new Error('Only a matched confirmation can be recorded.');
  const { cycle } = row.outcome;
  const { doc, reading } = row;
  const patch: Partial<BillingCycle> = {
    billing_status: 'Submitted',
    submitted_date: doc.field_submission_date,
    billed_source: 'claim_confirmation',
  };
  const amount = toAmount(doc.field_total_charges);
  if (amount != null) patch.billed_amount = amount;
  // The patient account number is the claim's own number, the one a payment
  // quotes back, which is what the Availity page fills in as well.
  if (!cycle.claim_number && reading.patientAccountNumber) patch.claim_number = reading.patientAccountNumber;
  if (reading.transactionId) {
    const line = `Availity transaction ID ${reading.transactionId}`;
    if (!(cycle.notes ?? '').includes(line)) patch.notes = cycle.notes ? `${cycle.notes}\n${line}` : line;
  }
  return patch;
}

export const OUTCOME_LABEL: Record<ConfirmationOutcome['kind'], string> = {
  ready: 'Matches period',
  already_billed: 'Already recorded',
  duplicate: 'Duplicate',
  member_id_differs: 'Member ID does not match',
  missing_dates: 'No dates of service',
  no_period: 'No matching period',
};

// ---- Billing dates from filed claims ---------------------------------------
//
// The website builds billing periods from the authorization start date. When
// a claim was filed for dates a few days off those periods, the filed dates
// win (Misky, 12/28/2026): the period and the unbilled periods after it move
// by the same number of days, on their own, and each move can be undone.
//
// A moved period is no longer auto-generated, so rebuilding the client's
// periods from the authorization does not move it back. The note on the
// period records the old dates, which is what Undo restores.

/** A filed claim this many days or fewer from a period moves it. */
export const MOVE_LIMIT_DAYS = 15;

export interface PeriodMove {
  cycleId: string;
  clientId: string;
  docId: string;
  fromStart: string;
  fromEnd: string;
  toStart: string;
  toEnd: string;
}

const isoToUs = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
const usToIso = (us: string) => `${us.slice(6, 10)}-${us.slice(0, 2)}-${us.slice(3, 5)}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const MOVED_RE = /Dates moved from (\d{2}\/\d{2}\/\d{4}) to (\d{2}\/\d{2}\/\d{4}) to match a filed claim\./;
export const MOVE_UNDONE = 'Date move undone.';

export const movedNote = (fromStart: string, fromEnd: string) =>
  `Dates moved from ${isoToUs(fromStart)} to ${isoToUs(fromEnd)} to match a filed claim.`;

/** The dates a period had before it was moved, or null if it was not moved. */
export function movedFrom(c: Pick<BillingCycle, 'notes'>): { start: string; end: string } | null {
  const notes = c.notes ?? '';
  if (notes.includes(MOVE_UNDONE)) return null;
  const m = notes.match(MOVED_RE);
  return m ? { start: usToIso(m[1]), end: usToIso(m[2]) } : null;
}

const moveUndone = (c: BillingCycle) => (c.notes ?? '').includes(MOVE_UNDONE);

export function planDateMoves(
  docs: ConfirmationDoc[],
  clients: ConfirmationClient[],
  cycles: BillingCycle[],
): PeriodMove[] {
  const memberIds = new Map(clients.map((c) => [c.id, normId(c.member_id)]));
  // Working copy: dates change as moves are planned, so a second claim for
  // the same client sees the first move.
  const work = cycles.filter((c) => c.is_active !== false).map((c) => ({ ...c }));
  const original = new Map(work.map((c) => [c.id, { start: c.cycle_start, end: c.cycle_end }]));
  const moved = new Map<string, PeriodMove>();

  const eligible = docs
    .filter((d) => d.field_service_start && d.field_service_end)
    .filter((d) => {
      const id = memberIds.get(d.client_id);
      return !!id && normId(d.field_member_id) === id;
    })
    // A claim for a 30-day period, the shape every billing period has.
    .filter((d) => dayNumber(d.field_service_end!) - dayNumber(d.field_service_start!) === 29)
    .sort((a, b) => a.field_service_start!.localeCompare(b.field_service_start!));

  for (const doc of eligible) {
    const start = doc.field_service_start!;
    const mine = work.filter((c) => c.client_id === doc.client_id).sort((a, b) => a.cycle_start.localeCompare(b.cycle_start));
    // Already lined up, or already filed for these dates: nothing to move.
    if (mine.some((c) => c.cycle_start === start)) continue;
    const nearest = mine
      .map((c) => ({ c, off: dayNumber(start) - dayNumber(c.cycle_start) }))
      .filter((x) => Math.abs(x.off) <= MOVE_LIMIT_DAYS)
      .sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0];
    if (!nearest || isFiled(nearest.c) || moveUndone(nearest.c)) continue;
    const { off } = nearest;
    const at = mine.indexOf(nearest.c);
    // The run that moves: this period and the unbilled ones after it, up to
    // the next billed one.
    const run: BillingCycle[] = [];
    for (let i = at; i < mine.length && !isFiled(mine[i]) && !moveUndone(mine[i]); i++) run.push(mine[i]);
    const before = mine[at - 1];
    const after = mine[at + run.length];
    const newFirstStart = addDays(run[0].cycle_start, off);
    const newLastEnd = addDays(run[run.length - 1].cycle_end, off);
    // Never overlap the period before or a billed period after.
    if (before && before.cycle_end >= newFirstStart) continue;
    if (after && newLastEnd >= after.cycle_start) continue;
    for (const c of run) {
      c.cycle_start = addDays(c.cycle_start, off);
      c.cycle_end = addDays(c.cycle_end, off);
      const from = original.get(c.id)!;
      moved.set(c.id, { cycleId: c.id, clientId: c.client_id, docId: doc.id, fromStart: from.start, fromEnd: from.end, toStart: c.cycle_start, toEnd: c.cycle_end });
    }
  }
  return [...moved.values()].filter((m) => m.fromStart !== m.toStart);
}

/** What moving a period writes. */
export function movePatch(cycle: BillingCycle, move: PeriodMove): Partial<BillingCycle> {
  // A period moved before keeps its first note, so Undo goes back to the
  // dates the website built.
  const notes = movedFrom(cycle) ? cycle.notes : [cycle.notes, movedNote(move.fromStart, move.fromEnd)].filter(Boolean).join('\n');
  return { cycle_start: move.toStart, cycle_end: move.toEnd, is_auto_generated: false, notes };
}

/** What undoing a move writes: the old dates back, and the website builds the period again. */
export function undoMovePatch(cycle: BillingCycle): Partial<BillingCycle> {
  const from = movedFrom(cycle);
  if (!from) throw new Error('This period was not moved.');
  const kept = (cycle.notes ?? '').split('\n').filter((l) => !MOVED_RE.test(l));
  return { cycle_start: from.start, cycle_end: from.end, is_auto_generated: true, notes: [...kept, MOVE_UNDONE].filter(Boolean).join('\n') };
}
