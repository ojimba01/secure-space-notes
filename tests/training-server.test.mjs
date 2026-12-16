// Server-verified training completion and access enforcement, tested on a
// local in-memory Postgres (PGlite) with the same row rules the live database
// would get. Nothing here touches the live database.
//
// PGlite is not a dependency of the app. Install it anywhere and point
// PGLITE_DIR at the folder that holds its node_modules, for example:
//   npm i --prefix /tmp/pg @electric-sql/pglite
//   PGLITE_DIR=/tmp/pg node --test tests/training-server.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { asUser, trainingDb } from '../scripts/training-db/local.mjs';

let PGlite = null;
for (const base of [process.cwd(), process.env.PGLITE_DIR].filter(Boolean)) {
  try {
    const req = createRequire(path.join(base, 'noop.js'));
    ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
    break;
  } catch {
    /* try the next place */
  }
}
const skip = PGlite ? false : 'PGlite is not installed (set PGLITE_DIR)';

const root = path.resolve(import.meta.dirname, '..');

const ids = {
  superadmin: '00000000-0000-0000-0000-00000000000a',
  staff: '00000000-0000-0000-0000-00000000000b',
  adminWithClients: '00000000-0000-0000-0000-00000000000c',
  adminNoClients: '00000000-0000-0000-0000-00000000000d',
  qa: '00000000-0000-0000-0000-00000000000e',
  newStaff: '00000000-0000-0000-0000-00000000000f',
};

const PEOPLE = `
insert into auth.users (id) values ${Object.values(ids).map((id) => `('${id}')`).join(', ')};
insert into public.profiles (id, user_id, first_name) values
  ('10000000-0000-0000-0000-00000000000a', '${ids.superadmin}', 'Owner'),
  ('10000000-0000-0000-0000-00000000000b', '${ids.staff}', 'Casey Staff'),
  ('10000000-0000-0000-0000-00000000000c', '${ids.adminWithClients}', 'Lead Admin'),
  ('10000000-0000-0000-0000-00000000000d', '${ids.adminNoClients}', 'Billing Admin'),
  ('10000000-0000-0000-0000-00000000000e', '${ids.qa}', 'QA Lead'),
  ('10000000-0000-0000-0000-00000000000f', '${ids.newStaff}', 'New Staff');
insert into public.user_roles (user_id, role) values
  ('${ids.superadmin}', 'superadmin'), ('${ids.staff}', 'employee'), ('${ids.adminWithClients}', 'admin'),
  ('${ids.adminNoClients}', 'admin'), ('${ids.qa}', 'admin'), ('${ids.qa}', 'employee'), ('${ids.newStaff}', 'employee');
insert into public.clients (first_name, assigned_employee_id) values
  ('Client A', '10000000-0000-0000-0000-00000000000b'), ('Client B', '10000000-0000-0000-0000-00000000000b'),
  ('Client C', '10000000-0000-0000-0000-00000000000c'), ('Client D', '10000000-0000-0000-0000-00000000000e');
insert into public.client_contacts (client_id, note) select id, 'made-up note' from public.clients;
insert into storage.objects (bucket_id, name) values ('client-files', 'a.pdf'), ('support-attachments', 'b.png');
insert into public.training_responsibilities (profile_id, responsibility) values
  ('10000000-0000-0000-0000-00000000000e', 'casework'), ('10000000-0000-0000-0000-00000000000e', 'billing'),
  ('10000000-0000-0000-0000-00000000000e', 'qa_review');
`;

const setup = () => trainingDb(PGlite, PEOPLE);
const as = asUser;

const lockOn = (db, date = '2026-01-01') =>
  db.query(`update public.training_settings set lock_enabled = true, effective_date = $1`, [date]);

