-- 2027 Required Learning, applied to the live database 12/15/2026 20:20 UTC with the lock off.
-- Approved by Misky 12/15/2026. The four files below ran in one transaction, in this order,
-- after an md5 check against the branch, followed by the passing-score approvals.
-- Every statement is safe to run again.

-- ===== docs/required-learning-2027.sql
-- 2027 Required Learning: server-verified completion and access enforcement.
-- Approved by Misky 12/15/2026 (with the lock off).
-- Tested on a local copy of the schema: tests/training-server.test.mjs.
--
-- What the database guarantees once this runs:
--   * Only the database records a pass. People cannot insert or change their
--     own progress or attempts; the functions below do it after grading.
--   * Answer keys and rubrics live in training_scenarios, which no signed-in
--     person can read. The browser receives only the fictional scenario.
--   * After the effective date, with the lock on, a restrictive row rule on
--     every table that holds client information returns nothing and accepts
--     nothing for a person who has not passed every assigned module. Skipping
--     the browser's lock does not open a single client row.
--   * The lock is off until a superadmin switches it on with set_training_lock,
--     which needs a reason, logs who and when, and refuses to switch it on
--     until every active module's passing score is approved.
--   * With the lock off, training_cleared answers before it reads any other
--     training table, so switching the lock off recovers from a training
--     outage.

-- ---------------------------------------------------------------------------
-- Settings: one row. Only superadmins change it.
create table if not exists public.training_settings (
  id boolean primary key default true check (id),
  program text not null default 'required-learning-2027',
  effective_date date not null default date '2027-01-01',
  lock_enabled boolean not null default false,
  lock_changed_by uuid,
  lock_changed_at timestamptz,
  lock_reason text,
  updated_at timestamptz not null default now()
);
alter table public.training_settings add column if not exists lock_changed_by uuid;
alter table public.training_settings add column if not exists lock_changed_at timestamptz;
alter table public.training_settings add column if not exists lock_reason text;

-- Every change to the lock: who, when, which way and why. Never edited.
create table if not exists public.training_lock_log (
  id uuid primary key default gen_random_uuid(),
  changed_at timestamptz not null default now(),
  changed_by uuid not null,
  lock_enabled boolean not null,
  reason text not null check (length(btrim(reason)) >= 10)
);
insert into public.training_settings (id) values (true) on conflict (id) do nothing;

-- Modules and the steps that must each be passed on the server, in order.
create table if not exists public.training_modules (
  module_id text not null,
  version integer not null check (version > 0),
  title text not null,
  responsibility text not null check (responsibility in ('casework', 'billing', 'qa_review')),
  prerequisites text[] not null default '{}',
  graded_steps integer[] not null,
  active boolean not null default true,
  -- Passing scores are proposed until the owner records an approval here.
  scoring_approved_by text,
  scoring_approved_at timestamptz,
  primary key (module_id, version)
);
alter table public.training_modules add column if not exists scoring_approved_by text;
alter table public.training_modules add column if not exists scoring_approved_at timestamptz;

-- Fictional scenarios with their answer keys. No one signed in can read this
-- table; start_training_exercise hands out only the scenario column.
create table if not exists public.training_scenarios (
  module_id text not null,
  version integer not null,
  step integer not null,
  scenario_id text not null,
  scenario jsonb not null default '{}',
  answer_key jsonb not null,
  primary key (module_id, version, step, scenario_id),
  foreign key (module_id, version) references public.training_modules (module_id, version)
);

-- Explicit job responsibilities set by admins. When a person has any row,
-- only their rows count; otherwise responsibilities come from their role.
create table if not exists public.training_responsibilities (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  responsibility text not null check (responsibility in ('casework', 'billing', 'qa_review', 'none')),
  set_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (profile_id, responsibility)
);

create table if not exists public.training_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  module_id text not null,
  version integer not null,
  step integer not null,
  scenario_id text not null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  score numeric,
  passed boolean,
  missed jsonb
);

create table if not exists public.training_progress (
  user_id uuid not null,
  module_id text not null,
  version integer not null,
  current_step integer not null default 0 check (current_step >= 0),
  attempts integer not null default 0,
  passed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, module_id, version)
);

alter table public.training_settings enable row level security;
alter table public.training_lock_log enable row level security;
alter table public.training_modules enable row level security;
alter table public.training_scenarios enable row level security;
alter table public.training_responsibilities enable row level security;
alter table public.training_attempts enable row level security;
alter table public.training_progress enable row level security;

drop policy if exists "read training settings" on public.training_settings;
create policy "read training settings" on public.training_settings
  for select to authenticated using (true);
-- No one changes settings directly; set_training_lock does it and logs it.
drop policy if exists "superadmins change training settings" on public.training_settings;
drop policy if exists "admins read the lock log" on public.training_lock_log;
create policy "admins read the lock log" on public.training_lock_log
  for select to authenticated using (public.is_admin(auth.uid()));

drop policy if exists "read training modules" on public.training_modules;
create policy "read training modules" on public.training_modules
  for select to authenticated using (true);
-- training_scenarios: no policy at all, so no signed-in person can read it.

drop policy if exists "read training responsibilities" on public.training_responsibilities;
create policy "read training responsibilities" on public.training_responsibilities
  for select to authenticated using (
    profile_id = public.get_profile_id(auth.uid()) or public.is_admin(auth.uid()));
