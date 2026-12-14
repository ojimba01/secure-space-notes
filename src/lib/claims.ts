// One status per billing period, in the words staff use: Not billed, Billed,
// Paid. The Billing page and a client's Billing tab both read it from here, so
// they always agree.
import {
  DEADLINE_WARNING_DAYS,
  daysToFinalDeadline,
  finalDeadlineFor,
  hasCycleEnded,
  isCycleResolved,
  todayAgency,
  type BillingCycle,
} from '@/lib/billing';
import { isImpossibleDate } from '@/lib/dateSanity';

export type ClaimStatus =
  /** The billing period has not ended yet. */
  | 'running'
  /** Ended and not billed, with the filing window still open. */
  | 'not_billed'
  /** Submitted and waiting for payment. */
  | 'billed'
  | 'paid'
  /** Not billed and the filing window has closed: the money is gone. */
  | 'missed'
  /** Settled outside this list (approved, closed, or filed before the app). */
  | 'settled'
  /** A date on the period is impossible (src/lib/dateSanity.ts): fix it first. */
  | 'date_error';

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  running: 'In progress',
  not_billed: 'Not billed',
  billed: 'Billed',
  paid: 'Paid',
  missed: 'Past deadline',
  settled: 'Settled',
  date_error: 'Date needs correcting',
};

export const CLAIM_STATUS_TONE: Record<ClaimStatus, string> = {
  running: 'bg-slate-100 text-slate-700',
  not_billed: 'bg-amber-100 text-amber-900',
  billed: 'bg-blue-100 text-blue-900',
  paid: 'bg-green-100 text-green-800',
  missed: 'bg-red-100 text-red-800',
  settled: 'bg-slate-100 text-slate-700',
  date_error: 'bg-orange-100 text-orange-900',
};

export function claimStatus(c: BillingCycle, today = todayAgency()): ClaimStatus {
  if (c.payment_status === 'Paid') return 'paid';
  if (c.billing_status === 'Submitted') return 'billed';
  if (isCycleResolved(c)) return 'settled';
  if (cycleDateProblem(c, today)) return 'date_error';
  if (!hasCycleEnded(c, today)) return 'running';
  if (daysToFinalDeadline(c, today) < 0) return 'missed';
  return 'not_billed';
}

/** The first impossible date on a billing period, or null. */
export function cycleDateProblem(
  c: Pick<BillingCycle, 'cycle_start' | 'cycle_end' | 'final_deadline'>,
  today = todayAgency(),
): { field: 'cycle_start' | 'cycle_end' | 'final_deadline'; value: string } | null {
  for (const field of ['cycle_start', 'cycle_end', 'final_deadline'] as const) {
    const value = c[field];
    if (value && isImpossibleDate(value, today)) return { field, value };
  }
  return null;
}

/**
 * Where a period belongs on the admin overview and the Billing lists, as of
 * today. A period lands in exactly one place, or none.
 *   to_submit   not billed, deadline today or within DEADLINE_WARNING_DAYS
 *   not_billed  not billed, deadline further out
 *   missed      the deadline passed with nothing submitted: investigate only
 *   date_error  an impossible date: correct it first
 */
export type ClaimQueue = 'to_submit' | 'not_billed' | 'missed' | 'date_error' | null;

export function claimQueue(c: BillingCycle, today = todayAgency()): ClaimQueue {
  const status = claimStatus(c, today);
  if (status === 'date_error') return 'date_error';
  if (status === 'missed') return 'missed';
  if (status !== 'not_billed') return null;
  return daysToFinalDeadline(c, today) <= DEADLINE_WARNING_DAYS ? 'to_submit' : 'not_billed';
}

export const lastDayToBill = (c: BillingCycle) => finalDeadlineFor(c);

/** Recorded when the MCO pays. */
export const paidPatch = (c: BillingCycle, date: string): Partial<BillingCycle> => ({
  payment_status: 'Paid',
  paid_amount: c.billed_amount ?? 0,
  paid_date: date,
});

/** Marked paid by mistake: back to waiting for payment. */
export const unpaidPatch: Partial<BillingCycle> = { payment_status: 'Unpaid', paid_amount: 0, paid_date: null };

/** A denied claim is unfiled again, so it goes back to Bill now. */
export const deniedPatch: Partial<BillingCycle> = {
  billing_status: 'Denied',
  payment_status: 'Unpaid',
  paid_amount: 0,
  paid_date: null,
  submitted_date: null,
  approval_state: 'Denied (will resubmit)',
};
