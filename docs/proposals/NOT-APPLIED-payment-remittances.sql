-- NOT APPLIED. Waits for the owner's approval before it is run on the live
-- database. Safe to rerun.
--
-- Payment remittances: the payer's payment PDF, the review queue read from it,
-- and an audit trail. Nothing here changes a billing period; a confirmed line
-- records what Billing decided, with a reason and the page it came from.
--
-- Who can do what
--   admins and superadmins   upload, read and review payment documents
--   case managers            nothing: no rows, no files
--   anyone                   no updates or deletes on the audit trail, and no
--                            deletes of stored payment PDFs
--
-- Rollback:
--   drop table if exists public.payment_document_events, public.payment_lines, public.payment_documents;
--   delete from storage.buckets where id = 'payment-documents';  (only once the bucket is empty)

-- 1. One row per payment PDF.
create table if not exists public.payment_documents (
  id uuid primary key default gen_random_uuid(),
  payer text,
  payment_number text,
  payment_date date,
  payment_amount numeric(12,2),
  lines_paid numeric(12,2),
  balanced boolean not null default false,
  storage_path text not null,
  file_name text not null,
  file_sha256 text not null,
  -- A made-up remittance used for training, kept apart from real payments.
  is_training boolean not null default false,
  status text not null default 'in_review' check (status in ('in_review', 'reviewed')),
  uploaded_by uuid not null default auth.uid(),
  uploaded_at timestamptz not null default now()
);
-- The same PDF, or the same payment, cannot be filed twice.
create unique index if not exists payment_documents_file_once on public.payment_documents (file_sha256);
create unique index if not exists payment_documents_payment_once on public.payment_documents (payer, payment_number)
  where payment_number is not null and not is_training;

-- 2. One row per claim and service period, as read from the PDF.
create table if not exists public.payment_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.payment_documents(id) on delete cascade,
  claim_number text,
  claim_type text,
  member_id text,
  page integer not null,
  service_start date,
  service_end date,
  procedure_code text,
  charged numeric(12,2),
  claim_adjustment numeric(12,2),
  provider_adjustment numeric(12,2),
  allowed numeric(12,2),
  deductible numeric(12,2),
  paid numeric(12,2),
  patient_responsibility numeric(12,2),
  reason_codes text[] not null default '{}',
  remark_codes text[] not null default '{}',
  confidence text not null check (confidence in ('high', 'low')),
  client_id uuid references public.clients(id),
  billing_cycle_id uuid references public.billing_cycles(id),
  suggested_outcome text not null check (suggested_outcome in ('paid', 'partial', 'no_payment', 'unmatched')),
  outcome text check (outcome in ('paid', 'partial', 'no_payment', 'unmatched')),
  reason text,
  follow_up text check (follow_up in ('investigate', 'correct', 'appeal', 'write_off')),
  follow_up_note text,
  confirmed_by uuid,
  confirmed_at timestamptz,
  -- A confirmed line names who confirmed it and when; a non-Paid outcome gives a reason.
  constraint payment_lines_confirmed check (
    outcome is null
    or (confirmed_by is not null and confirmed_at is not null
        and (outcome = 'paid' or coalesce(btrim(reason), '') <> ''))
  ),
  constraint payment_lines_period check (outcome is null or outcome = 'unmatched' or billing_cycle_id is not null)
);
create index if not exists payment_lines_document on public.payment_lines (document_id);
create index if not exists payment_lines_cycle on public.payment_lines (billing_cycle_id);

-- 3. Audit trail: who uploaded, opened, matched and confirmed what.
create table if not exists public.payment_document_events (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.payment_documents(id) on delete cascade,
  line_id uuid references public.payment_lines(id) on delete cascade,
  actor uuid not null default auth.uid(),
  action text not null check (action in ('uploaded', 'opened', 'matched', 'confirmed', 'unconfirmed', 'follow_up')),
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists payment_document_events_document on public.payment_document_events (document_id, created_at);

alter table public.payment_documents enable row level security;
alter table public.payment_lines enable row level security;
alter table public.payment_document_events enable row level security;

drop policy if exists "Admins read payment documents" on public.payment_documents;
create policy "Admins read payment documents" on public.payment_documents for select to authenticated
  using (public.is_admin(auth.uid()));
drop policy if exists "Admins add payment documents" on public.payment_documents;
create policy "Admins add payment documents" on public.payment_documents for insert to authenticated
  with check (public.is_admin(auth.uid()) and uploaded_by = auth.uid());
drop policy if exists "Admins update payment documents" on public.payment_documents;
create policy "Admins update payment documents" on public.payment_documents for update to authenticated
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

drop policy if exists "Admins read payment lines" on public.payment_lines;
create policy "Admins read payment lines" on public.payment_lines for select to authenticated
  using (public.is_admin(auth.uid()));
drop policy if exists "Admins add payment lines" on public.payment_lines;
create policy "Admins add payment lines" on public.payment_lines for insert to authenticated
  with check (public.is_admin(auth.uid()));
drop policy if exists "Admins review payment lines" on public.payment_lines;
create policy "Admins review payment lines" on public.payment_lines for update to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()) and (confirmed_by is null or confirmed_by = auth.uid()));

drop policy if exists "Admins read payment events" on public.payment_document_events;
create policy "Admins read payment events" on public.payment_document_events for select to authenticated
  using (public.is_admin(auth.uid()));
drop policy if exists "Admins add payment events" on public.payment_document_events;
create policy "Admins add payment events" on public.payment_document_events for insert to authenticated
  with check (public.is_admin(auth.uid()) and actor = auth.uid());

-- 4. The stored PDFs: a private bucket, admins only, no deletes.
insert into storage.buckets (id, name, public)
values ('payment-documents', 'payment-documents', false)
on conflict (id) do nothing;

drop policy if exists "Admins upload payment documents" on storage.objects;
create policy "Admins upload payment documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-documents' and public.is_admin(auth.uid()));
drop policy if exists "Admins read payment document files" on storage.objects;
create policy "Admins read payment document files" on storage.objects for select to authenticated
  using (bucket_id = 'payment-documents' and public.is_admin(auth.uid()));
