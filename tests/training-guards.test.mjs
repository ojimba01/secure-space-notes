// The training check on every server function that can return or change
// client information, and what an account with no assigned modules gets.
// Local in-memory Postgres (PGlite) only; nothing here touches the live database.
//   PGLITE_DIR=/tmp/pg node --test tests/training-guards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { asAnon, asServer, asUser, guardedDb } from '../scripts/training-db/local.mjs';

let PGlite = null;
for (const base of [process.cwd(), process.env.PGLITE_DIR].filter(Boolean)) {
  try {
    ({ PGlite } = await import(createRequire(path.join(base, 'noop.js')).resolve('@electric-sql/pglite')));
    break;
  } catch {
    /* try the next place */
  }
}
const skip = PGlite ? false : 'PGlite is not installed (set PGLITE_DIR)';
const root = path.resolve(import.meta.dirname, '..');
const guardsSql = fs.readFileSync(path.join(root, 'docs/required-learning-2027-guards.sql'), 'utf8');
const live = JSON.parse(fs.readFileSync(path.join(root, 'scripts/training-db/live-functions.json'), 'utf8'));

const ids = {
  superadmin: '00000000-0000-0000-0000-0000000000a1',
  staff: '00000000-0000-0000-0000-0000000000a2',
  testUser: '00000000-0000-0000-0000-0000000000a3',
  noRole: '00000000-0000-0000-0000-0000000000a4',
};
const prof = { staff: '20000000-0000-0000-0000-0000000000a2', testUser: '20000000-0000-0000-0000-0000000000a3' };
const PEOPLE = `
insert into auth.users (id) values ${Object.values(ids).map((id) => `('${id}')`).join(', ')};
insert into public.profiles (id, user_id, first_name) values
  ('20000000-0000-0000-0000-0000000000a1', '${ids.superadmin}', 'Owner'),
  ('${prof.staff}', '${ids.staff}', 'Casey Staff'),
  ('${prof.testUser}', '${ids.testUser}', 'test user'),
  ('20000000-0000-0000-0000-0000000000a4', '${ids.noRole}', 'No Role');
insert into public.user_roles (user_id, role) values
  ('${ids.superadmin}', 'superadmin'), ('${ids.staff}', 'employee'), ('${ids.testUser}', 'employee');
insert into public.clients (id, first_name, assigned_employee_id) values
  ('30000000-0000-0000-0000-000000000001', 'Client A', '${prof.staff}'),
  ('30000000-0000-0000-0000-000000000002', 'Client B', null);
insert into public.client_contacts (client_id, note) select id, 'made-up note' from public.clients;
insert into public.training_responsibilities (profile_id, responsibility) values ('${prof.testUser}', 'none');
insert into storage.objects (bucket_id, name) values ('client-files', 'a.pdf');
`;
const CLIENT = '30000000-0000-0000-0000-000000000001';
const lockOn = (db) => db.query(`update public.training_settings set lock_enabled = true, effective_date = '2026-01-01'`);

