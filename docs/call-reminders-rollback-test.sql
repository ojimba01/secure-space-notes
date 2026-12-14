-- Rollback-only tests for docs/call-reminders-migration.sql (git blob 8bd5a97)
-- and docs/call-reminders-rollback.sql (blob d3f1deb). Each block applies the
-- migration, runs the checks as the real roles, and ends with raise exception,
-- so nothing is kept. Run 12/14/2026 on the live database: 18 of 18 and 5 of 5
-- passed. Accounts: Root Control (superadmin) sends, test user receives,
-- Kormassa Kollie stands in for reassignment. The client is fictional.

-- 1. Migration checks
do $test$
declare r text := ''; c uuid; t1 timestamptz; t2 timestamptz; n int; e text; ok boolean;
begin

revoke update, delete, truncate on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted', 'call_reminder']));

drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (
    public.is_admin(auth.uid())
    and actor_id = public.get_profile_id(auth.uid())
    and kind <> 'call_reminder'
  );

create or replace function public.current_call_reminder(p_client_id uuid)
returns table (id uuid, sent_at timestamptz, actor_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select n.id, n.created_at, n.actor_id
    from public.notifications n
    join public.clients c on c.id = n.client_id
   where n.kind = 'call_reminder'
     and n.client_id = p_client_id
     and n.recipient_id = c.assigned_employee_id
     and n.created_at > coalesce((select max(ic.called_at) from public.intake_calls ic where ic.client_id = p_client_id), '-infinity')
     and n.created_at > coalesce(c.intake_call_assigned_at, '-infinity')
   order by n.created_at desc
   limit 1
$$;
revoke all on function public.current_call_reminder(uuid) from public, anon, authenticated;

create or replace function public.send_call_reminder(p_client_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.get_profile_id(auth.uid());
  v_actor_name text;
  v_client record;
  v_last record;
  v_sent timestamptz;
begin
  if not public.is_admin(auth.uid()) or v_actor is null then
    raise exception 'not_allowed';
  end if;
  perform pg_advisory_xact_lock(hashtext('call_reminder:' || p_client_id::text));

  select id, first_name, last_name, assigned_employee_id, intake_call_status, status
    into v_client
    from public.clients
   where id = p_client_id and deleted_at is null;
  if not found then raise exception 'no_client'; end if;
  if v_client.status is distinct from 'active' then raise exception 'not_active'; end if;
  if v_client.assigned_employee_id is null then raise exception 'no_case_manager'; end if;
  if v_client.intake_call_status is distinct from 'awaiting' then raise exception 'already_reached'; end if;

  select r.sent_at into v_sent from public.current_call_reminder(p_client_id) r;
  if v_sent is not null then return v_sent; end if;

  select called_at, outcome into v_last
    from public.intake_calls
   where client_id = p_client_id
   order by called_at desc
   limit 1;

  select trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')) into v_actor_name
    from public.profiles where id = v_actor;

  insert into public.notifications (recipient_id, kind, title, body, client_id, actor_id, details, created_at)
  values (
    v_client.assigned_employee_id,
    'call_reminder',
    coalesce(nullif(v_actor_name, ''), 'Your supervisor') || ' asked you to call '
      || trim(coalesce(v_client.first_name, '') || ' ' || coalesce(v_client.last_name, ''))
      || case when v_last.called_at is null then '' else ' again' end,
    case when v_last.called_at is null then 'No attempt recorded yet.'
         else 'Last attempt ' || to_char(v_last.called_at at time zone 'America/New_York', 'Mon FMDD') || '.' end,
    p_client_id,
    v_actor,
    jsonb_build_object('last_call_at', v_last.called_at),
    clock_timestamp()
  )
  returning created_at into v_sent;
  return v_sent;
end;
$$;

create or replace function public.call_reminder_status(p_client_ids uuid[])
returns table (client_id uuid, sent_at timestamptz, sent_by text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'not_allowed';
  end if;
  return query
  select ids.cid, r.sent_at, trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))
    from unnest(p_client_ids) as ids(cid)
    cross join lateral public.current_call_reminder(ids.cid) r
    left join public.profiles p on p.id = r.actor_id;
end;
$$;

revoke all on function public.send_call_reminder(uuid) from public, anon;
revoke all on function public.call_reminder_status(uuid[]) from public, anon;
grant execute on function public.send_call_reminder(uuid) to authenticated;
grant execute on function public.call_reminder_status(uuid[]) to authenticated;
-- fictional client, assigned to the test case manager, waiting, one unanswered attempt
insert into public.clients (first_name, last_name, status, assigned_employee_id, intake_call_status, intake_call_assigned_at)
values ('Rollback', 'Testclient', 'active', '3e6dd2b2-5d2e-4b32-a619-009b40c5d004', 'awaiting', clock_timestamp()) returning id into c;
insert into public.intake_calls (client_id, called_at, outcome) values (c, clock_timestamp(), 'no_answer');

set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
t1 := public.send_call_reminder(c);
reset role;
select count(*) into n from public.notifications where client_id=c and kind='call_reminder' and recipient_id='3e6dd2b2-5d2e-4b32-a619-009b40c5d004';
r := r || format('1 admin sends: %s reminder to test case manager -> %s; ', n, case when n=1 then 'PASS' else 'FAIL' end);

set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
t2 := public.send_call_reminder(c);
reset role;
select count(*) into n from public.notifications where client_id=c and kind='call_reminder';
r := r || format('2 send again: count %s, same time %s -> %s; ', n, t1=t2, case when n=1 and t1=t2 then 'PASS' else 'FAIL' end);

set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
select count(*) into n from public.call_reminder_status(array[c]);
reset role;
r := r || format('3 status shows 1 -> %s; ', case when n=1 then 'PASS' else 'FAIL' end);

set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','d1dc4b71-a736-4cc8-804e-848545bae4fb','role','authenticated')::text, true);
select count(*) into n from public.notifications where client_id=c and kind='call_reminder';
r := r || format('4 case manager reads it: %s -> %s; ', n, case when n=1 then 'PASS' else 'FAIL' end);
update public.notifications set read_at = clock_timestamp() where client_id=c and kind='call_reminder';
get diagnostics n = row_count;
r := r || format('5 case manager marks read: %s row -> %s; ', n, case when n=1 then 'PASS' else 'FAIL' end);
begin
  update public.notifications set title='x' where client_id=c and kind='call_reminder';
  r := r || '6 case manager changes title: allowed -> FAIL; ';
exception when insufficient_privilege then r := r || '6 case manager changes title: refused -> PASS; ';
end;
begin
  delete from public.notifications where client_id=c;
  r := r || '7 case manager deletes: allowed -> FAIL; ';
exception when insufficient_privilege then r := r || '7 case manager deletes: refused -> PASS; ';
end;
begin
  perform public.send_call_reminder(c);
  r := r || '8 staff sends: allowed -> FAIL; ';
exception when others then r := r || format('8 staff sends: refused (%s) -> %s; ', sqlerrm, case when sqlerrm='not_allowed' then 'PASS' else 'FAIL' end);
end;
reset role;

set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','61b8087d-fb60-41f4-b891-83d1cf9781f6','role','authenticated')::text, true);
select count(*) into n from public.notifications where client_id=c;
reset role;
r := r || format('9 other staff member sees it: %s -> %s; ', n, case when n=0 then 'PASS' else 'FAIL' end);

set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
begin
  insert into public.notifications (recipient_id, kind, title, client_id, actor_id) values ('3e6dd2b2-5d2e-4b32-a619-009b40c5d004', 'call_reminder', 'x', c, public.get_profile_id(auth.uid()));
  r := r || '10 admin inserts reminder directly: allowed -> FAIL; ';
exception when others then r := r || '10 admin inserts reminder directly: refused -> PASS; ';
end;
reset role;

-- new attempt makes Remind available again
insert into public.intake_calls (client_id, called_at, outcome) values (c, clock_timestamp(), 'no_answer');
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
select count(*) into n from public.call_reminder_status(array[c]);
r := r || format('11 after new attempt status empty: %s -> %s; ', n, case when n=0 then 'PASS' else 'FAIL' end);
perform public.send_call_reminder(c);
reset role;
select count(*) into n from public.notifications where client_id=c and kind='call_reminder';
r := r || format('12 send after new attempt: count %s -> %s; ', n, case when n=2 then 'PASS' else 'FAIL' end);

-- reassignment makes Remind available again, to the new case manager
update public.clients set assigned_employee_id='05ff6992-f93a-4c22-8746-b74984d880a5' where id=c;
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
select count(*) into n from public.call_reminder_status(array[c]);
r := r || format('13 after reassign status empty: %s -> %s; ', n, case when n=0 then 'PASS' else 'FAIL' end);
perform public.send_call_reminder(c);
reset role;
select count(*) into n from public.notifications where client_id=c and kind='call_reminder' and recipient_id='05ff6992-f93a-4c22-8746-b74984d880a5';
r := r || format('14 send after reassign goes to new case manager: %s -> %s; ', n, case when n=1 then 'PASS' else 'FAIL' end);

-- refusals
update public.clients set assigned_employee_id=null where id=c;
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
begin perform public.send_call_reminder(c); r := r || '15 no case manager: allowed -> FAIL; ';
exception when others then r := r || format('15 no case manager: %s -> %s; ', sqlerrm, case when sqlerrm='no_case_manager' then 'PASS' else 'FAIL' end); end;
reset role;
update public.clients set assigned_employee_id='3e6dd2b2-5d2e-4b32-a619-009b40c5d004', intake_call_status='reached' where id=c;
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true);
begin perform public.send_call_reminder(c); r := r || '16 reached: allowed -> FAIL; ';
exception when others then r := r || format('16 reached: %s -> %s; ', sqlerrm, case when sqlerrm='already_reached' then 'PASS' else 'FAIL' end); end;
reset role;
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','d1dc4b71-a736-4cc8-804e-848545bae4fb','role','authenticated')::text, true);
begin perform public.call_reminder_status(array[c]); r := r || '17 staff reads status: allowed -> FAIL; ';
exception when others then r := r || format('17 staff reads status: %s -> %s; ', sqlerrm, case when sqlerrm='not_allowed' then 'PASS' else 'FAIL' end); end;
reset role;
set local role anon;
begin perform public.send_call_reminder(c); r := r || '18 anon sends: allowed -> FAIL; ';
exception when others then r := r || '18 anon sends: refused -> PASS; '; end;
reset role;

