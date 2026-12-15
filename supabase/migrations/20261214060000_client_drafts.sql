-- Add New Client drafts: the form as far as it was filled in, kept for the
-- person who filled it in only, with any information (even no name). Not a
-- client: it is on no client list, billing or calendar. One per person.
create table if not exists public.client_drafts (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  form_values jsonb not null default '{}'::jsonb,
  call_answered boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.client_drafts enable row level security;

drop policy if exists "Own client draft" on public.client_drafts;
create policy "Own client draft" on public.client_drafts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.client_drafts to authenticated;

-- The documents dropped in, kept with the draft: each file is stored at
-- client-files/<user id>/client-drafts/..., with what was read off it.
alter table public.client_drafts
  add column if not exists documents jsonb not null default '[]'::jsonb;

-- Uploading and reading <user id>/... is already allowed by the client-files
-- policies. Removing a draft's own files needs its own rule.
drop policy if exists "People remove their own client draft files" on storage.objects;
create policy "People remove their own client draft files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'client-files'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'client-drafts'
  );
