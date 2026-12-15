// Error messages say what is wrong and what to do, never the server's words.
//
// The server errors below are the exact ones the live database returned on
// 2026-12-14, tested as a real case manager inside a rolled-back block:
//   1  42501 new row violates row-level security policy for table "client_forms"
//      (inserting a form for a client not assigned to them)
//   2  an UPDATE of a form someone else started: 0 rows, no error
//   3  an UPDATE of a client not assigned to them: 0 rows, no error
//   4  23505 duplicate key value violates unique constraint "clients_case_number_key"
//   5  23502 null value in column "first_name" of relation "clients" violates not-null constraint
//   6  42501 new row violates row-level security policy for table "clients"
//   8  42501 new row violates row-level security policy for table "billing_cycles"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let refreshResult = { error: null };
const bundle = await build({
  stdin: {
    contents: `
      export * from './src/lib/errorMessages';
      export { enteredDateProblems, enteredDateProblem, assertEnteredDates } from './src/lib/dateSanity';
      export { withFreshSession } from './src/lib/freshSession';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'fake', setup(b) {
    b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'db', namespace: 'm' }));
    b.onResolve({ filter: /^@\// }, (a) => ({ path: `${process.cwd()}/src/${a.path.slice(2)}.ts` }));
    b.onLoad({ filter: /.*/, namespace: 'm' }, () => ({
      contents: 'export const supabase = { auth: { refreshSession: async () => globalThis.__refresh() } };',
      loader: 'js',
    }));
  }}],
});
globalThis.__refresh = async () => refreshResult;
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const TODAY = '2026-12-14';
const pg = (code, message) => Object.assign(new Error(message), { code, details: null, hint: null });
const RAW = {
  formsRls: pg('42501', 'new row violates row-level security policy for table "client_forms"'),
  clientsRls: pg('42501', 'new row violates row-level security policy for table "clients"'),
  billingRls: pg('42501', 'new row violates row-level security policy for table "billing_cycles"'),
  memberId: pg('23505', 'duplicate key value violates unique constraint "clients_case_number_key"'),
  firstName: pg('23502', 'null value in column "first_name" of relation "clients" violates not-null constraint'),
};
const NOT_ASSIGNED = 'This client is not assigned to you, so you cannot save forms for them. Ask an administrator to assign the client to you.';

/** Every message must be free of the server's words and of dashes. */
function clean(text) {
  assert.doesNotMatch(text, /row-level security|violates|constraint|relation|duplicate key|null value|JWT|PGRST|clients_case_number_key|first_name|client_forms|billing_cycles/i);
  assert.doesNotMatch(text, /—|–| - /);
  return text;
}

test('a form for a client not assigned to the case manager names that cause and its remedy', () => {
  const e = m.explainError(RAW.formsRls, { permission: NOT_ASSIGNED });
  assert.equal(e.kind, 'permission');
  assert.equal(e.message, NOT_ASSIGNED);
  assert.match(e.reference, /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(clean(m.withReference(e)), `${NOT_ASSIGNED} Support reference: ${e.reference}.`);
});

test('a refused update that wrote nothing says nothing was saved, not Saved', () => {
  const plain = m.explainError(new m.NothingSavedError('client_forms update'));
  assert.equal(plain.kind, 'not_saved');
  assert.match(clean(plain.message), /^Nothing was saved\./);
  assert.ok(plain.reference);
  const worded = m.explainError(new m.NothingSavedError('client_forms update'), { notSaved: 'Nothing was saved. Only the case manager who started this form, or an administrator, can change it.' });
  assert.match(clean(worded.message), /^Nothing was saved\. Only the case manager who started this form/);
});

test('broad server words are not taken as a cause unless the error code establishes it', () => {
  // Without a code, these texts do not prove a permission, row or file cause.
  for (const text of ['permission denied', 'JSON object requested, multiple (or no) rows returned', 'The resource already exists']) {
    const e = m.explainError(pg(undefined, text));
    assert.equal(e.kind, 'unknown', text);
    clean(e.message);
  }
  assert.equal(m.explainError(pg('42501', 'permission denied for table users')).kind, 'permission');
  // A 403 alone is not a sign-in problem; only PGRST301 to 303 or 401 are.
  assert.equal(m.isSignInError({ status: 403, message: 'Forbidden' }), false);
  assert.equal(m.isSignInError({ status: 401, message: 'Unauthorized' }), true);
});

test('a network failure says the app cannot tell whether it saved', () => {
  const e = m.explainError(pg('', 'TypeError: Failed to fetch'));
  assert.equal(e.kind, 'network');
  assert.match(clean(e.message), /cannot tell whether this was saved/);
  assert.equal(m.explainError(new TypeError('Load failed')).kind, 'network');
});

test('practice mode keeps its own message', () => {
  const e = m.explainError(Object.assign(new Error('Practice mode: nothing was saved.'), { code: 'practice' }));
  assert.deepEqual([e.kind, e.message], ['ours', 'Practice mode: nothing was saved.']);
});

test('the kept record holds no server text, only codes and database names', () => {
  m.clearDiagnostics();
  const raw = Object.assign(pg('23505', 'Key (email)=(jane.doe@example.com) already exists for "Jane Doe" token=abc123 eyJhbGciOi.eyJzdWIi.sig id 4f1c2b3a-1111-2222-3333-444455556666 phone 5551234567'), {
    details: 'Failing row contains (Jordan, Ellis, jordan@example.com, 555-123-4567).',
  });
  m.explainError(raw, { action: 'add client' });
  const [kept] = m.recentDiagnostics();
  const all = JSON.stringify(kept);
  for (const leak of ['jane.doe', 'Jane Doe', 'abc123', 'eyJhbGciOi', '4f1c2b3a', '5551234567', 'Jordan', 'Failing row']) {
    assert.ok(!all.includes(leak), leak);
  }
  assert.equal(kept.code, '23505');
  assert.deepEqual(Object.keys(kept).filter((k) => !m.DIAGNOSTIC_FIELDS.includes(k)), []);
  assert.equal(m.redactPage('/clients/4f1c2b3a-1111-2222-3333-444455556666/forms?name=Jane'), 'other');
  m.clearDiagnostics();
});

test('without workflow wording, a permission refusal says so plainly', () => {
  for (const raw of [RAW.clientsRls, RAW.billingRls]) {
    const e = m.explainError(raw);
    assert.equal(clean(e.message), 'Your account does not have permission to make this change.');
  }
});

test('a duplicate is specific only for a known constraint', () => {
  const known = m.explainError(RAW.memberId, {
    constraints: { clients_case_number_key: 'Another client already has this Member ID. Check the Member ID, or open the client who already has it.' },
  });
  assert.equal(known.message, 'Another client already has this Member ID. Check the Member ID, or open the client who already has it.');
  const unknown = m.explainError(RAW.memberId);
  assert.equal(unknown.kind, 'duplicate');
  assert.doesNotMatch(clean(unknown.message), /This was already saved|Member ID/);
});

test('an empty column names a box only when the column is mapped to one', () => {
  const mapped = m.explainError(RAW.firstName, { fields: { first_name: 'First Name' } });
  assert.equal(mapped.message, 'The First Name box is empty. Fill it in, then try again.');
  assert.equal(mapped.column, 'first_name');
  const unmapped = m.explainError(RAW.firstName);
  assert.equal(unmapped.column, undefined);
  assert.doesNotMatch(clean(unmapped.message), /First Name/);
});

test('network, sign-in and unknown errors get plain words and a reference', () => {
  assert.equal(m.explainError(new TypeError('Failed to fetch')).kind, 'network');
  const signin = m.explainError(pg('PGRST301', 'JWT expired'));
  assert.equal(signin.kind, 'signin');
  assert.match(clean(signin.message), /still on this screen/);
  const odd = m.explainError(pg('XX000', 'internal error near "Jane Doe" in clients'));
  assert.equal(odd.kind, 'unknown');
  assert.doesNotMatch(clean(m.withReference(odd)), /Jane Doe/);
});

test('messages the database raises on purpose are reworded, never shown as raised', () => {
  const e = m.explainError(pg('P0001', 'You can start visits only for your own clients.'));
  assert.equal(e.message, 'You can start a visit only for a client assigned to you.');
  assert.equal(m.explainError(pg('P0001', 'Not signed in')).kind, 'signin');
});

test('a minimal record is kept for Support under the reference, and cleared at sign-out', () => {
  m.clearDiagnostics();
  const e = m.explainError(RAW.formsRls, { action: 'submit form' });
  const kept = m.recentDiagnostics();
  assert.equal(kept[0].reference, e.reference);
  assert.equal(kept[0].code, '42501');
  assert.equal(kept[0].action, 'submit form');
  assert.equal(kept[0].table, 'client_forms');
  assert.equal(kept[0].message, undefined);
  m.clearDiagnostics();
  assert.deepEqual(m.recentDiagnostics(), []);
});

test('messages the app writes itself are shown as written, with no reference', () => {
  const e = m.explainError(new m.UserFacingError('Attach the corrected PDF, then submit again.'));
  assert.deepEqual([e.kind, e.message, e.reference], ['ours', 'Attach the corrected PDF, then submit again.', undefined]);
});

// ---- client dates --------------------------------------------------------

const ADD_CLIENT = {
  date_of_birth: 'Date of Birth',
  intake_date: 'Intake Date',
  auth_30_start: '30-Day Start Date (IAT)',
  auth_150_start: '150-Day Start',
  auth_180_start: '180-Day Start',
};

test('Add New Client names the box as the form labels it and says how to fix it', () => {
  assert.deepEqual(m.enteredDateProblems({ date_of_birth: '0019-09-15' }, TODAY, ADD_CLIENT), [{
    field: 'date_of_birth',
    message: 'The Date of Birth box shows 09/15/0019, which is too far in the past. Type all four digits of the year, such as 09/15/1985.',
  }]);
  assert.equal(
    m.enteredDateProblem({ auth_30_start: '0026-12-22' }, TODAY, ADD_CLIENT),
    'The 30-Day Start Date (IAT) box shows 12/22/0026, which is too far in the past. Type all four digits of the year, such as 12/22/2026.',
  );
  // The live database stores a five-digit year without complaint.
  assert.equal(
    m.enteredDateProblem({ date_of_birth: '20261-01-01' }, TODAY, ADD_CLIENT),
    'The Date of Birth box shows 01/01/20261, which is after today. Check the date of birth and correct it.',
  );
  assert.equal(m.enteredDateProblem({ date_of_birth: '1969-09-15' }, TODAY, ADD_CLIENT), null);
});

test('every impossible date is found, so each box can be marked', () => {
  const found = m.enteredDateProblems(
    { date_of_birth: '2027-02-01', intake_date: '2026-12-01', auth_30_start: '2036-01-05' },
    TODAY,
    ADD_CLIENT,
  );
  assert.deepEqual(found.map((p) => p.field), ['date_of_birth', 'auth_30_start']);
  assert.equal(found[1].message, 'The 30-Day Start Date (IAT) box shows 01/05/2036, which is more than 3 years from today. Check the year and correct it.');
  for (const p of found) clean(p.message);
});

test('a refused date stops the save with a message for people and the field it is about', () => {
  assert.throws(
    () => m.assertEnteredDates({ auth_30_start: '0026-12-22' }, TODAY, { auth_30_start: '30-day window start' }),
    (err) => err instanceof m.UserFacingError && err.field === 'auth_30_start' && /^The 30-day window start box/.test(err.message),
  );
});

// ---- sign-in renewal -----------------------------------------------------

test('a run-out sign-in is renewed once and the save tried again', async () => {
  let calls = 0;
  refreshResult = { error: null };
  const out = await m.withFreshSession(async () => {
    calls += 1;
    if (calls === 1) throw pg('PGRST301', 'JWT expired');
    return 'saved';
  });
  assert.deepEqual([out, calls], ['saved', 2]);
});

test('other errors are not retried, and a failed renewal reports the first error', async () => {
  let calls = 0;
  await assert.rejects(m.withFreshSession(async () => { calls += 1; throw RAW.clientsRls; }), RAW.clientsRls);
  assert.equal(calls, 1);
  refreshResult = { error: new Error('refresh failed') };
  const expired = pg('PGRST301', 'JWT expired');
  await assert.rejects(m.withFreshSession(async () => { throw expired; }), expired);
});

// ---- billing: uncertain writes ------------------------------------------

test('billing never says a retry is safe when the outcome is unknown', () => {
  const lost = m.explainError(new TypeError('Failed to fetch'), m.BILLING_UNCERTAIN);
  assert.match(clean(lost.message), /Before you try again, refresh the page and check whether this client’s billing periods or Payment status changed/);
  assert.doesNotMatch(lost.message, /safe|same change/);
  const partUnknown = m.billingNotUpdated(new TypeError('Failed to fetch'), 'test', 'Grace Holloway’s profile is saved.');
  assert.match(partUnknown.message, /check this client’s billing periods and Payment status before you press Try again/);
  const partKnown = m.billingNotUpdated(RAW.billingRls, 'test', 'Grace Holloway’s profile is saved.');
  assert.match(partKnown.message, /Press Try again\.$/);
});

test('a record older than 24 hours is no longer offered or kept', () => {
  m.clearDiagnostics();
  const old = m.explainError(RAW.clientsRls, { action: 'add client' });
  const list = JSON.parse(localStorage.getItem('error-diagnostics'));
  list[0].at = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  localStorage.setItem('error-diagnostics', JSON.stringify(list));
  assert.deepEqual(m.recentDiagnostics(), []);
  assert.equal(localStorage.getItem('error-diagnostics'), null);
  const fresh = m.explainError(RAW.billingRls, { action: 'billing' });
  assert.deepEqual(m.recentDiagnostics().map((d) => d.reference), [fresh.reference]);
  assert.ok(!localStorage.getItem('error-diagnostics').includes(old.reference));
  m.clearDiagnostics();
});

test('typed Support references are found, and ordinary words are not', () => {
  assert.deepEqual(m.typedReferences('Adding a client failed yesterday. Reference F8EZF2.'), ['F8EZF2']);
  assert.deepEqual(m.typedReferences('Support reference: drmenq'), ['DRMENQ']);
  assert.deepEqual(m.typedReferences('codes 9STZ8Q and P3ZVXY'), ['9STZ8Q', 'P3ZVXY']);
  assert.deepEqual(m.typedReferences('The UPDATE button did nothing for Member ID 123456.'), []);
});

// ---- Support diagnostics: what is sent ----------------------------------

import { readFileSync } from 'node:fs';
const PROPOSAL = readFileSync('docs/proposals/NOT-APPLIED-support-ticket-diagnostics.sql', 'utf8');
const sqlList = (field) => {
  const body = new RegExp(`when '${field}' then t in \\(([^)]*)\\)`).exec(PROPOSAL)[1];
  return [...body.matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replace(/''/g, "'"));
};

test('the database proposal holds the same lists as the app', () => {
  assert.deepEqual(sqlList('page'), [...m.DIAGNOSTIC_PAGES]);
  assert.deepEqual(sqlList('action'), [...m.DIAGNOSTIC_ACTIONS]);
  assert.deepEqual(sqlList('kind'), [...m.DIAGNOSTIC_KINDS]);
});

test('only checked values go to Support, never the shown message or free text', () => {
  const sent = m.forSupport({
    reference: 'DXCUW8', at: '2026-12-14T17:00:00.000Z', page: '/clients/Jordan-Ellis',
    action: 'Jordan Ellis DOB 01/02/1980', kind: 'unknown', shown: 'Jordan Ellis is saved.',
    code: 'Jordan', status: 9999, table: 'Jordan Ellis', column: 'first_name', constraint: 'x y',
  });
  assert.deepEqual(sent, { reference: 'DXCUW8', at: '2026-12-14T17:00:00.000Z', page: 'other', kind: 'unknown', column: 'first_name' });
  assert.equal(m.redactPage('/billing?client=Jordan'), '/billing');
  assert.equal(m.redactPage('/billing/'), '/billing');
});