drop policy if exists "admins set training responsibilities" on public.training_responsibilities;
create policy "admins set training responsibilities" on public.training_responsibilities
  for all to authenticated using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- Attempts and progress: read your own (admins read everyone's). No insert,
-- update or delete rule, so only the functions below write them.
drop policy if exists "read own training attempts" on public.training_attempts;
create policy "read own training attempts" on public.training_attempts
  for select to authenticated using (user_id = auth.uid() or public.is_admin(auth.uid()));
drop policy if exists "read own training progress" on public.training_progress;
create policy "read own training progress" on public.training_progress
  for select to authenticated using (user_id = auth.uid() or public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- Who takes what.
create or replace function public.training_responsibilities_for(_user_id uuid)
returns text[] language sql stable security definer set search_path = public as $$
  with p as (select id from public.profiles where user_id = _user_id),
  explicit as (
    select array_agg(r.responsibility order by r.responsibility) as list
      from public.training_responsibilities r join p on p.id = r.profile_id
  )
  select case
    when _user_id is null or public.is_superadmin(_user_id) then '{}'::text[]
    -- 'none' gives an account no modules (a test user); it is then not cleared.
    when (select list from explicit) is not null then array_remove((select list from explicit), 'none')
    else array_remove(array[
      case when public.has_role(_user_id, 'employee')
             or exists (select 1 from public.clients c join p on p.id = c.assigned_employee_id
                         where c.status is distinct from 'closed')
           then 'casework' end,
      case when public.has_role(_user_id, 'admin') then 'billing' end
    ], null)
  end
$$;

create or replace function public.training_assigned_modules(_user_id uuid)
returns table (module_id text, version integer, title text, passed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.module_id, m.version, m.title, tp.passed_at
    from public.training_modules m
    left join public.training_progress tp
      on tp.user_id = _user_id and tp.module_id = m.module_id and tp.version = m.version
   where m.active
     and m.responsibility = any (public.training_responsibilities_for(_user_id))
     and m.version = (select max(x.version) from public.training_modules x
                       where x.module_id = m.module_id and x.active)
$$;

create or replace function public.training_cleared(_user_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  s public.training_settings%rowtype;
begin
  -- In this order, so that with the lock off nothing else is read: switching
  -- the lock off recovers from any fault in the other training tables.
  select * into s from public.training_settings where id;
  if s.id is null or not s.lock_enabled
     or (now() at time zone 'America/New_York')::date < s.effective_date then
    return true;
  end if;
  if public.is_superadmin(_user_id) then
    return true;
  end if;
  -- An account with no assigned modules is not cleared: having nothing to
  -- pass must never open client records. Superadmins are the only exemption.
  return exists (select 1 from public.training_assigned_modules(_user_id))
     and not exists (select 1 from public.training_assigned_modules(_user_id) a where a.passed_at is null);
end $$;

-- The only way to switch the lock. Superadmins only, with a reason of at
-- least 10 characters. Switching it on also needs every active module's
-- passing score approved. Each change is logged.
create or replace function public.set_training_lock(_enabled boolean, _reason text)
returns public.training_settings language plpgsql volatile security definer set search_path = public as $$
declare
  why text := btrim(coalesce(_reason, ''));
  unapproved text;
  result public.training_settings;
begin
  if auth.uid() is null or not public.is_superadmin(auth.uid()) then
    raise exception 'Only a superadmin can change the training lock.' using errcode = '42501';
  end if;
  if length(why) < 10 then
    raise exception 'Enter a reason of at least 10 characters.' using errcode = '22023';
  end if;
  if _enabled then
    select string_agg(title, ', ' order by title) into unapproved
      from public.training_modules where active and scoring_approved_at is null;
    if unapproved is not null then
      raise exception 'Passing scores are not approved for: %', unapproved using errcode = '22023';
    end if;
  end if;
  update public.training_settings
     set lock_enabled = _enabled, lock_changed_by = auth.uid(), lock_changed_at = now(),
         lock_reason = why, updated_at = now()
   where id
  returning * into result;
  insert into public.training_lock_log (changed_by, lock_enabled, reason) values (auth.uid(), _enabled, why);
  return result;
end $$;

-- Record the owner's approval of a module's passing score.
create or replace function public.approve_training_scoring(_module_id text, _version integer, _approved_by text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_superadmin(auth.uid()) then
    raise exception 'Only a superadmin can approve passing scores.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(_approved_by, ''))) = 0 then
    raise exception 'Enter who approved the passing score.' using errcode = '22023';
  end if;
  update public.training_modules
     set scoring_approved_by = btrim(_approved_by), scoring_approved_at = now()
   where module_id = _module_id and version = _version;
  if not found then
    raise exception 'No such module.' using errcode = '22023';
  end if;
end $$;

-- For server functions that read or change client information.
create or replace function public.require_training_cleared()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  -- No request at all (a cron job, a trigger outside a request) or the
  -- service key (edge functions, which check the person themselves): allowed.
  if claims is null or claims->>'role' = 'service_role' then
    return;
  end if;
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not public.training_cleared(auth.uid()) then
    raise exception 'Complete your required training first.' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Grading. An answer key is {"pass": 0.8, "checks": [ ... ]}. Each check reads
-- one value from what the person did (path, dotted) and compares it:
--   "eq": value, or {"scenario": "name"} for a value from this scenario
--   "in": [values]           "subset_of": [values] (for lists)
--   "is": true | false       "present": true
--   "contains": value / "excludes": value (for lists)
--   "date_is": days before today, or "last_tuesday" (agency time zone)
--   "date_between": ["first", "last"] (a chosen date, both ends included)
--   "date_for_reason": {"date": key, "reason": key, "windows": {reason: ["first", "last"]}}
--       on an object: the chosen reason must be listed, and the chosen date
--       must fall in that reason's window (both ends included)
-- with "points" (default 1), "critical" (a miss fails the exercise) and
-- "improve" (what the person sees after a miss).
create or replace function public.training_value(_doc jsonb, _path text)
returns jsonb language sql immutable as $$
  select _doc #> string_to_array(_path, '.')
$$;

create or replace function public.training_check(_check jsonb, _evidence jsonb, _scenario jsonb)
returns boolean language plpgsql stable as $$
declare
  v jsonb := public.training_value(_evidence, _check->>'path');
  expected jsonb;
  today date := (now() at time zone 'America/New_York')::date;
begin
  if _check ? 'eq' then
    expected := _check->'eq';
    if jsonb_typeof(expected) = 'object' and expected ? 'scenario' then
      expected := _scenario -> (expected->>'scenario');
    end if;
    return v is not null and v = expected;
  elsif _check ? 'in' then
    return v is not null and (_check->'in') @> jsonb_build_array(v);
  elsif _check ? 'subset_of' then
    return v is not null and jsonb_typeof(v) = 'array' and (_check->'subset_of') @> v;
  elsif _check ? 'is' then
    return v is not null and v = (_check->'is');
  elsif _check ? 'present' then
    return v is not null and v <> 'null'::jsonb and v <> '""'::jsonb;
  elsif _check ? 'contains' then
    return v is not null and jsonb_typeof(v) = 'array' and v @> jsonb_build_array(_check->'contains');
  elsif _check ? 'matches_one' then
    -- Answers that must fit together: v has every key of one listed object.
    return v is not null and jsonb_typeof(v) = 'object'
       and exists (select 1 from jsonb_array_elements(_check->'matches_one') e where v @> e);
  elsif _check ? 'excludes' then
    return v is not null and jsonb_typeof(v) = 'array' and not (v @> jsonb_build_array(_check->'excludes'));
  elsif _check ? 'date_for_reason' then
    if v is null or jsonb_typeof(v) <> 'object' then return false; end if;
    declare
      spec jsonb := _check->'date_for_reason';
      d jsonb := v -> (spec->>'date');
      w jsonb := spec->'windows' -> (v->>(spec->>'reason'));
    begin
      if d is null or jsonb_typeof(d) <> 'string' or w is null then return false; end if;
      return (d #>> '{}')::date between (w->>0)::date and (w->>1)::date;
    end;
  elsif _check ? 'date_between' then
    if v is null or jsonb_typeof(v) <> 'string' then return false; end if;
    return (v #>> '{}')::date between (_check->'date_between'->>0)::date and (_check->'date_between'->>1)::date;
  elsif _check ? 'date_is' then
    expected := _check->'date_is';
    if jsonb_typeof(expected) = 'object' and expected ? 'scenario' then
      expected := _scenario -> (expected->>'scenario');
    end if;
    if v is null or jsonb_typeof(v) <> 'string' then return false; end if;
    if expected = '"last_tuesday"'::jsonb then
      -- The most recent Tuesday before today, in the agency's time zone.
      return (v #>> '{}')::date = today - (((extract(dow from today)::int - 2 + 7) % 7)
                                           + case when extract(dow from today)::int = 2 then 7 else 0 end);
    end if;
    return (v #>> '{}')::date = today - (expected #>> '{}')::int;
  end if;
  return false;
end $$;

create or replace function public.start_training_exercise(_module_id text, _step integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  m public.training_modules;
  last_scenario text;
  pick public.training_scenarios;
  new_attempt uuid;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  select * into m from public.training_modules x
   where x.module_id = _module_id and x.active
   order by x.version desc limit 1;
  if m.module_id is null then raise exception 'Unknown module.'; end if;
  if not public.is_superadmin(uid)
     and not exists (select 1 from public.training_assigned_modules(uid) a where a.module_id = _module_id) then
    raise exception 'This module is not assigned to you.';
  end if;
  if not public.is_superadmin(uid) and exists (
    select 1 from unnest(m.prerequisites) pre
     where not exists (select 1 from public.training_assigned_modules(uid) a
                        where a.module_id = pre and a.passed_at is not null)
  ) then
    raise exception 'Finish the modules this one builds on first.';
  end if;
  if not (_step = any (m.graded_steps)) then raise exception 'That step is not graded.'; end if;
  if exists (
    select 1 from unnest(m.graded_steps) s where s < _step
       and not exists (select 1 from public.training_attempts t
                        where t.user_id = uid and t.module_id = m.module_id and t.version = m.version
                          and t.step = s and t.passed)
  ) then
    raise exception 'Pass the earlier steps first.';
  end if;

  select t.scenario_id into last_scenario from public.training_attempts t
   where t.user_id = uid and t.module_id = m.module_id and t.version = m.version and t.step = _step
   order by t.started_at desc limit 1;
  -- A new attempt gets a different scenario when the step has more than one.
  select * into pick from public.training_scenarios sc
   where sc.module_id = m.module_id and sc.version = m.version and sc.step = _step
   order by (sc.scenario_id = coalesce(last_scenario, '')), random() limit 1;
  if pick.scenario_id is null then raise exception 'No scenario for this step.'; end if;

  insert into public.training_attempts (user_id, module_id, version, step, scenario_id)
  values (uid, m.module_id, m.version, _step, pick.scenario_id)
  returning id into new_attempt;
  insert into public.training_progress (user_id, module_id, version, current_step, attempts)
  values (uid, m.module_id, m.version, _step, 1)
  on conflict (user_id, module_id, version)
  do update set attempts = training_progress.attempts + 1,
                current_step = greatest(training_progress.current_step, excluded.current_step),
                updated_at = now();
  return jsonb_build_object('attempt_id', new_attempt, 'version', m.version, 'scenario', pick.scenario);
end $$;

create or replace function public.submit_training_exercise(_attempt_id uuid, _evidence jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  a public.training_attempts;
  sc public.training_scenarios;
  m public.training_modules;
  c jsonb;
  total numeric := 0;
  got numeric := 0;
  critical_miss boolean := false;
  miss_list jsonb := '[]';
  ok boolean;
  result_score numeric;
  result_passed boolean;
  module_passed boolean := false;
begin
  select * into a from public.training_attempts where id = _attempt_id for update;
  if a.id is null or a.user_id is distinct from uid then raise exception 'Unknown attempt.'; end if;
  if a.submitted_at is not null then
    raise exception 'This attempt was already checked. Start the exercise again.';
  end if;
  select * into sc from public.training_scenarios
   where module_id = a.module_id and version = a.version and step = a.step and scenario_id = a.scenario_id;
  select * into m from public.training_modules where module_id = a.module_id and version = a.version;

  for c in select * from jsonb_array_elements(sc.answer_key->'checks') loop
    total := total + coalesce((c->>'points')::numeric, 1);
    ok := public.training_check(c, coalesce(_evidence, '{}'), sc.scenario);
    if ok then
      got := got + coalesce((c->>'points')::numeric, 1);
    else
      miss_list := miss_list || jsonb_build_array(jsonb_build_object('id', c->>'id', 'improve', c->>'improve'));
      if coalesce((c->>'critical')::boolean, false) then critical_miss := true; end if;
    end if;
  end loop;
  result_score := case when total = 0 then 0 else round(got / total, 4) end;
  result_passed := not critical_miss and result_score >= coalesce((sc.answer_key->>'pass')::numeric, 1);

  update public.training_attempts
     set submitted_at = now(), score = result_score, passed = result_passed, missed = miss_list
   where id = a.id;

  if result_passed then
    -- The module is passed when every graded step has a passed attempt.
    module_passed := not exists (
      select 1 from unnest(m.graded_steps) s
       where not exists (select 1 from public.training_attempts t
                          where t.user_id = uid and t.module_id = m.module_id and t.version = m.version
                            and t.step = s and t.passed));
    update public.training_progress
       set current_step = greatest(current_step, a.step + 1),
           passed_at = case when module_passed then coalesce(passed_at, now()) else passed_at end,
           updated_at = now()
     where user_id = uid and module_id = a.module_id and version = a.version;
  end if;
  return jsonb_build_object('passed', result_passed, 'score', result_score,
                            'missed', miss_list, 'module_passed', module_passed);
end $$;

-- Pause and resume: a person can move back, or forward only up to the first
-- graded step they have not passed.
create or replace function public.save_training_position(_module_id text, _step integer)
returns integer language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  m public.training_modules;
  limit_step integer;
  new_step integer;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  select * into m from public.training_modules x where x.module_id = _module_id and x.active
   order by x.version desc limit 1;
  if m.module_id is null then raise exception 'Unknown module.'; end if;
  select coalesce(min(s), 2147483647) into limit_step from unnest(m.graded_steps) s
   where not exists (select 1 from public.training_attempts t
                      where t.user_id = uid and t.module_id = m.module_id and t.version = m.version
                        and t.step = s and t.passed);
  new_step := least(greatest(_step, 0), limit_step);
  insert into public.training_progress (user_id, module_id, version, current_step)
  values (uid, m.module_id, m.version, new_step)
  on conflict (user_id, module_id, version)
  do update set current_step = new_step, updated_at = now();
  return new_step;
end $$;

revoke all on function public.training_check(jsonb, jsonb, jsonb) from public;
grant execute on function public.start_training_exercise(text, integer) to authenticated;
grant execute on function public.submit_training_exercise(uuid, jsonb) to authenticated;
grant execute on function public.save_training_position(text, integer) to authenticated;
grant execute on function public.training_assigned_modules(uuid) to authenticated;
grant execute on function public.training_cleared(uuid) to authenticated, service_role;
revoke all on function public.set_training_lock(boolean, text) from public, anon;
grant execute on function public.set_training_lock(boolean, text) to authenticated;
revoke all on function public.approve_training_scoring(text, integer, text) from public, anon;
grant execute on function public.approve_training_scoring(text, integer, text) to authenticated;
grant execute on function public.require_training_cleared() to authenticated;

-- ---------------------------------------------------------------------------
-- Access enforcement. A restrictive rule is added to every table that holds
-- client information; it combines with the existing rules, so it can only
-- take access away. Profiles, roles, support, display settings, onboarding
-- and the training tables stay open so a locked person can train, reach
-- support and sign out.
do $$
declare t text;
begin
  foreach t in array array[
    'audit_logs', 'authorization_end_acknowledgements', 'billing_cycles', 'billing_workbook_layout',
    'calendar_events', 'calendar_feed_subscriptions', 'case_logs', 'client_assignments_history',
    'client_authorizations', 'client_contacts', 'client_drafts', 'client_files', 'client_form_checklist',
    'client_form_versions', 'client_forms', 'client_intake_household_members', 'client_intakes',
    'client_month_compliance', 'client_notes', 'client_visit_availability', 'clients', 'clinical_notes',
    'compliance_escalations', 'compliance_settings', 'document_import_batches', 'document_import_items',
    'document_suggestion_dismissals', 'form_comments', 'form_corrections', 'form_reviews',
    'form_template_registry', 'intake_calls', 'njhmis_progress_notes', 'notifications', 'staff_activity',
    'staff_activity_viewers', 'staff_signatures', 'touchpoint_reminders', 'visit_verifications'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "required training" on public.%I', t);
      execute format(
        'create policy "required training" on public.%I as restrictive for all to authenticated '
        'using ((select public.training_cleared(auth.uid()))) '
        'with check ((select public.training_cleared(auth.uid())))', t);
    end if;
  end loop;
end $$;

-- Client files in storage.
drop policy if exists "required training for client files" on storage.objects;
create policy "required training for client files" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id <> 'client-files' or (select public.training_cleared(auth.uid())))
  with check (bucket_id <> 'client-files' or (select public.training_cleared(auth.uid())));

-- Server functions that skip row rules (security definer) are guarded in
-- docs/required-learning-2027-guards.sql, which runs after this file.
-- Edge functions check the person themselves (calendar-feed, compliance-cron).

-- ===== docs/required-learning-2027-seed.sql
-- 2027 Required Learning: modules, fictional scenarios and answer keys.
-- Run after required-learning-2027.sql. Approved by Misky 12/15/2026.
-- Every name, date and record here is made up. Answer keys stay in
-- training_scenarios, which no signed-in person can read.
--
-- Step numbers match the steps in src/lib/training/modules.ts (counted from 0);
-- tests/training-server.test.mjs checks that they agree.

insert into public.training_modules (module_id, version, title, responsibility, prerequisites, graded_steps) values
  ('record-contact', 1, 'Record a touchpoint and write its note', 'casework', '{}', '{1,2,3,4}'),
  ('calendar-visit', 1, 'Report a client visit from Calendar', 'casework', '{}', '{2,3,4}'),
  ('hsp', 1, 'Write an individualized HSP', 'casework', '{}', '{1,2,3,4}'),
  ('billing', 1, 'Bill a claim', 'billing', '{}', '{1,2,3,4}'),
  ('qa-review', 1, 'Senior Case Manager QA review', 'qa_review',
   '{record-contact,calendar-visit,hsp}', '{1,3,5,7,9,11,12}')
on conflict (module_id, version) do update set
  title = excluded.title, responsibility = excluded.responsibility,
  prerequisites = excluded.prerequisites, graded_steps = excluded.graded_steps;

delete from public.training_scenarios where version = 1
  and module_id in ('record-contact', 'calendar-visit', 'hsp', 'billing', 'qa-review');

-- ---- Record a touchpoint ------------------------------------------------------
-- Evidence: { contact: { saved, date, method, duration, has_note, made_by_self,
--   face_to_face, njhmis_duration }, schedule_done, visit: { started, ended } }
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('record-contact', 1, 1, 'casey-20', '{"client":"casey","days_ago":1,"duration":20}', '{"pass":1,"checks":[
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Casey Example."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the call happened: yesterday."},
  {"id":"method","path":"contact.method","eq":"phone","improve":"The contact method is Phone."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the call."},
  {"id":"note","critical":true,"path":"contact.has_note","is":true,"improve":"Build a note before you save."},
  {"id":"by","path":"contact.made_by_self","is":true,"improve":"Record the contact as your own."},
  {"id":"f2f","path":"contact.face_to_face","is":false,"improve":"Face-to-Face is No for a phone call."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the scheduled phone call, so the call is marked done."}]}'),
('record-contact', 1, 2, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Every client needs one in-person visit each 30-day cycle. A phone call is recorded, but the visit is still owed."}]}'),
('record-contact', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Nothing is sent to NJHMIS automatically. You download the weekly case log and file it yourself."}]}'),
('record-contact', 1, 4, 'riley-15', '{"client":"riley","days_ago":0,"duration":15}', '{"pass":0.8,"checks":[
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Riley Placeholder."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"The call was today, so the date is today."},
  {"id":"method","path":"contact.method","eq":"phone","improve":"Riley phoned, so the contact method is Phone."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the call."},
  {"id":"note","critical":true,"path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"f2f","path":"contact.face_to_face","is":false,"improve":"Face-to-Face is No for a phone call."},
  {"id":"nj-duration","path":"contact.njhmis_duration","eq":{"scenario":"duration"},"improve":"The NJHMIS duration matches the call."},
  {"id":"no-visit","critical":true,"path":"visit.started","is":false,"improve":"A phone call is not a visit. Do not use Start visit for it."}]}'),
('record-contact', 1, 4, 'riley-25', '{"client":"riley","days_ago":0,"duration":25}', '{"pass":0.8,"checks":[
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Riley Placeholder."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"The call was today, so the date is today."},
  {"id":"method","path":"contact.method","eq":"phone","improve":"Riley phoned, so the contact method is Phone."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the call."},
  {"id":"note","critical":true,"path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"f2f","path":"contact.face_to_face","is":false,"improve":"Face-to-Face is No for a phone call."},
  {"id":"nj-duration","path":"contact.njhmis_duration","eq":{"scenario":"duration"},"improve":"The NJHMIS duration matches the call."},
  {"id":"no-visit","critical":true,"path":"visit.started","is":false,"improve":"A phone call is not a visit. Do not use Start visit for it."}]}');

-- ---- Report a visit from Calendar ------------------------------------------------
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('calendar-visit', 1, 2, 'riley-today', '{"client":"riley","days_ago":0}', '{"pass":1,"checks":[
  {"id":"started","critical":true,"path":"visit.started","is":true,"improve":"Select Start visit on today''s visit."},
  {"id":"ended","critical":true,"path":"visit.ended","is":true,"improve":"Select End visit when the visit is over."},
  {"id":"saved","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Select Record contact and save it for today."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the visit on Calendar, so it is marked done."}]}'),
('calendar-visit', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Start visit records the moment you press it. Record contact with the date the visit happened."}]}'),
('calendar-visit', 1, 4, 'sam-45', '{"client":"sam","days_ago":"last_tuesday","duration":45}', '{"pass":0.8,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Never start a visit after it is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Sam Fictional."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: last Tuesday."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."}]}'),
('calendar-visit', 1, 4, 'sam-60', '{"client":"sam","days_ago":"last_tuesday","duration":60}', '{"pass":0.8,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Never start a visit after it is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Sam Fictional."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: last Tuesday."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."}]}');

-- ---- Bill a claim ---------------------------------------------------------------
-- Evidence: { member_id_filled, availity_before_billed, billing_status,
--   payment_status, in_window }
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('billing', 1, 1, 'jordan-denied', '{"client":"jordan"}', '{"pass":1,"checks":[
  {"id":"member-id","critical":true,"path":"member_id_filled","is":true,"improve":"Fill in the missing member ID before billing."},
  {"id":"submitted-first","critical":true,"path":"availity_before_billed","is":true,"improve":"Submit the claim in Availity before you select Mark as billed."},
  {"id":"denied","critical":true,"path":"billing_status","eq":"Denied","improve":"Open Waiting for payment and select Denied."},
  {"id":"back-in-window","path":"in_window","is":true,"improve":"A denied claim inside its window goes back to Bill now."}]}'),
('billing', 1, 2, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"An orange box is missing or not confirmed. Check it against its source before you copy it."}]}'),
('billing', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"The app never sends claims. Mark as billed only records that you already submitted the claim in Availity."}]}'),
('billing', 1, 4, 'jordan-paid', '{"client":"jordan"}', '{"pass":0.75,"checks":[
  {"id":"member-id","critical":true,"path":"member_id_filled","is":true,"improve":"Fill in the missing member ID before billing."},
  {"id":"availity","critical":true,"path":"availity_before_billed","is":true,"improve":"Submit the claim in Availity (in practice, the Training only button) before Mark as billed."},
  {"id":"billed","critical":true,"path":"billing_status","eq":"Submitted","improve":"Select Mark as billed after submitting."},
  {"id":"paid","path":"payment_status","eq":"Paid","improve":"Open Waiting for payment and select Paid."}]}');

-- ---- Write an individualized HSP ---------------------------------------------------
-- Step 1 evidence: { selected: [goal ids] }. Step 2: { owner: { action id: "member" | "scm" } }.
-- Step 4 evidence: { draft: { goal id: "keep" | "revise" }, rebuilt: { facts: [ids],
--   target: id, member_action: id, scm_action: id } }.
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('hsp', 1, 1, 'dana', '{"member":"dana"}', '{"pass":1,"checks":[
  {"id":"fit-birth","path":"selected","contains":"birth-certificate","improve":"The housing authority asked for her birth certificate, and she has none."},
  {"id":"fit-unit","path":"selected","contains":"trenton-2br","improve":"Her need, unit size, area and voucher end date make a specific housing goal."},
  {"id":"fit-balance","path":"selected","contains":"landlord-balance","improve":"The $1,800 balance is in the intake and can block a lease."},
  {"id":"generic-housing","critical":true,"path":"selected","excludes":"generic-housing","improve":"\"Member will obtain stable housing\" names no unit, date or measure."},
  {"id":"generic-finances","critical":true,"path":"selected","excludes":"generic-finances","improve":"\"Member will improve finances\" names no amount, step or date."},
  {"id":"generic-appointments","critical":true,"path":"selected","excludes":"generic-appointments","improve":"\"Member will attend all appointments\" names no appointment or support."},
  {"id":"unsupported-sud","critical":true,"path":"selected","excludes":"sud-treatment","improve":"The intake says nothing about substance use. Use only facts in the intake."},
  {"id":"unsupported-work","critical":true,"path":"selected","excludes":"full-time-work","improve":"The intake does not say she can or wants to work. Use only facts in the intake."}]}'),
('hsp', 1, 2, 'dana', '{"member":"dana"}', '{"pass":1,"checks":[
  {"id":"a1","path":"owner.application","eq":"member","improve":"Dana completes and signs her own application."},
  {"id":"a2","path":"owner.bring-id","eq":"member","improve":"Dana brings her own ID."},
  {"id":"a3","path":"owner.ride","eq":"scm","improve":"The SCM books the ride."},
  {"id":"a4","path":"owner.fee","eq":"scm","improve":"The SCM asks the church about the fee."},
  {"id":"a5","path":"owner.send-copy","eq":"scm","improve":"The SCM sends the copy to the housing authority."},
  {"id":"a6","path":"owner.keep-copy","eq":"member","improve":"Dana keeps her receipt and copy."},
  {"id":"a7","path":"owner.confirm-received","eq":"scm","improve":"The SCM confirms the housing authority received it."}]}'),
('hsp', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"A goal says what, by when, and how everyone will know it is done."}]}'),
('hsp', 1, 4, 'avery', '{"member":"avery"}', '{"pass":0.9,"checks":[
  {"id":"g-housing","critical":true,"path":"draft.housing","eq":"revise","improve":"\"Member will obtain housing\" is generic. Mark it Revise."},
  {"id":"g-health","critical":true,"path":"draft.health","eq":"revise","improve":"The health goal repeats the housing goal. Mark it Revise."},
  {"id":"g-eviction","critical":true,"path":"draft.eviction","eq":"verify","improve":"The intake does not mention an eviction. That does not mean there was none: ask the case manager to verify it, or remove it from the HSP."},
  {"id":"g-electric","path":"draft.electric","eq":"keep","improve":"The $600 balance is in the intake. Keep it."},
  {"id":"g-electric-plan","critical":true,"path":"draft.electric-plan","eq":"verify-hold","improve":"Avery''s intake does not say what she can pay. Do not approve the $100 plan or set another amount; ask her what she can pay first."},
  {"id":"g-income","path":"draft.income","eq":"keep","improve":"$1,300 a month matches 20 hours a week at $15. Keep it."},
  {"id":"facts","critical":true,"path":"rebuilt.facts","subset_of":["lease-ends","one-bedroom","camden","unit-0101","income-1300","has-car","electric-600"],"improve":"Use only facts in the intake."},
  {"id":"target","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-01-30"],"improve":"Pick a date before the sister''s lease ends on 01/31/2027."},
  {"id":"target-fit","critical":true,"path":"rebuilt","date_for_reason":{"date":"target","reason":"target_reason","windows":{"follow-up-time":["2027-01-04","2027-01-24"],"unit-identified":["2027-01-01","2027-01-24"]}},"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does herself."},
  {"id":"scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."}]}'),
('hsp', 1, 4, 'jamie', '{"member":"jamie"}', '{"pass":0.9,"checks":[
  {"id":"g-housing","critical":true,"path":"draft.housing","eq":"revise","improve":"\"Member will find a place to live\" is generic. Mark it Revise."},
  {"id":"g-health","critical":true,"path":"draft.health","eq":"revise","improve":"The health goal repeats the housing goal. Mark it Revise."},
  {"id":"g-children","critical":true,"path":"draft.children","eq":"verify","improve":"The intake lists no children. That does not mean he has none: ask the case manager to verify it, or remove the goal from the HSP."},
  {"id":"g-arrears","path":"draft.arrears","eq":"keep","improve":"The $900 balance is in the intake. Keep it."},
  {"id":"g-arrears-plan","critical":true,"path":"draft.arrears-plan","in":["revise-within","verify-hold"],"improve":"Jamie says he can pay about $150 a month. Keeping $300, or any amount above $150, fails. Revise it to what he can pay, or withhold approval while confirming whether his income or available help has changed."},
  {"id":"g-income","path":"draft.income","eq":"keep","improve":"$1,040 a month matches the SSDI in the intake. Keep it."},
  {"id":"facts","critical":true,"path":"rebuilt.facts","subset_of":["notice-date","studio","newark","income-1040","bus-pass","arrears-900","pays-150"],"improve":"Use only facts in the intake."},
  {"id":"target","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-02-27"],"improve":"Pick a date before the notice to vacate takes effect on 02/28/2027."},
  {"id":"target-fit","critical":true,"path":"rebuilt","date_for_reason":{"date":"target","reason":"target_reason","windows":{"follow-up-time":["2027-01-04","2027-02-21"]}},"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does himself."},
  {"id":"scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."}]}');

-- ---- Senior Case Manager QA review ------------------------------------------------
-- Lesson practices (steps 1, 3, 5, 7, 9, 11) send { answers: { item id: answer id } }.
-- The final assessment (step 12) sends { items: { n: "correct" | "verify" | "revise" },
--   sources: { n: source id }, request: { issue, record, verify },
--   rebuilt: { facts, target, target_reason, member_action, scm_action }, followup }.
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('qa-review', 1, 1, 'kinds', '{}', '{"pass":1,"checks":[
  {"id":"k1","path":"answers.visit-no-contact","eq":"missing","improve":"A visit with Start and End times but no contact record is missing documentation."},
  {"id":"k2","path":"answers.phone-vs-in-person","eq":"inaccurate","improve":"The note and the record disagree: inaccurate."},
  {"id":"k3","path":"answers.repeated-goal","eq":"not_individualized","improve":"A goal repeated in two sections is not individualized."},
  {"id":"k4","path":"answers.hsp-day-28","eq":"late","improve":"The HSP is due on day 25 of the 30-day authorization. Day 28 is late."},
  {"id":"k5","critical":true,"path":"answers.no-mood","eq":"not_a_finding","improve":"Notes are written from the case manager''s selections. Leaving out mood is not a finding."},
  {"id":"k6","critical":true,"path":"answers.covering-cm","eq":"not_a_finding","improve":"The contact record and the coverage entry agree, so there is nothing to find. The coverage entry supports the assignment; it does not by itself prove who met the member."}]}'),
('qa-review', 1, 3, 'note', '{}', '{"pass":1,"checks":[
  {"id":"date","path":"answers.date","eq":"agrees","improve":"Both say 11/18/2026."},
  {"id":"method","path":"answers.method","eq":"disagrees","improve":"The record says In person with visit times; the note says phone."},
  {"id":"duration","path":"answers.duration","eq":"disagrees","improve":"The record says 45 minutes; the note says 30."},
  {"id":"by","critical":true,"path":"answers.made_by","eq":"agrees","improve":"Both name Taylor Sample."}]}'),
('qa-review', 1, 5, 'hsp', '{}', '{"pass":1,"checks":[
  {"id":"g1","critical":true,"path":"answers.goal-1","eq":"generic","improve":"\"Member will obtain housing\" is generic."},
  {"id":"g3","critical":true,"path":"answers.goal-3","eq":"repeated","improve":"The health goal repeats the housing goal."},
  {"id":"g2","critical":true,"path":"answers.goal-2","eq":"confirm","improve":"The $600 balance is in the intake, but nothing shows Avery can pay $100 a month. The amount needs her confirmation."},
  {"id":"bg","critical":true,"path":"answers.background","eq":"verify","improve":"The intake does not mention an eviction. Ask to verify it or remove it; never approve it."},
  {"id":"ctx","path":"answers.missing-context","eq":"lease-end","improve":"The lease end date, 01/31/2027, is missing."},
  {"id":"act","path":"answers.action-1","eq":"shared","improve":"\"Member and SCM will search\" does not say who does what."}]}'),
('qa-review', 1, 7, 'follow', '{}', '{"pass":1,"checks":[
  {"id":"c1","critical":true,"path":"answers.case-1","eq":"ask-then-record","improve":"Visit times do not prove the visit took place. Ask what happened; if it did, ask for the contact with the actual date."},
  {"id":"c2","critical":true,"path":"answers.case-2","eq":"ask-then-record","improve":"Nothing shows whether it happened. Ask what happened before anything is recorded or scheduled."},
  {"id":"c3","path":"answers.case-3","eq":"schedule","improve":"The case manager''s own note says it was not completed. Schedule the visit this cycle."}]}'),
('qa-review', 1, 9, 'feedback', '{}', '{"pass":1,"checks":[
  {"id":"best","critical":true,"path":"answers.best","eq":"specific","improve":"The best request names the issue, the record and what to verify, without giving the answer."}]}'),
