// Remind: an admin asks a client's case manager to call them again.
//
// The database decides when a reminder still counts (docs/call-reminders-
// migration.sql): one per unanswered attempt, to the current case manager.
// A new attempt or a new case manager makes Remind available again. Until
// that migration is applied, the status call fails and Remind stays hidden.
import { supabase } from '@/integrations/supabase/client';

export interface CallReminder {
  sentAt: string;
  sentBy: string;
}

export type RemindState = 'hidden' | 'available' | 'sent';

/** What the Remind control shows for one client on the admin's list. */
export function remindState(
  row: { managerId: string | null; awaitingAnother: boolean },
  reminder: CallReminder | undefined,
  enabled: boolean,
): RemindState {
  if (!enabled || !row.awaitingAnother || !row.managerId) return 'hidden';
  return reminder ? 'sent' : 'available';
}

// Newer than the generated types.
const rpc = (name: string, args: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabase as any).rpc(name, args) as Promise<{ data: unknown; error: { message: string } | null }>;

/**
 * The reminders that still count for these clients. `enabled` is false when
 * the reminder functions are not in the database yet.
 */
export async function loadCallReminders(clientIds: string[]): Promise<{ enabled: boolean; byClient: Map<string, CallReminder> }> {
  const byClient = new Map<string, CallReminder>();
  if (!clientIds.length) return { enabled: true, byClient };
  const { data, error } = await rpc('call_reminder_status', { p_client_ids: clientIds });
  if (error) return { enabled: false, byClient };
  for (const r of (data ?? []) as { client_id: string; sent_at: string; sent_by: string | null }[]) {
    byClient.set(r.client_id, { sentAt: r.sent_at, sentBy: r.sent_by ?? '' });
  }
  return { enabled: true, byClient };
}

const REMIND_ERROR: Record<string, string> = {
  no_case_manager: 'Assign a case manager first.',
  already_reached: 'This client has already been reached.',
  not_active: 'This client is not active.',
  not_allowed: 'Only admins can send reminders.',
  no_client: 'This client no longer exists.',
};

/** Send a reminder, or get the time of the one already sent. */
export async function sendCallReminder(clientId: string): Promise<string> {
  const { data, error } = await rpc('send_call_reminder', { p_client_id: clientId });
  if (error) {
    const code = Object.keys(REMIND_ERROR).find((k) => error.message?.includes(k));
    throw new Error(code ? REMIND_ERROR[code] : error.message);
  }
  return data as string;
}
