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
