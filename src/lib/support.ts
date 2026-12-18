// Support tickets (docs/support-tickets.sql): opened from the Support button,
// answered on the Support tickets page.
import { supabase } from '@/integrations/supabase/client';
import type { Diagnostic } from '@/lib/errorMessages';
import { GUIDES } from '@/lib/helpGuides';

// The tables are newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = (table: string) => (supabase.from as any)(table);

export const BUCKET = 'support-attachments';

/** action_required: support asked a follow-up question and waits on the person. */
export type TicketStatus = 'open' | 'in_progress' | 'action_required' | 'resolved' | 'closed';

export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  action_required: 'Action required',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const STATUS_CLASS: Record<TicketStatus, string> = {
  open: 'bg-attention-soft text-attention',
  in_progress: 'bg-accent text-primary',
  action_required: 'bg-danger/10 text-danger',
  resolved: 'bg-success-soft text-success',
  closed: 'bg-muted text-muted-foreground',
};

export interface Attachment {
  path: string;
  kind: 'screenshot' | 'recording' | 'file';
  name?: string;
}

export interface Ticket {
  id: string;
  created_by: string;
  /** Empty on requests sent before titles existed. */
  title: string | null;
  message: string;
  page_url: string | null;
  status: TicketStatus;
  attachments: Attachment[];
  created_at: string;
  updated_at: string;
  requester_seen_at: string;
  last_support_reply_at: string | null;
  resolved_at?: string | null;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  author: string;
  body: string;
  from_support: boolean;
  attachments: Attachment[];
  created_at: string;
  /** Formatted version of body (lib/richText), on replies written with formatting. */
  body_rich?: unknown;
}

const TICKET_COLUMNS =
  'id, created_by, title, message, page_url, status, attachments, created_at, updated_at, requester_seen_at, last_support_reply_at, resolved_at';

/** A ticket has a reply the person has not read yet. */
export const hasNewReply = (t: Ticket) =>
  !!t.last_support_reply_at && t.last_support_reply_at > t.requester_seen_at;

/** Resolved since the person last looked: the cue for the resolved banner. */
export const newlyResolved = (t: Ticket) =>
  t.status === 'resolved' && !!t.resolved_at && t.resolved_at > t.requester_seen_at;