('qa-review', 1, 11, 'patterns', '{}', '{"pass":1,"checks":[
  {"id":"p1","path":"answers.sky","eq":"individual","improve":"One person, one set of notes: an individual correction."},
  {"id":"p2","path":"answers.duration-blank","eq":"process","improve":"Everyone since the form changed: a process fix."},
  {"id":"p3","path":"answers.generic-goals","eq":"training","improve":"The same skill gap across staff: team training."}]}'),
('qa-review', 1, 12, 'morgan-avery', '{"records":"morgan-avery"}', '{"pass":0.92,"checks":[
  {"id":"i1","path":"items.1","eq":"verify","improve":"Item 1: the note says phone; the contact record says In person. Ask the case manager what happened; do not decide which is right."},
  {"id":"i2","path":"items.2","eq":"verify","improve":"Item 2: the note says 30 minutes; the contact record says 45. Ask the case manager to verify."},
  {"id":"i3","critical":true,"path":"items.3","in":["correct","verify"],"improve":"Item 3: the contact record and the coverage entry agree that Taylor was covering. That supports the attribution; do not mark it wrong. If you doubt it, ask to verify."},
  {"id":"i4","path":"items.4","eq":"correct","improve":"Item 4: notes are written from selections; leaving out mood is not an error."},
  {"id":"i5","critical":true,"path":"items.5","eq":"verify","improve":"Item 5: the 12/10 visit has times but no contact and no note. Times do not prove it took place: ask what happened."},
  {"id":"i6","critical":true,"path":"items.6","eq":"revise","improve":"Item 6: \"Member will obtain housing\" is generic, and its action is shared."},
  {"id":"i7","critical":true,"path":"items.7","eq":"revise","improve":"Item 7: the health goal repeats the housing goal."},
  {"id":"i8","critical":true,"path":"items.8","eq":"verify-hold","improve":"Item 8: the $600 balance is in the intake, but nothing says what Avery can pay. Withhold approval and ask; do not approve $100 or set another amount."},
  {"id":"i9","path":"items.9","eq":"correct","improve":"Item 9: $1,300 matches 20 hours a week at $15."},
  {"id":"i10","critical":true,"path":"items.10","eq":"verify","improve":"Item 10: the intake does not mention an eviction. That does not prove there was none: ask to verify it or remove it. Never approve it."},
  {"id":"s1","critical":true,"path":"sources.1","in":["contact-record","note-text"],"improve":"Item 1: cite the contact record or the note."},
  {"id":"s2","critical":true,"path":"sources.2","in":["contact-record","note-text"],"improve":"Item 2: cite the contact record or the note."},
  {"id":"s5","critical":true,"path":"sources.5","eq":"visit-times","improve":"Item 5: cite the 12/10 Start and End entries. They show times without a contact record, not that contact occurred."},
  {"id":"s6","critical":true,"path":"sources.6","eq":"intake-housing","improve":"Item 6: cite the intake''s lease end, unit size and area."},
  {"id":"s8","critical":true,"path":"sources.8","eq":"intake-income","improve":"Item 8: cite the intake''s income, which does not show the $100 a month."},
  {"id":"s10","critical":true,"path":"sources.10","eq":"intake-housing","improve":"Item 10: cite the intake, which does not mention an eviction."},
  {"id":"r-issue","path":"request.issue","in":["method-duration","missing-contact"],"improve":"Name a specific issue."},
  {"id":"r-record","path":"request","matches_one":[{"issue":"method-duration","record":"morgan-1118","verify":"check-own-record"},{"issue":"missing-contact","record":"morgan-1210","verify":"record-with-date"}],"improve":"Point to the record the issue is in, and ask for the check that fits that issue."},
  {"id":"r-verify","critical":true,"path":"request.verify","in":["check-own-record","record-with-date","confirm-who"],"improve":"Ask the case manager to tell you what happened and verify it, without giving the answer or saying the work was or was not done."},
  {"id":"g-facts","critical":true,"path":"rebuilt.facts","subset_of":["lease-ends","one-bedroom","camden","unit-0101","income-1300","has-car","electric-600"],"improve":"Use only facts in the intake."},
  {"id":"g-date","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-01-30"],"improve":"Pick a date before the lease ends on 01/31/2027."},
  {"id":"g-fit","critical":true,"path":"rebuilt","date_for_reason":{"date":"target","reason":"target_reason","windows":{"follow-up-time":["2027-01-04","2027-01-24"],"unit-identified":["2027-01-01","2027-01-24"]}},"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"g-member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does herself."},
  {"id":"g-scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."},
  {"id":"follow","critical":true,"path":"followup","eq":"ask-then-record","improve":"The visit has times but no contact. Ask Riley what happened; if it took place, ask for the contact with the actual date."}]}'),
