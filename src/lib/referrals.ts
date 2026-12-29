// Referrals: people sent to the agency who have not had their intake yet.
//
// A referral is a client row waiting for its intake call
// (intake_call_status = 'awaiting'). Referrals live on the Referrals page
// only: they stay out of Clients, the calendar, touchpoints, billing and the
// dashboards, because many referrals never answer and never become clients.
// Starting the intake (the member answered) marks the client reached, and the
// person moves to Clients.

/** The intake call status that makes a client a referral. */
export const REFERRAL_STATUS = 'awaiting';

/** True when this client is still a referral, not yet a client. */
export function isReferral(c: { intake_call_status?: string | null } | null | undefined): boolean {
  return c?.intake_call_status === REFERRAL_STATUS;
}

/** A PostgREST filter that leaves referrals out of a clients query. */
export const NOT_REFERRAL_FILTER = `intake_call_status.is.null,intake_call_status.neq.${REFERRAL_STATUS}`;

/**
 * Leave referrals out of a clients query:
 * `withoutReferrals(supabase.from('clients').select(...))`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withoutReferrals<Q extends { or: (filter: string) => any }>(query: Q): Q {
  return query.or(NOT_REFERRAL_FILTER) as Q;
}

// ---------------------------------------------------------------------------
// The referral tracker on the Admin Dashboard: how the referrals are going,
// by case manager.
// ---------------------------------------------------------------------------

export interface TrackerReferral {
  managerId: string | null;
  /** When the referral was assigned, or added. */
  since: string;
  /** Unanswered call attempts logged. */
  attempts: number;
}

export interface TrackerRow {
  managerId: string | null;
  referrals: number;
  needsFirstCall: number;
  noAnswer: number;
  attempts: number;
  /** Answered and moved to Clients in the last 30 days. */
  movedToClients: number;
  /** Closed without becoming a client in the last 30 days. */
  closed: number;
}

export interface TrackerSummary {
  rows: TrackerRow[];
  total: TrackerRow;
  /** Days the longest-waiting referral has waited; null with no referrals. */
  oldestDays: number | null;
}

const emptyRow = (managerId: string | null): TrackerRow => ({
  managerId,
  referrals: 0,
  needsFirstCall: 0,
  noAnswer: 0,
  attempts: 0,
  movedToClients: 0,
  closed: 0,
});

/**
 * Counts by case manager. `moved` and `closed` hold the case manager of each
 * referral moved to Clients or closed in the last 30 days.
 */
export function summarizeReferrals(
  open: TrackerReferral[],
  moved: (string | null)[],
  closed: (string | null)[],
  now = Date.now(),
): TrackerSummary {
  const by = new Map<string, TrackerRow>();
  const row = (id: string | null) => {
    const key = id ?? '';
    if (!by.has(key)) by.set(key, emptyRow(id));
    return by.get(key)!;
  };
  let oldest: number | null = null;
  for (const r of open) {
    const x = row(r.managerId);
    x.referrals += 1;
    x.attempts += r.attempts;
    if (r.attempts > 0) x.noAnswer += 1;
    else x.needsFirstCall += 1;
    const days = Math.max(0, Math.floor((now - new Date(r.since).getTime()) / 86_400_000));
    oldest = oldest === null ? days : Math.max(oldest, days);
  }
  for (const id of moved) row(id).movedToClients += 1;
  for (const id of closed) row(id).closed += 1;
  const rows = [...by.values()].sort(
    (a, b) => (a.managerId === null ? 1 : 0) - (b.managerId === null ? 1 : 0) || b.referrals - a.referrals,
  );
  const total = emptyRow(null);
  for (const r of rows) {
    total.referrals += r.referrals;
    total.needsFirstCall += r.needsFirstCall;
    total.noAnswer += r.noAnswer;
    total.attempts += r.attempts;
    total.movedToClients += r.movedToClients;
    total.closed += r.closed;
  }
  return { rows, total, oldestDays: oldest };
}
