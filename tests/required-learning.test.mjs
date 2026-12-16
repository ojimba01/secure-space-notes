// 2027 Required Learning: practice never reaches the live database or the
// outside world, assignments follow job responsibility, and an exercise passes
// only on the records it checks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

// A stand-in for the live database client that records every call it gets.
const liveStub = `
  export const calls = [];
  const q = (table) => {
    const b = { then: (r) => Promise.resolve({ data: [], error: null }).then(r) };
    for (const k of ['select','insert','update','upsert','delete','eq','in','is','order','maybeSingle','single','limit']) {
      b[k] = (...a) => { calls.push([table, k]); return b; };
    }
    return b;
  };
  export const supabase = {
    from: (t) => q(t),
    rpc: (n) => { calls.push(['rpc', n]); return Promise.resolve({ data: null, error: null }); },
    functions: { invoke: (n) => { calls.push(['fn', n]); return Promise.resolve({ data: null, error: null }); } },
    storage: { from: (bucket) => ({ upload: () => { calls.push(['storage', bucket]); return Promise.resolve({ data: {}, error: null }); } }) },
    channel: () => { calls.push(['channel']); return {}; },
    removeChannel: () => Promise.resolve('ok'),
  };
`;

const bundle = await build({
  stdin: {
    contents: `
      export { installPracticeGuard, isPracticing } from './src/lib/practiceMode';
      export { startSandbox, stopSandbox, sandboxTables } from './src/lib/practice/sandbox';
      export { SCENARIOS, PRACTICE } from './src/lib/practice/scenarios';
      export { MODULES, moduleById, PROGRAM } from './src/lib/training/modules';
      export { contactEvidence, billingEvidence } from './src/lib/training/evidence';
      export { responsibilitiesFor, assignedModules } from './src/lib/training/progress';
      export { currentPosition } from './src/lib/visits';
      export { calls, supabase } from './src/integrations/supabase/client';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  alias: { '@': './src' },
  plugins: [{
    name: 'live-stub',
    setup(b) {
      b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: liveStub, loader: 'js' }));
    },
  }],
});
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
m.installPracticeGuard();

const trainee = { userId: 'u-1', profileId: 'p-1', firstName: 'Test', lastName: 'Trainee', email: null };

test('the program starts on 1/1/2027, and the lock lives in the database, off by default', async () => {
  assert.equal(m.PROGRAM.effectiveDate, '2027-01-01');
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync('docs/required-learning-2027.sql', 'utf8');
  assert.match(sql, /effective_date date not null default date '2027-01-01'/);
  assert.match(sql, /lock_enabled boolean not null default false/);
});

test('during an exercise, writes, functions, storage and live updates never reach the live client', async () => {
  m.startSandbox(trainee, m.SCENARIOS['record-contact'](trainee));
  m.calls.length = 0;
  await m.supabase.from('client_contacts').insert({ client_id: m.PRACTICE.casey, contact_date: '2026-12-13', notes: 'x' });
  await m.supabase.from('calendar_events').update({ status: 'completed' }).eq('id', 'practice-event-casey');
  await m.supabase.from('notifications').insert({ title: 'x' });
  await m.supabase.from('billing_cycles').update({ billing_status: 'Submitted' }).eq('id', 'x');
  await m.supabase.rpc('start_visit', { _client_id: m.PRACTICE.casey });
  await m.supabase.functions.invoke('clinical-note-wording', { body: {} });
  await m.supabase.storage.from('client-files').upload('a', 'b');
  m.supabase.channel('x');
  assert.deepEqual(m.calls, []);
  const db = m.sandboxTables();
  assert.equal(db.client_contacts.length, 1);
  assert.equal(db.visit_verifications.length, 1);
  m.stopSandbox();
});

test('during an exercise, Support and the person’s own training progress stay live', async () => {
  m.startSandbox(trainee, m.SCENARIOS['billing'](trainee));
  m.calls.length = 0;
  await m.supabase.from('training_progress').select('*');
  await m.supabase.rpc('submit_training_exercise', { _attempt_id: 'a', _evidence: {} });
  await m.supabase.from('support_tickets').insert({ title: 'Help' });
  await m.supabase.functions.invoke('support-notify', {});
  await m.supabase.rpc('start_visit', { _client_id: m.PRACTICE.jordan });
  assert.deepEqual(m.calls.map((c) => c[0]), ['training_progress', 'rpc', 'support_tickets', 'fn']);
  assert.equal(m.calls[1][1], 'submit_training_exercise');
  m.stopSandbox();
});

test('practice never asks the device for its location', async () => {
  let asked = false;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: { getCurrentPosition: () => { asked = true; } } } });
  m.startSandbox(trainee, m.SCENARIOS['calendar-visit'](trainee));
  assert.equal(await m.currentPosition(10), null);
  assert.equal(asked, false);
  m.stopSandbox();
});

test('every admin bills, case managers and admins with clients do casework, superadmins get nothing', () => {
  const p = (roles, activeClients) => ({ profileId: 'x', userId: 'y', name: 'n', roles, activeClients });
  assert.deepEqual(m.responsibilitiesFor(p(['employee'], 3), null), ['casework']);
  assert.deepEqual(m.responsibilitiesFor(p(['admin'], 0), null), ['billing']);
  assert.deepEqual(m.responsibilitiesFor(p(['admin', 'employee'], 38), null), ['casework', 'billing']);
  assert.deepEqual(m.responsibilitiesFor(p(['superadmin'], 1), null), []);
  assert.deepEqual(m.assignedModules(['casework']).map((x) => x.id), ['record-contact', 'calendar-visit', 'hsp-guide', 'hsp']);
  assert.deepEqual(m.assignedModules(['billing']).map((x) => x.id), ['billing']);
  assert.deepEqual(m.assignedModules(['qa_review']).map((x) => x.id), ['qa-review']);
});

test('evidence reports what happened in practice, never a verdict', () => {
  const db = m.SCENARIOS['calendar-visit'](trainee);
  const before = m.contactEvidence({ db, traineeProfileId: 'p-1', marks: {}, scenario: { client: 'sam' } });
  assert.deepEqual(before.visit, { started: false, ended: false });
  assert.equal(before.contact.saved, false);
  db.visit_verifications.push({ client_id: m.PRACTICE.sam, started_at: 'x', ended_at: 'y' });
  const after = m.contactEvidence({ db, traineeProfileId: 'p-1', marks: {}, scenario: { client: 'sam' } });
  assert.deepEqual(after.visit, { started: true, ended: true });
  for (const v of [before, after]) assert.equal('passed' in v || 'score' in v, false);
});

test('the Availity step is reported only when the Training only button was pressed', () => {
  const db = m.SCENARIOS['billing'](trainee);
  db.clients[0].member_id = 'A1';
  Object.assign(db.billing_cycles[0], { billing_status: 'Submitted', payment_status: 'Paid' });
  assert.equal(m.billingEvidence({ db, traineeProfileId: 'p-1', marks: {}, scenario: {} }).availity_before_billed, false);
  assert.equal(m.billingEvidence({ db, traineeProfileId: 'p-1', marks: { availity: 'now' }, scenario: {} }).availity_before_billed, true);
});

test('no answer key reaches the browser', () => {
  const walk = (v, path = '') => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        assert.ok(!['correct', 'checks', 'passScore', 'explain', 'answer_key'].includes(k), `${path}.${k} looks like an answer key`);
        walk(x, `${path}.${k}`);
      }
    }
  };
  walk(m.MODULES);
});

test('practice text never says the app submits claims or sends to NJHMIS', () => {
  const text = JSON.stringify(m.MODULES.map((x) => x.steps));
  assert.doesNotMatch(text, /app (submits|sends) (the )?claim/i);
  assert.match(text, /does not submit/);
  assert.match(text, /does not file anything in NJHMIS/);
});

test('lessons say a phone contact is not the in-person visit, and to check orange boxes', () => {
  const text = JSON.stringify(m.MODULES.map((x) => x.steps));
  assert.match(text, /These do not replace the in-person visit required in each 30-day cycle/);
  assert.match(text, /does not count as the in-person visit/);
  assert.match(text, /Resolve missing or unconfirmed fields first. They are shown in orange/);
  assert.match(text, /Check each claim field against its source before copying it/);
  assert.doesNotMatch(text, /Copy each box into Availity/);
});
