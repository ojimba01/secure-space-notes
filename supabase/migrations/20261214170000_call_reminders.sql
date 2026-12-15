-- Applied to the live database on 12/14/2026 (approved by the owner; smoke test passed).
-- Running it again is intended to reach the same final state, but it is not a no-op:
-- it replaces the functions and drops and recreates the rule and the kind check.
-- Review before rerunning on live tables.
-- Call reminders: an admin asks a client's case manager to call them again.
-- Rollback: docs/call-reminders-rollback.sql.
--
-- Changes to the notifications table
--   update   signed-in users may change only read_at. The existing rule
--            "Mark your notifications read" still limits that to their own
--            notifications. kind, recipient, client, sender, text and
--            creation time can no longer be changed from the app.
--   delete   nobody can delete notifications from the app (there was
--            already no delete rule; the permission is now removed too).
--
-- Who can do what
--   create   admins and superadmins, only through send_call_reminder. The
--            admins' insert rule on notifications no longer accepts this
--            kind, so the duplicate check below cannot be skipped.
--   read     the case manager the reminder is addressed to, through the
--            existing rule "Read your notifications". Admins see only the
--            status (client, time sent, sender) through call_reminder_status,
--            never other people's notifications.
--
-- When a reminder counts as already sent
--   A reminder to the client's CURRENT case manager, sent after the client's
--   latest call attempt (any outcome) and after the call was last assigned.
--   So:
--     - pressing Remind again, by any admin, adds nothing and returns the
--       time of the reminder already sent;
--     - a new attempt logged by staff makes Remind available again;
--     - reassigning the client to another case manager makes Remind
--       available again, addressed to the new case manager.
--   A transaction lock on the client stops two admins pressing Remind at the
--   same moment from sending two.

-- 0. Recipients may mark notifications read and change nothing else.
--    The app only ever updates read_at (src/lib/formComments.ts).
--    Security definer functions and edge functions are not affected.
revoke update, delete, truncate on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- 1. The new notification kind.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['form_comment', 'form_corrected', 'intake_assigned', 'form_submitted', 'call_reminder']));

-- 2. Admins may still send the other kinds directly, but not call reminders.
drop policy if exists "Admins send notifications" on public.notifications;
create policy "Admins send notifications" on public.notifications
  for insert to authenticated
  with check (
    public.is_admin(auth.uid())
    and actor_id = public.get_profile_id(auth.uid())
    and kind <> 'call_reminder'
  );

-- 3. The latest reminder that still counts for a client, or null.
create or replace function public.current_call_reminder(p_client_id uuid)
returns table (id uuid, sent_at timestamptz, actor_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select n.id, n.created_at, n.actor_id
    from public.notifications n
    join public.clients c on c.id = n.client_id
   where n.kind = 'call_reminder'
     and n.client_id = p_client_id
     and n.recipient_id = c.assigned_employee_id
     and n.created_at > coalesce((select max(ic.called_at) from public.intake_calls ic where ic.client_id = p_client_id), '-infinity')
     and n.created_at > coalesce(c.intake_call_assigned_at, '-infinity')
   order by n.created_at desc
   limit 1
$$;
revoke all on function public.current_call_reminder(uuid) from public, anon, authenticated;

-- 4. Send a reminder, or return the one that already counts.
create or replace function public.send_call_reminder(p_client_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.get_profile_id(auth.uid());
  v_actor_name text;
  v_client record;
  v_last record;
  v_sent timestamptz;
begin
  if not public.is_admin(auth.uid()) or v_actor is null then
    raise exception 'not_allowed';
  end if;
  perform pg_advisory_xact_lock(hashtext('call_reminder:' || p_client_id::text));

  select id, first_name, last_name, assigned_employee_id, intake_call_status, status
    into v_client
    from public.clients
   where id = p_client_id and deleted_at is null;
  if not found then raise exception 'no_client'; end if;
  if v_client.status is distinct from 'active' then raise exception 'not_active'; end if;
  if v_client.assigned_employee_id is null then raise exception 'no_case_manager'; end if;
  if v_client.intake_call_status is distinct from 'awaiting' then raise exception 'already_reached'; end if;

  select r.sent_at into v_sent from public.current_call_reminder(p_client_id) r;
  if v_sent is not null then return v_sent; end if;

  select called_at, outcome into v_last
    from public.intake_calls
   where client_id = p_client_id
   order by called_at desc
   limit 1;

  select trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')) into v_actor_name
    from public.profiles where id = v_actor;

  insert into public.notifications (recipient_id, kind, title, body, client_id, actor_id, details, created_at)
  values (
    v_client.assigned_employee_id,
    'call_reminder',
    coalesce(nullif(v_actor_name, ''), 'Your supervisor') || ' asked you to call '
      || trim(coalesce(v_client.first_name, '') || ' ' || coalesce(v_client.last_name, ''))
      || case when v_last.called_at is null then '' else ' again' end,
    case when v_last.called_at is null then 'No attempt recorded yet.'
         else 'Last attempt ' || to_char(v_last.called_at at time zone 'America/New_York', 'Mon FMDD') || '.' end,
    p_client_id,
    v_actor,
    jsonb_build_object('last_call_at', v_last.called_at),
    clock_timestamp()
  )
  returning created_at into v_sent;
  return v_sent;
end;
$$;

-- 5. Reminder status for the admin dashboard.
create or replace function public.call_reminder_status(p_client_ids uuid[])
returns table (client_id uuid, sent_at timestamptz, sent_by text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'not_allowed';
  end if;
  return query
  select ids.cid, r.sent_at, trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))
    from unnest(p_client_ids) as ids(cid)
    cross join lateral public.current_call_reminder(ids.cid) r
    left join public.profiles p on p.id = r.actor_id;
end;
$$;

revoke all on function public.send_call_reminder(uuid) from public, anon;
revoke all on function public.call_reminder_status(uuid[]) from public, anon;
grant execute on function public.send_call_reminder(uuid) to authenticated;
grant execute on function public.call_reminder_status(uuid[]) to authenticated;
