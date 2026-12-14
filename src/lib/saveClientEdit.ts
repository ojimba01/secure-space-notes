// Saving an edit to a client record.
//
// Lifted out of the dialog that used to own it, unchanged, so the record's own
// in-place editor and anything else that edits a client run the same path: the
// same patches, the same two synchronisation calls in the same order, the same
// retry after a partial save.
import { supabase } from '@/integrations/supabase/client';
import { syncAuthorizationsFromLegacyColumns, resyncDerivedSchedules } from '@/lib/authorizations';
import { regenerateClientCycles } from '@/lib/billingSync';
import { authorizationDatePatch, authorizationNumberPatch, clearedAuthorizations } from '@/lib/clientAuthorizationDates';
import { hspDueDateFor } from '@/lib/billing';
import { assertEnteredDates } from '@/lib/dateSanity';

export interface ClientEditValues {
  first_name: string;
  last_name: string;
  email?: string;
  phone?: string;
  address?: string;
  member_id?: string;
  medicaid_id?: string;
  njhmis_id?: string;
  insurance?: string;
  level_of_need?: string;
  /**
   * Left out, the column is left alone, so a caller that does not show the
   * score cannot erase it by saving a phone number.
   */
  lon_score?: string;
  county?: string;
  mco_housing_manager?: string;
  date_of_birth?: string;
  intake_date?: string;
  iat_date?: string;
  hsp_150_date?: string;
  hsp_180_date?: string;
  auth_30_number?: string;
  auth_150_number?: string;
  auth_180_number?: string;
  closed_date?: string;
  reason_closed?: string;
  /**
   * Carried through as it is, never narrowed.
   *
   * Mapping anything unrecognised to 'active' would have reopened a closed
   * case on a save that was about a phone number. Closing and reopening are
   * their own acts; this only ever writes back what it was given.
   */
  status: string;
  notes?: string;
}

export interface SaveClientEditResult {
  /** True when the authorization history and derived schedules were rebuilt. */
  rebuilt: boolean;
}

/**
 * Write the edit, then rebuild whatever it invalidated.
 *
 * The two rebuild calls run in order and neither is optional when a date or a
 * number changed: the authorization history first, then the cycles and
 * touchpoints derived from it. Doing one without the other is the most
 * repeated source of defects in this app.
 */
export interface EditableClient {
  id: string;
  level_of_need?: string | null;
  lon_score?: number | null;
  auth_30_start?: string | null;
  auth_150_start?: string | null;
  auth_180_start?: string | null;
  iat_date?: string | null;
  hsp_150_date?: string | null;
  hsp_180_date?: string | null;
  auth_30_number?: string | null;
  auth_150_number?: string | null;
  auth_180_number?: string | null;
}

export async function saveClientEdit(
  client: EditableClient,
  data: ClientEditValues,
  /** True while retrying a save that failed after the row was already written. */
  retrying = false,
): Promise<SaveClientEditResult> {
  if (data.lon_score) {
    const score = Number(data.lon_score);
    if (!Number.isInteger(score) || score < 0 || score > 60) {
      throw new Error('The LON score must be a whole number from 0 to 60.');
    }
  }
  const datePatch = authorizationDatePatch(client, data);
  assertEnteredDates({ ...(datePatch as Record<string, unknown>), intake_date: (data as { intake_date?: string | null }).intake_date ?? null });
  const cleared = clearedAuthorizations(client, data);
  if (cleared.length) await refuseIfBilled(client.id, cleared);
  const numberPatch = authorizationNumberPatch(client, data);
  const isUnited = (data.insurance ?? '').toLowerCase().includes('united');
  const derivedHspDue = hspDueDateFor(data.iat_date || client.auth_30_start || null);

  const { error } = await supabase
    .from('clients')
    .update({
      first_name: data.first_name,
      last_name: data.last_name,
      email: data.email || null,
      phone: data.phone || null,
      address: data.address || null,
      member_id: data.member_id || null,
      // The same rule for these two, so a caller that does not show them
      // cannot blank them.
      ...(data.medicaid_id !== undefined ? { medicaid_id: data.medicaid_id || null } : {}),
      ...(data.njhmis_id !== undefined ? { njhmis_id: data.njhmis_id || null } : {}),
      insurance: data.insurance || null,
      level_of_need: data.level_of_need || null,
      ...(data.lon_score !== undefined
        ? { lon_score: data.lon_score ? Number(data.lon_score) : null }
        : {}),
      county: data.county || null,
      date_of_birth: data.date_of_birth || null,
      intake_date: data.intake_date || null,
      ...datePatch,
      ...numberPatch,
      hsp_due_date: derivedHspDue,
      closed_date: data.closed_date || null,
      reason_closed: data.reason_closed || null,
      ...(isUnited ? { mco_housing_manager: data.mco_housing_manager || null } : {}),
      status: data.status,
      notes: data.notes || null,
    })
    .eq('id', client.id)
    .select('id')
    .single();

  if (error) throw new Error(error.message);

  // From here the row is written; a failure is a partial save, and saying so
  // is what lets the person retry it.
  try {
    return await rebuildAfterSave(client, data, datePatch, numberPatch, cleared, retrying);
  } catch (err) {
    throw new PartialSaveError(err instanceof Error ? err.message : String(err));
  }
}

