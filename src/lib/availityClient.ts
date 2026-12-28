/* eslint-disable @typescript-eslint/no-explicit-any -- Availity's JSON answers are read field by field and checked as they are read. */
// Calls to Availity, through the `availity` edge function, which holds the
// credentials and decides whether requests go to Availity's test data, its
// sandbox or real payers (supabase/functions/availity).

import { supabase } from '@/integrations/supabase/client';
import type { AvailityMode } from '@/lib/availityApi';

export type AvailityAction =
  | 'payerList' | 'coverageSubmit' | 'coverageGet' | 'claimValidate' | 'claimSubmit' | 'claimGet'
  | 'statusSearch' | 'statusResult' | 'statusDetail' | 'statusDetailResult'
  | 'checkSearch' | 'checkDetails' | 'remitClaimSearch' | 'remitClaimDetails';

export interface AvailityReply {
  /** Availity's HTTP status, or 0 when Availity could not be reached. */
  status: number;
  body: any;
  mode: AvailityMode;
}

/**
 * Test answers Availity's test data can give, by call. Only used while the
 * function is in test-data mode, so Billing can see each kind of answer.
 */
export const TEST_SCENARIOS: Partial<Record<AvailityAction, { id: string; label: string }[]>> = {
  coverageSubmit: [
    { id: '200_success', label: 'Active coverage' },
    { id: '200_inactive', label: 'Coverage not active' },
    { id: '400_invalid_npi', label: 'Invalid NPI' },
    { id: '400_missing_payer_id', label: 'Missing payer ID' },
  ],
  claimSubmit: [
    { id: '200_professional_claim', label: 'Claim received' },
    { id: '400_bad_request', label: 'Claim rejected' },
    { id: '503_service_unavailable', label: 'Availity unavailable' },
  ],
  claimGet: [
    { id: '200_professional_claim', label: 'Claim received' },
    { id: '400_duplicate_claim', label: 'Duplicate claim' },
    { id: '404_not_found', label: 'Claim not found' },
  ],
  statusResult: [
    { id: '200_success', label: 'Claim finalized' },
    { id: '200_no_claims_found', label: 'No claim found' },
    { id: '410_request_expired', label: 'Search expired' },
  ],
  checkSearch: [
    { id: '200_success', label: 'Payments found' },
    { id: '200_empty', label: 'No payments found' },
    { id: '400_date_range_exceeded', label: 'Dates over two years' },
    { id: '401_tax_id_not_associated', label: 'Payee not authorized' },
  ],
  checkDetails: [
    { id: '200_success', label: 'Payment details' },
    { id: '404_check_not_found', label: 'Payment not found' },
  ],
};

export async function availityMode(): Promise<AvailityMode | null> {
  const { data, error } = await supabase.functions.invoke('availity', { body: { action: 'mode' } });
  if (error || !data?.mode) return null;
  return data.mode as AvailityMode;
}

export async function callAvaility(
  action: AvailityAction,
  options: { body?: unknown; params?: Record<string, string>; scenario?: string } = {},
): Promise<AvailityReply> {
  const { data, error } = await supabase.functions.invoke('availity', {
    body: { action, body: options.body, params: options.params, scenario: options.scenario },
  });
  if (error) {
    // The function's own refusals (not signed in, not an admin, no credentials)
    // come back as an error with the reason in the body.
    let reason = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      const parsed = ctx ? await ctx.json() : null;
      if (parsed?.error) reason = parsed.error;
    } catch {
      // Keep the generic message.
    }
    throw new Error(reason);
  }
  return data as AvailityReply;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Availity answers some calls with 202 and an identifier: the payer has not
 * replied yet. Read the result again until it is ready, a few times, spaced
 * out, then hand back whatever came last.
 */
export async function untilReady(
  read: () => Promise<AvailityReply>,
  { tries = 5, firstDelay = 1500 }: { tries?: number; firstDelay?: number } = {},
): Promise<AvailityReply> {
  let reply = await read();
  let delay = firstDelay;
  for (let i = 1; i < tries && reply.status === 202; i++) {
    await wait(delay);
    delay *= 2;
    reply = await read();
  }
  return reply;
}
