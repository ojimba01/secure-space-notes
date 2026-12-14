// What a person reads when something goes wrong.
//
// The server's own words never reach the screen. They can name a table, a
// constraint or a client, and they do not say what to do. Every error is
// turned into a plain sentence here, and given a short Support reference. A
// redacted record of the server's words is kept in this browser under that
// reference; the person chooses which references go with a Support request
// (src/components/support/SupportButton.tsx), and Support reads them on the
// ticket.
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
  | 'not_saved'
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
  /** What to say when an update changed nothing, if the caller knows why. */
  notSaved?: string;
  /** What to say when there was no answer, for this workflow: whether trying again is safe. */
  network?: string;
  /** What to say for an unrecognised error, for this workflow. */
  unknown?: string;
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
const NETWORK_MESSAGE =
  'The app did not get an answer from the server, so it cannot tell whether this was saved. Check your internet connection, then check whether your change is there before you try again.';
const NOT_SAVED_MESSAGE =
  'Nothing was saved. This may have been removed, or your account may not be allowed to change it. Send a Support request and give the reference below.';
const DUPLICATE_MESSAGE =
  'The server refused this change because it conflicts with information already saved. Refresh the page to see the current information.';
const UNKNOWN_MESSAGE =
  'Something went wrong, and the app could not tell whether this was saved. Check whether your change is there before you try again. If it happens again, send a Support request.';

/**
 * Whether the error is a sign-in that has run out, by PostgREST's own codes
 * for a rejected token (PGRST301 to PGRST303) or an HTTP 401. These are
 * returned before the request touches any data, so the request wrote nothing.
 * Records nothing.
 */
export function isSignInError(err: unknown): boolean {
  if (err instanceof UserFacingError) return false;
  const raw = rawOf(err);
  return raw.code === 'PGRST301' || raw.code === 'PGRST302' || raw.code === 'PGRST303' || raw.status === 401;
}

/**
 * Turn any error into plain words. Never returns the server's own text.
 *
 * Each rule says only what its error establishes. Rules are matched on codes
 * and texts captured from the live database and from the browser
 * (tests/error-messages.test.mjs lists them), not on loose words.
 */
export function explainError(err: unknown, options: ExplainOptions = {}): Explained {
  if (err instanceof UserFacingError) return { kind: 'ours', message: err.message, column: err.field };

  const raw = rawOf(err);
  const text = raw.message ?? '';
  // Practice mode and an administrator's preview stop writes on purpose, with
  // the app's own words (src/lib/practiceMode.ts, src/lib/previewGuard.ts).
  if (raw.code === 'practice' || raw.code === 'preview') return { kind: 'ours', message: text };
  const withRef = (kind: ErrorKind, message: string, column?: string): Explained => {
    const reference = recordDiagnostic(raw, { action: options.action, kind, shown: message });
    return { kind, message, column, reference };
  };

  // The update matched no row: nothing changed. Why is known only to the
  // caller, from what it knows about the row and the person.
  if (err instanceof NothingSavedError) {
    return withRef('not_saved', options.notSaved ?? NOT_SAVED_MESSAGE);
  }
  // 42501, as "new row violates row-level security policy for table ..." or
  // "permission denied for table ...": the database refused this person.
  if (raw.code === '42501' || /^new row violates row-level security policy|^permission denied for /i.test(text)) {
    return withRef('permission', options.permission ?? 'Your account does not have permission to make this change.');
  }
  // The browser got no answer. The server may or may not have acted.
  if (/^(TypeError: )?(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/i.test(text)) {
    return withRef('network', options.network ?? NETWORK_MESSAGE);
  }
  if (isSignInError(err)) {
    return withRef('signin', SIGNIN_MESSAGE);
  }
  if (raw.code === '23505') {
    const constraint = /unique constraint "([^"]+)"/.exec(text)?.[1];
    const known = constraint ? options.constraints?.[constraint] : undefined;
    return withRef('duplicate', known ?? DUPLICATE_MESSAGE);
  }
  if (raw.code === '23502') {
    const column = /null value in column "([^"]+)"/.exec(text)?.[1];
    const label = column ? options.fields?.[column] : undefined;
    if (label) return withRef('missing', `The ${label} box is empty. Fill it in, then try again.`, column);
    return withRef('missing', 'Some required information is missing, so nothing was saved. Check that every box is filled in, then try again.');
  }
  if (raw.code === '22007' || raw.code === '22008') {
    return withRef('date', 'One of the dates could not be read, so nothing was saved. Check each date, then try again.');
  }
  if (raw.status === 413) {
    return withRef('too_large', 'The file is too large to upload. Use a smaller file.');
  }
  if (raw.code === 'P0001' || !raw.code) {
    for (const [pattern, said] of DATABASE_RULES) {
      if (pattern.test(text.trim())) {
        return said === 'SIGNIN' ? withRef('signin', SIGNIN_MESSAGE) : withRef('database_rule', said);
      }
    }
  }
  // Anything else, including a timeout: the app cannot tell what happened.
  return withRef('unknown', options.unknown ?? UNKNOWN_MESSAGE);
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

