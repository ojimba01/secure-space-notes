-- Rollback for supabase/migrations/20261214120000_call_reminders.sql.
-- Puts everything back as it was before the migration. Run it as one block.
--
-- Call reminders already sent are deleted first, because the original kind
-- check does not allow them. Each one was a bell notification only; nothing
-- else refers to them.

begin;

drop function if exists public.call_reminder_status(uuid[]);
drop function if exists public.send_call_reminder(uuid);
drop function if exists public.current_call_reminder(uuid);

delete from public.notifications where kind = 'call_reminder';

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted']));

drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (is_admin(auth.uid()) and actor_id = get_profile_id(auth.uid()));

commit;
