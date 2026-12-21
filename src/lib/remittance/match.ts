// Match each remittance line to a client and a billing period, and suggest an
// outcome for Billing to confirm.
//
// A match needs the member ID and the service dates. The claim number, when
// the app has one on the billing period, is a check on top. The printed name
// is never used: two members can share a name, and one member can be printed
// two ways.
import type { RemitLine, Remittance } from '@/lib/remittance/read';

export interface MatchClient { id: string; first_name: string; last_name: string; member_id: string | null }
export interface MatchCycle {
  id: string; client_id: string; cycle_number: number; cycle_start: string; cycle_end: string;
  claim_number: string | null; payment_status: string; paid_amount: number | null; is_active?: boolean;
}

export type MatchState = 'matched' | 'needs_choice' | 'unmatched';

export interface LineMatch {
  lineId: string;
  state: MatchState;
  client: MatchClient | null;
  /** The billing period the line matches, when exactly one fits. */
  cycle: MatchCycle | null;
  /** Billing periods a person can pick from when the match is not exact. */
  candidates: MatchCycle[];
  /** Why the match needs a person, or what to watch for. */
  flags: string[];
}

export type Outcome = 'paid' | 'partial' | 'no_payment' | 'unmatched';

export const OUTCOME_LABEL: Record<Outcome, string> = {
  paid: 'Paid',
  partial: 'Partially paid',
  no_payment: 'No payment, needs review',
  unmatched: 'Unmatched',
};

export const OUTCOMES: Outcome[] = ['paid', 'partial', 'no_payment', 'unmatched'];

/** Follow-up for a line the payer adjusted. A person chooses; the code never does. */
export type FollowUp = 'investigate' | 'correct' | 'appeal' | 'write_off';
export const FOLLOW_UP_LABEL: Record<FollowUp, string> = {
  investigate: 'Investigate',
  correct: 'Correct and resubmit',
  appeal: 'Appeal',
  write_off: 'Write off',
};
export const FOLLOW_UPS: FollowUp[] = ['investigate', 'correct', 'appeal', 'write_off'];

/** Member IDs compare without spaces, dashes, case or leading zeros. */
export function normalizeId(id: string | null | undefined): string {
  return (id ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
}

const claimBase = (n: string | null | undefined) => normalizeId((n ?? '').split('/')[0]);
const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart <= bEnd && bStart <= aEnd;

/**
 * The outcome the line suggests, from what was paid. Blank or zero paid is
 * "No payment, needs review", never "Denied": the payer may have applied the
 * money to another line, or a corrected claim may follow.
 */
export function suggestOutcome(line: RemitLine, match: LineMatch): Outcome {
  if (match.state === 'unmatched') return 'unmatched';
  const paid = line.paid ?? 0;
  if (paid <= 0) return 'no_payment';
  if (line.charged !== null && paid >= line.charged) return 'paid';
  return 'partial';
}

/** A line the payer adjusted, so Billing should record a follow-up. */
export const isAdjusted = (l: RemitLine) =>
  (l.claimAdjustment ?? 0) !== 0 || (l.providerAdjustment ?? 0) !== 0 || l.reasonCodes.length > 0 || l.remarkCodes.length > 0;

export function matchRemittance(r: Remittance, clients: MatchClient[], cycles: MatchCycle[]): Map<string, LineMatch> {
  const byId = new Map<string, MatchClient[]>();
  for (const c of clients) {
    const k = normalizeId(c.member_id);
    if (!k) continue;
    byId.set(k, [...(byId.get(k) ?? []), c]);
  }
  const live = cycles.filter((c) => c.is_active !== false);
  const out = new Map<string, LineMatch>();

  // The same member and period printed twice in one payment.
  const seen = new Map<string, number>();
  for (const c of r.claims) for (const l of c.lines) {
    const k = `${normalizeId(c.memberId)}|${l.serviceStart}|${l.serviceEnd}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }

  for (const claim of r.claims) {
    const owners = byId.get(normalizeId(claim.memberId)) ?? [];
    for (const line of claim.lines) {
      const m: LineMatch = { lineId: line.id, state: 'unmatched', client: null, cycle: null, candidates: [], flags: [] };
      out.set(line.id, m);
      if ((seen.get(`${normalizeId(claim.memberId)}|${line.serviceStart}|${line.serviceEnd}`) ?? 0) > 1)
        m.flags.push('This member and service period appear more than once in this payment.');
      if (!claim.memberId) { m.flags.push('The member ID could not be read.'); continue; }
      if (owners.length === 0) { m.flags.push('No client has this member ID.'); continue; }
      if (owners.length > 1) {
        m.state = 'needs_choice';
        m.flags.push(`${owners.length} clients have this member ID.`);
        m.candidates = live.filter((c) => owners.some((o) => o.id === c.client_id));
        continue;
      }
      m.client = owners[0];
      const own = live.filter((c) => c.client_id === m.client!.id);
      if (!line.serviceStart || !line.serviceEnd) {
        m.state = 'needs_choice'; m.candidates = own;
        m.flags.push('The service dates could not be read.');
        continue;
      }
      const exact = own.filter((c) => c.cycle_start === line.serviceStart);
      const overlapping = own.filter((c) => overlaps(c.cycle_start, c.cycle_end, line.serviceStart!, line.serviceEnd!));
      const byClaim = own.filter((c) => c.claim_number && claimBase(c.claim_number) === claimBase(claim.claimNumber));

      if (exact.length === 1 && overlapping.length === 1) {
        m.state = 'matched'; m.cycle = exact[0];
        if (exact[0].cycle_end !== line.serviceEnd) m.flags.push('The end date differs from the billing period.');
      } else if (overlapping.length === 0) {
        m.flags.push('No billing period for this client covers these dates.');
        m.state = 'needs_choice'; m.candidates = own;
      } else {
        m.state = 'needs_choice'; m.candidates = overlapping;
        m.flags.push(overlapping.length > 1
          ? `These dates cover ${overlapping.length} billing periods.`
          : 'The dates do not line up with the billing period.');
      }
      if (m.cycle) {
        if (m.cycle.claim_number && byClaim.length === 0) m.flags.push('The claim number differs from the one on the billing period.');
        if (m.cycle.payment_status === 'Paid') m.flags.push('This billing period is already marked paid.');
      }
    }
  }

  // Two lines matched to one billing period.
  const used = new Map<string, number>();
  for (const m of out.values()) if (m.cycle) used.set(m.cycle.id, (used.get(m.cycle.id) ?? 0) + 1);
  for (const m of out.values()) if (m.cycle && (used.get(m.cycle.id) ?? 0) > 1) {
    m.flags.push('Another line in this payment matches the same billing period.');
  }
  return out;
}

export interface LineDecision {
  outcome: Outcome;
  cycleId: string | null;
  reason: string;
  followUp: FollowUp | null;
  followUpNote: string;
}

/** What still stops Billing from confirming a line. Empty when it can be confirmed. */
export function confirmBlockers(d: Partial<LineDecision>, suggested: Outcome, balanced: boolean): string[] {
  const out: string[] = [];
  if (!balanced) out.push('Resolve the payment total first.');
  if (!d.outcome) out.push('Choose an outcome.');
  if (d.outcome && d.outcome !== 'unmatched' && !d.cycleId) out.push('Choose the billing period.');
  if (d.outcome && (d.outcome !== 'paid' || d.outcome !== suggested) && !(d.reason ?? '').trim()) out.push('Enter a reason.');
  return out;
}