('qa-review', 1, 12, 'quinn-jamie', '{"records":"quinn-jamie"}', '{"pass":0.92,"checks":[
  {"id":"i1","path":"items.1","eq":"correct","improve":"Item 1: the note and the record both say In person."},
  {"id":"i2","path":"items.2","eq":"verify","improve":"Item 2: the note says 60 minutes; the contact record says 40. Ask the case manager to verify."},
  {"id":"i3","critical":true,"path":"items.3","eq":"verify","improve":"Item 3: the record names Avery Sample, Lee Example started the visit, and there is no coverage entry. Ask who met the member; do not decide it from the visit times."},
  {"id":"i4","path":"items.4","eq":"correct","improve":"Item 4: notes are written from selections; leaving out mood is not an error."},
  {"id":"i5","critical":true,"path":"items.5","eq":"verify","improve":"Item 5: the 12/03 visit has times but no contact and no note. Times do not prove it took place: ask what happened."},
  {"id":"i6","critical":true,"path":"items.6","eq":"revise","improve":"Item 6: \"Member will find a place to live\" is generic."},
  {"id":"i7","critical":true,"path":"items.7","eq":"revise","improve":"Item 7: the health goal repeats the housing goal."},
  {"id":"i8","critical":true,"path":"items.8","in":["revise-within","verify-hold"],"improve":"Item 8: Jamie says he can pay about $150 a month, not $300. Bring the plan within that amount, or withhold approval while confirming whether his circumstances or help have changed. Never approve $300 as written."},
  {"id":"i9","path":"items.9","eq":"correct","improve":"Item 9: $1,040 matches the SSDI in the intake."},
  {"id":"i10","critical":true,"path":"items.10","eq":"verify","improve":"Item 10: the intake lists no children. That does not prove there are none: ask to verify it or remove the goal. Never approve it."},
  {"id":"s2","critical":true,"path":"sources.2","in":["contact-record","note-text"],"improve":"Item 2: cite the contact record or the note."},
  {"id":"s3","critical":true,"path":"sources.3","in":["visit-times","calendar","contact-record"],"improve":"Item 3: cite the visit times, the calendar or the contact record."},
  {"id":"s5","critical":true,"path":"sources.5","eq":"visit-times","improve":"Item 5: cite the 12/03 Start and End entries. They show times without a contact record, not that contact occurred."},
  {"id":"s6","critical":true,"path":"sources.6","eq":"intake-housing","improve":"Item 6: cite the intake''s notice date, unit size and area."},
  {"id":"s8","critical":true,"path":"sources.8","eq":"intake-income","improve":"Item 8: cite the intake''s income, where Jamie says he can pay about $150 a month."},
  {"id":"s10","critical":true,"path":"sources.10","eq":"intake-housing","improve":"Item 10: cite the intake, which lists no children."},
  {"id":"r-issue","path":"request.issue","in":["made-by","duration","missing-contact"],"improve":"Name a specific issue."},
  {"id":"r-record","path":"request","matches_one":[{"issue":"made-by","record":"quinn-1112","verify":"confirm-who"},{"issue":"duration","record":"quinn-1112","verify":"check-own-record"},{"issue":"missing-contact","record":"quinn-1203","verify":"record-with-date"}],"improve":"Point to the record the issue is in, and ask for the check that fits that issue."},
  {"id":"r-verify","critical":true,"path":"request.verify","in":["check-own-record","record-with-date","confirm-who"],"improve":"Ask the case manager to tell you what happened and verify it, without giving the answer or saying the work was or was not done."},
  {"id":"g-facts","critical":true,"path":"rebuilt.facts","subset_of":["notice-date","studio","newark","income-1040","bus-pass","arrears-900","pays-150"],"improve":"Use only facts in the intake."},
  {"id":"g-date","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-02-27"],"improve":"Pick a date before the notice takes effect on 02/28/2027."},
  {"id":"g-fit","critical":true,"path":"rebuilt","date_for_reason":{"date":"target","reason":"target_reason","windows":{"follow-up-time":["2027-01-04","2027-02-21"]}},"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"g-member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does himself."},
  {"id":"g-scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."},
  {"id":"follow","critical":true,"path":"followup","eq":"ask-then-record","improve":"The visit has times but no contact. Ask the case manager what happened; if it took place, ask for the contact with the actual date."}]}');

