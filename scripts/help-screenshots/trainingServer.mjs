// The training server for the screenshot app: the real training SQL
// (docs/required-learning-2027*.sql) in an in-memory Postgres (PGlite), run
// inside the Vite dev server, so every browser and tab shares it the way
// devices share the live database. Made-up people only.
//
// PGlite is not a dependency of the app. Install it anywhere and point
// PGLITE_DIR at it; without it the training screens say training is not set up.
//   npm i --prefix /tmp/pg @electric-sql/pglite
//   PGLITE_DIR=/tmp/pg npx vite --config scripts/help-screenshots/vite.config.ts
//
// POST /__training/rpc     { user, fn, args }        a training function
// POST /__training/table   { user, table }           rows the person may read
// POST /__training/setup   { lock_enabled, effective_date, reset, approve_all, outage, pass }   test setup
//   pass: module ids to record as passed for the staff test user (to skip the 6-minute narrated guide)
import { createRequire } from 'node:module';
import path from 'node:path';
import { asUser, trainingDb } from '../training-db/local.mjs';

// The mock app's people, with the ids Postgres needs.
const PEOPLE = {
  'u-admin': { uuid: '00000000-0000-0000-0000-0000000000a1', profile: 'p-admin', role: 'superadmin' },
  'u-staff': { uuid: '00000000-0000-0000-0000-0000000000a2', profile: 'p-staff', role: 'employee' },
  'u-test': { uuid: '00000000-0000-0000-0000-0000000000a3', profile: 'p-test', role: 'employee' },
};
const PROFILE_UUID = { 'p-admin': '10000000-0000-0000-0000-0000000000a1', 'p-staff': '10000000-0000-0000-0000-0000000000a2', 'p-test': '10000000-0000-0000-0000-0000000000a3' };
const toMock = (text) => {
  let out = text;
  for (const [id, p] of Object.entries(PEOPLE)) out = out.split(p.uuid).join(id);
  for (const [id, u] of Object.entries(PROFILE_UUID)) out = out.split(u).join(id);
  return out;
};
const toDb = (text) => {
  let out = text;
  for (const [id, p] of Object.entries(PEOPLE)) out = out.split(`"${id}"`).join(`"${p.uuid}"`);
  return out;
};

const SEED_PEOPLE = `
insert into auth.users (id) values ${Object.values(PEOPLE).map((p) => `('${p.uuid}')`).join(', ')};
insert into public.profiles (id, user_id, first_name) values
  ${Object.values(PEOPLE).map((p) => `('${PROFILE_UUID[p.profile]}', '${p.uuid}', '${p.profile}')`).join(', ')};
insert into public.user_roles (user_id, role) values
  ${Object.values(PEOPLE).map((p) => `('${p.uuid}', '${p.role}')`).join(', ')};
insert into public.clients (first_name, assigned_employee_id) values
  ('Casey Example', '${PROFILE_UUID['p-staff']}'), ('Riley Placeholder', '${PROFILE_UUID['p-staff']}'),
  ('Avery Testclient', '${PROFILE_UUID['p-test']}');
insert into public.client_contacts (client_id, note) select id, 'Made-up contact' from public.clients;
insert into public.training_responsibilities (profile_id, responsibility) values ('${PROFILE_UUID['p-test']}', 'none');
`;

// clients and client_contacts are made-up rows here, readable through the same
// row rules as live, so a test can show what a locked person gets back.
const TABLES = new Set(['training_lock_log', 'training_progress', 'training_settings', 'training_responsibilities', 'training_attempts', 'training_modules', 'clients', 'client_contacts']);
const FUNCTIONS = {
  start_training_exercise: (a) => ['select public.start_training_exercise($1, $2) as r', [a._module_id, a._step]],
  submit_training_exercise: (a) => ['select public.submit_training_exercise($1, $2) as r', [a._attempt_id, JSON.stringify(a._evidence ?? {})]],
  save_training_position: (a) => ['select public.save_training_position($1, $2) as r', [a._module_id, a._step]],
  training_cleared: () => ['select public.training_cleared(auth.uid()) as r', []],
  set_training_lock: (a) => ['select row_to_json(public.set_training_lock($1, $2)) as r', [a._enabled, a._reason]],
  approve_training_scoring: (a) => ['select public.approve_training_scoring($1, $2, $3) as r', [a._module_id, a._version, a._approved_by]],
  training_assigned_modules: () => ['select coalesce(json_agg(t), \'[]\') as r from public.training_assigned_modules(auth.uid()) t', []],
};

