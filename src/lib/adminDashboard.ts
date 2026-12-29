import { supabase } from '@/integrations/supabase/client';
import { visibleProfiles } from '@/lib/testAccounts';
import { todayAgency } from '@/lib/compliance';
import { OPEN_CASE_STAGE_FILTER } from '@/lib/workflow';
import { daysToFinalDeadline, finalDeadlineFor, type BillingCycle } from '@/lib/billing';
import { claimQueue } from '@/lib/claims';
import { fetchAll } from '@/lib/fetchAll';
import { NOT_REFERRAL_FILTER } from '@/lib/referrals';

/**
 * The three questions Shade opens this page to answer.
 *
 * Recorded from her on 2026-08-28: are staff doing their touchpoints, which
 * billing cycles are running out of time to submit, and are Housing
 * Stabilization Plans going in on time.
 */

/**
 * `profiles.touchpoint_go_live_date` and `clients.hsp_submitted_at` are newer
 * than the generated types, which Lovable regenerates only after the migration
 * is applied. Narrowed here so nothing else loses its typing.
 */
const loosely = supabase as unknown as {
  from: (t: string) => ReturnType<typeof supabase.from>;
};

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

export interface ClaimRow {
  id: string;
  clientId: string;
  clientName: string;
  cycleNumber: number | null;
  cycleStart: string;
  cycleEnd: string;
  deadline: string;
  amount: number;
  daysLeft: number;
}

export interface ClaimQueues {
  /** Ended, not billed, last day to bill today or within 28 days. Soonest first. */
  toSubmit: ClaimRow[];
  /** Never billed and the last day to bill has passed. Investigate only. */
  missed: { claims: number; amount: number };
  /** Periods with an impossible date, and how many clients they belong to. */
  dateErrors: { clients: number; claims: number };
}

const CYCLE_FIELDS =
  'id, client_id, cycle_number, cycle_start, cycle_end, final_deadline, billed_amount, billing_status, payment_status, approval_state, submitted_date, paid_date';

/**
 * The claims the overview counts, sorted with the same rule as Billing
 * (claimQueue in src/lib/claims.ts), over every active period of every open,
 * undeleted client. Read a page at a time, so the counts are complete.
 */
export async function loadClaimQueues(): Promise<ClaimQueues> {
  const today = todayAgency();
  const [cycles, clients] = await Promise.all([
    fetchAll((from, to) =>
      supabase.from('billing_cycles').select(CYCLE_FIELDS).eq('is_active', true).order('id').range(from, to),
    ),
    fetchAll((from, to) =>
      supabase.from('clients').select('id, first_name, last_name, status, deleted_at').order('id').range(from, to),
    ),
  ]);
  const open = new Map(
    (clients as { id: string; first_name: string | null; last_name: string | null; status: string | null; deleted_at: string | null }[])
      .filter((c) => !c.deleted_at && c.status === 'active')
      .map((c) => [c.id as string, `${c.last_name ?? ''}, ${c.first_name ?? ''}`.trim()]),
  );

  const out: ClaimQueues = { toSubmit: [], missed: { claims: 0, amount: 0 }, dateErrors: { clients: 0, claims: 0 } };
  const badClients = new Set<string>();
  for (const c of cycles as unknown as BillingCycle[]) {
    const name = open.get(c.client_id);
    if (name === undefined) continue;
    const queue = claimQueue(c, today);
    if (queue === 'to_submit') {
      out.toSubmit.push({
        id: c.id,
        clientId: c.client_id,
        clientName: name,
        cycleNumber: c.cycle_number ?? null,
        cycleStart: c.cycle_start,
        cycleEnd: c.cycle_end,
        deadline: finalDeadlineFor(c),
        amount: Number(c.billed_amount ?? 0),
        daysLeft: daysToFinalDeadline(c, today),
      });
    } else if (queue === 'missed') {
      out.missed.claims += 1;
      out.missed.amount += Number(c.billed_amount ?? 0);
    } else if (queue === 'date_error') {
      out.dateErrors.claims += 1;
      badClients.add(c.client_id);
    }
  }
  out.dateErrors.clients = badClients.size;
  out.toSubmit.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.clientName.localeCompare(b.clientName));
  return out;
}

export interface HspRow {
  id: string;
  clientName: string;
  staffId: string | null;
  dueDate: string;
  daysLate: number;
}

export interface HspPicture {
  /** Past the 25th day and still not submitted. */
  overdue: HspRow[];
  /** Due within five days and still not submitted. */
  dueSoon: HspRow[];
  /** Submitted, but after the due date. Only measurable from 2026-08-29. */
  submittedLate: HspRow[];
  /** Submitted before the timestamp existed, so punctuality is unknown. */
  unknownDate: number;
}