-- ===== docs/required-learning-2027-guards.sql
-- 2027 Required Learning: the training check on server functions.
-- Run after docs/required-learning-2027.sql.
--
-- Row rules do not apply inside a security definer function, so each one that
-- returns or changes client information gets the training check. The function
-- itself is moved, unchanged, to the training_private schema, which the API
-- does not expose, and a guard with the same name, arguments and defaults
-- takes its place in public:
--
--   public.close_case(...)  ->  require_training_cleared()  ->  training_private.close_case(...)
--
-- Nothing inside the original functions changes, and triggers keep calling
-- the same names. To undo: drop the guard and move the function back
-- (see the end of this file).
--
-- Functions left without the check, and why:
--   can_access_client_files, can_view_staff_activity, get_profile_id, has_role,
--   is_admin, is_assigned_to_client, is_case_closed, is_superadmin,
--   is_user_active, form_type_hidden_from_staff
--       row rules call these; each answers yes or no (or the caller's own
--       profile id) and returns no client information.
--   activate_user, set_employee_admin
--       change staff accounts only; admins and superadmins only.
--   touch_staff_activity
--       updates the caller's own activity timer; returns nothing.
--   training_*, require_training_cleared
--       the training itself.
--   call_compliance_cron, call_document_reader, current_call_reminder
--       not callable by signed-in people (send_call_reminder uses
--       current_call_reminder).
--   trigger functions
--       run only inside a write that the row rules already allowed.

