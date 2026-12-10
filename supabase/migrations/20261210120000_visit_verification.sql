-- Electronic visit verification (EVV).
--
-- A case manager presses Start visit when they arrive for an in-person visit
-- and End visit when they leave. Each press records the time from the
-- database's clock (never the phone's) and, when the person allows it, where
-- the phone was. Staff see and end their own visits; admins see every visit.
-- state_status is for sending visits to the state's EVV system later.

create table if not exists public.visit_verifications (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  employee_id uuid not null references public.profiles(id),
  event_id uuid references public.calendar_events(id) on delete set null,
  started_at timestamptz not null default now(),
  start_lat double precision,
  start_lng double precision,
  start_accuracy_m double precision,
  ended_at timestamptz,
  end_lat double precision,
  end_lng double precision,
  end_accuracy_m double precision,
  state_status text not null default 'not_sent' check (state_status in ('not_sent', 'sent', 'accepted', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists visit_verifications_employee_idx on public.visit_verifications (employee_id, started_at desc);
create index if not exists visit_verifications_client_idx on public.visit_verifications (client_id, started_at desc);
-- One open visit per person at a time.
create unique index if not exists visit_verifications_one_open on public.visit_verifications (employee_id) where ended_at is null;

alter table public.visit_verifications enable row level security;

drop policy if exists "Staff see their own visits" on public.visit_verifications;
create policy "Staff see their own visits" on public.visit_verifications
  for select to authenticated
  using (employee_id = public.get_profile_id(auth.uid()) or public.is_admin(auth.uid()));

-- Writes go only through start_visit and end_visit, so times come from the
-- database's clock and a visit cannot be edited afterwards.

create or replace function public.start_visit(
  _client_id uuid,
  _event_id uuid default null,
  _lat double precision default null,
  _lng double precision default null,
  _accuracy double precision default null
) returns public.visit_verifications
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  _profile uuid := public.get_profile_id(auth.uid());
  _row public.visit_verifications;
begin
  if _profile is null then
    raise exception 'Sign in to start a visit.';
  end if;
  if not (public.is_assigned_to_client(auth.uid(), _client_id) or public.is_admin(auth.uid())) then
    raise exception 'You can start visits only for your own clients.';
  end if;
  if exists (select 1 from public.visit_verifications where employee_id = _profile and ended_at is null) then
    raise exception 'End your current visit before starting another.';
  end if;
  insert into public.visit_verifications (client_id, employee_id, event_id, start_lat, start_lng, start_accuracy_m)
  values (_client_id, _profile, _event_id, _lat, _lng, _accuracy)
  returning * into _row;
  return _row;
end;
$$;

create or replace function public.end_visit(
  _visit_id uuid,
  _lat double precision default null,
  _lng double precision default null,
  _accuracy double precision default null
) returns public.visit_verifications
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  _row public.visit_verifications;
begin
  update public.visit_verifications
     set ended_at = now(), end_lat = _lat, end_lng = _lng, end_accuracy_m = _accuracy
   where id = _visit_id
     and ended_at is null
     and employee_id = public.get_profile_id(auth.uid())
  returning * into _row;
  if _row.id is null then
    raise exception 'This visit is already ended or is not yours.';
  end if;
  return _row;
end;
$$;

revoke all on function public.start_visit(uuid, uuid, double precision, double precision, double precision) from public, anon;
revoke all on function public.end_visit(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.start_visit(uuid, uuid, double precision, double precision, double precision) to authenticated;
grant execute on function public.end_visit(uuid, double precision, double precision, double precision) to authenticated;
grant select on public.visit_verifications to authenticated;
