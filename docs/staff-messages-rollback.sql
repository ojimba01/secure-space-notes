-- Undo supabase/migrations/20261218033500_staff_messages.sql.
-- Removes every staff message and the rules; pictures stay in the bucket
-- until deleted in Storage.
drop policy if exists "Read staff message pictures" on storage.objects;
drop policy if exists "Admins upload staff message pictures" on storage.objects;
drop policy if exists "Read staff messages you sent" on public.notifications;
delete from public.notifications where kind = 'staff_message';
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted', 'call_reminder']));
