-- Referral and intake tracking (Shade's referral log, outreach attempts and
-- intake completion checklist).
--
-- Each outreach attempt records how the member was contacted, when to follow
-- up, and a note. The client keeps the referral note and the intake checklist.
alter table public.intake_calls
  add column if not exists method text not null default 'phone'
    check (method in ('phone', 'text', 'email')),
  add column if not exists next_follow_up date,
  add column if not exists notes text;

alter table public.clients
  add column if not exists referral_notes text,
  add column if not exists intake_scheduled_date date,
  add column if not exists intake_docs_uploaded boolean not null default false,
  add column if not exists intake_hmis_updated boolean not null default false,
  add column if not exists intake_supervisor_notified boolean not null default false,
  add column if not exists intake_notes text;
