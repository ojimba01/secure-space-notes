-- Availity API: transaction ID on billing periods and an audit row per call.
-- Approved by the owner on 12/28/2026. Safe to rerun.
--
-- Availity API: keep Availity's transaction ID on the billing period a claim
-- was sent for, and an audit row for every call the availity edge function
-- makes. The audit row holds who, which call, the mode, the HTTP status and
-- Availity's trace ID. It never holds request or response bodies, which carry
-- member details.
--
-- Who can do what
--   admins and superadmins   read the audit rows
--   the edge function        writes the audit rows (service role)
--   anyone                   no updates or deletes on the audit rows
--
-- Rollback:
--   drop table if exists public.availity_requests;
--   alter table public.billing_cycles drop column if exists availity_transaction_id;

-- 1. The transaction ID Availity gives a claim when it receives it.
alter table public.billing_cycles add column if not exists availity_transaction_id text;

-- 2. One row per call to Availity.
create table if not exists public.availity_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  action text not null,
  mode text not null check (mode in ('demo', 'sandbox', 'standard')),
  http_status integer not null,
  trace_id text,
  created_at timestamptz not null default now()
);
create index if not exists availity_requests_created on public.availity_requests (created_at desc);

alter table public.availity_requests enable row level security;
drop policy if exists "Admins read Availity requests" on public.availity_requests;
create policy "Admins read Availity requests" on public.availity_requests for select to authenticated
  using (public.is_admin(auth.uid()));
-- No insert, update or delete policy: only the service role writes, and nobody edits.
