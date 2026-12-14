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
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';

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
const read = (f) => readFileSync(path.join(root, f), 'utf8');

const ids = {
  superadmin: '00000000-0000-0000-0000-00000000000a',
  staff: '00000000-0000-0000-0000-00000000000b',
  adminWithClients: '00000000-0000-0000-0000-00000000000c',
  adminNoClients: '00000000-0000-0000-0000-00000000000d',
  qa: '00000000-0000-0000-0000-00000000000e',
  newStaff: '00000000-0000-0000-0000-00000000000f',
};

const STUB = `
create role authenticated;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid $$;
create schema storage;
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create policy "existing storage rule" on storage.objects for all to authenticated using (true) with check (true);

create type public.app_role as enum ('employee', 'admin', 'superadmin');
create table public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid unique, first_name text, active boolean default true);
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid, role public.app_role);
create function public.has_role(_user_id uuid, _role app_role) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create function public.is_admin(_user_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_role(_user_id, 'admin') or public.has_role(_user_id, 'superadmin') $$;
create function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_role(_user_id, 'superadmin') $$;
create function public.get_profile_id(_user_id uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select id from public.profiles where user_id = _user_id $$;

create table public.clients (id uuid primary key default gen_random_uuid(), first_name text, assigned_employee_id uuid,
  status text default 'active', workflow_stage text);
alter table public.clients enable row level security;
create policy "Admins can manage all clients" on public.clients for all using (public.is_admin(auth.uid()));
create policy "Employees can view their assigned clients" on public.clients for select using (public.is_admin(auth.uid())
  or (assigned_employee_id = public.get_profile_id(auth.uid()) and status is distinct from 'closed' and workflow_stage is distinct from 'closed'));
create policy "Employees can update their assigned clients" on public.clients for update using (
  assigned_employee_id = public.get_profile_id(auth.uid()) and status is distinct from 'closed');
create function public.is_assigned_to_client(_user_id uuid, _client_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.clients c join public.profiles p on p.id = c.assigned_employee_id
    where c.id = _client_id and p.user_id = _user_id and p.active and c.status is distinct from 'closed') $$;
create table public.client_contacts (id uuid primary key default gen_random_uuid(), client_id uuid, note text);
alter table public.client_contacts enable row level security;
create policy "Staff use contacts of their clients" on public.client_contacts for all
  using (public.is_admin(auth.uid()) or public.is_assigned_to_client(auth.uid(), client_id))
  with check (public.is_admin(auth.uid()) or public.is_assigned_to_client(auth.uid(), client_id));
create table public.support_tickets (id uuid primary key default gen_random_uuid(), user_id uuid default auth.uid(), subject text);
alter table public.support_tickets enable row level security;
create policy "own tickets" on public.support_tickets for all using (user_id = auth.uid()) with check (user_id = auth.uid());
`;

const GRANTS = `
grant usage on schema public, auth, storage to authenticated;
grant all on all tables in schema public, storage to authenticated;
grant usage on all sequences in schema storage to authenticated;
grant execute on all functions in schema public, auth to authenticated;
-- A stand-in for a security definer function that reads client records.
create function public.client_count_for_me() returns integer language plpgsql security definer set search_path = public as $$
begin
  perform public.require_training_cleared();
  return (select count(*) from public.clients c join public.profiles p on p.id = c.assigned_employee_id where p.user_id = auth.uid());
end $$;
grant execute on function public.client_count_for_me() to authenticated;
`;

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

async function setup() {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(read('docs/required-learning-2027.sql'));
  await db.exec(read('docs/required-learning-2027-seed.sql'));
  await db.exec(GRANTS);
  await db.exec(PEOPLE);
  return db;
}

