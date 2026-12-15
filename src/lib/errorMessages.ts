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
  action?: DiagnosticAction;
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
 * What Support gets for one reference. No server text is kept: not the
 * message, details or hint, which can carry a row's values. The record holds
 * only the error code, the HTTP status, the app's own classification and
 * message, and lower-case database names (table, column, constraint) taken
 * from the error, which identify nobody. Ids in the page address are replaced.
 */
export interface Diagnostic {
  reference: string;
  at: string;
  /** The app route, or "other". Never the full address. */
  page: DiagnosticPage;
  action?: DiagnosticAction;
  /** How the app classed the error. */
  kind?: ErrorKind;
  /** The app's own message the person saw (never server text). */
  shown?: string;
  code?: string;
  status?: number;
  /** Database names the error mentions: constraint, table, column. Never values. */
  constraint?: string;
  table?: string;
  column?: string;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/**
 * The only values each field may hold. The proposed database trigger
 * (docs/proposals/NOT-APPLIED-support-ticket-diagnostics.sql) holds the same
 * lists, and tests/error-messages.test.mjs checks that they agree.
 */
export const DIAGNOSTIC_ACTIONS = [
  'add client',
  'add client: file documents',
  'add client: set up schedule',
  'apply intake to client',
  'billing workbook: rebuild billing',
  'billing workbook: save cell',
  'billing: rebuild after profile save',
  'billing: rebuild after profile save, again',
  'billing: rebuild after save',
  'billing: save client',
  'billing: save client profile',
  'record form version',
  'record uploaded form version',
  'save form on close',
  'send support request',
  'submit form',
  'upload form',
] as const;
export type DiagnosticAction = (typeof DIAGNOSTIC_ACTIONS)[number];
/** The app's routes (src/App.tsx). Any other address is recorded as "other". */
export const DIAGNOSTIC_PAGES = [
  '/', '/admin', '/advanced-tools', '/auth', '/billing', '/clinical-notes', '/onboarding',
  '/reset-password', '/staff-activity', '/support-tickets', '/visits', '/workbook', 'other',
] as const;
export type DiagnosticPage = (typeof DIAGNOSTIC_PAGES)[number];
export const DIAGNOSTIC_KINDS: readonly ErrorKind[] = [
  'ours', 'permission', 'network', 'signin', 'duplicate', 'missing', 'date', 'not_saved', 'too_large', 'database_rule', 'unknown',
];
/** A Postgres error code (five letters and digits) or a PostgREST code. */
const ERROR_CODE = /^([0-9A-Z]{5}|PGRST[0-9]{3})$/;
const DB_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * The fields that go to Support with a request. The app's own message
 * ("shown") stays in the browser for the person to recognise the error; it is
 * not sent. Every value is checked against the lists above.
 */
export const SENT_FIELDS = ['reference', 'at', 'page', 'action', 'kind', 'code', 'status', 'constraint', 'table', 'column'] as const;
export function forSupport(d: Diagnostic): Partial<Diagnostic> {
  const out: Partial<Diagnostic> = { reference: d.reference, at: d.at, page: redactPage(d.page) };
  if (d.action && (DIAGNOSTIC_ACTIONS as readonly string[]).includes(d.action)) out.action = d.action;
  if (d.kind && DIAGNOSTIC_KINDS.includes(d.kind)) out.kind = d.kind;
  if (d.code && ERROR_CODE.test(d.code)) out.code = d.code;
  if (Number.isInteger(d.status) && (d.status as number) >= 0 && (d.status as number) <= 599) out.status = d.status;
  for (const k of ['constraint', 'table', 'column'] as const) if (d[k] && DB_NAME.test(d[k] as string)) out[k] = d[k];
  return out;
}

/** Only the fields listed in Diagnostic, so nothing else is ever sent. */
export const DIAGNOSTIC_FIELDS = ['reference', 'at', 'page', 'action', 'kind', 'shown', 'code', 'status', 'constraint', 'table', 'column'] as const;
function minimal(d: Diagnostic): Diagnostic {
  const out: Record<string, unknown> = {};
  for (const k of DIAGNOSTIC_FIELDS) if (d[k] !== undefined) out[k] = d[k];
  return out as unknown as Diagnostic;
}

/** A page address with ids and query values taken out. */
export function redactPage(path: string): DiagnosticPage {
  const bare = path.split(/[?#]/)[0].replace(/(.)\/$/, '$1');
  return (DIAGNOSTIC_PAGES as readonly string[]).includes(bare) ? (bare as DiagnosticPage) : 'other';
}

const STORE_KEY = 'error-diagnostics';
const KEEP = 20;
// Prototype assumption: 24 hours, cleared at sign-out.
const KEEP_MS = 24 * 60 * 60 * 1000;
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

function recordDiagnostic(raw: Raw, about: { action?: DiagnosticAction; kind: ErrorKind; shown: string }): string {
  const reference = newReference();
  const text = raw.message ?? '';
  const name = (re: RegExp) => {
    const found = re.exec(text)?.[1];
    return found && IDENTIFIER.test(found) ? found : undefined;
  };
  const entry: Diagnostic = {
    reference,
    at: new Date().toISOString(),
    page: typeof location === 'undefined' ? 'other' : redactPage(location.pathname),
    action: about.action,
    kind: about.kind,
    shown: about.shown,
    code: raw.code,
    status: raw.status,
    constraint: name(/constraint "([^"]+)"/),
    table: name(/(?:for table|relation) "([^"]+)"/),
    column: name(/column "([^"]+)"/),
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

/** The errors this browser saw in the last 24 hours, newest first, with no server text. The person picks which go with a Support request. */
export function recentDiagnostics(): Diagnostic[] {
  const store = storage();
  if (!store) return [];
  try {
    const list = JSON.parse(store.getItem(STORE_KEY) ?? '[]') as Diagnostic[];
    if (!Array.isArray(list)) return [];
    const cutoff = Date.now() - KEEP_MS;
    const current = list.filter((d) => Date.parse(d.at) >= cutoff).map(minimal);
    // Expired records are removed from the browser, not only hidden.
    if (current.length !== list.length) {
      if (current.length) store.setItem(STORE_KEY, JSON.stringify(current));
      else store.removeItem(STORE_KEY);
    }
    return current;
  } catch {
    return [];
  }
}

/**
 * The Support references a person typed in a message: a six-character code
 * after the word "reference", or any six-character code that mixes letters
 * and digits. Ordinary words are not taken for references.
 */
export function typedReferences(text: string): string[] {
  const found = new Set<string>();
  const code = '[A-HJKMNP-Z2-9]{6}';
  for (const m of text.matchAll(new RegExp(`reference\\s*(?:number)?\\s*[:#]?\\s*(${code})\\b`, 'gi'))) {
    found.add(m[1].toUpperCase());
  }
  for (const m of text.toUpperCase().matchAll(new RegExp(`\\b(${code})\\b`, 'g'))) {
    if (/[A-Z]/.test(m[1]) && /\d/.test(m[1])) found.add(m[1]);
  }
  return [...found];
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
 * When the app cannot tell whether a billing write went through, the person
 * checks the client's billing before trying again. A billing retry is never
 * assumed to be safe.
 */
export const BILLING_UNCERTAIN: Pick<ExplainOptions, 'network' | 'unknown'> = {
  network: 'The app did not get an answer from the server, so it cannot tell whether this was saved. Check your internet connection. Before you try again, refresh the page and check whether this client’s billing periods or Payment status changed.',
  unknown: 'Something went wrong, and the app could not tell whether this was saved. Before you try again, refresh the page and check whether this client’s billing periods or Payment status changed. If it happens again, send a Support request.',
};

/** Whether the error leaves it unknown if the write went through. */
export function outcomeUnknown(kind: ErrorKind): boolean {
  return kind === 'network' || kind === 'unknown';
}

/**
 * The message for a client change that saved while the billing rebuild after
 * it failed. Try again is offered plainly only when the rebuild is known not
 * to have run; otherwise the person checks first.
 */
export function billingNotUpdated(err: unknown, action: DiagnosticAction, saved: string): Explained {
  const explained = explainError(err, { action });
  const next = outcomeUnknown(explained.kind)
    ? 'The app cannot tell whether billing was partly updated. Refresh the page and check this client’s billing periods and Payment status before you press Try again.'
    : 'Press Try again.';
  return { ...explained, message: `${saved} Their authorizations and billing periods were not updated from it. ${next}` };
}