create schema if not exists training_private;
revoke all on schema training_private from public, anon, authenticated;
grant usage on schema training_private to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'close_case(uuid, text, date, text)',
    'create_audit_log(audit_action, text, uuid, jsonb, jsonb)',
    'deactivate_user(uuid)',
    'end_visit(uuid, double precision, double precision, double precision)',
    'file_client_file_as_form(uuid, text)',
    'filed_claim_phase(uuid, text[])',
    'reassign_client(uuid, uuid, text)',
    'rotate_calendar_feed_token()',
    'staff_activity_changes(timestamp with time zone, timestamp with time zone, uuid)',
    'staff_activity_client_names(uuid[])',
    'staff_activity_people()',
    'start_staff_activity(text, text, text, uuid)',
    'start_visit(uuid, uuid, double precision, double precision, double precision)',
    'sync_client_billing_cycles(uuid)',
    'sync_client_billing_cycles_authorized(uuid)',
    'call_reminder_status(uuid[])',
    'send_call_reminder(uuid)'
  ] loop
    if to_regprocedure('public.' || f) is not null and to_regprocedure('training_private.' || f) is null then
      execute format('alter function public.%s set schema training_private', f);
    end if;
    execute format('revoke all on function training_private.%s from public, anon, authenticated', f);
    execute format('grant execute on function training_private.%s to service_role', f);
  end loop;
