// Moving people between Referrals and Clients, and the closed referrals list.
import { supabase } from '@/integrations/supabase/client';
import { REFERRAL_STATUS } from '@/lib/referrals';
import { reopenCaseFields, STAGE_COLUMNS, type StageFields } from '@/lib/reopenCase';

// Newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (supabase.from as any)(name);

export interface ClosedReferral {
  id: string;
  name: string;
  phone: string | null;
  managerId: string | null;
  closedDate: string | null;
  reason: string | null;
}

/** Referrals closed without becoming clients, newest first. */
export async function loadClosedReferrals(): Promise<ClosedReferral[]> {
  const { data, error } = await table('clients')
    .select('id, first_name, last_name, phone, assigned_employee_id, closed_date, reason_closed, updated_at')
    .eq('intake_call_status', REFERRAL_STATUS)
    .eq('status', 'closed')
    .is('deleted_at', null)
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as {
    id: string;
    first_name: string;
    last_name: string;
    phone: string | null;
    assigned_employee_id: string | null;
    closed_date: string | null;
    reason_closed: string | null;
  }[]).map((c) => ({
    id: c.id,
    name: `${c.first_name} ${c.last_name}`.trim(),
    phone: c.phone,
    managerId: c.assigned_employee_id,
    closedDate: c.closed_date,
    reason: c.reason_closed,
  }));
}

/** Reopen a closed referral: back on the Referrals list, as it was. */
export async function reopenReferral(clientId: string): Promise<void> {
  const { data: current } = await table('clients').select(STAGE_COLUMNS).eq('id', clientId).maybeSingle();
  const fields = reopenCaseFields(null, new Date(), (current ?? {}) as StageFields);
  const { data, error } = await table('clients')
    .update({ ...fields, intake_call_status: REFERRAL_STATUS, intake_call_assigned_at: new Date().toISOString() })
    .eq('id', clientId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('The referral was not reopened.');
}

/**
 * Answered was chosen by mistake: the client goes back to Referrals. The
 * answered call it recorded is removed where the database allows it (admins),
 * so the call history and the tracker do not count an answer that never came.
 */
export async function moveBackToReferrals(clientId: string): Promise<void> {
  const { data, error } = await table('clients')
    .update({ intake_call_status: REFERRAL_STATUS })
    .eq('id', clientId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('The client was not moved.');
  const { data: answered } = await table('intake_calls')
    .select('id')
    .eq('client_id', clientId)
    .eq('outcome', 'answered')
    .order('called_at', { ascending: false })
    .limit(1);
  const last = (answered ?? [])[0] as { id: string } | undefined;
  if (last) await table('intake_calls').delete().eq('id', last.id);
}
