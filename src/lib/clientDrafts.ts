// Add New Client drafts (table client_drafts).
//
// Save draft keeps the form as far as it was filled in, whatever it holds,
// even no name and no checked dates, and the documents dropped in with what was
// read off them. The draft belongs to the person who saved it, is not a client,
// and is on no client list, billing or calendar. One per person: reopening Add
// new client picks it up, and adding the client or Delete draft removes it.
//
// A draft's documents are stored at client-files/<user id>/client-drafts/...,
// which only that person can read or remove.
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { DocumentReading } from '@/lib/documentIntake';

const BUCKET = 'client-files';

/** A document as the draft keeps it: where the file is, and what was read off it. */
interface DraftDocument extends Omit<DocumentReading, 'file'> {
  path: string;
  name: string;
  type: string;
}

export interface ClientDraft {
  values: Record<string, string>;
  callAnswered: boolean;
  readings: DocumentReading[];
  updatedAt: string;
}

/**
 * Where each document's file is already stored, so saving again does not
 * upload it twice. Files that came back from a draft are in it too.
 */
const storedAt = new WeakMap<File, string>();

/** Only the boxes that hold something, as text. */
export function draftValues(values: Record<string, unknown>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string' && value.trim() !== '') kept[key] = value;
  }
  return kept;
}

const draftFolder = (userId: string) => `${userId}/client-drafts`;
const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'document';

async function storedDocuments(userId: string): Promise<DraftDocument[]> {
  const { data } = await supabase.from('client_drafts').select('documents').eq('user_id', userId).maybeSingle();
  return Array.isArray(data?.documents) ? (data!.documents as unknown as DraftDocument[]) : [];
}

async function removeFiles(paths: string[]): Promise<void> {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export async function loadClientDraft(userId: string): Promise<ClientDraft | null> {
  const { data, error } = await supabase
    .from('client_drafts')
    .select('form_values, call_answered, documents, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const values = draftValues((data.form_values ?? {}) as Record<string, unknown>);
  const documents = Array.isArray(data.documents) ? (data.documents as unknown as DraftDocument[]) : [];

  const readings: DocumentReading[] = [];
  for (const doc of documents) {
    const { data: blob } = await supabase.storage.from(BUCKET).download(doc.path);
    if (!blob) continue;
    const { path, name, type, ...reading } = doc;
    const file = new File([blob], name, { type: type || blob.type });
    storedAt.set(file, path);
    readings.push({ ...reading, file });
  }

  if (!Object.keys(values).length && !readings.length) return null;
  return { values, callAnswered: data.call_answered, readings, updatedAt: data.updated_at };
}

export async function saveClientDraft(
  userId: string,
  values: Record<string, unknown>,
  callAnswered: boolean,
  readings: DocumentReading[] = [],
): Promise<void> {
  const before = await storedDocuments(userId);

  const documents: DraftDocument[] = [];
  for (const [i, reading] of readings.entries()) {
    const { file, ...rest } = reading;
    let path = storedAt.get(file);
    if (!path) {
      path = `${draftFolder(userId)}/${Date.now()}-${i}-${safeName(file.name)}`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, file, { contentType: file.type || undefined, upsert: true });
      if (error) throw new Error(`${file.name} could not be saved: ${error.message}`);
      storedAt.set(file, path);
    }
    documents.push({ ...rest, path, name: file.name, type: file.type });
  }

  const { error } = await supabase.from('client_drafts').upsert(
    {
      user_id: userId,
      form_values: draftValues(values) as Json,
      call_answered: callAnswered,
      documents: documents as unknown as Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;

  // Documents taken out since the last save.
  const kept = new Set(documents.map((d) => d.path));
  await removeFiles(before.map((d) => d.path).filter((p) => !kept.has(p))).catch(() => {});
}

export async function deleteClientDraft(userId: string): Promise<void> {
  const before = await storedDocuments(userId);
  const { error } = await supabase.from('client_drafts').delete().eq('user_id', userId);
  if (error) throw error;
  await removeFiles(before.map((d) => d.path)).catch(() => {});
}
