-- Applied to the live database on 12/15/2026 with the owner's approval.
-- Kept here, not in a migrations folder: Lovable warned that a migration file
-- for a change already applied by query would be run again. Running it again
-- is intended to reach the same final state, but it is not a no-op: it
-- replaces the function and drops and recreates the trigger. Review before
-- rerunning on live tables.
-- Call reminders: the database stamps when a call was assigned.
--
-- Why
--   A reminder counts only if it was sent after the call was last assigned
--   (current_call_reminder in supabase/migrations/20261214170000_call_reminders.sql).
--   Two gaps made the "Reminder sent" state wrong:
--     - reassign_client and reassignIntakeCall change the case manager but
--       leave intake_call_assigned_at alone. Moving a client from A to B and
--       back to A brought back A's old reminder, so Remind stayed hidden.
--     - The app stamps intake_call_assigned_at with the browser's clock. A
--       browser clock that runs ahead hid reminders, so an admin could send a
--       second one.
--
-- What changes
--   Before a client row is saved:
--     - on insert, the time is stamped only when an assignment time was
--       supplied; a new row with a case manager and no assignment time keeps
--       a null time, which the reminder rule reads as "never assigned";
--     - on update, a new case manager (not cleared to none) stamps the
--       database time;
--     - an app-supplied assignment time is replaced by the database time;
--     - clearing the time (null) is kept.
--   Nothing else on the row changes, and no existing row is rewritten.
--
-- Rollback (safe at any time; stamped times stay as they are):
--   drop trigger if exists stamp_intake_call_assigned_at on public.clients;
--   drop function if exists public.stamp_intake_call_assigned_at();

create or replace function public.stamp_intake_call_assigned_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.intake_call_assigned_at is not null then
      new.intake_call_assigned_at := clock_timestamp();
    end if;
  elsif new.assigned_employee_id is not null
        and new.assigned_employee_id is distinct from old.assigned_employee_id then
    new.intake_call_assigned_at := clock_timestamp();
  elsif new.intake_call_assigned_at is not null
        and new.intake_call_assigned_at is distinct from old.intake_call_assigned_at then
    new.intake_call_assigned_at := clock_timestamp();
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_intake_call_assigned_at() from public, anon, authenticated;

drop trigger if exists stamp_intake_call_assigned_at on public.clients;
create trigger stamp_intake_call_assigned_at
  before insert or update of assigned_employee_id, intake_call_assigned_at on public.clients
  for each row execute function public.stamp_intake_call_assigned_at();
