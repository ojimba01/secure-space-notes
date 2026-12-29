// One-time check of Availity's real file mailbox: signs in, lists the
// ReceiveFiles and SendFiles folders, and answers with counts by kind and the
// newest date only. No file is opened, uploaded or changed, and no file name
// is returned. Runs once: it refuses when a mailboxCheck1 row exists in
// availity_requests. It has no sign-in check (verify_jwt = false) so it can be
// started from outside the app; delete it once it has run.
import { createClient } from 'npm:@supabase/supabase-js@2';
import SftpClient from 'npm:ssh2-sftp-client@12';
import { mailboxConfig } from '../_shared/mailbox.ts';

type Entry = { name: string; type: string; modifyTime: number };
const why = (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) });

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { count } = await db.from('availity_requests').select('id', { count: 'exact', head: true }).eq('action', 'mailboxCheck1');
  if (count) return Response.json({ error: 'Already run.' }, { status: 409 });
  await db.from('availity_requests').insert({
    user_id: '00000000-0000-0000-0000-000000000000', action: 'mailboxCheck1', mode: 'standard', http_status: 0, trace_id: null,
  });

  const c = mailboxConfig((k) => Deno.env.get(k));
  // Always the real mailbox, read only, whatever AVAILITY_MAILBOX says.
  const host = Deno.env.get('AVAILITY_SFTP_HOST')?.trim() || 'files.availity.com';
  if (!c.username || !c.password) return Response.json({ error: 'AVAILITY_SFTP_USER or AVAILITY_SFTP_PASSWORD is not set.' }, { status: 409 });

  const sftp = new SftpClient();
  const started = Date.now();
  try {
    await sftp.connect({
      host, port: c.port, username: c.username, password: c.password, readyTimeout: 20_000,
      hostHash: 'sha256', hostVerifier: (hash: string) => { fingerprint = hash; return true; },
    });
    const kinds = (names: Entry[]) => {
      const files = names.filter((f) => f.type === '-');
      const by: Record<string, number> = {};
      for (const f of files) {
        const ext = (f.name.match(/\.([A-Za-z0-9]{1,6})$/)?.[1] ?? 'none').toUpperCase();
        by[ext] = (by[ext] ?? 0) + 1;
      }
      const newest = files.reduce((m, f) => Math.max(m, f.modifyTime), 0);
      return { files: files.length, folders: names.length - files.length, byExtension: by, newest: newest ? new Date(newest).toISOString() : null };
    };
    const top = ((await sftp.list('/')) as Entry[]).map((f) => `${f.type === 'd' ? 'folder' : 'file'} ${f.name}`);
    const receive = await sftp.list(c.receiveDir).then((l: Entry[]) => kinds(l), why);
    const send = await sftp.list(c.sendDir).then((l: Entry[]) => kinds(l), why);
    await db.from('availity_requests').update({ http_status: 200 }).eq('action', 'mailboxCheck1');
    return Response.json({ signedIn: true, host, port: c.port, hostKeySha256: fingerprint, seconds: (Date.now() - started) / 1000, top, receive, send });
  } catch (err) {
    await db.from('availity_requests').update({ http_status: 502 }).eq('action', 'mailboxCheck1');
    return Response.json({ signedIn: false, host, port: c.port, hostKeySha256: fingerprint, error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  } finally {
    await sftp.end().catch(() => undefined);
  }
});
let fingerprint: string | null = null;
