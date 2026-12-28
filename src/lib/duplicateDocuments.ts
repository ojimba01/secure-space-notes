// One copy of each document.
//
// Every stored document carries a SHA-256 fingerprint of its file
// (client_forms.file_hash). Uploading the same file again is stopped here,
// before anything is stored, so a document is never filed twice: not on the
// same client by two people, and not on a second client by mistake.
import { supabase } from '@/integrations/supabase/client';

export interface StoredCopy {
  id: string;
  client_id: string;
  title: string | null;
  form_type: string | null;
  created_at: string | null;
  clientName: string | null;
}

/** The document already stored with this fingerprint, if the person can see it. */
export async function findStoredCopy(fileHash: string): Promise<StoredCopy | null> {
  const { data, error } = await supabase
    .from('client_forms')
    .select('id, client_id, title, form_type, created_at, clients(first_name, last_name)')
    .eq('file_hash', fileHash)
    .order('created_at', { ascending: true })
    .limit(1);
  // A failed check must not block an upload: the worst case is a duplicate.
  if (error || !data?.length) return null;
  const row = data[0] as unknown as Omit<StoredCopy, 'clientName'> & { clients: { first_name: string | null; last_name: string | null } | null };
  const name = [row.clients?.first_name, row.clients?.last_name].filter(Boolean).join(' ');
  return { id: row.id, client_id: row.client_id, title: row.title, form_type: row.form_type, created_at: row.created_at, clientName: name || null };
}

const usDay = (iso: string | null) => {
  if (!iso) return null;
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${m}/${d}/${y}`;
};

/** What the person is told when the file is already stored. */
export function duplicateMessage(copy: StoredCopy, clientId: string): string {
  const what = copy.title || copy.form_type || 'This document';
  const when = usDay(copy.created_at);
  const where = copy.client_id === clientId ? 'this client' : copy.clientName ?? 'another client';
  return `This file is already saved on ${where} as ${what}${when ? `, added ${when}` : ''}.`;
}
