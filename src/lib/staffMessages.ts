// Staff messages: an admin sends a saved how-to message, with an optional
// screenshot, to staff. Each one is a notification of kind 'staff_message'
// (supabase/migrations/20261218033500_staff_messages.sql); every recipient gets their own row, so
// each keeps it, reads it and opens it again in their Inbox under Messages.
import { supabase } from '@/integrations/supabase/client';
import { visibleProfiles } from '@/lib/testAccounts';

export const STAFF_MESSAGE_BUCKET = 'staff-messages';

export interface StaffMessageDetails {
  /** The same for every copy of one message, so the Sent list shows it once. */
  message_id: string;
  text: string;
  image_path: string | null;
  sender_name: string;
}

export interface Recipient {
  id: string;
  name: string;
}

export interface SentMessage {
  message_id: string;
  title: string;
  text: string;
  image_path: string | null;
  created_at: string;
  recipients: string[];
  read: number;
}

// Newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (supabase.from as any)(name);

/** Everyone a message can go to: active staff and admins, never superadmins. */
export async function loadRecipients(): Promise<Recipient[]> {
  const [{ data: people, error }, { data: supers }] = await Promise.all([
    supabase.from('profiles').select('id, user_id, first_name, last_name, email').eq('active', true).order('first_name'),
    supabase.from('user_roles').select('user_id').eq('role', 'superadmin'),
  ]);
  if (error) throw new Error(error.message);
  const superIds = new Set((supers ?? []).map((r) => r.user_id as string));
  return visibleProfiles(people)
    .filter((p) => !superIds.has(p.user_id as string))
    .map((p) => ({ id: p.id as string, name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || (p.email as string) }));
}

/** Upload the picture into the sender's own folder. */
export async function uploadMessageImage(userId: string, blob: Blob): Promise<string> {
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(STAFF_MESSAGE_BUCKET)
    .upload(path, blob, { contentType: blob.type || 'image/png' });
  if (error) throw new Error(error.message);
  return path;
}

export async function sendStaffMessage(input: {
  senderId: string;
  senderName: string;
  recipientIds: string[];
  title: string;
  text: string;
  imagePath: string | null;
}): Promise<void> {
  const title = input.title.trim();
  if (!title) throw new Error('Enter a title.');
  if (!input.recipientIds.length) throw new Error('Choose at least one person.');
  const details: StaffMessageDetails = { message_id: crypto.randomUUID(), text: input.text.trim(), image_path: input.imagePath, sender_name: input.senderName };
  const firstLine = details.text.split('\n').find((l) => l.trim())?.trim() ?? null;
  const { error } = await table('notifications').insert(
    input.recipientIds.map((recipient_id) => ({
      recipient_id,
      kind: 'staff_message',
      title,
      body: firstLine,
      actor_id: input.senderId,
      details,
    })),
  );
  if (error) throw new Error(error.message);
}

/** Every staff message the person received, newest first. Kept forever. */
export async function loadMyStaffMessages(profileId: string) {
  const { data, error } = await table('notifications')
    .select('id, kind, title, body, client_id, client_form_id, created_at, read_at, details, actor_id')
    .eq('recipient_id', profileId)
    .eq('kind', 'staff_message')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** What the admin sent, one entry per message, with who it went to. */
export async function loadSentMessages(senderId: string, names: Map<string, string>): Promise<SentMessage[]> {
  const { data, error } = await table('notifications')
    .select('title, created_at, read_at, details, recipient_id')
    .eq('actor_id', senderId)
    .eq('kind', 'staff_message')
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  const byId = new Map<string, SentMessage>();
  for (const row of (data ?? []) as {
    title: string;
    created_at: string;
    read_at: string | null;
    details: StaffMessageDetails | null;
    recipient_id: string;
  }[]) {
    const id = row.details?.message_id ?? row.created_at;
    const entry =
      byId.get(id) ??
      byId
        .set(id, {
          message_id: id,
          title: row.title,
          text: row.details?.text ?? '',
          image_path: row.details?.image_path ?? null,
          created_at: row.created_at,
          recipients: [],
          read: 0,
        })
        .get(id)!;
    entry.recipients.push(names.get(row.recipient_id) ?? 'Former staff');
    if (row.read_at) entry.read += 1;
  }
  return [...byId.values()];
}

export async function messageImageUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(STAFF_MESSAGE_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}