/** The row was saved; something rebuilt from it was not. Pressing Update again retries. */
export class PartialSaveError extends Error {
  readonly partial = true;
}

/**
 * A date with a filed claim behind it is billing history, and stays. Asked of
 * the database, which can see the claims whoever is saving (case managers
 * cannot read billing themselves).
 */
async function refuseIfBilled(clientId: string, cleared: { phase: string; label: string }[]): Promise<void> {
  const { data, error } = await (supabase as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: string | null; error: { message: string } | null }>;
  }).rpc('filed_claim_phase', { p_client_id: clientId, p_phases: cleared.map((c) => c.phase) });
  if (error) throw new Error(error.message);
  const filed = cleared.find((c) => c.phase === data);
  if (filed) {
    throw new Error(`A claim has been filed for the ${filed.label} authorization, so its start date can't be cleared.`);
  }
}

async function rebuildAfterSave(
  client: EditableClient,
  data: ClientEditValues,
  datePatch: Record<string, unknown>,
  numberPatch: Record<string, unknown>,
  cleared: { type: string }[],
  retrying: boolean,
): Promise<SaveClientEditResult> {
  // A cleared date removes that authorization: its record is cancelled rather
  // than left active with no date on the client.
  if (cleared.length) {
    const { data: row } = await supabase.from('clients').select('billing_round').eq('id', client.id).maybeSingle();
    const { error } = await supabase
      .from('client_authorizations')
      .update({ status: 'cancelled' })
      .eq('client_id', client.id)
      .eq('round', row?.billing_round ?? 1)
      .in('authorization_type', cleared.map((c) => c.type) as never)
      .in('status', ['active', 'pending']);
    if (error) throw new Error(error.message);
  }

  // A number alone is enough to need the sync: it is what the MCO is billed
  // against, and it lives on the authorization record, not here.
  const authorizationChanged =
    Object.keys(datePatch).length > 0 || Object.keys(numberPatch).length > 0;
  // A score under 18 makes the level Low Level (a database trigger), so a new
  // score can change billing even when the level box was left alone.
  const scoreChanged =
    data.lon_score !== undefined &&
    (data.lon_score ? Number(data.lon_score) : null) !== (client.lon_score ?? null);
  const billingChanged = (data.level_of_need || '') !== (client.level_of_need || '') || scoreChanged;

  // Retrying a partial save must run the synchronisation again even when the
  // client row already holds the requested date.
  if (authorizationChanged || retrying) {
    await syncAuthorizationsFromLegacyColumns(client.id);
  }
  if (authorizationChanged || billingChanged || retrying) {
    await resyncDerivedSchedules(client.id);
  }
  if (billingChanged) {
    await regenerateClientCycles(client.id).catch(() => {});
  }

  return { rebuilt: authorizationChanged || billingChanged || retrying };
}
