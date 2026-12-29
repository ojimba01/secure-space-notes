// Loads the referral tracker for the Admin Dashboard (summarizeReferrals in
// src/lib/referrals.ts does the counting).
import { supabase } from '@/integrations/supabase/client';
import { REFERRAL_STATUS, summarizeReferrals, type TrackerSummary } from '@/lib/referrals';

// Newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (supabase.from as any)(name);

const DAYS_30 = 30 * 86_400_000;

export async function loadReferralTracker(): Promise<TrackerSummary> {
  const since = new Date(Date.now() - DAYS_30).toISOString();
  const [openRes, closedRes, answeredRes] = await Promise.all([
    table('clients')
      .select('id, assigned_employee_id, created_at, intake_call_assigned_at')
      .eq('intake_call_status', REFERRAL_STATUS)
      .eq('status', 'active')
      .is('deleted_at', null),
    table('clients')
      .select('assigned_employee_id')
      .eq('intake_call_status', REFERRAL_STATUS)
      .eq('status', 'closed')
      .gte('updated_at', since),
    table('intake_calls').select('client_id').eq('outcome', 'answered').gte('called_at', since),
  ]);
  for (const r of [openRes, closedRes, answeredRes]) if (r.error) throw new Error(r.error.message);

  type Open = { id: string; assigned_employee_id: string | null; created_at: string; intake_call_assigned_at: string | null };
  const open = (openRes.data ?? []) as Open[];
  const attempts = new Map<string, number>();
  const ids = open.map((c) => c.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await table('intake_calls').select('client_id, outcome').in('client_id', ids.slice(i, i + 200));
    for (const c of (data ?? []) as { client_id: string; outcome: string }[]) {
      if (c.outcome !== 'answered') attempts.set(c.client_id, (attempts.get(c.client_id) ?? 0) + 1);
    }
  }

  // Answered calls: the people who moved to Clients, under their case manager.
  const movedIds = [...new Set(((answeredRes.data ?? []) as { client_id: string }[]).map((c) => c.client_id))];
  const moved: (string | null)[] = [];
  for (let i = 0; i < movedIds.length; i += 200) {
    const { data } = await table('clients').select('assigned_employee_id').in('id', movedIds.slice(i, i + 200)).is('deleted_at', null);
    for (const c of (data ?? []) as { assigned_employee_id: string | null }[]) moved.push(c.assigned_employee_id);
  }

  return summarizeReferrals(
    open.map((c) => ({ managerId: c.assigned_employee_id, since: c.intake_call_assigned_at ?? c.created_at, attempts: attempts.get(c.id) ?? 0 })),
    moved,
    ((closedRes.data ?? []) as { assigned_employee_id: string | null }[]).map((c) => c.assigned_employee_id),
  );
}
