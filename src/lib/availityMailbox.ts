// Availity's file mailbox, through the `availity-mailbox` edge function, which
// holds the mailbox login (supabase/functions/availity-mailbox).
import { supabase } from '@/integrations/supabase/client';

export type MailboxMode = 'off' | 'read' | 'test' | 'live';
/** Whether claim files can be sent in this mode. */
export const canSend = (s: MailboxStatus | null) => !!s?.ready && (s.mode === 'test' || s.mode === 'live');
export interface MailboxStatus {
  mode: MailboxMode; ready: boolean; problem: string | null;
  /** Days until Availity's 90-day password expiry, counted from the first login with it. */
  passwordDaysLeft?: number | null;
}

/** The warning to show about the mailbox, or null. */
export function mailboxWarning(s: MailboxStatus | null): string | null {
  if (!s || s.mode === 'off') return null;
  if (!s.ready) return s.problem;
  const d = s.passwordDaysLeft;
  if (d === null || d === undefined || d > 14) return null;
  return d <= 0 ? 'The Availity mailbox password has expired. Reset it in Availity.' : `The Availity mailbox password expires in ${d} day${d === 1 ? '' : 's'}.`;
}
export interface MailboxFile { name: string; size: number; modified: string }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('availity-mailbox', { body });
  if (error) {
    let reason = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      const parsed = ctx ? await ctx.json() : null;
      if (parsed?.error) reason = parsed.detail ? `${parsed.error} ${parsed.detail}` : parsed.error;
    } catch {
      // Keep the generic message.
    }
    throw new Error(reason);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** null when the function is not deployed or cannot be reached. */
export async function mailboxStatus(): Promise<MailboxStatus | null> {
  try {
    const s = await call<MailboxStatus>({ action: 'status' });
    return s?.mode ? s : null;
  } catch {
    return null;
  }
}

export const sendClaimFile = (fileName: string, text: string) =>
  call<{ sent: boolean; fileName: string; mode: MailboxMode }>({ action: 'send', fileName, text });

export const listReplyFiles = () => call<{ files: MailboxFile[]; mode: MailboxMode }>({ action: 'list' });

export const readReplyFile = (name: string) => call<{ name: string; text: string }>({ action: 'get', name });

/** What a file in ReceiveFiles is, from its name and first characters. */
export function replyFileKind(name: string, text?: string): 'Payment (835)' | 'Batch report' | 'Acknowledgement' | 'Other' {
  const upper = name.toUpperCase();
  const head = text?.slice(0, 2000) ?? '';
  if (/\*835\*|ST\*835/.test(head) || /835|ERA/.test(upper)) return 'Payment (835)';
  if (upper.endsWith('.EBT') || upper.endsWith('.EBR')) return 'Batch report';
  if (/\*999\*|ST\*999|TA1\*/.test(head) || /999|TA1|\.ACK$/.test(upper)) return 'Acknowledgement';
  return 'Other';
}
