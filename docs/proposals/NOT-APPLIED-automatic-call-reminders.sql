-- PROPOSED, NOT APPLIED. Waiting for Misky's approval.
--
-- Automatic call reminders (Misky, 12/28/2026): when a new client has waited
-- 2 days with no call logged, their case manager gets the same reminder an
-- admin sends with Remind (supabase/migrations/20261214170000_call_reminders.sql),
-- with no sender.
--
-- "No call logged" counts from the later of when the call was assigned and
-- the latest call attempt, so an unanswered call also gets a reminder 2 days
-- later. One reminder per wait: current_call_reminder already counts a
-- reminder sent after the latest attempt and assignment, whoever sent it, so
-- Remind and this job never send two.
--
-- Runs hourly, so a reminder arrives within an hour of the 2 days.
-- Rollback at the end of the file.

create or replace function public.send_automatic_call_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client record;
  v_sent integer := 0;
begin
  for v_client in
    select c.id, c.first_name, c.last_name, c.assigned_employee_id,
           (select max(ic.called_at) from public.intake_calls ic where ic.client_id = c.id) as last_call
      from public.clients c
     where c.deleted_at is null
       and c.status = 'active'
       and c.intake_call_status = 'awaiting'
       and c.assigned_employee_id is not null
  loop
    perform pg_advisory_xact_lock(hashtext('call_reminder:' || v_client.id::text));
    -- Waited 2 days since the later of assignment and the latest attempt.
    if greatest(
         coalesce((select intake_call_assigned_at from public.clients where id = v_client.id), '-infinity'),
         coalesce(v_client.last_call, '-infinity')
       ) > now() - interval '2 days' then
      continue;
    end if;
    if exists (select 1 from public.current_call_reminder(v_client.id)) then
      continue;
    end if;
    insert into public.notifications (recipient_id, kind, title, body, client_id, actor_id, details, created_at)
    values (
      v_client.assigned_employee_id,
      'call_reminder',
      'Call ' || trim(coalesce(v_client.first_name, '') || ' ' || coalesce(v_client.last_name, '')),
      case when v_client.last_call is null then 'No call logged in 2 days.'
           else 'No call logged since ' || to_char(v_client.last_call at time zone 'America/New_York', 'Mon FMDD') || '.' end,
      v_client.id,
      null,
      jsonb_build_object('automatic', true, 'last_call_at', v_client.last_call),
      clock_timestamp()
    );
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;

revoke all on function public.send_automatic_call_reminders() from public, anon, authenticated;

select cron.schedule('automatic-call-reminders', '5 * * * *', 'select public.send_automatic_call_reminders();');

-- Test first, as the job runs (no signed-in user), inside a block that rolls back:
--   do $$ begin
--     raise notice 'would send %', public.send_automatic_call_reminders();
--     raise exception 'rollback';
--   end $$;

-- Rollback:
--   select cron.unschedule('automatic-call-reminders');
--   drop function if exists public.send_automatic_call_reminders();
