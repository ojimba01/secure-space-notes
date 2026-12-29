// Availity's file mailbox, for Billing: puts a claim file (837P) in the
// SendFiles folder and lists and reads the files Availity leaves in
// ReceiveFiles (batch reports, acknowledgements and payment files).
//
// The browser never holds the mailbox login. Admins and superadmins only,
// checked against user_roles. Settings are described in ../_shared/mailbox.ts;
// with AVAILITY_MAILBOX unset nothing connects.
//
// Each upload, list and read is written to availity_requests (action and
// result only; file contents carry member details and are not stored).
import { Buffer } from 'node:buffer';
import { createClient } from 'npm:@supabase/supabase-js@2';
import SftpClient from 'npm:ssh2-sftp-client@12';
import { claimFileProblem, mailboxConfig, mailboxProblem, safeFileName, type MailboxConfig } from '../_shared/mailbox.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
/** One entry of an SFTP folder listing. */
type Entry = { name: string; type: string; size: number; modifyTime: number };

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

async function withMailbox<T>(c: MailboxConfig, work: (sftp: SftpClient) => Promise<T>): Promise<T> {
  const sftp = new SftpClient();
  await sftp.connect({
    host: c.host,
    port: c.port,
    username: c.username,
    password: c.password,
    readyTimeout: 20_000,
    // Pin the server when a fingerprint is set: any other key is refused.
    ...(c.hostKey
      ? {
          hostHash: 'sha256',
          hostVerifier: (hash: string) => hash.toLowerCase() === c.hostKey.replace(/:/g, '').toLowerCase(),
        }
      : {}),
  });
  try {
    return await work(sftp);
  } finally {
    await sftp.end().catch(() => undefined);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: who } = await asCaller.auth.getUser();
  if (!who?.user) return json({ error: 'Sign in again.' }, 401);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: roleRows } = await admin.from('user_roles').select('role').eq('user_id', who.user.id);
  const roles = new Set((roleRows ?? []).map((r: { role: string }) => r.role));
  if (!roles.has('admin') && !roles.has('superadmin')) return json({ error: 'Only admins can use Availity.' }, 403);

  let input: { action?: string; fileName?: string; text?: string; name?: string };
  try {
    input = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  const c = mailboxConfig((k) => Deno.env.get(k));
  const problem = mailboxProblem(c);
  if (input.action === 'status') return json({ mode: c.mode, ready: !problem, problem });
  if (problem) return json({ error: problem, mode: c.mode }, 409);

  const audit = (action: string, status: number, trace: string | null = null) =>
    admin.from('availity_requests').insert({
      user_id: who.user.id, action, mode: c.mode === 'test' ? 'sandbox' : 'standard', http_status: status, trace_id: trace,
    }).then(() => undefined, () => undefined);

  try {
    if (input.action === 'send') {
      const refuse = claimFileProblem(input.fileName, input.text, c.mode);
      if (refuse) return json({ error: refuse, mode: c.mode }, 400);
      const target = `${c.sendDir}/${input.fileName}`;
      await withMailbox(c, async (sftp) => {
        if (await sftp.exists(target)) throw new Error('A file with this name is already in the mailbox.');
        // Availity picks files up as soon as they appear, so the file is
        // written under a temporary name and renamed when complete.
        const part = `${target}.part`;
        await sftp.put(Buffer.from(input.text!, 'ascii'), part);
        await sftp.rename(part, target);
      });
      await audit('mailboxSend', 200, input.fileName!);
      return json({ sent: true, fileName: input.fileName, mode: c.mode });
    }

    if (input.action === 'list') {
      const files = (await withMailbox(c, (sftp) => sftp.list(c.receiveDir))) as Entry[];
      await audit('mailboxList', 200);
      return json({
        mode: c.mode,
        files: files
          .filter((f) => f.type === '-')
          .map((f) => ({ name: f.name, size: f.size, modified: new Date(f.modifyTime).toISOString() }))
          .sort((a, b) => b.modified.localeCompare(a.modified)),
      });
    }

    if (input.action === 'get') {
      const name = safeFileName(input.name);
      if (!name) return json({ error: 'Bad file name.' }, 400);
      const data = await withMailbox(c, (sftp) => sftp.get(`${c.receiveDir}/${name}`));
      const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
      if (bytes.length > 5_000_000) return json({ error: 'The file is too large to open here.' }, 413);
      await audit('mailboxGet', 200, name);
      return json({ mode: c.mode, name, text: new TextDecoder('latin1').decode(bytes) });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await audit(`mailbox:${input.action}`, 502);
    return json({ error: 'Could not use the Availity mailbox.', detail: message, mode: c.mode }, 502);
  }
});
