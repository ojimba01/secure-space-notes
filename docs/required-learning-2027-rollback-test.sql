-- Rollback-only test of the 2027 Required Learning install on the live database.
-- Run 12/15/2026 20:15 UTC: every check passed (staff 32 clients before and after, lock refused
-- before approvals, locked staff 0 clients and refused by the guards, superadmin 266, lock off restores 32).
-- Runs docs/required-learning-2027.sql, -seed.sql, -guards.sql and
-- -assignments.sql (staged in training_install.src, md5 checked), then
-- approves every module's passing score. The
-- block ends with raise exception, so nothing is kept.
-- People: Kormassa Kollie (staff), Root Control (superadmin).
do $chk$
declare
  r text := '';
  staff constant text := '61b8087d-fb60-41f4-b891-83d1cf9781f6';
  sa constant text := '93c74e61-4489-4338-b7ff-f5baf4d1b907';
  before_n int; n int; m int; e text; one uuid; mods text[];
begin
  -- Staff view before the install.
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into before_n from public.clients;
  select id into one from public.clients where assigned_employee_id = '05ff6992-f93a-4c22-8746-b74984d880a5' limit 1;
  execute 'reset role';

  -- The four files, staged in training_install.src and checked by md5.
  if exists (select 1 from training_install.src where md5(body) <> md5) or (select count(*) from training_install.src) <> 4 then
    raise exception 'Staged SQL does not match the files.';
  end if;
  for e in select body from training_install.src order by name loop
    execute e;
  end loop;

  -- 1. Installed with the lock off.
  select count(*) into n from public.training_settings where lock_enabled;
  r := r || format('lock rows on=%s; ', n);
  select count(*) into n from public.training_modules where active;
  r := r || format('modules=%s; ', n);

  -- 2. Staff unchanged with the lock off.
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.clients;
  r := r || format('staff clients before=%s after=%s; ', before_n, n);
  r := r || format('staff cleared=%s; ', public.training_cleared(auth.uid()));
  begin perform * from public.call_reminder_status(array[one]); r := r || 'reminder status ran; ';
  exception when others then r := r || 'reminder status FAILED ' || sqlerrm || '; '; end;
  begin perform public.sync_client_billing_cycles(one); r := r || 'sync ran; ';
  exception when others then r := r || 'sync FAILED ' || sqlerrm || '; '; end;
  select string_agg(module_id, ',' order by module_id) into e from public.training_assigned_modules(auth.uid());
  r := r || format('staff modules=%s; ', e);
  execute 'reset role';
  -- An admin's Staff activity lists go through the guards.
  perform set_config('request.jwt.claims', json_build_object('sub', '61754820-4eac-4f0b-8145-60cc715af04c', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin select count(*) into n from public.staff_activity_people(); r := r || format('admin people=%s; ', n);
  exception when others then r := r || 'admin people FAILED ' || sqlerrm || '; '; end;
  begin select count(*) into n from public.staff_activity_changes(now() - interval '7 days', now()); r := r || format('admin changes=%s; ', n);
  exception when others then r := r || 'admin changes FAILED ' || sqlerrm || '; '; end;
  select string_agg(module_id, ',' order by module_id) into e from public.training_assigned_modules(auth.uid());
  r := r || format('Shade modules=%s; ', e);
  execute 'reset role';

  select array_agg(module_id || ':' || version) into mods from public.training_modules where active;

  -- 3. Lock refuses to turn on before approvals.
  perform set_config('request.jwt.claims', json_build_object('sub', sa, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.set_training_lock(true, 'rollback test only'); r := r || 'lock on before approvals: ALLOWED (bad); ';
  exception when others then r := r || 'lock on before approvals refused; '; end;

  -- 4. Record approvals.
  foreach e in array mods loop
    perform public.approve_training_scoring(split_part(e, ':', 1), split_part(e, ':', 2)::int, 'Shade Dickson (reported by Miskiyat Jimba, 12/15/2026)');
  end loop;
  execute 'reset role';
  select count(*) into n from public.training_modules where active and scoring_approved_at is null;
  r := r || format('unapproved after=%s; ', n);
  select count(*) into n from public.training_settings where lock_enabled;
  r := r || format('lock still off=%s; ', n = 0);

  -- 5. Simulated lock on, effective date passed (rollback only).
  perform set_config('request.jwt.claims', json_build_object('sub', sa, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_training_lock(true, 'rollback test only');
  execute 'reset role';
  update public.training_settings set effective_date = '2026-01-01';
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.clients;
  r := r || format('locked staff clients=%s; ', n);
  begin perform * from public.call_reminder_status(array[one]); r := r || 'locked reminder status RAN (bad); ';
  exception when others then r := r || 'locked reminder status: ' || sqlerrm || '; '; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', sa, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into m from public.clients;
  r := r || format('superadmin clients=%s; ', m);
  perform public.set_training_lock(false, 'rollback test only');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.clients;
  r := r || format('staff after lock off=%s', n);
  execute 'reset role';

  raise exception 'ROLLBACK ONLY: %', r;
end $chk$;
