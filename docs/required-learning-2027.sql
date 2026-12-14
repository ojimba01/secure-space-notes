-- 2027 Required Learning: where progress and job responsibilities are kept.
-- DRAFT. Not run on the live database. Run only after the owner approves the
-- tested prototype. Until it runs, the app keeps progress in each browser
-- (src/lib/training/progress.ts) and the lock stays off.
--
-- Limits to know before relying on it:
--   * Exercises are checked in the browser, over made-up records that never
--     reach the database. The database stores the result the browser reports
--     (step, attempts, score, passed_at). Someone who edits requests by hand
--     could report a pass; the attempts and score are kept so an admin can see
--     an implausible record (a pass with 0 attempts, for example).
--   * Only admins set responsibilities. Each person writes only their own
--     progress, and cannot clear a pass once it is recorded.

create table if not exists public.training_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  module_id text not null,
  version integer not null check (version > 0),
  current_step integer not null default 0 check (current_step >= 0),
  attempts integer not null default 0 check (attempts >= 0),
  passed_at timestamptz,
  last_score numeric check (last_score is null or (last_score >= 0 and last_score <= 1)),
  updated_at timestamptz not null default now(),
  unique (user_id, module_id, version)
);

create table if not exists public.training_responsibilities (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  responsibility text not null check (responsibility in ('casework', 'billing', 'qa_review')),
  set_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (profile_id, responsibility)
);

alter table public.training_progress enable row level security;
alter table public.training_responsibilities enable row level security;

-- Progress: a person reads and writes their own; admins read everyone's.
drop policy if exists "own training progress" on public.training_progress;
create policy "own training progress" on public.training_progress
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "record own training progress" on public.training_progress;
create policy "record own training progress" on public.training_progress
  for insert with check (user_id = auth.uid());

drop policy if exists "update own training progress" on public.training_progress;
create policy "update own training progress" on public.training_progress
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- A pass, once recorded, stays: an update may not clear or move passed_at.
create or replace function public.keep_training_pass()
returns trigger language plpgsql as $$
begin
  if old.passed_at is not null then
    new.passed_at := old.passed_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists keep_training_pass on public.training_progress;
create trigger keep_training_pass before update on public.training_progress
  for each row execute function public.keep_training_pass();

-- Responsibilities: everyone reads their own; admins read and set everyone's.
drop policy if exists "read training responsibilities" on public.training_responsibilities;
create policy "read training responsibilities" on public.training_responsibilities
  for select using (
    profile_id in (select id from public.profiles where user_id = auth.uid())
    or public.is_admin(auth.uid())
  );

drop policy if exists "admins set training responsibilities" on public.training_responsibilities;
create policy "admins set training responsibilities" on public.training_responsibilities
  for all using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));
