-- The details behind each Support reference a person saw, sent with their
-- Support request (src/lib/errorMessages.ts, src/lib/support.ts). Staff see
-- only the plain message and the reference; Support reads these.
--
-- NOT APPLIED. Waiting on Misky's approval (error message rewrite, decision 1).
alter table public.support_tickets
  add column if not exists diagnostics jsonb not null default '[]'::jsonb;

comment on column public.support_tickets.diagnostics is
  'Recent app errors from the requester''s browser: [{reference, at, page, action, code, status, message, details, hint}]. For Support only.';