export function trainingServer() {
  let PGlite = null;
  let ready = null;
  const open = async () => {
    if (!PGlite) {
      for (const base of [process.cwd(), process.env.PGLITE_DIR].filter(Boolean)) {
        try {
          const req = createRequire(path.join(base, 'noop.js'));
          ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
          break;
        } catch {
          /* try the next place */
        }
      }
    }
    if (!PGlite) return null;
    ready ??= trainingDb(PGlite, SEED_PEOPLE);
    return ready;
  };
  const body = (req) =>
    new Promise((resolve) => {
      let s = '';
      req.on('data', (c) => (s += c));
      req.on('end', () => resolve(s ? JSON.parse(toDb(s)) : {}));
    });
  const send = (res, status, payload) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json');
    res.end(toMock(JSON.stringify(payload)));
  };
  return {
    name: 'training-server',
    configureServer(server) {
      // One request at a time: each sets who is signed in for its statements.
      let queue = Promise.resolve();
      server.middlewares.use('/__training', (req, res) => {
        queue = queue.then(() => handle(req, res), () => handle(req, res));
      });
      const handle = async (req, res) => {
        const db = await open();
        if (!db) return send(res, 404, { error: { code: 'PGRST202', message: 'Could not find the function (training is not installed)' } });
        const input = await body(req);
        const uid = PEOPLE[input.user]?.uuid ?? input.user;
        try {
          if (req.url.startsWith('/setup')) {
            if (input.reset) {
              await db.exec('delete from public.training_attempts; delete from public.training_progress; delete from public.training_responsibilities where responsibility <> \'none\';');
            }
            if (input.reset) {
              await db.exec('delete from public.training_lock_log; update public.training_modules set scoring_approved_by = null, scoring_approved_at = null; update public.training_settings set lock_changed_by = null, lock_changed_at = null, lock_reason = null;');
            }
            for (const moduleId of Array.isArray(input.pass) ? input.pass : []) {
              await db.query(`insert into public.training_progress (user_id, module_id, version, current_step, passed_at)
                select $1, module_id, version, 0, now() from public.training_modules where module_id = $2 and active
                on conflict (user_id, module_id, version) do update set passed_at = now()`, [PEOPLE['u-staff'].uuid, moduleId]);
            }
            if (input.approve_all) {
              await db.exec("update public.training_modules set scoring_approved_by = 'Test', scoring_approved_at = now()");
            }
            // A training outage: the assignment function fails for everyone.
            if (input.outage === true) {
              await db.exec(`alter function public.training_assigned_modules(uuid) rename to training_assigned_modules_ok;
                create function public.training_assigned_modules(_user_id uuid)
                returns table (module_id text, version integer, passed_at timestamptz) language plpgsql stable as $f$
                begin raise exception 'training service unavailable'; end $f$;`);
            }
            if (input.outage === false) {
              await db.exec(`drop function public.training_assigned_modules(uuid);
                alter function public.training_assigned_modules_ok(uuid) rename to training_assigned_modules;`);
            }
            await db.query('update public.training_settings set lock_enabled = coalesce($1, lock_enabled), effective_date = coalesce($2::date, effective_date)', [
              input.lock_enabled ?? null, input.effective_date ?? null,
            ]);
            return send(res, 200, { data: true, error: null });
          }
          if (req.url.startsWith('/table')) {
            if (!TABLES.has(input.table)) return send(res, 400, { error: { message: 'Unknown table' } });
            const rows = await asUser(db, uid, `select * from public.${input.table}`);
            return send(res, 200, { data: rows, error: null });
          }
          if (req.url.startsWith('/rpc')) {
            const make = FUNCTIONS[input.fn];
            if (!make) return send(res, 400, { error: { message: 'Unknown function' } });
            const [sql, params] = make(input.args ?? {});
            const [{ r }] = await asUser(db, uid, sql, params);
            return send(res, 200, { data: r, error: null });
          }
          return send(res, 404, { error: { message: 'Not found' } });
        } catch (e) {
          return send(res, 200, { data: null, error: { message: e.message, code: e.code } });
        }
      };
    },
  };
}
