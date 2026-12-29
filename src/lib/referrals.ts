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