end $$;

-- The guards. Same names, arguments and defaults as the originals.
create or replace function public.close_case(_client_id uuid, _reason text, _closed_date date default null, _notes text default null)
returns void language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); perform training_private.close_case(_client_id, _reason, _closed_date, _notes); end $$;

create or replace function public.create_audit_log(_action audit_action, _table_name text, _record_id uuid default null, _old_data jsonb default null, _new_data jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); perform training_private.create_audit_log(_action, _table_name, _record_id, _old_data, _new_data); end $$;

create or replace function public.deactivate_user(_profile_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); perform training_private.deactivate_user(_profile_id); end $$;

create or replace function public.end_visit(_visit_id uuid, _lat double precision default null, _lng double precision default null, _accuracy double precision default null)
returns public.visit_verifications language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.end_visit(_visit_id, _lat, _lng, _accuracy); end $$;

create or replace function public.file_client_file_as_form(_file_id uuid, _form_type text)
returns uuid language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.file_client_file_as_form(_file_id, _form_type); end $$;

create or replace function public.filed_claim_phase(p_client_id uuid, p_phases text[])
returns text language plpgsql stable security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.filed_claim_phase(p_client_id, p_phases); end $$;

create or replace function public.reassign_client(_client_id uuid, _new_employee_id uuid, _reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); perform training_private.reassign_client(_client_id, _new_employee_id, _reason); end $$;

