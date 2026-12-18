-- Stand-ins for the live security definer functions, for local tests only.
-- Same names and arguments as live; each reads past the row rules the way a
-- security definer function does, so a missing check would show up as data.
create type public.audit_action as enum ('INSERT', 'UPDATE', 'DELETE');
create table public.visit_verifications (id uuid primary key default gen_random_uuid(), client_id uuid, employee_id uuid);
create table public.audit_logs (id uuid primary key default gen_random_uuid(), user_id uuid, table_name text);
create table public.staff_activity (id uuid primary key default gen_random_uuid(), user_id uuid, client_id uuid);

create function public.close_case(_client_id uuid, _reason text, _closed_date date default null, _notes text default null)
returns void language plpgsql security definer set search_path = public as $$
begin update public.clients set status = 'closed' where id = _client_id; end $$;
create function public.create_audit_log(_action audit_action, _table_name text, _record_id uuid default null, _old_data jsonb default null, _new_data jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin insert into public.audit_logs (user_id, table_name) values (auth.uid(), _table_name); end $$;
create function public.deactivate_user(_profile_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin update public.clients set assigned_employee_id = null where assigned_employee_id = _profile_id; end $$;
create function public.end_visit(_visit_id uuid, _lat double precision default null, _lng double precision default null, _accuracy double precision default null)
returns public.visit_verifications language plpgsql security definer set search_path = public as $$
declare r public.visit_verifications; begin select * into r from public.visit_verifications limit 1; return r; end $$;
create function public.file_client_file_as_form(_file_id uuid, _form_type text)
returns uuid language sql security definer set search_path = public as $$ select id from public.clients limit 1 $$;
create function public.filed_claim_phase(p_client_id uuid, p_phases text[])
returns text language sql stable security definer set search_path = public as $$ select first_name from public.clients where id = p_client_id $$;
create function public.reassign_client(_client_id uuid, _new_employee_id uuid, _reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin update public.clients set assigned_employee_id = _new_employee_id where id = _client_id; end $$;
create function public.rotate_calendar_feed_token()
returns uuid language sql security definer set search_path = public as $$ select gen_random_uuid() $$;
create function public.staff_activity_changes(_from timestamptz, _to timestamptz, _client_id uuid default null)
returns table(id uuid, created_at timestamptz, user_id uuid, action text, table_name text, record_id uuid, client_id uuid, changed text[], details jsonb)
language sql stable security definer set search_path = public as $$
  select gen_random_uuid(), now(), null::uuid, 'UPDATE', 'clients', c.id, c.id, null::text[], jsonb_build_object('first_name', c.first_name) from public.clients c $$;
create function public.staff_activity_client_names(_ids uuid[])
returns table(id uuid, name text) language sql stable security definer set search_path = public as $$
  select c.id, c.first_name from public.clients c $$;
create function public.staff_activity_people()
returns table(id uuid, user_id uuid, first_name text, last_name text, email text)
language sql stable security definer set search_path = public as $$
  select p.id, p.user_id, p.first_name, null::text, null::text from public.profiles p $$;
create function public.start_staff_activity(_kind text, _area text, _label text, _client_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid; begin insert into public.staff_activity (user_id, client_id) values (auth.uid(), _client_id) returning id into i; return i; end $$;
create function public.start_visit(_client_id uuid, _event_id uuid default null, _lat double precision default null, _lng double precision default null, _accuracy double precision default null)
returns public.visit_verifications language plpgsql security definer set search_path = public as $$
declare r public.visit_verifications; begin insert into public.visit_verifications (client_id) values (_client_id) returning * into r; return r; end $$;
create function public.sync_client_billing_cycles(p_client_id uuid)
returns integer language sql security definer set search_path = public as $$ select count(*)::int from public.clients where id = p_client_id $$;
create function public.sync_client_billing_cycles_authorized(p_client_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin return public.sync_client_billing_cycles(p_client_id); end $$;
create function public.current_call_reminder(p_client_id uuid)
returns table (id uuid, sent_at timestamptz, actor_id uuid) language sql stable security definer set search_path = public as $$
  select null::uuid, null::timestamptz, null::uuid where false $$;
create function public.call_reminder_status(p_client_ids uuid[])
returns table (client_id uuid, sent_at timestamptz, sent_by text) language sql stable security definer set search_path = public as $$
  select c.id, now(), 'made-up'::text from public.clients c where c.id = any (p_client_ids) $$;
create function public.send_call_reminder(p_client_id uuid)
returns timestamptz language plpgsql volatile security definer set search_path = public as $$
begin perform 1 from public.current_call_reminder(p_client_id); return now(); end $$;
grant execute on all functions in schema public to anon, authenticated;
grant usage on schema public, auth to anon;
