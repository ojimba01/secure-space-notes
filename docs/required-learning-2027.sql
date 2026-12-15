-- 2027 Required Learning: server-verified completion and access enforcement.
-- DRAFT. Not run on the live database. Run only after the owner approves.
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
