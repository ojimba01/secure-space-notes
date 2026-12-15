-- =====================================================================
-- PROPOSAL. NOT APPLIED. DO NOT RUN.
-- Waiting on Misky's approval in the "Rewrite all error messages" thread.
-- This file is kept out of supabase/migrations/ on purpose, so that no
-- merge or deployment applies it. When approved, copy it into
-- supabase/migrations/ with a new timestamp and run it then.
-- Tested on the live database inside a block that rolled back.
-- =====================================================================
-- Error references a person chose to send with a Support request
-- (src/lib/errorMessages.ts forSupport, src/lib/support.ts).
--
-- The database checks every value, not only the field names. A ticket is
-- refused unless diagnostics is an array of at most 5 objects, and each
-- object has only these fields, each holding only these values:
--   reference   six characters from A-H J K M N P-Z 2-9 (required)
--   at          a UTC time such as 2026-12-14T17:00:00.000Z, within the
--               last 2 days and not in the future (required)
--   page        one of the app's routes, or "other" (required)
--   action      one of a fixed list of app actions
--   kind        one of a fixed list of error types
--   code        a five-character Postgres code or PGRST plus 3 digits
--   status      a whole number from 0 to 599
--   table       a table that exists in the public schema
--   column      a column that exists in a public table
--   constraint  a constraint that exists in the public schema
-- No free text is accepted, so no client name, note or server message can
-- be stored here, whatever the app sends. The app's own message ("shown")
-- stays in the person's browser and is not sent.
-- The same lists are in src/lib/errorMessages.ts; tests check they agree.
--
-- Who can read it: the same people who can read the ticket under the existing
-- support_tickets policies, the person who sent it and superadmins. The
-- support-notify email selects named columns and does not include it.

-- A UTC time from the last 2 days. Anything else, including text that is not
-- a time at all, is false rather than an error.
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
