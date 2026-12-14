// What a person reads when something goes wrong.
//
// The server's own words never reach the screen. They can name a table, a
// constraint or a client, and they do not say what to do. Every error is
// turned into a plain sentence here, and given a short Support reference. The
// server's words are kept in this browser under that reference, and a Support
// request sends them along (src/lib/support.ts), so Support can trace the
// problem without anyone reading it off the screen.
//
// Rules (docs/copy.md, "Error messages"):
//   - Say what is wrong, then what to do, in plain words.
//   - A specific message only when the cause is certain: a known constraint, a
//     column known to be a box on the screen, a permission rule checked for
//     the person's role. Otherwise a neutral message and the reference.
//   - The remedy is for the workflow it is shown in. Callers pass their own
//     wording for permission problems and partial saves.

/** A message the app wrote for people. Shown as it is. */
export class UserFacingError extends Error {
  /** The form field the message is about, when there is one. */
  readonly field?: string;
  constructor(message: string, field?: string) {
    super(message);
    this.name = 'UserFacingError';
    this.field = field;
  }
}

/** A write the database accepted but applied to nothing, which is how a refused update looks. */
export class NothingSavedError extends Error {
  constructor(what: string) {
    super(`No rows were updated (${what})`);
    this.name = 'NothingSavedError';
  }
}

export type ErrorKind =
  | 'ours'
  | 'permission'
  | 'network'
  | 'signin'
  | 'duplicate'
  | 'missing'
  | 'date'
  | 'not_found'
  | 'timeout'
  | 'too_large'
  | 'database_rule'
  | 'unknown';

export interface ExplainOptions {
  /** What to say when the database refuses for permission. Required wording for the workflow. */
  permission?: string;
  /** Plain message per unique constraint name, for constraints whose meaning is certain. */
  constraints?: Record<string, string>;
  /** Box label per database column, only for columns that are a box on this screen. */
  fields?: Record<string, string>;
  /** Short name of what was being done, kept with the diagnostics. */
  action?: string;
}

export interface Explained {
  kind: ErrorKind;
  /** The sentences to show. */
  message: string;
  /** The column the problem is about, when it is a box on this screen. */
  column?: string;
  /** The Support reference, for problems the person cannot fix by editing a box. */
  reference?: string;
}

interface Raw {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
  status?: number;
}

function rawOf(err: unknown): Raw {
  if (err == null) return { message: '' };
  if (typeof err === 'string') return { message: err };
  const e = err as {
    code?: unknown; message?: unknown; details?: unknown; hint?: unknown; status?: unknown;
    statusCode?: unknown; context?: { status?: unknown };
  };
  const status = Number(e.status ?? e.statusCode ?? e.context?.status);
  return {
    code: typeof e.code === 'string' ? e.code : undefined,
    message: typeof e.message === 'string' ? e.message : String(err),
    details: typeof e.details === 'string' ? e.details : undefined,
    hint: typeof e.hint === 'string' ? e.hint : undefined,
    status: Number.isFinite(status) ? status : undefined,
  };
}

/** Messages the database raises on purpose, said plainly. Each is true for every role that can see it. */
const DATABASE_RULES: [RegExp, string][] = [
  [/^Not signed in$/i, 'SIGNIN'],
  [/^Sign in to start a visit/i, 'SIGNIN'],
  [/^You can start visits only for your own clients/i, 'You can start a visit only for a client assigned to you.'],
  [/^End your current visit before starting another/i, 'You already have a visit in progress. End that visit before you start a new one.'],
  [/^This visit is already ended or is not yours/i, 'This visit has already ended, or another case manager started it. Refresh the page to see where it stands.'],
  [/^That is not your case to close/i, 'You can close only a case assigned to you.'],
  [/^You cannot file documents for this client/i, 'You can add documents only for a client assigned to you.'],
  [/^Not permitted to regenerate billing cycles/i, 'Your account cannot update billing for this client.'],
  [/^(Client not found|No such client)$/i, 'The app could not find this client. The client may have been removed. Refresh the page.'],
  [/^File not found$/i, 'The app could not find this file. It may have been removed. Refresh the page.'],
  [/^Profile not found$/i, 'SIGNIN'],
  [/^Client is already assigned to this employee/i, 'This client is already assigned to that case manager.'],
  [/^Target employee not found or is inactive/i, 'That case manager’s account is turned off. Choose an active case manager.'],
  [/^Only administrators can reassign clients/i, 'Only an administrator can reassign a client.'],
  [/^Only administrators can approve or request changes on forms/i, 'Only an administrator can approve a form or ask for changes.'],
  [/^Only (admins|administrators) can activate users/i, 'Only an administrator can turn on a staff account.'],
  [/^Only (admins|administrators) can deactivate users/i, 'Only an administrator can turn off a staff account.'],
  [/^Only super-admins can activate/i, 'Only a superadmin can turn on this account.'],
  [/^Only super-admins can deactivate/i, 'Only a superadmin can turn off this account.'],
  [/^Only super-admins can change admin rights/i, 'Only a superadmin can give or remove administrator access.'],
  [/^Cannot modify a super-admin account/i, 'Superadmin accounts cannot be changed here.'],
  [/^You cannot deactivate your own account/i, 'You cannot turn off your own account.'],
];

export const SIGNIN_MESSAGE =
  'Your sign-in has ended. What you entered is still on this screen. Sign in again in a new tab, then come back to this tab and try again.';
const NETWORK_MESSAGE = 'The app could not reach the server. Check your internet connection, then try again.';
const DUPLICATE_MESSAGE =
  'The server refused this change because it conflicts with information already saved. Refresh the page to see the current information.';
