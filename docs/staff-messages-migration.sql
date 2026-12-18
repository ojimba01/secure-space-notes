-- NOT APPLIED. Waits on the owner's approval; once applied, save it as supabase/migrations/<timestamp>_staff_messages.sql.
-- Staff messages: an admin sends a saved how-to message, with an optional
-- screenshot, to one or more staff. Each recipient keeps it in their Inbox
-- under Messages and can open it again at any time.
-- Rollback: docs/staff-messages-rollback.sql.
--
-- Who can do what
--   send     admins and superadmins, as themselves, through the existing rule
--            "Admins send notifications" (kind <> 'call_reminder').
--   read     the recipient, through the existing rule "Read your
--            notifications"; the sender, through the new rule below, so the
--            Sent list can show what they sent.
--   picture  admins upload into staff-messages/<their login>/...; a picture
--            can be read by admins and by anyone who received a message that
--            points at it.

-- 1. The new notification kind.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted', 'call_reminder', 'staff_message']));

-- 2. Senders read the staff messages they sent.
drop policy if exists "Read staff messages you sent" on public.notifications;
create policy "Read staff messages you sent" on public.notifications
  for select to authenticated
  using (kind = 'staff_message' and actor_id = public.get_profile_id(auth.uid()));

-- 3. Pictures.
insert into storage.buckets (id, name, public)
values ('staff-messages', 'staff-messages', false)
on conflict (id) do nothing;

drop policy if exists "Admins upload staff message pictures" on storage.objects;
create policy "Admins upload staff message pictures" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'staff-messages'
    and public.is_admin(auth.uid())
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Read staff message pictures" on storage.objects;
create policy "Read staff message pictures" on storage.objects for select to authenticated
  using (
    bucket_id = 'staff-messages'
    and (
      public.is_admin(auth.uid())
      or exists (
        select 1 from public.notifications n
         where n.kind = 'staff_message'
           and n.recipient_id = public.get_profile_id(auth.uid())
           and n.details->>'image_path' = storage.objects.name
      )
    )
  );