/**
 * Whether plans are going in by day 25 of the initial authorization.
 *
 * A 150-day or 180-day authorization number proves the plan was submitted, so
 * a client holding one is never chased, whatever the flag says.
 */
export async function loadHspPicture(): Promise<HspPicture> {
  const today = todayAgency();
  const { data, error } = await loosely
    .from('clients')
    .select(
      'id, first_name, last_name, assigned_employee_id, hsp_due_date, hsp_submitted, hsp_submitted_at, auth_150_number, auth_180_number',
    )
    .is('deleted_at', null)
    .or(NOT_REFERRAL_FILTER)
    .eq('status', 'active')
    .or(OPEN_CASE_STAGE_FILTER)
    .not('hsp_due_date', 'is', null)
    .not('assigned_employee_id', 'is', null);
  if (error) throw new Error(error.message);

  const picture: HspPicture = { overdue: [], dueSoon: [], submittedLate: [], unknownDate: 0 };
  const soon = addDays(today, 5);

  for (const c of (data ?? []) as any[]) {
    const submitted =
      c.hsp_submitted === true ||
      !!(c.auth_150_number ?? '').trim() ||
      !!(c.auth_180_number ?? '').trim();
    const row: HspRow = {
      id: c.id,
      clientName: `${c.last_name ?? ''}, ${c.first_name ?? ''}`.trim(),
      staffId: c.assigned_employee_id,
      dueDate: c.hsp_due_date,
      daysLate: Math.round(
        (new Date(`${today}T00:00:00`).getTime() -
          new Date(`${c.hsp_due_date}T00:00:00`).getTime()) /
          86_400_000,
      ),
    };

    if (!submitted) {
      if (c.hsp_due_date < today) picture.overdue.push(row);
      else if (c.hsp_due_date <= soon) picture.dueSoon.push(row);
      continue;
    }

    const submittedOn = (c.hsp_submitted_at ?? '').slice(0, 10);
    if (!submittedOn) picture.unknownDate += 1;
    else if (submittedOn > c.hsp_due_date) {
      picture.submittedLate.push({
        ...row,
        daysLate: Math.round(
          (new Date(`${submittedOn}T00:00:00`).getTime() -
            new Date(`${c.hsp_due_date}T00:00:00`).getTime()) /
            86_400_000,
        ),
      });
    }
  }

  picture.overdue.sort((a, b) => b.daysLate - a.daysLate);
  picture.dueSoon.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  picture.submittedLate.sort((a, b) => b.daysLate - a.daysLate);
  return picture;
}

export interface StaffTouchpointRow {
  profileId: string;
  name: string;
  /** Null until an administrator starts them. */
  goLive: string | null;
  acknowledgedAt: string | null;
  clients: number;
  overdueClients: number;
}

/** Case managers, whether they have started, and how far behind they are. */
export async function loadStaffTouchpointRows(
  overdueByStaff: Map<string, number>,
): Promise<StaffTouchpointRow[]> {
  const { data: profiles, error } = await loosely
    .from('profiles')
    .select('id, user_id, first_name, last_name, email, active, touchpoint_go_live_date, touchpoint_tutorial_acknowledged_at')
    .eq('active', true);
  if (error) throw new Error(error.message);

  const { data: counts } = await supabase
    .from('clients')
    .select('assigned_employee_id')
    .is('deleted_at', null)
    .eq('status', 'active')
    .or(NOT_REFERRAL_FILTER)
    .or(OPEN_CASE_STAGE_FILTER)
    .not('assigned_employee_id', 'is', null);

  const caseload = new Map<string, number>();
  for (const row of counts ?? []) {
    const id = row.assigned_employee_id as string;
    caseload.set(id, (caseload.get(id) ?? 0) + 1);
  }

  // Superadmins are not case managers.
  const { data: superRoles } = await supabase.from('user_roles').select('user_id').eq('role', 'superadmin');
  const superIds = new Set((superRoles ?? []).map((r) => r.user_id as string));

  return visibleProfiles(profiles as any[])
    .filter((p) => !superIds.has(p.user_id))
    .map((p) => ({
      profileId: p.id,
      name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || p.email,
      goLive: p.touchpoint_go_live_date ?? null,
      acknowledgedAt: p.touchpoint_tutorial_acknowledged_at ?? null,
      clients: caseload.get(p.id) ?? 0,
      overdueClients: overdueByStaff.get(p.id) ?? 0,
    }))
    .filter((r) => r.clients > 0)
    .sort((a, b) => b.overdueClients - a.overdueClients || a.name.localeCompare(b.name));
}

/** Admin only. Null starts them today; a date starts them then. */
export async function setStaffGoLive(profileId: string, date: string | null): Promise<void> {
  const { error } = await loosely
    .from('profiles')
    .update({ touchpoint_go_live_date: date } as never)
    .eq('id', profileId);
  if (error) throw new Error(error.message);
}
