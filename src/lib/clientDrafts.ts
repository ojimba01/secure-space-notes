// Add New Client drafts (table client_drafts).
//
// Save draft keeps the form as far as it was filled in, whatever it holds,
// even no name and no checked dates. The draft belongs to the person who saved
// it, is not a client, and is on no client list, billing or calendar. One per
// person: reopening Add new client picks it up, and adding the client or
// Delete draft removes it. Documents dropped in are not kept, only the boxes.
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';

export interface ClientDraft {
  values: Record<string, string>;
  callAnswered: boolean;
  updatedAt: string;
}

/** Only the boxes that hold something, as text. */
export function draftValues(values: Record<string, unknown>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string' && value.trim() !== '') kept[key] = value;
  }
  return kept;
}

export async function loadClientDraft(userId: string): Promise<ClientDraft | null> {
  const { data, error } = await supabase
    .from('client_drafts')
    .select('form_values, call_answered, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const values = draftValues((data.form_values ?? {}) as Record<string, unknown>);
  if (!Object.keys(values).length) return null;
  return { values, callAnswered: data.call_answered, updatedAt: data.updated_at };
}

export async function saveClientDraft(
  userId: string,
  values: Record<string, unknown>,
  callAnswered: boolean,
): Promise<void> {
  const { error } = await supabase.from('client_drafts').upsert(
    {
      user_id: userId,
      form_values: draftValues(values) as Json,
      call_answered: callAnswered,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
}

export async function deleteClientDraft(userId: string): Promise<void> {
  const { error } = await supabase.from('client_drafts').delete().eq('user_id', userId);
  if (error) throw error;
}
