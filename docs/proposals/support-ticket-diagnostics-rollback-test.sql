-- Rolled-back test of NOT-APPLIED-support-ticket-diagnostics.sql. Ends with
-- raise exception, so nothing it does is kept.
do $t$
declare
  out text := '';
  tid uuid;
  n int;
  c record;
  nowz text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  good jsonb;
begin

create or replace function public.support_diagnostics_recent_time(t text)
returns boolean
language plpgsql
stable
set search_path = public
as $fn$
begin
  if t !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$' then
    return false;
  end if;
  return t::timestamptz between now() - interval '2 days' and now() + interval '5 minutes';
exception when others then
  return false;
end;
$fn$;

create or replace function public.support_diagnostics_problem(d jsonb)
returns text
language plpgsql
stable
set search_path = public
as $fn$
declare
  item jsonb;
  k text;
  v jsonb;
  t text;
  ok boolean;
  i int := 0;
begin
  if d is null or jsonb_typeof(d) <> 'array' then return 'not a list'; end if;
  if jsonb_array_length(d) > 5 then return 'more than 5 records'; end if;
  for item in select value from jsonb_array_elements(d) loop
    i := i + 1;
    if jsonb_typeof(item) <> 'object' then return format('record %s is not an object', i); end if;
    if not (item ? 'reference' and item ? 'at' and item ? 'page') then
      return format('record %s lacks reference, at or page', i);
    end if;
    for k, v in select key, value from jsonb_each(item) loop
      if k = 'status' then
        ok := jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^[0-9]{1,3}$';
        if ok then ok := (v #>> '{}')::int <= 599; end if;
        if not ok then return format('record %s field status', i); end if;
        continue;
      end if;
      if jsonb_typeof(v) <> 'string' then return format('record %s field %s is not text', i, k); end if;
      t := v #>> '{}';
      -- Assigned first: a CASE inside IF would end the IF at its first THEN.
      ok := case k
        when 'reference' then t ~ '^[A-HJKMNP-Z2-9]{6}$'
        when 'at' then public.support_diagnostics_recent_time(t)
        when 'page' then t in (
      '/',
      '/admin',
      '/advanced-tools',
      '/auth',
      '/billing',
      '/clinical-notes',
      '/onboarding',
      '/reset-password',
      '/staff-activity',
      '/support-tickets',
      '/visits',
      '/workbook',
      'other')
        when 'action' then t in (
      'add client',
      'add client: file documents',
      'add client: set up schedule',
      'apply intake to client',
      'billing workbook: rebuild billing',
      'billing workbook: save cell',
      'billing: rebuild after profile save',
      'billing: rebuild after profile save, again',
      'billing: rebuild after save',
      'billing: save client',
      'billing: save client profile',
      'record form version',
      'record uploaded form version',
      'save form on close',
      'send support request',
      'submit form',
      'upload form')
        when 'kind' then t in (
      'ours',
      'permission',
      'network',
      'signin',
      'duplicate',
      'missing',
      'date',
      'not_saved',
      'too_large',
      'database_rule',
      'unknown')
        when 'code' then t ~ '^([0-9A-Z]{5}|PGRST[0-9]{3})$'
        when 'table' then exists (
          select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and c.relname = t)
        when 'column' then exists (
          select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid
          join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped and a.attname = t)
        when 'constraint' then exists (
          select 1 from pg_constraint x join pg_namespace n on n.oid = x.connamespace
          where n.nspname = 'public' and x.conname = t)
        else false
      end;
      if not coalesce(ok, false) then
        -- The refusal names the field, never the value.
        return format('record %s field %s', i, k);
      end if;
    end loop;
  end loop;
  return null;
end;
$fn$;

create or replace function public.support_tickets_check_diagnostics()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  problem text := public.support_diagnostics_problem(new.diagnostics);
begin
  if problem is not null then
    -- The app sees "diagnostics" in the message and sends the request without them.
    raise exception 'support_tickets.diagnostics refused: %', problem using errcode = '23514';
  end if;
  return new;
end;
$fn$;

alter table public.support_tickets
  add column if not exists diagnostics jsonb not null default '[]'::jsonb;

drop trigger if exists support_tickets_check_diagnostics on public.support_tickets;
create trigger support_tickets_check_diagnostics
  before insert or update of diagnostics on public.support_tickets
  for each row execute function public.support_tickets_check_diagnostics();

comment on column public.support_tickets.diagnostics is
  'Error references the requester chose to send. Every value is checked by support_tickets_check_diagnostics: fixed lists, codes and existing database names only, no free text. Readable by the requester and superadmins.';
  good := jsonb_build_object('reference','DXCUW8','at',nowz,'page','/billing','action','billing: save client profile','kind','network','code','42501','status',0,'table','clients','column','first_name','constraint','clients_case_number_key');
  perform set_config('request.jwt.claims', '{"sub":"d5b5c7ad-0bf6-4e1e-8b62-b1412fb3201c","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.support_tickets(title, message, diagnostics) values ('test', 'test', jsonb_build_array(good)) returning id into tid;
  out := out || 'valid record: accepted | ';
  for c in select * from (values
    ('name in action', jsonb_build_array(good || '{"action":"Jordan Ellis DOB 01/02/1980"}')),
    ('name in page', jsonb_build_array(good || '{"page":"/clients/Jordan-Ellis"}')),
    ('shown message field', jsonb_build_array(good || '{"shown":"Jordan Ellis is saved."}')),
    ('server message field', jsonb_build_array(good || '{"message":"Key (member_id)=(12345) already exists"}')),
    ('name in code', jsonb_build_array(good || '{"code":"Jordan"}')),
    ('made-up table', jsonb_build_array(good || '{"table":"jordan_ellis"}')),
    ('made-up column', jsonb_build_array(good || '{"column":"jordan_ellis_dob"}')),
    ('made-up constraint', jsonb_build_array(good || '{"constraint":"jordan ellis"}')),
    ('status as text', jsonb_build_array(good || '{"status":"500"}')),
    ('status 9999', jsonb_build_array(good || '{"status":9999}')),
    ('status with decimals', jsonb_build_array(good || '{"status":4.5}')),
    ('impossible time', jsonb_build_array(good || '{"at":"2026-13-45T00:00:00Z"}')),
    ('time as free text', jsonb_build_array(good || '{"at":"Jordan Ellis"}')),
    ('time a month ago', jsonb_build_array(good || '{"at":"2026-11-14T00:00:00Z"}')),
    ('lower-case reference', jsonb_build_array(good || '{"reference":"dxcuw8"}')),
    ('reference with O and 0', jsonb_build_array(good || '{"reference":"O0O0O0"}')),
    ('nested object value', jsonb_build_array(good || '{"kind":{"name":"Jordan Ellis"}}')),
    ('missing reference', jsonb_build_array(good - 'reference')),
    ('record not an object', '["Jordan Ellis"]'::jsonb),
    ('not a list', good),
    ('6 records', (select jsonb_agg(good) from generate_series(1,6)))
  ) as v(name, d) loop
    begin
      insert into public.support_tickets(title, message, diagnostics) values ('test', 'test', c.d);
      out := out || c.name || ': ACCEPTED | ';
    exception when others then
      out := out || c.name || ': refused ' || sqlstate
        || case when sqlerrm ilike '%jordan%' or sqlerrm like '%12345%' or sqlerrm like '%1980%' then ' (VALUE ECHOED)' else '' end || ' | ';
    end;
  end loop;
  begin
    update public.support_tickets set diagnostics = jsonb_build_array(good || '{"action":"Jordan Ellis"}') where id = tid;
    out := out || 'sender later edits to a name: ACCEPTED | ';
  exception when others then out := out || 'sender later edits to a name: refused ' || sqlstate || ' | ';
  end;
  begin
    insert into public.support_tickets(title, message) values ('test', 'test');
    out := out || 'ticket without diagnostics: accepted | ';
  exception when others then out := out || 'ticket without diagnostics: REFUSED ' || sqlerrm || ' | ';
  end;
  select count(*) into n from public.support_tickets where id = tid; out := out || 'sender reads ' || n || ' | ';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"d1dc4b71-a736-4cc8-804e-848545bae4fb","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.support_tickets where id = tid; out := out || 'other case manager reads ' || n || ' | ';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"61754820-4eac-4f0b-8145-60cc715af04c","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.support_tickets where id = tid; out := out || 'admin reads ' || n || ' | ';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"93c74e61-4489-4338-b7ff-f5baf4d1b907","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.support_tickets where id = tid; out := out || 'superadmin reads ' || n;
  reset role;
  raise exception 'ROLLED BACK: %', out;
end $t$;