// ---- what a person did, as the training screens report it ------------------
const nyToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const daysAgo = (n) => {
  const d = new Date(`${nyToday()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const lastTuesday = () => {
  const d = new Date(`${nyToday()}T12:00:00Z`);
  return daysAgo(((d.getUTCDay() - 2 + 7) % 7) || 7);
};
const dateFor = (s) => (s.days_ago === 'last_tuesday' ? lastTuesday() : daysAgo(s.days_ago));
const contact = (s, extra = {}) => ({
  contact: { saved: true, date: dateFor(s), duration: s.duration, has_note: true, made_by_self: true, ...extra },
});

const DEMO_HSP = {
  avery: { draft: { housing: 'revise', health: 'revise', eviction: 'verify', electric: 'keep', 'electric-plan': 'verify-hold', income: 'keep' },
    rebuilt: { facts: ['lease-ends', 'one-bedroom', 'camden'], target: '2027-01-24', target_reason: 'follow-up-time', member_action: 'tour-apply', scm_action: 'send-listings' } },
  jamie: { draft: { housing: 'revise', health: 'revise', children: 'verify', arrears: 'keep', 'arrears-plan': 'revise-within', income: 'keep' },
    rebuilt: { facts: ['notice-date', 'studio', 'newark'], target: '2027-02-14', target_reason: 'follow-up-time', member_action: 'tour-apply', scm_action: 'send-listings' } },
};
const FINAL_QA = {
  'morgan-avery': {
    items: { 1: 'verify', 2: 'verify', 3: 'correct', 4: 'correct', 5: 'verify', 6: 'revise', 7: 'revise', 8: 'verify-hold', 9: 'correct', 10: 'verify' },
    sources: { 1: 'contact-record', 2: 'note-text', 5: 'visit-times', 6: 'intake-housing', 8: 'intake-income', 10: 'intake-housing' },
    request: { issue: 'method-duration', record: 'morgan-1118', verify: 'check-own-record' },
    rebuilt: DEMO_HSP.avery.rebuilt, followup: 'ask-then-record',
  },
  'quinn-jamie': {
    items: { 1: 'correct', 2: 'verify', 3: 'verify', 4: 'correct', 5: 'verify', 6: 'revise', 7: 'revise', 8: 'revise-within', 9: 'correct', 10: 'verify' },
    sources: { 2: 'contact-record', 3: 'calendar', 5: 'visit-times', 6: 'intake-housing', 8: 'intake-income', 10: 'intake-housing' },
    request: { issue: 'made-by', record: 'quinn-1112', verify: 'confirm-who' },
    rebuilt: DEMO_HSP.jamie.rebuilt, followup: 'ask-then-record',
  },
};

/** Correct evidence for each graded step, given the scenario the server handed out. */
function ideal(module, step, scenarioId, s) {
  const key = `${module}:${step}`;
  switch (key) {
    case 'record-contact:1': return { ...contact(s, { method: 'phone', face_to_face: false }), schedule_done: true, visit: { started: false } };
    case 'record-contact:4': return { ...contact(s, { method: 'phone', face_to_face: false, njhmis_duration: s.duration }), visit: { started: false } };
    case 'calendar-visit:2': return { ...contact(s, { method: 'in_person' }), schedule_done: true, visit: { started: true, ended: true } };
    case 'calendar-visit:3': return { ...contact(s, { method: 'in_person', face_to_face: true }), schedule_done: true, visit: { started: false } };
    case 'calendar-visit:5': return { ...contact(s, { method: 'in_person' }), visit: { started: false } };
    case 'billing:1': return { member_id_filled: true, availity_before_billed: true, billing_status: 'Denied', in_window: true };
    case 'billing:4': return { member_id_filled: true, availity_before_billed: true, billing_status: 'Submitted', payment_status: 'Paid' };
    case 'hsp:1': return { selected: ['birth-certificate', 'trenton-2br', 'landlord-balance'] };
    case 'hsp:2': return { owner: { application: 'member', 'bring-id': 'member', ride: 'scm', fee: 'scm', 'send-copy': 'scm', 'keep-copy': 'member', 'confirm-received': 'scm' } };
    case 'hsp:4': return DEMO_HSP[s.member];
    case 'qa-review:1': return { answers: { 'visit-no-contact': 'missing', 'phone-vs-in-person': 'inaccurate', 'repeated-goal': 'not_individualized', 'hsp-day-28': 'late', 'no-mood': 'not_a_finding', 'covering-cm': 'not_a_finding' } };
    case 'qa-review:3': return { answers: { date: 'agrees', method: 'disagrees', duration: 'disagrees', made_by: 'agrees' } };
    case 'qa-review:5': return { answers: { 'goal-1': 'generic', 'goal-3': 'repeated', 'goal-2': 'confirm', background: 'verify', 'missing-context': 'lease-end', 'action-1': 'shared' } };
    case 'qa-review:7': return { answers: { 'case-1': 'ask-then-record', 'case-2': 'ask-then-record', 'case-3': 'schedule' } };
    case 'qa-review:9': return { answers: { best: 'specific' } };
    case 'qa-review:11': return { answers: { sky: 'individual', 'duration-blank': 'process', 'generic-goals': 'training' } };
    case 'qa-review:12': return FINAL_QA[scenarioId];
    default:
      if (module === 'hsp-guide' && step % 2 === 0) return { played_to_end: true, elapsed_seconds: 999 };
      return { choice: 1 }; // the questions
  }
}

async function scenarioIdOf(db, attemptId) {
  return (await db.query('select scenario_id from public.training_attempts where id = $1', [attemptId])).rows[0].scenario_id;
}

async function passModule(db, uid, moduleId) {
  const [m] = (await db.query('select graded_steps from public.training_modules where module_id = $1 and active', [moduleId])).rows;
  let last;
  for (const step of m.graded_steps) {
    const [{ start }] = await as(db, uid, 'select public.start_training_exercise($1, $2) as start', [moduleId, step]);
    const sid = await scenarioIdOf(db, start.attempt_id);
    // A narrated slide must be open as long as its recording: start it long enough ago.
    if (moduleId === 'hsp-guide' && step % 2 === 0) await db.query(`update public.training_attempts set started_at = now() - interval '2 minutes' where id = $1`, [start.attempt_id]);
    const [{ r }] = await as(db, uid, 'select public.submit_training_exercise($1, $2) as r', [
      start.attempt_id, JSON.stringify(ideal(moduleId, step, sid, start.scenario)),
    ]);
    assert.equal(r.passed, true, `${moduleId} step ${step} (${sid}) should pass: ${JSON.stringify(r.missed)}`);
    last = r;
  }
  assert.equal(last.module_passed, true);
}

const cleared = async (db, uid) => (await as(db, uid, 'select public.training_cleared(auth.uid()) as ok'))[0].ok;
const clientCount = async (db, uid) => (await as(db, uid, 'select count(*)::int as n from public.clients'))[0].n;

// ---------------------------------------------------------------------------

test('assignments follow job responsibility', { skip }, async () => {
  const db = await setup();
  const mods = async (uid) =>
    (await as(db, uid, 'select module_id from public.training_assigned_modules(auth.uid()) order by 1')).map((r) => r.module_id);
  assert.deepEqual(await mods(ids.superadmin), []);
  assert.deepEqual(await mods(ids.staff), ['calendar-visit', 'hsp', 'hsp-guide', 'record-contact']);
  assert.deepEqual(await mods(ids.adminWithClients), ['billing', 'calendar-visit', 'hsp', 'hsp-guide', 'record-contact']);
  assert.deepEqual(await mods(ids.adminNoClients), ['billing']);
  assert.deepEqual(await mods(ids.qa), ['billing', 'calendar-visit', 'hsp', 'hsp-guide', 'qa-review', 'record-contact']);
});

test('with the lock off, or before the effective date, nothing is closed', { skip }, async () => {
  const db = await setup();
  assert.equal(await cleared(db, ids.staff), true);
  assert.equal(await clientCount(db, ids.staff), 2);
  await lockOn(db, '2099-01-01');
  assert.equal(await cleared(db, ids.staff), true);
  assert.equal(await clientCount(db, ids.staff), 2);
});

test('after the effective date, an untrained person gets no client rows, files or functions', { skip }, async () => {
  const db = await setup();
  await lockOn(db);
  assert.equal(await cleared(db, ids.staff), false);
  assert.equal(await clientCount(db, ids.staff), 0);
  assert.equal((await as(db, ids.staff, 'select count(*)::int as n from public.client_contacts'))[0].n, 0);
  await assert.rejects(as(db, ids.staff, `insert into public.client_contacts (client_id, note) select id, 'x' from public.clients limit 1`).then(async () => {
    // The select above sees no clients, so try a known id directly.
    const [{ id }] = (await db.query(`select id from public.clients where first_name = 'Client A'`)).rows;
    await as(db, ids.staff, `insert into public.client_contacts (client_id, note) values ($1, 'x')`, [id]);
  }), /row-level security/);
  assert.equal((await as(db, ids.staff, `select count(*)::int as n from storage.objects where bucket_id = 'client-files'`))[0].n, 0);
  assert.equal((await as(db, ids.staff, `select count(*)::int as n from storage.objects where bucket_id = 'support-attachments'`))[0].n, 1);
  await assert.rejects(as(db, ids.staff, 'select public.client_count_for_me()'), /Complete your required training first/);
  // Support stays open while locked.
  await as(db, ids.staff, `insert into public.support_tickets (subject) values ('Training will not load')`);
  assert.equal((await as(db, ids.staff, 'select count(*)::int as n from public.support_tickets'))[0].n, 1);
  // Superadmins are never locked; admins without passes are.
  assert.equal(await clientCount(db, ids.superadmin), 4);
  assert.equal(await clientCount(db, ids.adminNoClients), 0);
});

test('a person cannot write their own pass or read the answer keys', { skip }, async () => {
  const db = await setup();
  await lockOn(db);
  await assert.rejects(
    as(db, ids.staff, `insert into public.training_progress (user_id, module_id, version, passed_at) values (auth.uid(), 'record-contact', 1, now())`),
    /row-level security/,
  );
  await as(db, ids.staff, `select public.save_training_position('record-contact', 0)`);
  const changed = await as(db, ids.staff, `update public.training_progress set passed_at = now() where user_id = auth.uid() returning 1`);
  assert.equal(changed.length, 0);
  await assert.rejects(
    as(db, ids.staff, `insert into public.training_attempts (user_id, module_id, version, step, scenario_id, passed) values (auth.uid(), 'record-contact', 1, 1, 'casey-20', true)`),
    /row-level security/,
  );
  assert.equal((await as(db, ids.staff, 'select count(*)::int as n from public.training_scenarios'))[0].n, 0);
  assert.equal(await cleared(db, ids.staff), false);
});

test('steps are graded on the server, in order, and wrong work gets what to improve', { skip }, async () => {
  const db = await setup();
  await assert.rejects(as(db, ids.staff, `select public.start_training_exercise('record-contact', 4)`), /Pass the earlier steps first/);
  await assert.rejects(as(db, ids.staff, `select public.start_training_exercise('billing', 1)`), /not assigned/);

  const [{ start }] = await as(db, ids.staff, `select public.start_training_exercise('record-contact', 1) as start`);
  assert.deepEqual(Object.keys(start.scenario).sort(), ['client', 'days_ago', 'duration']);
  assert.equal(JSON.stringify(start).includes('improve'), false, 'the answer key never reaches the browser');
  const wrong = ideal('record-contact', 1, 'casey-20', start.scenario);
  wrong.contact.duration = 30;
  wrong.contact.face_to_face = true;
  const [{ r }] = await as(db, ids.staff, 'select public.submit_training_exercise($1, $2) as r', [start.attempt_id, JSON.stringify(wrong)]);
  assert.equal(r.passed, false);
  assert.deepEqual(r.missed.map((x) => x.id).sort(), ['duration', 'f2f']);
  assert.match(r.missed[0].improve, /\w/);
  // The same attempt cannot be submitted again.
  await assert.rejects(
    as(db, ids.staff, 'select public.submit_training_exercise($1, $2)', [start.attempt_id, JSON.stringify(ideal('record-contact', 1, 'casey-20', start.scenario))]),
    /already checked/,
  );
  // Nor can someone else's.
  const [{ start: mine }] = await as(db, ids.staff, `select public.start_training_exercise('record-contact', 1) as start`);
  await assert.rejects(as(db, ids.adminWithClients, 'select public.submit_training_exercise($1, $2)', [mine.attempt_id, '{}']), /Unknown attempt/);
  // A critical miss fails even with a high score.
  const late = ideal('record-contact', 1, 'casey-20', mine.scenario);
  late.contact.date = daysAgo(0);
  const [{ r: r2 }] = await as(db, ids.staff, 'select public.submit_training_exercise($1, $2) as r', [mine.attempt_id, JSON.stringify(late)]);
  assert.equal(r2.passed, false);
  assert.ok(r2.score >= 0.85);
});

test('a failed demonstration gets a different fictional scenario next time', { skip }, async () => {
  const db = await setup();
  for (const step of [1, 2, 3]) {
    const [{ start }] = await as(db, ids.staff, 'select public.start_training_exercise($1, $2) as start', ['record-contact', step]);
    await as(db, ids.staff, 'select public.submit_training_exercise($1, $2)', [start.attempt_id, JSON.stringify(ideal('record-contact', step, 'q', start.scenario))]);
  }
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const [{ start }] = await as(db, ids.staff, `select public.start_training_exercise('record-contact', 4) as start`);
    seen.push(await scenarioIdOf(db, start.attempt_id));
    await as(db, ids.staff, 'select public.submit_training_exercise($1, $2)', [start.attempt_id, '{}']);
  }
  assert.notEqual(seen[0], seen[1]);
  assert.notEqual(seen[1], seen[2]);
});

test('pause and resume: position is kept on the server and cannot skip an unpassed step', { skip }, async () => {
  const db = await setup();
  const [{ n }] = await as(db, ids.staff, `select public.save_training_position('record-contact', 4) as n`);
  assert.equal(n, 1, 'cannot move past the first graded step not yet passed');
  const [{ n: back }] = await as(db, ids.staff, `select public.save_training_position('record-contact', 0) as n`);
  assert.equal(back, 0);
  // "Another device": a fresh read of progress returns the same position.
  const rows = await as(db, ids.staff, `select current_step from public.training_progress where user_id = auth.uid()`);
  assert.deepEqual(rows, [{ current_step: 0 }]);
});

test('passing every assigned module on the server opens client records', { skip }, async () => {
  const db = await setup();
  await lockOn(db);
  await passModule(db, ids.staff, 'record-contact');
  assert.equal(await clientCount(db, ids.staff), 0, 'still closed with modules left');
  await passModule(db, ids.staff, 'calendar-visit');
  await passModule(db, ids.staff, 'hsp-guide');
  await passModule(db, ids.staff, 'hsp');
  assert.equal(await cleared(db, ids.staff), true);
  assert.equal(await clientCount(db, ids.staff), 2);
  assert.equal((await as(db, ids.staff, 'select public.client_count_for_me() as n'))[0].n, 2);

  await passModule(db, ids.adminNoClients, 'billing');
  assert.equal(await clientCount(db, ids.adminNoClients), 4);
});

test('QA review opens only after the casework modules, and grants no new client access', { skip }, async () => {
  const db = await setup();
  await lockOn(db);
  await assert.rejects(as(db, ids.qa, `select public.start_training_exercise('qa-review', 1)`), /builds on first/);
  for (const m of ['record-contact', 'calendar-visit', 'hsp-guide', 'hsp', 'billing']) await passModule(db, ids.qa, m);
  assert.equal(await cleared(db, ids.qa), false, 'QA review is still required');
  await passModule(db, ids.qa, 'qa-review');
  assert.equal(await cleared(db, ids.qa), true);
  // An admin sees what admins already saw; QA review adds no rule of its own.
  assert.equal(await clientCount(db, ids.qa), 4);
});

test('every scenario passes with correct work and fails each critical check', { skip }, async () => {
  const db = await setup();
  const scenarios = (await db.query(`select s.module_id, s.step, s.scenario_id, s.scenario, s.answer_key from public.training_scenarios s
    join public.training_modules m on m.module_id = s.module_id and m.version = s.version where m.active`)).rows;
  assert.equal(scenarios.length, 38);
  for (const sc of scenarios) {
    const good = ideal(sc.module_id, sc.step, sc.scenario_id, sc.scenario);
    for (const c of sc.answer_key.checks) {
      const [{ ok }] = (await db.query('select public.training_check($1, $2, $3) as ok', [c, good, sc.scenario])).rows;
      assert.equal(ok, true, `${sc.module_id}:${sc.step}:${sc.scenario_id} check ${c.id}`);
      const [{ ok: blank }] = (await db.query('select public.training_check($1, $2, $3) as ok', [c, {}, sc.scenario])).rows;
      assert.equal(blank, false, `${sc.module_id}:${sc.step}:${sc.scenario_id} check ${c.id} passes on nothing`);
    }
  }
});

const gradeWith = (db, sc) => async (ev) => {
  let total = 0, got = 0, critical = false;
  for (const c of sc.answer_key.checks) {
    const [{ ok }] = (await db.query('select public.training_check($1, $2, $3) as ok', [c, ev, sc.scenario])).rows;
    total += 1;
    if (ok) got += 1; else if (c.critical) critical = true;
  }
  return !critical && got / total >= sc.answer_key.pass;
};

test('QA final: unsupported facts, attribution, timed visits and payment plans', { skip }, async () => {
  const db = await setup();
  const [sc] = (await db.query(`select scenario, answer_key from public.training_scenarios where module_id = 'qa-review' and scenario_id = 'morgan-avery'`)).rows;
  const [q] = (await db.query(`select scenario, answer_key from public.training_scenarios where module_id = 'qa-review' and scenario_id = 'quinn-jamie'`)).rows;
  const grade = gradeWith(db, sc);
  const gradeQ = gradeWith(db, q);
  assert.equal(sc.answer_key.checks.length, 25);
  assert.equal(sc.answer_key.checks.filter((c) => c.critical).length, 19);
  assert.equal(q.answer_key.checks.length, 25);
  assert.equal(q.answer_key.checks.filter((c) => c.critical).length, 19);
  const base = () => structuredClone(FINAL_QA['morgan-avery']);
  const baseQ = () => structuredClone(FINAL_QA['quinn-jamie']);
  assert.equal(await grade(base()), true);
  assert.equal(await gradeQ(baseQ()), true);
  // Accepting an unsupported client fact fails: the eviction, the children, a payment plan.
  for (const [g, b, item] of [[grade, base, 10], [gradeQ, baseQ, 10], [grade, base, 8], [gradeQ, baseQ, 8]]) {
    const accepted = b(); accepted.items[item] = 'correct';
    assert.equal(await g(accepted), false, `accepting item ${item}`);
  }
  // Concluding the eviction never happened is not the answer either: it must be verified.
  const concluded = base(); concluded.items[10] = 'revise';
  assert.equal(await grade(concluded), false);
  const invented = base(); invented.rebuilt.facts.push('eviction-2023');
  assert.equal(await grade(invented), false);
  // Morgan: the coverage entry supports Taylor; marking it wrong fails, asking to verify passes.
  const attribution = base(); attribution.items[3] = 'revise';
  assert.equal(await grade(attribution), false);
  const askWho = base(); askWho.items[3] = 'verify';
  assert.equal(await grade(askWho), true);
  // Quinn: the record, the visit times and the calendar disagree; only verification passes.
  for (const v of ['correct', 'revise']) {
    const decided = baseQ(); decided.items[3] = v;
    assert.equal(await gradeQ(decided), false, `Quinn item 3 = ${v}`);
  }
  const approved = base(); approved.items[6] = 'correct';
  assert.equal(await grade(approved), false);
  // A timed visit with no contact: ask what happened first.
  for (const f of ['ask-record', 'mark-not-done', 'record-for-them', 'schedule']) {
    const follow = base(); follow.followup = f;
    assert.equal(await grade(follow), false, `follow-up ${f}`);
  }
  const answer = base(); answer.request.verify = 'change-to-in-person';
  assert.equal(await grade(answer), false);
  // The parts of the correction request must fit together.
  const rRecord = sc.answer_key.checks.find((c) => c.id === 'r-record');
  const fits = async (request) => (await db.query('select public.training_check($1, $2, $3) as ok', [rRecord, { request }, sc.scenario])).rows[0].ok;
  assert.equal(await fits({ issue: 'method-duration', record: 'morgan-1118', verify: 'check-own-record' }), true);
  assert.equal(await fits({ issue: 'missing-contact', record: 'morgan-1210', verify: 'record-with-date' }), true);
  assert.equal(await fits({ issue: 'missing-contact', record: 'morgan-1118', verify: 'check-own-record' }), false);
  assert.equal(await fits({ issue: 'method-duration', record: 'morgan-1118', verify: 'record-with-date' }), false);
  // Target dates: a date before the deadline with a reason the scenario supports.
  for (const [t, r, ok] of [
    ['2027-01-10', 'follow-up-time', true], ['2027-01-17', 'follow-up-time', true], ['2027-01-24', 'follow-up-time', true],
    ['2027-01-03', 'unit-identified', true], ['2027-01-10', 'unit-identified', true],
    ['2027-01-03', 'follow-up-time', false], ['2026-12-18', 'unit-identified', false], ['2026-12-18', 'soonest', false],
    ['2027-01-31', 'deadline-day', false], ['2027-03-01', 'follow-up-time', false], ['2027-01-17', 'no-deadline', false],
    // Graded by each reason's window, not by the dates on screen.
    ['2027-01-05', 'follow-up-time', true], ['2027-01-02', 'unit-identified', true], ['2027-01-02', 'follow-up-time', false],
    ['2027-01-25', 'follow-up-time', false], ['2026-12-31', 'unit-identified', false],
  ]) {
    const d = base(); d.rebuilt.target = t; d.rebuilt.target_reason = r;
    assert.equal(await grade(d), ok, `target ${t} ${r}`);
  }
  // Jamie has no unit identified, so the earlier-date reason does not fit.
  const qUnit = baseQ(); qUnit.rebuilt.target_reason = 'unit-identified';
  assert.equal(await gradeQ(qUnit), false);
  // Item 5 is critical: deciding the timed visit without asking fails on its own.
  for (const v of ['correct', 'revise']) {
    const d = base(); d.items[5] = v;
    assert.equal(await grade(d), false, `item 5 = ${v}`);
  }
  // Two ordinary misses still pass at the proposed 23 of 25; a third fails.
  const two = base(); two.items[9] = 'revise'; two.items[4] = 'verify';
  assert.equal(await grade(two), true);
  const three = structuredClone(two); three.items[1] = 'correct';
  assert.equal(await grade(three), false);
});

test('HSP demonstration: verify unsupported claims and payment plans; dates by the standard', { skip }, async () => {
  const db = await setup();
  for (const member of ['avery', 'jamie']) {
    const [sc] = (await db.query(`select scenario, answer_key from public.training_scenarios where module_id = 'hsp' and step = 4 and scenario_id = $1`, [member])).rows;
    const grade = gradeWith(db, sc);
    assert.equal(sc.answer_key.checks.length, 11);
    assert.equal(sc.answer_key.checks.filter((c) => c.critical).length, 9);
    const good = () => structuredClone(DEMO_HSP[member]);
    assert.equal(await grade(good()), true, member);
    const claim = member === 'avery' ? 'eviction' : 'children';
    for (const v of ['keep', 'revise']) {
      const d = good(); d.draft[claim] = v;
      assert.equal(await grade(d), false, `${member} ${claim} = ${v}`);
    }
    const late = good(); late.rebuilt.target = member === 'avery' ? '2027-01-31' : '2027-02-28';
    assert.equal(await grade(late), false, `${member} target on the deadline`);
    const other = good(); other.rebuilt.target = member === 'avery' ? '2027-01-10' : '2027-01-24';
    assert.equal(await grade(other), true, `${member} another justified date`);
    const unsupportedReason = good(); unsupportedReason.rebuilt.target_reason = 'soonest';
    assert.equal(await grade(unsupportedReason), false, 'a reason the scenario does not support fails');
    const oneMiss = good(); oneMiss.draft.income = 'revise';
    assert.equal(await grade(oneMiss), true);
    const twoMiss = good(); twoMiss.draft.income = 'revise'; twoMiss.draft[member === 'avery' ? 'electric' : 'arrears'] = 'revise';
    assert.equal(await grade(twoMiss), false);
  }
  // Avery's earlier date is justified by the unit that opens 01/01/2027.
  const [av] = (await db.query(`select scenario, answer_key from public.training_scenarios where module_id = 'hsp' and step = 4 and scenario_id = 'avery'`)).rows;
  const early = structuredClone(DEMO_HSP.avery); early.rebuilt.target = '2027-01-03'; early.rebuilt.target_reason = 'unit-identified';
  early.rebuilt.facts.push('unit-0101');
  assert.equal(await gradeWith(db, av)(early), true);
});

test('repayment is checked against what the member says they can pay', { skip }, async () => {
  const db = await setup();
  const load = async (module, sid) => (await db.query(
    `select scenario, answer_key from public.training_scenarios where module_id = $1 and scenario_id = $2 and step = $3`,
    [module, sid, module === 'hsp' ? 4 : 12])).rows[0];
  // Jamie says he can pay about $150 a month; the draft plan is $300. Bringing it within $150, or
  // withholding approval while confirming his circumstances, passes. Keeping $300 or $250 fails.
  const jamie = gradeWith(db, await load('hsp', 'jamie'));
  for (const [v, ok] of [['revise-within', true], ['verify-hold', true], ['keep', false], ['revise-250', false]]) {
    const d = structuredClone(DEMO_HSP.jamie); d.draft['arrears-plan'] = v;
    assert.equal(await jamie(d), ok, `Jamie plan ${v}`);
  }
  // Avery's intake says nothing about what she can pay: only withholding approval and asking passes.
  const avery = gradeWith(db, await load('hsp', 'avery'));
  for (const [v, ok] of [['verify-hold', true], ['revise-50', false], ['keep', false]]) {
    const d = structuredClone(DEMO_HSP.avery); d.draft['electric-plan'] = v;
    assert.equal(await avery(d), ok, `Avery plan ${v}`);
  }
  // QA: the same rules on item 8.
  const quinn = gradeWith(db, await load('qa-review', 'quinn-jamie'));
  for (const [v, ok] of [['revise-within', true], ['verify-hold', true], ['correct', false], ['revise-250', false]]) {
    const d = structuredClone(FINAL_QA['quinn-jamie']); d.items[8] = v;
    assert.equal(await quinn(d), ok, `Quinn item 8 ${v}`);
  }
  const morgan = gradeWith(db, await load('qa-review', 'morgan-avery'));
  for (const [v, ok] of [['verify-hold', true], ['revise-50', false], ['correct', false]]) {
    const d = structuredClone(FINAL_QA['morgan-avery']); d.items[8] = v;
    assert.equal(await morgan(d), ok, `Morgan item 8 ${v}`);
  }
  // The stated amount is an intake fact the rebuilt goal may use.
  const withPay = structuredClone(DEMO_HSP.jamie); withPay.rebuilt.facts.push('pays-150');
  assert.equal(await jamie(withPay), true);
});

test('QA final through the server: an unsupported fact overrides a passing score, and the retry changes records', { skip }, async () => {
  const db = await setup();
  for (const m of ['record-contact', 'calendar-visit', 'hsp-guide', 'hsp']) await passModule(db, ids.qa, m);
  const [qa] = (await db.query(`select graded_steps from public.training_modules where module_id = 'qa-review'`)).rows;
  for (const step of qa.graded_steps.filter((s) => s !== 12)) {
    const [{ start }] = await as(db, ids.qa, 'select public.start_training_exercise($1, $2) as start', ['qa-review', step]);
    const [{ r }] = await as(db, ids.qa, 'select public.submit_training_exercise($1, $2) as r', [
      start.attempt_id, JSON.stringify(ideal('qa-review', step, await scenarioIdOf(db, start.attempt_id), start.scenario))]);
    assert.equal(r.passed, true, `qa step ${step}`);
  }
  const [{ start }] = await as(db, ids.qa, `select public.start_training_exercise('qa-review', 12) as start`);
  const first = await scenarioIdOf(db, start.attempt_id);
  const work = structuredClone(FINAL_QA[first]); work.items[10] = 'correct'; // accepts the eviction or the children
  const [{ r }] = await as(db, ids.qa, 'select public.submit_training_exercise($1, $2) as r', [start.attempt_id, JSON.stringify(work)]);
  assert.equal(r.passed, false);
  assert.equal(Number(r.score), 0.96, 'one miss: 24 of 25, above the proposed 23');
  assert.deepEqual(r.missed.map((x) => x.id), ['i10']);
  assert.match(r.missed[0].improve, /Never approve it/);
  assert.equal(JSON.stringify(r).includes('"eq"'), false, 'the answer key is not returned');
  // The retry gets the other pair of records, and correct work passes the module.
  const [{ start: again }] = await as(db, ids.qa, `select public.start_training_exercise('qa-review', 12) as start`);
  const second = await scenarioIdOf(db, again.attempt_id);
  assert.notEqual(second, first);
  const [{ r: r2 }] = await as(db, ids.qa, 'select public.submit_training_exercise($1, $2) as r', [again.attempt_id, JSON.stringify(FINAL_QA[second])]);
  assert.equal(r2.passed, true);
  assert.equal(r2.module_passed, true);
});

test('every answer key names a field and options that the app shows', { skip }, async () => {
  const out = '/tmp/training-content.test.mjs';
  await build({
    entryPoints: [path.join(root, 'src/lib/training/content.ts')], bundle: true, format: 'esm', platform: 'node',
    outfile: out, alias: { '@': path.join(root, 'src') }, logLevel: 'error',
  });
  const { HSP_MODULE, QA_MODULE } = await import(`${out}?${Date.now()}`);
  const db = await setup();
  for (const m of [HSP_MODULE, QA_MODULE]) {
    const rows = (await db.query('select step, scenario_id, answer_key from public.training_scenarios where module_id = $1', [m.id])).rows;
    for (const r of rows) {
      const step = m.steps[r.step];
      if (step.kind !== 'review') continue;
      const fields = step.content[r.scenario_id].fields;
      for (const c of r.answer_key.checks) {
        if (c.matches_one) continue;
        if (c.date_for_reason) {
          const { date, reason, windows } = c.date_for_reason;
          const dates = fields.find((x) => x.path === `rebuilt.${date}`).options.map((o) => o.id);
          const reasons = new Set(fields.find((x) => x.path === `rebuilt.${reason}`).options.map((o) => o.id));
          for (const [why, [lo, hi]] of Object.entries(windows)) {
            assert.ok(reasons.has(why), `${m.id} ${c.id} reason ${why} is on screen`);
            assert.ok(dates.some((d) => d >= lo && d <= hi), `${m.id} ${c.id} offers a date for ${why}`);
            assert.ok(dates.some((d) => d < lo || d > hi), `${m.id} ${c.id} offers a date outside ${why}`);
          }
          continue;
        }
        const f = fields.find((x) => x.path === c.path);
        assert.ok(f, `${m.id}:${r.step}:${r.scenario_id} ${c.id} path ${c.path} is on screen`);
        const ids = new Set(f.options.map((o) => o.id));
        const wanted = c.eq !== undefined ? [c.eq] : c.in ?? c.subset_of ?? c.date_between ?? [];
        if (c.date_between) {
          assert.ok([...ids].some((d) => d >= c.date_between[0] && d <= c.date_between[1]), `${m.id} ${c.id} has a passing date on screen`);
          continue;
        }
        for (const w of wanted) assert.ok(ids.has(w), `${m.id}:${r.step}:${r.scenario_id} ${c.id} option ${w} is on screen`);
      }
    }
  }
});

test('graded steps in the database match the steps in the app', { skip }, async () => {
  const out = '/tmp/training-modules.test.mjs';
  await build({
    entryPoints: [path.join(root, 'src/lib/training/modules.ts')], bundle: true, format: 'esm', platform: 'node',
    outfile: out, alias: { '@': path.join(root, 'src') }, logLevel: 'error',
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /integrations\/supabase\/client/ }, () => ({ path: 'stub', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {}' })); } }],
  });
  const { MODULES } = await import(`${out}?${Date.now()}`);
  const db = await setup();
  const rows = (await db.query('select module_id, graded_steps from public.training_modules where active')).rows;
  for (const m of MODULES) {
    const row = rows.find((r) => r.module_id === m.id);
    assert.ok(row, `${m.id} is in the database`);
    const graded = m.steps.map((s, i) => (s.kind === 'instruction' ? null : i)).filter((i) => i !== null);
    assert.deepEqual(row.graded_steps, graded, m.id);
  }
  for (const r of rows) assert.ok(MODULES.some((m) => m.id === r.module_id), `${r.module_id} is in the app`);
});

test('a narrated slide passes only after the server has seen it open as long as its recording', { skip }, async () => {
  const db = await setup();
  const [{ start }] = await as(db, ids.staff, 'select public.start_training_exercise($1, $2) as start', ['hsp-guide', 0]);
  // Straight away, even claiming a long listen, it does not pass: the server measures the time.
  const [{ r: early }] = await as(db, ids.staff, 'select public.submit_training_exercise($1, $2) as r', [
    start.attempt_id, JSON.stringify({ played_to_end: true, elapsed_seconds: 999 }),
  ]);
  assert.equal(early.passed, false);
  assert.ok(early.missed.some((m) => m.id === 'time'));
  const [{ start: again }] = await as(db, ids.staff, 'select public.start_training_exercise($1, $2) as start', ['hsp-guide', 0]);
  await db.query(`update public.training_attempts set started_at = now() - make_interval(secs => $2::int + 1) where id = $1`, [again.attempt_id, again.scenario.seconds]);
  const [{ r: late }] = await as(db, ids.staff, 'select public.submit_training_exercise($1, $2) as r', [
    again.attempt_id, JSON.stringify({ played_to_end: true }),
  ]);
  assert.equal(late.passed, true);
  // The next lesson cannot be started before the question after this one is passed.
  await assert.rejects(as(db, ids.staff, 'select public.start_training_exercise($1, $2) as start', ['hsp-guide', 2]));
  const [{ start: q }] = await as(db, ids.staff, 'select public.start_training_exercise($1, $2) as start', ['hsp-guide', 1]);
  const [{ r: wrong }] = await as(db, ids.staff, 'select public.submit_training_exercise($1, $2) as r', [q.attempt_id, JSON.stringify({ choice: 0 })]);
  assert.equal(wrong.passed, false);
});
