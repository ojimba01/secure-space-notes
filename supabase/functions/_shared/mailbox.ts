// Availity's file mailbox (secure FTP): settings and the checks made before a
// claim file is put in it. No network here, so the tests can load it.
//
// Settings (Supabase function secrets):
//   AVAILITY_MAILBOX        off (default) | read | test | live
//   AVAILITY_SFTP_USER      the mailbox login made in Availity under
//   AVAILITY_SFTP_PASSWORD  Claims & Payments > FTP and EDI Connection Services
//   AVAILITY_SFTP_HOST_KEY  optional: the server's SHA256 key hash in hex, to
//                           refuse any other server
//   AVAILITY_SFTP_HOST / AVAILITY_SFTP_PORT  optional overrides (local tests)
//
// read  Availity's real mailbox, read only: files can be listed and opened,
//       and nothing can be sent. For the first sign-in check.
// test  Availity's test mailbox (qa-ftp.availity.com). Claim files must carry
//       the test flag (ISA15 = T), so no payer pays them.
<<<<<<< HEAD
// live  Availity's mailbox (files.availity.com, port 22 since 10/31/2024;
//       the old ftp.availity.com port 9922 no longer resolves). Claim files must carry the
=======
// live  Availity's mailbox (ftp.availity.com). Claim files must carry the
>>>>>>> origin/main
//       production flag (ISA15 = P).

export type MailboxMode = 'off' | 'read' | 'test' | 'live';

export interface MailboxConfig {
  mode: MailboxMode;
  host: string;
  port: number;
  username: string;
  password: string;
  hostKey: string;
  sendDir: string;
  receiveDir: string;
}

const HOSTS: Record<Exclude<MailboxMode, 'off'>, string> = {
<<<<<<< HEAD
  read: 'files.availity.com',
  test: 'qa-ftp.availity.com',
  live: 'files.availity.com',
=======
  read: 'ftp.availity.com',
  test: 'qa-ftp.availity.com',
  live: 'ftp.availity.com',
>>>>>>> origin/main
};

export function mailboxConfig(env: (k: string) => string | undefined): MailboxConfig {
  const raw = (env('AVAILITY_MAILBOX') ?? '').trim().toLowerCase();
  const mode: MailboxMode = raw === 'read' || raw === 'test' || raw === 'live' ? raw : 'off';
  return {
    mode,
    host: env('AVAILITY_SFTP_HOST')?.trim() || (mode === 'off' ? '' : HOSTS[mode]),
<<<<<<< HEAD
    port: Number(env('AVAILITY_SFTP_PORT') || 22),
=======
    port: Number(env('AVAILITY_SFTP_PORT') || 9922),
>>>>>>> origin/main
    username: env('AVAILITY_SFTP_USER')?.trim() ?? '',
    password: env('AVAILITY_SFTP_PASSWORD') ?? '',
    hostKey: env('AVAILITY_SFTP_HOST_KEY')?.trim() ?? '',
    sendDir: '/SendFiles',
    receiveDir: '/ReceiveFiles',
  };
}

/** Why the mailbox cannot be used, or null when it can. */
export function mailboxProblem(c: MailboxConfig): string | null {
  if (c.mode === 'off') return 'Sending files to Availity is turned off.';
  if (!c.username || !c.password) return 'The Availity mailbox login is not set up.';
  return null;
}

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function safeFileName(name: unknown): string | null {
  return typeof name === 'string' && FILE_NAME.test(name) && !name.includes('..') ? name : null;
}

/** Checks a claim file before upload. Returns the reason to refuse, or null. */
export function claimFileProblem(fileName: unknown, text: unknown, mode: MailboxMode): string | null {
  if (mode === 'off' || mode === 'read') return 'Sending claim files is turned off.';
  if (!safeFileName(fileName)) return 'Bad file name.';
  if (typeof text !== 'string' || !text.startsWith('ISA')) return 'Not a claim file.';
  if (text.length > 1_000_000) return 'The file is too large.';
  if (!/^[\x20-\x7E\r\n]*$/.test(text)) return 'The file has characters Availity does not accept.';
  // ISA is fixed width: the element separator is character 4 and ISA15 is the
  // usage flag, P for production and T for test.
  const sep = text[3];
  const isa = text.slice(0, 106).split(sep);
  if (isa.length < 17) return 'The file header is incomplete.';
  const usage = isa[15];
  if (mode === 'test' && usage !== 'T') return 'The test mailbox takes only test files.';
  if (mode === 'live' && usage !== 'P') return 'A test file cannot go to the live mailbox.';
  if (!text.includes(`${sep}005010X222A1`)) return 'Only professional claim files (837P) can be sent.';
  return null;
}
