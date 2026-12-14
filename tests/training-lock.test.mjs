// The training lock switch, approval of passing scores, and recovery from a
// training-system outage. Local in-memory Postgres (PGlite) only; nothing here
// touches the live database.
//   PGLITE_DIR=/tmp/pg node --test tests/training-lock.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { asUser, guardedDb } from '../scripts/training-db/local.mjs';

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

const ids = {
  superadmin: '00000000-0000-0000-0000-0000000000b1',
  admin: '00000000-0000-0000-0000-0000000000b2',
  staff: '00000000-0000-0000-0000-0000000000b3',
};
const PEOPLE = `
insert into auth.users (id) values ${Object.values(ids).map((id) => `('${id}')`).join(', ')};
insert into public.profiles (id, user_id, first_name) values
  ('40000000-0000-0000-0000-0000000000b1', '${ids.superadmin}', 'Owner'),
  ('40000000-0000-0000-0000-0000000000b2', '${ids.admin}', 'Admin'),
  ('40000000-0000-0000-0000-0000000000b3', '${ids.staff}', 'Staff');
insert into public.user_roles (user_id, role) values
  ('${ids.superadmin}', 'superadmin'), ('${ids.admin}', 'admin'), ('${ids.staff}', 'employee');
insert into public.clients (first_name, assigned_employee_id) values ('Client A', '40000000-0000-0000-0000-0000000000b3');
update public.training_settings set effective_date = '2026-01-01';
`;
const REASON = 'Turning on for the 2027 program after review';

const attempt = async (fn) => {
  try {
    await fn();
    return 'ran';
  } catch (e) {
    return e.message;
  }
};
const lock = (who, on, reason) => asUser(fresh.db, ids[who], 'select public.set_training_lock($1, $2)', [on, reason]);
const fresh = { db: null };
const approveAll = (db) =>
  asUser(db, ids.superadmin, `select public.approve_training_scoring(module_id, version, 'Owner, after Shade''s review') from public.training_modules`);
const clientsFor = (who) => asUser(fresh.db, ids[who], 'select count(*)::int n from public.clients');

test('only a superadmin, with a reason, can switch the lock, and each change is logged', { skip }, async () => {
  fresh.db = await guardedDb(PGlite, PEOPLE);
  const db = fresh.db;
  await approveAll(db);
  assert.match(await attempt(() => lock('staff', true, REASON)), /Only a superadmin/);
  assert.match(await attempt(() => lock('admin', true, REASON)), /Only a superadmin/);
  assert.match(await attempt(() => lock('superadmin', true, '')), /at least 10 characters/);
  assert.match(await attempt(() => lock('superadmin', true, '   short ')), /at least 10 characters/);
  // A direct change to the settings row changes nothing.
  await asUser(db, ids.superadmin, 'update public.training_settings set lock_enabled = true');
  assert.equal((await db.query('select lock_enabled from public.training_settings')).rows[0].lock_enabled, false);

  assert.equal(await attempt(() => lock('superadmin', true, REASON)), 'ran');
  const s = (await db.query('select * from public.training_settings')).rows[0];
  assert.equal(s.lock_enabled, true);
  assert.equal(s.lock_changed_by, ids.superadmin);
  assert.equal(s.lock_reason, REASON);
  assert.ok(s.lock_changed_at);
  // Everyone signed in can see whether the lock is on.
  assert.deepEqual(await asUser(db, ids.staff, 'select lock_enabled from public.training_settings'), [{ lock_enabled: true }]);
  // Admins read the log; staff do not.
  const log = await asUser(db, ids.admin, 'select changed_by, lock_enabled, reason, changed_at from public.training_lock_log');
  assert.equal(log.length, 1);
  assert.equal(log[0].changed_by, ids.superadmin);
  assert.equal(log[0].reason, REASON);
  assert.deepEqual(await asUser(db, ids.staff, 'select * from public.training_lock_log'), []);
  // No one can edit or delete the log through the API.
  await asUser(db, ids.superadmin, `update public.training_lock_log set reason = 'changed later'`);
  await asUser(db, ids.superadmin, 'delete from public.training_lock_log');
  assert.equal((await db.query('select count(*)::int n from public.training_lock_log')).rows[0].n, 1);
});

test('the lock cannot be switched on until every passing score is approved', { skip }, async () => {
  fresh.db = await guardedDb(PGlite, PEOPLE);
  const db = fresh.db;
  const r = await attempt(() => lock('superadmin', true, REASON));
  assert.match(r, /Passing scores are not approved for: .*Write an individualized HSP/);
  assert.equal((await db.query('select lock_enabled from public.training_settings')).rows[0].lock_enabled, false);
  assert.equal((await db.query('select count(*)::int n from public.training_lock_log')).rows[0].n, 0);
  assert.match(
    await attempt(() => asUser(db, ids.admin, `select public.approve_training_scoring('hsp', 1, 'Owner')`)),
    /Only a superadmin/,
  );
  await asUser(db, ids.superadmin, `select public.approve_training_scoring('hsp', 1, 'Owner, after Shade''s review')`);
  assert.match(await attempt(() => lock('superadmin', true, REASON)), /not approved for/);
  await approveAll(db);
  assert.equal(await attempt(() => lock('superadmin', true, REASON)), 'ran');
  // Switching it off never needs approval.
  assert.equal(await attempt(() => lock('superadmin', false, 'Owner asked to pause the lock')), 'ran');
});

test('a training-system outage locks staff out, and switching the lock off recovers', { skip }, async () => {
  fresh.db = await guardedDb(PGlite, PEOPLE);
  const db = fresh.db;
  await approveAll(db);
  await lock('superadmin', true, REASON);
  // Staff passed everything before the outage.
  await db.query(`insert into public.training_progress (user_id, module_id, version, passed_at)
                  select '${ids.staff}', module_id, version, now() from public.training_assigned_modules('${ids.staff}')`);
  assert.deepEqual(await clientsFor('staff'), [{ n: 1 }]);

  // Outage: the assignment function fails.
  await db.exec(`alter function public.training_assigned_modules(uuid) rename to training_assigned_modules_ok;
    create function public.training_assigned_modules(_user_id uuid)
    returns table (module_id text, version integer, passed_at timestamptz) language plpgsql stable as $$
    begin raise exception 'training service unavailable'; end $$;`);
  // Staff get an error, never client rows.
  assert.match(await attempt(() => clientsFor('staff')), /training service unavailable/);
  // The superadmin still reads clients and can reach the switch.
  assert.deepEqual(await clientsFor('superadmin'), [{ n: 1 }]);
  assert.equal(await attempt(() => lock('superadmin', false, 'Training outage, lock off until fixed')), 'ran');
  // With the lock off, staff work again even though training is still down.
  assert.deepEqual(await clientsFor('staff'), [{ n: 1 }]);
  assert.match(await attempt(() => asUser(db, ids.staff, 'select * from public.training_assigned_modules(auth.uid())')), /unavailable/);
  const log = (await db.query('select lock_enabled, reason from public.training_lock_log order by changed_at')).rows;
  assert.deepEqual(log.map((r) => r.lock_enabled), [true, false]);
  assert.equal(log[1].reason, 'Training outage, lock off until fixed');

  // Repaired: the lock goes back on and staff who passed keep access.
  await db.exec(`drop function public.training_assigned_modules(uuid);
    alter function public.training_assigned_modules_ok(uuid) rename to training_assigned_modules;`);
  await lock('superadmin', true, 'Training repaired, lock back on');
  assert.deepEqual(await clientsFor('staff'), [{ n: 1 }]);
});