raise exception 'ROLLBACK_ONLY_RESULTS: %', r;
end
$test$;

-- 2. Rollback Part A and Part B checks
do $test$
declare r text := ''; c uuid; n int;
begin

revoke update, delete, truncate on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted', 'call_reminder']));

drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (
    public.is_admin(auth.uid())
    and actor_id = public.get_profile_id(auth.uid())
    and kind <> 'call_reminder'
  );

create or replace function public.current_call_reminder(p_client_id uuid)
returns table (id uuid, sent_at timestamptz, actor_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select n.id, n.created_at, n.actor_id
    from public.notifications n
    join public.clients c on c.id = n.client_id
   where n.kind = 'call_reminder'
     and n.client_id = p_client_id
     and n.recipient_id = c.assigned_employee_id
     and n.created_at > coalesce((select max(ic.called_at) from public.intake_calls ic where ic.client_id = p_client_id), '-infinity')
     and n.created_at > coalesce(c.intake_call_assigned_at, '-infinity')
   order by n.created_at desc
   limit 1
$$;
revoke all on function public.current_call_reminder(uuid) from public, anon, authenticated;

create or replace function public.send_call_reminder(p_client_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.get_profile_id(auth.uid());
  v_actor_name text;
  v_client record;
  v_last record;
  v_sent timestamptz;
begin
  if not public.is_admin(auth.uid()) or v_actor is null then
    raise exception 'not_allowed';
  end if;
  perform pg_advisory_xact_lock(hashtext('call_reminder:' || p_client_id::text));

  select id, first_name, last_name, assigned_employee_id, intake_call_status, status
    into v_client
    from public.clients
   where id = p_client_id and deleted_at is null;
  if not found then raise exception 'no_client'; end if;
  if v_client.status is distinct from 'active' then raise exception 'not_active'; end if;
  if v_client.assigned_employee_id is null then raise exception 'no_case_manager'; end if;
  if v_client.intake_call_status is distinct from 'awaiting' then raise exception 'already_reached'; end if;

  select r.sent_at into v_sent from public.current_call_reminder(p_client_id) r;
  if v_sent is not null then return v_sent; end if;

  select called_at, outcome into v_last
    from public.intake_calls
   where client_id = p_client_id
   order by called_at desc
   limit 1;

  select trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')) into v_actor_name
    from public.profiles where id = v_actor;

  insert into public.notifications (recipient_id, kind, title, body, client_id, actor_id, details, created_at)
  values (
    v_client.assigned_employee_id,
    'call_reminder',
    coalesce(nullif(v_actor_name, ''), 'Your supervisor') || ' asked you to call '
      || trim(coalesce(v_client.first_name, '') || ' ' || coalesce(v_client.last_name, ''))
      || case when v_last.called_at is null then '' else ' again' end,
    case when v_last.called_at is null then 'No attempt recorded yet.'
         else 'Last attempt ' || to_char(v_last.called_at at time zone 'America/New_York', 'Mon FMDD') || '.' end,
    p_client_id,
    v_actor,
    jsonb_build_object('last_call_at', v_last.called_at),
    clock_timestamp()
  )
  returning created_at into v_sent;
  return v_sent;
end;
$$;

create or replace function public.call_reminder_status(p_client_ids uuid[])
returns table (client_id uuid, sent_at timestamptz, sent_by text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'not_allowed';
  end if;
  return query
  select ids.cid, r.sent_at, trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))
    from unnest(p_client_ids) as ids(cid)
    cross join lateral public.current_call_reminder(ids.cid) r
    left join public.profiles p on p.id = r.actor_id;
end;
$$;

revoke all on function public.send_call_reminder(uuid) from public, anon;
revoke all on function public.call_reminder_status(uuid[]) from public, anon;
grant execute on function public.send_call_reminder(uuid) to authenticated;
grant execute on function public.call_reminder_status(uuid[]) to authenticated;
insert into public.clients (first_name, last_name, status, assigned_employee_id, intake_call_status, intake_call_assigned_at)
values ('Rollback', 'Testclient', 'active', '3e6dd2b2-5d2e-4b32-a619-009b40c5d004', 'awaiting', clock_timestamp()) returning id into c;
insert into public.intake_calls (client_id, called_at, outcome) values (c, clock_timestamp(), 'no_answer');
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','93c74e61-4489-4338-b7ff-f5baf4d1b907','role','authenticated')::text, true); perform public.send_call_reminder(c); reset role;

drop function if exists public.call_reminder_status(uuid[]);
drop function if exists public.send_call_reminder(uuid);
drop function if exists public.current_call_reminder(uuid);


select count(*) into n from pg_proc where proname in ('send_call_reminder','call_reminder_status','current_call_reminder');
r := r || format('A1 functions left after Part A: %s -> %s; ', n, case when n=0 then 'PASS' else 'FAIL' end);
select count(*) into n from public.notifications where client_id=c and kind='call_reminder';
r := r || format('A2 reminders kept: %s -> %s; ', n, case when n=1 then 'PASS' else 'FAIL' end);
set local role authenticated; perform set_config('request.jwt.claims', json_build_object('sub','d1dc4b71-a736-4cc8-804e-848545bae4fb','role','authenticated')::text, true);
update public.notifications set read_at=clock_timestamp() where client_id=c;
get diagnostics n = row_count;
r := r || format('A3 case manager still marks it read: %s -> %s; ', n, case when n=1 then 'PASS' else 'FAIL' end);
reset role;
begin


do $pb$
begin
  if exists (select 1 from public.notifications where kind = 'call_reminder') then
    raise exception 'Call reminders exist. Part B would delete history. Stop after Part A.';
  end if;
end $pb$;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted']));
drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (is_admin(auth.uid()) and actor_id = get_profile_id(auth.uid()));


r := r || 'B1 Part B with a reminder stored: ran -> FAIL; ';
exception when others then r := r || format('B1 Part B with a reminder stored: stopped (%s) -> PASS; ', sqlerrm);
end;
delete from public.notifications where client_id=c;


do $pb$
begin
  if exists (select 1 from public.notifications where kind = 'call_reminder') then
    raise exception 'Call reminders exist. Part B would delete history. Stop after Part A.';
  end if;
end $pb$;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted']));
drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (is_admin(auth.uid()) and actor_id = get_profile_id(auth.uid()));


select count(*) into n from pg_constraint where conname='notifications_kind_check' and pg_get_constraintdef(oid) like '%call_reminder%';
r := r || format('B2 Part B with no reminders restores original kind check: %s -> %s; ', n, case when n=0 then 'PASS' else 'FAIL' end);
raise exception 'ROLLBACK_ONLY_RESULTS: %', r;
end
$test$;
