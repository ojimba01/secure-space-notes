-- Rollback for docs/call-reminders-migration.sql.
--
-- Part A keeps every reminder already sent. It is safe at any time.
--   - Admins can no longer send reminders or read reminder status.
--   - Sent reminders stay in each case manager's notifications, unchanged,
--     and can still be marked read.
--   - The kind check keeps 'call_reminder', so stored reminders stay valid.
--   - Nobody can insert a call reminder directly, because the insert rule
--     keeps its exclusion.
--   - Section 0 of the migration (recipients change only read_at) stays. It
--     closes an existing gap and does not depend on reminders.
--
-- Part B removes the reminder kind entirely. It is safe only before the
-- first live reminder, and it stops with an error if any reminder exists.

-- Part A
begin;
drop function if exists public.call_reminder_status(uuid[]);
drop function if exists public.send_call_reminder(uuid);
drop function if exists public.current_call_reminder(uuid);
commit;

-- Part B: only before the first live reminder. Run after Part A.
begin;
do $$
begin
  if exists (select 1 from public.notifications where kind = 'call_reminder') then
    raise exception 'Call reminders exist. Part B would delete history. Stop after Part A.';
  end if;
end $$;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted']));
drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (is_admin(auth.uid()) and actor_id = get_profile_id(auth.uid()));
commit;