// One call per guarded function, with made-up arguments.
const CALLS = {
  close_case: `select public.close_case('${CLIENT}', 'test')`,
  create_audit_log: `select public.create_audit_log('UPDATE', 'clients')`,
  deactivate_user: `select public.deactivate_user('${prof.staff}')`,
  end_visit: `select public.end_visit(gen_random_uuid())`,
  file_client_file_as_form: `select public.file_client_file_as_form(gen_random_uuid(), 'IAT')`,
  filed_claim_phase: `select public.filed_claim_phase('${CLIENT}', array['150-Day'])`,
  reassign_client: `select public.reassign_client('${CLIENT}', '${prof.staff}')`,
  rotate_calendar_feed_token: `select public.rotate_calendar_feed_token()`,
  staff_activity_changes: `select * from public.staff_activity_changes(now() - interval '1 day', now())`,
  staff_activity_client_names: `select * from public.staff_activity_client_names(array['${CLIENT}'::uuid])`,
  staff_activity_people: `select * from public.staff_activity_people()`,
  start_staff_activity: `select public.start_staff_activity('page', 'client', 'Client record', '${CLIENT}')`,
  start_visit: `select public.start_visit('${CLIENT}')`,
  sync_client_billing_cycles: `select public.sync_client_billing_cycles('${CLIENT}')`,
  sync_client_billing_cycles_authorized: `select public.sync_client_billing_cycles_authorized('${CLIENT}')`,
  call_reminder_status: `select * from public.call_reminder_status(array['${CLIENT}'::uuid])`,
  send_call_reminder: `select public.send_call_reminder('${CLIENT}')`,
};
const guarded = [...guardsSql.matchAll(/^create or replace function public\.([a-z_]+)\(/gm)].map((m) => m[1]);
const leftOpen = [...guardsSql.split('-- Functions left without the check')[1].split('create schema')[0].matchAll(/\b([a-z_]+)\b/g)]
  .map((m) => m[1]);

const attempt = async (fn) => {
  try {
    await fn();
    return 'ran';
  } catch (e) {
    return e.message;
  }
};

test('every live function that skips row rules is either checked or listed with a reason', { skip }, () => {
  assert.deepEqual([...guarded].sort(), Object.keys(CALLS).sort(), 'one test call per guarded function');
  for (const f of live.functions) {
    assert.ok(guarded.includes(f) || leftOpen.includes(f), `${f} is neither guarded nor listed as left open`);
  }
  assert.deepEqual(live.views, [], 'no views to check');
});

test('locked staff: every guarded function refuses before it reads anything', { skip }, async () => {
  const db = await guardedDb(PGlite, PEOPLE);
  await lockOn(db);
  for (const [fn, sql] of Object.entries(CALLS)) {
    const r = await attempt(() => asUser(db, ids.staff, sql));
    assert.equal(r, 'Complete your required training first.', fn);
  }
  // Nothing changed behind the refusals.
  assert.equal((await db.query(`select status from public.clients where id = '${CLIENT}'`)).rows[0].status, 'active');
  assert.equal((await db.query(`select count(*)::int n from public.visit_verifications`)).rows[0].n, 0);
  // The moved originals cannot be called directly.
  const direct = await attempt(() => asUser(db, ids.staff, `select * from training_private.staff_activity_client_names(array[]::uuid[])`));
  assert.match(direct, /permission denied/);
  // Page timing without a client still works on the Training page.
  const timer = await attempt(() => asUser(db, ids.staff, `select public.start_staff_activity('page', 'training', 'Training', null)`));
  assert.equal(timer, 'ran');
});

test('superadmins, the server and cleared staff pass the check; anon never can call', { skip }, async () => {
  const db = await guardedDb(PGlite, PEOPLE);
  await lockOn(db);
  for (const [fn, sql] of Object.entries(CALLS)) {
    assert.equal(await attempt(() => asUser(db, ids.superadmin, sql)), 'ran', `superadmin ${fn}`);
    assert.equal(await attempt(() => asServer(db, sql)), 'ran', `server ${fn}`);
    assert.match(await attempt(() => asAnon(db, sql)), /permission denied/, `anon ${fn}`);
  }
  // Staff who pass every assigned module are cleared.
  await db.query(`insert into public.training_progress (user_id, module_id, version, passed_at)
                  select '${ids.staff}', module_id, version, now() from public.training_assigned_modules('${ids.staff}')`);
  for (const [fn, sql] of Object.entries(CALLS)) {
    assert.equal(await attempt(() => asUser(db, ids.staff, sql)), 'ran', `cleared staff ${fn}`);
  }
});

test('an account with zero modules gets no client data while the lock is on', { skip }, async () => {
  const db = await guardedDb(PGlite, PEOPLE);
  // Lock off: nothing changes for anyone, as today.
  for (const who of ['testUser', 'noRole']) {
    assert.deepEqual(await asUser(db, ids[who], 'select count(*)::int n from public.training_assigned_modules(auth.uid())'), [{ n: 0 }]);
    assert.deepEqual(await asUser(db, ids[who], 'select public.training_cleared(auth.uid()) c'), [{ c: true }]);
  }
  await lockOn(db);
  for (const who of ['testUser', 'noRole']) {
    assert.deepEqual(await asUser(db, ids[who], 'select public.training_cleared(auth.uid()) c'), [{ c: false }], who);
    assert.deepEqual(await asUser(db, ids[who], 'select count(*)::int n from public.clients'), [{ n: 0 }], who);
    assert.deepEqual(await asUser(db, ids[who], 'select count(*)::int n from public.client_contacts'), [{ n: 0 }], who);
    assert.deepEqual(await asUser(db, ids[who], `select count(*)::int n from storage.objects where bucket_id = 'client-files'`), [{ n: 0 }], who);
    for (const [fn, sql] of Object.entries(CALLS)) {
      assert.equal(await attempt(() => asUser(db, ids[who], sql)), 'Complete your required training first.', `${who} ${fn}`);
    }
  }
  // A client assigned to the test user stays closed to them: no modules, no records.
  await db.query(`update public.clients set assigned_employee_id = '${prof.testUser}' where first_name = 'Client B'`);
  assert.deepEqual(await asUser(db, ids.testUser, 'select count(*)::int n from public.training_assigned_modules(auth.uid())'), [{ n: 0 }]);
  assert.deepEqual(await asUser(db, ids.testUser, 'select count(*)::int n from public.clients'), [{ n: 0 }]);
  // Taking No training off gives the casework modules back.
  await db.query(`delete from public.training_responsibilities where profile_id = '${prof.testUser}'`);
  const mods = await asUser(db, ids.testUser, 'select module_id from public.training_assigned_modules(auth.uid()) order by 1');
  assert.deepEqual(mods.map((m) => m.module_id), ['calendar-visit', 'hsp', 'hsp-guide', 'record-contact']);
  // Superadmins stay exempt with zero modules.
  assert.deepEqual(await asUser(db, ids.superadmin, 'select public.training_cleared(auth.uid()) c'), [{ c: true }]);
});

test('edge functions check training before they hand out client information', () => {
  const feed = fs.readFileSync(path.join(root, 'supabase/functions/calendar-feed/index.ts'), 'utf8');
  const cron = fs.readFileSync(path.join(root, 'supabase/functions/compliance-cron/index.ts'), 'utf8');
  assert.match(feed, /isTrainingCleared\(supabase, profile\.user_id\)/);
  assert.match(cron, /isTrainingCleared\(supabase,/);
});

test('the edge function check fails closed', async () => {
  const { build } = await import('esbuild');
  const out = '/tmp/training-edge-check.mjs';
  await build({ entryPoints: [path.join(root, 'supabase/functions/_shared/training.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
  const { isTrainingCleared } = await import(`${out}?${Date.now()}`);
  const answer = (data, error = null) => ({ rpc: async () => ({ data, error }) });
  assert.equal(await isTrainingCleared(answer(true), 'u'), true);
  assert.equal(await isTrainingCleared(answer(false), 'u'), false);
  assert.equal(await isTrainingCleared(answer(null, { code: '500' }), 'u'), false);
  assert.equal(await isTrainingCleared(answer(null, { code: 'PGRST202' }), 'u'), true, 'training not installed: no lock yet');
  assert.equal(await isTrainingCleared(answer(true), null), false);
});