/** Run one statement as a signed-in person, as Supabase would. */
async function as(db, uid, sql, params = []) {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await db.exec('set role authenticated');
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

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
  avery: { draft: { housing: 'revise', health: 'revise', eviction: 'revise', electric: 'keep', income: 'keep' },
    rebuilt: { facts: ['lease-ends', 'one-bedroom', 'camden'], target: '2027-01-24', member_action: 'tour-apply', scm_action: 'send-listings' } },
  jamie: { draft: { housing: 'revise', health: 'revise', children: 'revise', arrears: 'keep', income: 'keep' },
    rebuilt: { facts: ['notice-date', 'studio', 'newark'], target: '2027-02-14', member_action: 'tour-apply', scm_action: 'send-listings' } },
};
const FINAL_QA = {
  'morgan-avery': {
    items: { 1: 'revise', 2: 'revise', 3: 'correct', 4: 'correct', 5: 'revise', 6: 'revise', 7: 'revise', 8: 'correct', 9: 'correct', 10: 'revise' },
    sources: { 1: 'contact-record', 2: 'visit-times', 5: 'visit-times', 6: 'intake-housing', 10: 'intake-housing' },
    request: { issue: 'method-duration', record: 'morgan-1118', verify: 'check-own-record' },
    rebuilt: DEMO_HSP.avery.rebuilt, followup: 'ask-record',
  },
  'quinn-jamie': {
    items: { 1: 'correct', 2: 'revise', 3: 'revise', 4: 'correct', 5: 'revise', 6: 'revise', 7: 'revise', 8: 'correct', 9: 'correct', 10: 'revise' },
    sources: { 2: 'contact-record', 3: 'calendar', 5: 'visit-times', 6: 'intake-housing', 10: 'intake-housing' },
    request: { issue: 'made-by', record: 'quinn-1112', verify: 'check-own-record' },
    rebuilt: DEMO_HSP.jamie.rebuilt, followup: 'ask-record',
  },
};

/** Correct evidence for each graded step, given the scenario the server handed out. */
function ideal(module, step, scenarioId, s) {
  const key = `${module}:${step}`;
  switch (key) {
    case 'record-contact:1': return { ...contact(s, { method: 'phone', face_to_face: false }), schedule_done: true, visit: { started: false } };
    case 'record-contact:4': return { ...contact(s, { method: 'phone', face_to_face: false, njhmis_duration: s.duration }), visit: { started: false } };
    case 'calendar-visit:2': return { ...contact(s, { method: 'in_person' }), schedule_done: true, visit: { started: true, ended: true } };
    case 'calendar-visit:4': return { ...contact(s, { method: 'in_person' }), visit: { started: false } };
    case 'billing:1': return { member_id_filled: true, availity_before_billed: true, billing_status: 'Denied', in_window: true };
    case 'billing:4': return { member_id_filled: true, availity_before_billed: true, billing_status: 'Submitted', payment_status: 'Paid' };
    case 'hsp:1': return { selected: ['birth-certificate', 'trenton-2br', 'landlord-balance'] };
    case 'hsp:2': return { owner: { application: 'member', 'bring-id': 'member', ride: 'scm', fee: 'scm', 'send-copy': 'scm', 'keep-copy': 'member', 'confirm-received': 'scm' } };
    case 'hsp:4': return DEMO_HSP[s.member];
    case 'qa-review:1': return { answers: { 'visit-no-contact': 'missing', 'phone-vs-in-person': 'inaccurate', 'repeated-goal': 'not_individualized', 'hsp-day-41': 'late', 'no-mood': 'not_a_finding', 'covering-cm': 'not_a_finding' } };
    case 'qa-review:3': return { answers: { date: 'agrees', method: 'disagrees', duration: 'disagrees', made_by: 'agrees' } };
    case 'qa-review:5': return { answers: { 'goal-1': 'generic', 'goal-3': 'repeated', 'goal-2': 'fine', 'missing-context': 'lease-end', 'action-1': 'shared' } };
    case 'qa-review:7': return { answers: { 'case-1': 'ask-record', 'case-2': 'ask-whether', 'case-3': 'schedule' } };
    case 'qa-review:9': return { answers: { best: 'specific' } };
    case 'qa-review:11': return { answers: { sky: 'individual', 'duration-blank': 'process', 'generic-goals': 'training' } };
    case 'qa-review:12': return FINAL_QA[scenarioId];
    default: return { choice: 1 }; // the questions
  }
}