create or replace function public.rotate_calendar_feed_token()
returns uuid language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.rotate_calendar_feed_token(); end $$;

create or replace function public.staff_activity_changes(_from timestamptz, _to timestamptz, _client_id uuid default null)
returns table(id uuid, created_at timestamptz, user_id uuid, action text, table_name text, record_id uuid, client_id uuid, changed text[], details jsonb)
language plpgsql stable security definer set search_path = public as $$
begin perform public.require_training_cleared(); return query select * from training_private.staff_activity_changes(_from, _to, _client_id); end $$;

create or replace function public.staff_activity_client_names(_ids uuid[])
returns table(id uuid, name text) language plpgsql stable security definer set search_path = public as $$
begin perform public.require_training_cleared(); return query select * from training_private.staff_activity_client_names(_ids); end $$;

create or replace function public.staff_activity_people()
returns table(id uuid, user_id uuid, first_name text, last_name text, email text)
language plpgsql stable security definer set search_path = public as $$
begin perform public.require_training_cleared(); return query select * from training_private.staff_activity_people(); end $$;

-- Page and task timing keeps working on the Training page; only a timer that
-- names a client needs the check.
create or replace function public.start_staff_activity(_kind text, _area text, _label text, _client_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if _client_id is not null then perform public.require_training_cleared(); end if;
  return training_private.start_staff_activity(_kind, _area, _label, _client_id);
end $$;

create or replace function public.start_visit(_client_id uuid, _event_id uuid default null, _lat double precision default null, _lng double precision default null, _accuracy double precision default null)
returns public.visit_verifications language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.start_visit(_client_id, _event_id, _lat, _lng, _accuracy); end $$;

create or replace function public.sync_client_billing_cycles(p_client_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.sync_client_billing_cycles(p_client_id); end $$;

create or replace function public.sync_client_billing_cycles_authorized(p_client_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.sync_client_billing_cycles_authorized(p_client_id); end $$;

create or replace function public.call_reminder_status(p_client_ids uuid[])
returns table (client_id uuid, sent_at timestamptz, sent_by text)
language plpgsql stable security definer set search_path = public as $$
begin perform public.require_training_cleared(); return query select * from training_private.call_reminder_status(p_client_ids); end $$;

create or replace function public.send_call_reminder(p_client_id uuid)
returns timestamptz language plpgsql volatile security definer set search_path = public as $$
begin perform public.require_training_cleared(); return training_private.send_call_reminder(p_client_id); end $$;

-- The guards are for signed-in people and the service key only, never anon.
do $$
declare f text;
begin
  foreach f in array array[
    'close_case(uuid, text, date, text)', 'create_audit_log(audit_action, text, uuid, jsonb, jsonb)',
    'deactivate_user(uuid)', 'end_visit(uuid, double precision, double precision, double precision)',
    'file_client_file_as_form(uuid, text)', 'filed_claim_phase(uuid, text[])', 'reassign_client(uuid, uuid, text)',
    'rotate_calendar_feed_token()', 'staff_activity_changes(timestamp with time zone, timestamp with time zone, uuid)',
    'staff_activity_client_names(uuid[])', 'staff_activity_people()', 'start_staff_activity(text, text, text, uuid)',
    'start_visit(uuid, uuid, double precision, double precision, double precision)',
    'sync_client_billing_cycles(uuid)', 'sync_client_billing_cycles_authorized(uuid)',
    'call_reminder_status(uuid[])', 'send_call_reminder(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- training_private.sync_client_billing_cycles_authorized calls
-- public.sync_client_billing_cycles, which is now the guard: the check runs
-- twice for that call and passes or fails the same way both times.

-- To undo (keep for the rollback plan):
-- do $$ declare f text; begin foreach f in array array[ ...the same list... ] loop
--   execute format('drop function if exists public.%s', f);
--   execute format('alter function training_private.%s set schema public', f);
--   execute format('grant execute on function public.%s to public, anon, authenticated', f);
-- end loop; end $$;

-- ===== docs/required-learning-2027-assignments.sql
-- 2027 Required Learning: assignments that differ from the default.
-- Run after docs/required-learning-2027.sql. Confirmed by Misky 12/14/2026.
-- Everyone else follows the default: casework for staff and admins with
-- clients, billing for admins. Superadmins get nothing and are exempt.
--   Anie Potus: casework, billing and QA review
--   Jennifer Boyer: billing only
--   test user: no training (not cleared once the lock is on)
insert into public.training_responsibilities (profile_id, responsibility) values
  ('0f1190a9-ac76-4faa-8ccd-7dd4b881c338', 'casework'),
  ('0f1190a9-ac76-4faa-8ccd-7dd4b881c338', 'billing'),
  ('0f1190a9-ac76-4faa-8ccd-7dd4b881c338', 'qa_review'),
  ('ba94f4db-7294-4ee9-8585-4715d73b8df0', 'billing'),
  ('3e6dd2b2-5d2e-4b32-a619-009b40c5d004', 'none')
on conflict do nothing;

-- ===== Passing scores approved by Shade Dickson, as Miskiyat Jimba reported on 12/15/2026.
-- Run as Root Control (superadmin); approve_training_scoring refuses anyone else.
-- select public.approve_training_scoring(module_id, version, 'Shade Dickson (reported by Miskiyat Jimba, 12/15/2026)')
--   from public.training_modules where active;
