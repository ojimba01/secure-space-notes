-- 2027 Required Learning: "Guide to completing the HSP", a narrated slide module.
-- DRAFT, NOT RUN. Needs Misky's approval before it is applied to the live database.
-- Run after required-learning-2027-seed.sql.
--
-- Shade's "Guide to Completing HSP-Member Care Plan" is read aloud, one slide at
-- a time (src/lib/training/hspGuide.ts, audio in public/training/hsp-guide/).
-- Every slide is a graded step. It passes when the browser reports the
-- narration played to the end AND the server measures that the slide was open
-- at least 95% as long as its recording. The server measures the time itself
-- (elapsed_seconds), so a browser cannot claim it.
--
-- The module goes to everyone with casework, like the other casework modules,
-- and must be passed before "Write an individualized HSP".
-- It starts without a recorded scoring approval, so the training lock cannot be
-- switched on until approve_training_scoring('hsp-guide', 1, ...) is run.

-- A check for "at least this number".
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
  elsif _check ? 'at_least' then
    -- A number no smaller than the expected one (seconds a slide was open).
    expected := _check->'at_least';
    if jsonb_typeof(expected) = 'object' and expected ? 'scenario' then
      expected := _scenario -> (expected->>'scenario');
    end if;
    return v is not null and jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric >= (expected #>> '{}')::numeric;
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

-- The server adds how long the attempt was open.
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
  -- How long the attempt was open, measured here; whatever the browser sent under this name is replaced.
  _evidence := coalesce(_evidence, '{}'::jsonb)
    || jsonb_build_object('elapsed_seconds', round(extract(epoch from (now() - a.started_at))::numeric, 1));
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

insert into public.training_modules (module_id, version, title, responsibility, prerequisites, graded_steps, active) values
  ('hsp-guide', 1, 'Guide to completing the HSP', 'casework', '{}', '{0,1,2,3,4,5,6,7,8,9,10,11}', true)
on conflict (module_id, version) do update set
  title = excluded.title, responsibility = excluded.responsibility,
  prerequisites = excluded.prerequisites, graded_steps = excluded.graded_steps, active = true;

-- "Write an individualized HSP" opens once the guide is passed (Misky, 12/16/2026).
update public.training_modules set prerequisites = '{hsp-guide}' where module_id = 'hsp' and version = 1;

delete from public.training_scenarios where module_id = 'hsp-guide' and version = 1;

-- seconds = 95% of each recording's length (public/training/hsp-guide/durations.json).
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('hsp-guide', 1, 0, 'slide-01', '{"seconds": 10}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 1, 'slide-02', '{"seconds": 17}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 2, 'slide-03', '{"seconds": 19}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 3, 'slide-04', '{"seconds": 22}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 4, 'slide-05', '{"seconds": 21}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 5, 'slide-06', '{"seconds": 16}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 6, 'slide-07', '{"seconds": 13}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 7, 'slide-08', '{"seconds": 18}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 8, 'slide-09', '{"seconds": 31}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 9, 'slide-10', '{"seconds": 41}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 10, 'slide-11', '{"seconds": 62}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}'),
('hsp-guide', 1, 11, 'slide-12', '{"seconds": 71}', '{"pass": 1, "checks": [{"id": "played", "critical": true, "path": "played_to_end", "is": true, "improve": "Listen to the slide''s narration to the end."}, {"id": "time", "critical": true, "path": "elapsed_seconds", "at_least": {"scenario": "seconds"}, "improve": "The slide was open for less time than its narration. Listen to it again."}]}');