async function scenarioIdOf(db, attemptId) {
  return (await db.query('select scenario_id from public.training_attempts where id = $1', [attemptId])).rows[0].scenario_id;
}

async function passModule(db, uid, moduleId) {
  const [m] = (await db.query('select graded_steps from public.training_modules where module_id = $1', [moduleId])).rows;
  let last;
  for (const step of m.graded_steps) {
    const [{ start }] = await as(db, uid, 'select public.start_training_exercise($1, $2) as start', [moduleId, step]);
    const sid = await scenarioIdOf(db, start.attempt_id);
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
  assert.deepEqual(await mods(ids.staff), ['calendar-visit', 'hsp', 'record-contact']);
  assert.deepEqual(await mods(ids.adminWithClients), ['billing', 'calendar-visit', 'hsp', 'record-contact']);
  assert.deepEqual(await mods(ids.adminNoClients), ['billing']);
  assert.deepEqual(await mods(ids.qa), ['billing', 'calendar-visit', 'hsp', 'qa-review', 'record-contact']);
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
  for (const m of ['record-contact', 'calendar-visit', 'hsp', 'billing']) await passModule(db, ids.qa, m);
  assert.equal(await cleared(db, ids.qa), false, 'QA review is still required');
  await passModule(db, ids.qa, 'qa-review');
  assert.equal(await cleared(db, ids.qa), true);
  // An admin sees what admins already saw; QA review adds no rule of its own.
  assert.equal(await clientCount(db, ids.qa), 4);
});

test('every scenario passes with correct work and fails each critical check', { skip }, async () => {
  const db = await setup();
  const scenarios = (await db.query('select module_id, step, scenario_id, scenario, answer_key from public.training_scenarios')).rows;
  assert.equal(scenarios.length, 26);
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

test('QA final: invented facts, wrong attribution or approving a generic goal fail', { skip }, async () => {
  const db = await setup();
  const [sc] = (await db.query(`select scenario, answer_key from public.training_scenarios where module_id = 'qa-review' and scenario_id = 'morgan-avery'`)).rows;
  const grade = async (ev) => {
    let total = 0, got = 0, critical = false;
    for (const c of sc.answer_key.checks) {
      const [{ ok }] = (await db.query('select public.training_check($1, $2, $3) as ok', [c, ev, sc.scenario])).rows;
      total += 1;
      if (ok) got += 1; else if (c.critical) critical = true;
    }
    return !critical && got / total >= sc.answer_key.pass;
  };
  const base = () => structuredClone(FINAL_QA['morgan-avery']);
  assert.equal(await grade(base()), true);
  const invented = base(); invented.rebuilt.facts.push('eviction-2023');
  assert.equal(await grade(invented), false);
  const attribution = base(); attribution.items[3] = 'revise';
  assert.equal(await grade(attribution), false);
  const approved = base(); approved.items[6] = 'correct';
  assert.equal(await grade(approved), false);
  const notDone = base(); notDone.followup = 'mark-not-done';
  assert.equal(await grade(notDone), false);
  const answer = base(); answer.request.verify = 'change-to-in-person';
  assert.equal(await grade(answer), false);
  // Two ordinary misses still pass.
  const minor = base(); minor.items[9] = 'revise'; minor.rebuilt.target = '2027-03-01';
  assert.equal(await grade(minor), true);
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
  const rows = (await db.query('select module_id, graded_steps from public.training_modules')).rows;
  for (const m of MODULES) {
    const row = rows.find((r) => r.module_id === m.id);
    assert.ok(row, `${m.id} is in the database`);
    const graded = m.steps.map((s, i) => (s.kind === 'instruction' ? null : i)).filter((i) => i !== null);
    assert.deepEqual(row.graded_steps, graded, m.id);
  }
});