/**
 * What Support gets for one reference. Only the redacted server message is
 * kept: details and hints are dropped (they carry the values of the row, such
 * as "Key (member_id)=(...)"), and anything that could be a value, a name, an
 * address or a credential is replaced (redactServerText).
 */
export interface Diagnostic {
  reference: string;
  at: string;
  page: string;
  action?: string;
  /** How the app classed the error. */
  kind?: ErrorKind;
  /** The plain message the person saw. */
  shown?: string;
  code?: string;
  status?: number;
  /** Database names the error mentions: constraint, table, column. Never values. */
  constraint?: string;
  table?: string;
  column?: string;
  /** The server message with every value replaced. */
  message: string;
}

const IDENTIFIER = /^[a-z_][a-z0-9_.]*$/;

/**
 * The server's words with anything that could identify a person or unlock
 * something taken out. What stays is the shape of the message and lower-case
 * database names (tables, columns, constraints), which identify nobody.
 */
export function redactServerText(text: string): string {
  return text
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]')
    .replace(/\b(bearer|apikey|api_key|token|password|secret|authorization)\b\s*[:=]?\s*\S+/gi, '$1 [secret]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/"([^"]*)"/g, (_m, inner: string) => (IDENTIFIER.test(inner) ? `"${inner}"` : '"[value]"'))
    .replace(/'([^']*)'/g, (_m, inner: string) => (IDENTIFIER.test(inner) ? `'${inner}'` : "'[value]'"))
    .replace(/=\(([^)]*)\)/g, '=([value])')
    .replace(/\d{3,}/g, '[number]')
    .slice(0, 300);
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

function recordDiagnostic(raw: Raw, about: { action?: string; kind: ErrorKind; shown: string }): string {
  const reference = newReference();
  const text = raw.message ?? '';
  const name = (re: RegExp) => {
    const found = re.exec(text)?.[1];
    return found && IDENTIFIER.test(found) ? found : undefined;
  };
  const entry: Diagnostic = {
    reference,
    at: new Date().toISOString(),
    page: typeof location === 'undefined' ? '' : location.pathname,
    action: about.action,
    kind: about.kind,
    shown: about.shown,
    code: raw.code,
    status: raw.status,
    constraint: name(/constraint "([^"]+)"/),
    table: name(/(?:for table|relation) "([^"]+)"/),
    column: name(/column "([^"]+)"/),
    message: redactServerText(text),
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

/** The errors this browser saw in the last 7 days, newest first, already redacted. The person picks which go with a Support request. */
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

/**
 * Billing saves write the same values again when repeated, so trying again
 * is safe and is what the person is told.
 */
export const BILLING_RETRY_IS_SAFE: Pick<ExplainOptions, 'network' | 'unknown'> = {
  network: 'The app did not get an answer from the server. Check your internet connection, then try again. Trying again saves the same change, not a second one.',
  unknown: 'Something went wrong, and the app could not tell what. Try again. Trying again saves the same change, not a second one. If it happens again, send a Support request.',
};