const UNKNOWN_MESSAGE = 'Something went wrong, and the app could not tell what. Try again. If it happens again, send a Support request.';

/** Whether the error means the sign-in has run out. Records nothing. */
export function isSignInError(err: unknown): boolean {
  if (err instanceof UserFacingError) return false;
  const raw = rawOf(err);
  const text = `${raw.message} ${raw.details ?? ''}`;
  return raw.code === 'PGRST301' || raw.code === 'PGRST303' || raw.status === 401 ||
    /jwt expired|invalid jwt|refresh token|session (not found|missing|expired)/i.test(text);
}

/** Turn any error into plain words. Never returns the server's own text. */
export function explainError(err: unknown, options: ExplainOptions = {}): Explained {
  if (err instanceof UserFacingError) return { kind: 'ours', message: err.message, column: err.field };

  const raw = rawOf(err);
  const text = `${raw.message} ${raw.details ?? ''}`;
  const withRef = (kind: ErrorKind, message: string, column?: string): Explained => {
    const reference = recordDiagnostic(raw, options.action);
    return { kind, message, column, reference };
  };

  if (err instanceof NothingSavedError || raw.code === '42501' || /row-level security|permission denied/i.test(text) || raw.status === 403) {
    return withRef('permission', options.permission ?? 'Your account does not have permission to make this change.');
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(text)) {
    return withRef('network', NETWORK_MESSAGE);
  }
  if (isSignInError(err)) {
    return withRef('signin', SIGNIN_MESSAGE);
  }
  if (raw.code === '23505' || /duplicate key value/i.test(text)) {
    const constraint = /unique constraint "([^"]+)"/.exec(text)?.[1];
    const known = constraint ? options.constraints?.[constraint] : undefined;
    return withRef('duplicate', known ?? DUPLICATE_MESSAGE);
  }
  if (raw.code === '23502' || /null value in column/i.test(text)) {
    const column = /null value in column "([^"]+)"/.exec(text)?.[1];
    const label = column ? options.fields?.[column] : undefined;
    if (label) return withRef('missing', `The ${label} box is empty. Fill it in, then try again.`, column);
    return withRef('missing', 'Some required information is missing, so nothing was saved. Check that every box is filled in, then try again.');
  }
  if (raw.code === '22007' || raw.code === '22008' || /invalid input syntax for type (date|timestamp)|date\/time field value out of range/i.test(text)) {
    return withRef('date', 'One of the dates could not be read. Check each date, then try again.');
  }
  if (raw.code === 'PGRST116' || /JSON object requested, multiple \(or no\) rows returned/i.test(text)) {
    return withRef('not_found', 'The app could not find what you were working on. It may have been removed or changed. Refresh the page.');
  }
  if (raw.code === '57014' || raw.status === 504 || /statement timeout|gateway timeout/i.test(text)) {
    return withRef('timeout', 'The server took too long to answer. Wait a minute, then try again.');
  }
  if (raw.status === 413 || /payload too large|entity too large|exceeded the maximum allowed size/i.test(text)) {
    return withRef('too_large', 'The file is too large to upload. Use a smaller file.');
  }
  if (raw.code === 'P0001' || !raw.code) {
    for (const [pattern, said] of DATABASE_RULES) {
      if (pattern.test(raw.message.trim())) {
        return said === 'SIGNIN' ? withRef('signin', SIGNIN_MESSAGE) : withRef('database_rule', said);
      }
    }
  }
  return withRef('unknown', UNKNOWN_MESSAGE);
}

/** The description for a popup: the message, then the reference when there is one. */
export function describeError(err: unknown, options: ExplainOptions = {}): string {
  return withReference(explainError(err, options));
}

export function withReference(explained: Explained): string {
  return explained.reference
    ? `${explained.message} Support reference: ${explained.reference}.`
    : explained.message;
}

// ---- diagnostics kept for Support ------------------------------------------

export interface Diagnostic {
  reference: string;
  at: string;
  page: string;
  action?: string;
  code?: string;
  status?: number;
  message: string;
  details?: string;
  hint?: string;
}

const STORE_KEY = 'error-diagnostics';
const KEEP = 20;
// Prototype assumption (decision 2): 7 days, cleared at sign-out.
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
// No 0, O, 1, I or L, so a reference read aloud is not misheard.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newReference(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function recordDiagnostic(raw: Raw, action?: string): string {
  const reference = newReference();
  const entry: Diagnostic = {
    reference,
    at: new Date().toISOString(),
    page: typeof location === 'undefined' ? '' : location.pathname,
    action,
    code: raw.code,
    status: raw.status,
    message: raw.message,
    details: raw.details,
    hint: raw.hint,
  };
  const store = storage();
  if (store) {
    try {
      const list = [entry, ...recentDiagnostics()].slice(0, KEEP);
      store.setItem(STORE_KEY, JSON.stringify(list));
    } catch {
      // A full or blocked store only loses the trace, never the message.
    }
  }
  return reference;
}

/** The errors this browser saw in the last 7 days, newest first. Sent with a Support request. */
export function recentDiagnostics(): Diagnostic[] {
  const store = storage();
  if (!store) return [];
  try {
    const list = JSON.parse(store.getItem(STORE_KEY) ?? '[]') as Diagnostic[];
    const cutoff = Date.now() - KEEP_MS;
    return Array.isArray(list) ? list.filter((d) => Date.parse(d.at) >= cutoff) : [];
  } catch {
    return [];
  }
}

/** Forget every kept error. Called at sign-out, because the details can name clients. */
export function clearDiagnostics(): void {
  try {
    storage()?.removeItem(STORE_KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
}
