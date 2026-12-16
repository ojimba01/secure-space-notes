// A local copy of the parts of the live schema that training touches, for
// testing docs/required-learning-2027.sql without the live database: the
// auth.uid() function, roles, profiles, clients with their real row rules,
// and a stand-in security definer function. Used by
// tests/training-server.test.mjs and by the screenshot app's training server.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => readFileSync(path.join(root, f), 'utf8');

export const STUB = `
create role authenticated;
create role anon;
create role service_role;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
create schema storage;
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create policy "existing storage rule" on storage.objects for all to authenticated using (true) with check (true);

create type public.app_role as enum ('employee', 'admin', 'superadmin');
create table public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid unique, first_name text, active boolean default true);
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid, role public.app_role);
create function public.has_role(_user_id uuid, _role app_role) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create function public.is_admin(_user_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_role(_user_id, 'admin') or public.has_role(_user_id, 'superadmin') $$;
create function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_role(_user_id, 'superadmin') $$;
create function public.get_profile_id(_user_id uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select id from public.profiles where user_id = _user_id $$;

create table public.clients (id uuid primary key default gen_random_uuid(), first_name text, assigned_employee_id uuid,
  status text default 'active', workflow_stage text);
alter table public.clients enable row level security;
create policy "Admins can manage all clients" on public.clients for all using (public.is_admin(auth.uid()));
create policy "Employees can view their assigned clients" on public.clients for select using (public.is_admin(auth.uid())
  or (assigned_employee_id = public.get_profile_id(auth.uid()) and status is distinct from 'closed' and workflow_stage is distinct from 'closed'));
create policy "Employees can update their assigned clients" on public.clients for update using (
  assigned_employee_id = public.get_profile_id(auth.uid()) and status is distinct from 'closed');
create function public.is_assigned_to_client(_user_id uuid, _client_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.clients c join public.profiles p on p.id = c.assigned_employee_id
    where c.id = _client_id and p.user_id = _user_id and p.active and c.status is distinct from 'closed') $$;
create table public.client_contacts (id uuid primary key default gen_random_uuid(), client_id uuid, note text);
alter table public.client_contacts enable row level security;
create policy "Staff use contacts of their clients" on public.client_contacts for all
  using (public.is_admin(auth.uid()) or public.is_assigned_to_client(auth.uid(), client_id))
  with check (public.is_admin(auth.uid()) or public.is_assigned_to_client(auth.uid(), client_id));
create table public.support_tickets (id uuid primary key default gen_random_uuid(), user_id uuid default auth.uid(), subject text);
alter table public.support_tickets enable row level security;
create policy "own tickets" on public.support_tickets for all using (user_id = auth.uid()) with check (user_id = auth.uid());
`;

export const GRANTS = `
grant usage on schema public, auth, storage to authenticated;
grant all on all tables in schema public, storage to authenticated;
grant usage on all sequences in schema storage to authenticated;
grant execute on all functions in schema public, auth to authenticated;
-- A stand-in for a security definer function that reads client records.
create function public.client_count_for_me() returns integer language plpgsql security definer set search_path = public as $$
begin
  perform public.require_training_cleared();
  return (select count(*) from public.clients c join public.profiles p on p.id = c.assigned_employee_id where p.user_id = auth.uid());
end $$;
grant execute on function public.client_count_for_me() to authenticated;
`;


/** A fresh in-memory database with the training SQL and seed applied. */
export async function trainingDb(PGlite, people = '') {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(read('docs/required-learning-2027.sql'));
  await db.exec(read('docs/required-learning-2027-seed.sql'));
  await db.exec(read('docs/required-learning-2027-calendar-v2.sql'));
  await db.exec(read('docs/required-learning-2027-hsp-guide.sql'));
  await db.exec(GRANTS);
  if (people) await db.exec(people);
  return db;
}

/** The same database with the live functions' stand-ins and their training check. */
export async function guardedDb(PGlite, people = '') {
  const db = await trainingDb(PGlite);
  await db.exec(read('scripts/training-db/standins.sql'));
  await db.exec(read('docs/required-learning-2027-guards.sql'));
  if (people) await db.exec(people);
  return db;
}

/** Run one statement as a signed-out visitor (the anon key). */
export async function asAnon(db, sql, params = []) {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ role: 'anon' })]);
  await db.exec('set role anon');
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

/** Run one statement as the server itself: a cron job, with no request. */
export async function asServer(db, sql, params = []) {
  await db.query(`select set_config('request.jwt.claims', '', false)`);
  return (await db.query(sql, params)).rows;
}

/** Run one statement as a signed-in person, as Supabase would. */
export async function asUser(db, uid, sql, params = []) {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await db.exec('set role authenticated');
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}