/** Upload a screenshot, recording or file into the person's own folder. */
export async function uploadAttachment(
  userId: string,
  blob: Blob,
  kind: Attachment['kind'],
  name: string,
): Promise<Attachment> {
  const safe = name.replace(/[^a-z0-9._-]+/gi, '-').slice(-80) || 'file';
  const path = `${userId}/${crypto.randomUUID()}/${safe}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type || 'application/octet-stream' });
  if (error) throw new Error(error.message);
  return { path, kind, name };
}

/** Email support about a new ticket or a reply. Failing to email never fails the ticket. */
/** The author written on the support assistant's automatic replies (supabase/functions/support-answer). */
export const SUPPORT_ASSISTANT = '00000000-0000-0000-0000-000000000000';

/**
 * Lets the support assistant answer a new request with the Help guide steps
 * and their circled screenshots. It replies only when a guide fits; the
 * function picks which guides this person can see.
 */
export async function askSupportAssistant(ticketId: string): Promise<void> {
  try {
    const guides = GUIDES.map((g) => ({ id: g.id, title: g.title, audience: g.audience, steps: g.steps }));
    await supabase.functions.invoke('support-answer', { body: { ticketId, guides } });
  } catch {
    // Support answers as before.
  }
}

export async function notifySupport(ticketId: string, messageId?: string): Promise<void> {
  try {
    await supabase.functions.invoke('support-notify', { body: { ticketId, messageId } });
  } catch {
    // The ticket is saved and shows on the Support tickets page regardless.
  }
}

/** The title to show for a ticket: its own, or the start of the message for older ones. */
export const ticketTitle = (t: Pick<Ticket, 'title' | 'message'>): string => {
  if (t.title?.trim()) return t.title.trim();
  const first = t.message.trim().split('\n')[0];
  return first.length > 60 ? `${first.slice(0, 57)}…` : first;
};

/**
 * diagnostics: the redacted error records the person chose to send
 * (recentDiagnostics, src/lib/errorMessages.ts). Nothing is sent unless chosen.
 */
export async function openTicket(
  title: string,
  message: string,
  attachments: Attachment[],
  diagnostics: Diagnostic[] = [],
): Promise<Ticket> {
  const base = {
    title: title.trim(),
    message: message.trim(),
    attachments,
    page_url: window.location.href,
    user_agent: navigator.userAgent,
  };
  // Until the diagnostics column exists (docs/proposals/NOT-APPLIED-support-ticket-diagnostics.sql), the
  // request is sent without them.
  let result = await db('support_tickets')
    .insert(diagnostics.length ? { ...base, diagnostics: diagnostics.slice(0, 5) } : base)
    .select(TICKET_COLUMNS)
    .single();
  if (result.error && diagnostics.length && /diagnostics/i.test(result.error.message)) {
    result = await db('support_tickets').insert(base).select(TICKET_COLUMNS).single();
  }
  const { data, error } = result;
  if (error) throw error;
  void notifySupport(data.id);
  void askSupportAssistant(data.id);
  return data as Ticket;
}

/** The error details a ticket was sent with, newest first. Empty when there are none or the column is missing. */
export async function loadTicketDiagnostics(ticketId: string): Promise<Diagnostic[]> {
  const { data, error } = await db('support_tickets').select('diagnostics').eq('id', ticketId).maybeSingle();
  if (error || !data) return [];
  const list = (data as { diagnostics?: unknown }).diagnostics;
  return Array.isArray(list) ? (list as Diagnostic[]) : [];
}

export async function loadMyTickets(userId: string): Promise<Ticket[]> {
  const { data } = await db('support_tickets')
    .select(TICKET_COLUMNS)
    .eq('created_by', userId)
    .order('updated_at', { ascending: false })
    .limit(50);
  return (data ?? []) as Ticket[];
}

export async function loadAllTickets(): Promise<Ticket[]> {
  const { data, error } = await db('support_tickets')
    .select(TICKET_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  return (data ?? []) as Ticket[];
}

export async function loadMessages(ticketId: string): Promise<TicketMessage[]> {
  const { data } = await db('support_ticket_messages')
    .select('id, ticket_id, author, body, body_rich, from_support, attachments, created_at')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true });
  return (data ?? []) as TicketMessage[];
}

export interface ReplyExtras {
  /** The formatted version of body, when it uses any formatting. */
  rich?: unknown;
  attachments?: Attachment[];
}

export async function reply(
  ticketId: string,
  body: string,
  fromSupport: boolean,
  extras: ReplyExtras = {},
): Promise<void> {
  const { data, error } = await db('support_ticket_messages')
    .insert({
      ticket_id: ticketId,
      body: body.trim(),
      from_support: fromSupport,
      body_rich: extras.rich ?? null,
      attachments: extras.attachments ?? [],
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  if (!fromSupport) void notifySupport(ticketId, data.id);
}

/**
 * Support asks the person something. The status changes first, so the
 * pop-up the reply raises already offers Respond to follow-up.
 */
export async function askFollowUp(ticketId: string, body: string, extras: ReplyExtras = {}): Promise<void> {
  await setStatus(ticketId, 'action_required');
  await reply(ticketId, body, true, extras);
}

export async function markSeen(ticketId: string): Promise<void> {
  await db('support_tickets').update({ requester_seen_at: new Date().toISOString() }).eq('id', ticketId);
}

export async function setStatus(ticketId: string, status: TicketStatus): Promise<void> {
  const { error } = await db('support_tickets').update({ status }).eq('id', ticketId);
  if (error) throw new Error(error.message);
}

export async function signedUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}
