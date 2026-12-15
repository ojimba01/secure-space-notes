-- =====================================================================
-- PROPOSAL. NOT APPLIED. DO NOT RUN.
-- Waiting on Misky's approval in the "Rewrite all error messages" thread.
-- This file is kept out of supabase/migrations/ on purpose, so that no
-- merge or deployment applies it. When approved, copy it into
-- supabase/migrations/ with a new timestamp and run it then.
-- Tested 2026-12-14 on the live database inside a block that rolled back.
-- =====================================================================
-- Error references a person chose to send with a Support request
-- (src/lib/errorMessages.ts, src/lib/support.ts, src/components/support/SupportButton.tsx).
--
-- What it stores: up to 5 records, each with only these keys
--   reference   six letters and numbers the person saw, such as 7KQ3PM
--   at          when the error happened
--   page        the page address with ids replaced, such as /clients/[id]/forms
--   action      what the app was doing, such as "billing: save client profile"
--   kind        the app's classification, such as permission or network
--   shown       the app's own message the person saw (never server text)
--   code        the database or API error code, such as 42501
--   status      the HTTP status
--   constraint, table, column   lower-case database names from the error
-- No server message, details or hint: those can carry a row's values.
--
-- Who can read it: the same people who can read the ticket under the existing
-- support_tickets policies, the person who sent it and superadmins. The
-- support-notify email selects named columns and does not include it.
--

create or replace function public.support_diagnostics_are_minimal(d jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select jsonb_typeof(d) = 'array'
    and jsonb_array_length(d) <= 5
    and not exists (
      select 1
      from jsonb_array_elements(d) as e(item)
      where jsonb_typeof(e.item) <> 'object'
        or exists (
          select 1 from jsonb_object_keys(e.item) as k(key)
          where k.key not in ('reference', 'at', 'page', 'action', 'kind', 'shown',
                              'code', 'status', 'constraint', 'table', 'column')
        )
        or length(e.item::text) > 1000
    );
$$;

alter table public.support_tickets
  add column if not exists diagnostics jsonb not null default '[]'::jsonb;

alter table public.support_tickets
  drop constraint if exists support_tickets_diagnostics_minimal;
alter table public.support_tickets
  add constraint support_tickets_diagnostics_minimal
  check (public.support_diagnostics_are_minimal(diagnostics));

comment on column public.support_tickets.diagnostics is
  'Error references the requester chose to send: [{reference, at, page, action, kind, shown, code, status, constraint, table, column}]. No server text. Readable by the requester and superadmins.';
