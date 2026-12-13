// One status per billing period, in the words staff use: Not billed, Billed,
// Paid. The Billing page and a client's Billing tab both read it from here, so
// they always agree.
import {
  daysToFinalDeadline,
  finalDeadlineFor,
  hasCycleEnded,
  isCycleResolved,
  todayAgency,
  type BillingCycle,
} from '@/lib/billing';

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
  | 'settled';

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  running: 'In progress',
  not_billed: 'Not billed',
  billed: 'Billed',
  paid: 'Paid',
  missed: 'Past deadline',
  settled: 'Settled',
};

export const CLAIM_STATUS_TONE: Record<ClaimStatus, string> = {
  running: 'bg-slate-100 text-slate-700',
  not_billed: 'bg-amber-100 text-amber-900',
  billed: 'bg-blue-100 text-blue-900',
  paid: 'bg-green-100 text-green-800',
  missed: 'bg-red-100 text-red-800',
  settled: 'bg-slate-100 text-slate-700',
};

export function claimStatus(c: BillingCycle, today = todayAgency()): ClaimStatus {
  if (c.payment_status === 'Paid') return 'paid';
  if (c.billing_status === 'Submitted') return 'billed';
  if (isCycleResolved(c)) return 'settled';
  if (!hasCycleEnded(c, today)) return 'running';
  if (daysToFinalDeadline(c, today) < 0) return 'missed';
  return 'not_billed';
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
