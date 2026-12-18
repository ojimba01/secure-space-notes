// Training progress, attempts and job responsibilities, all kept in the
// database (docs/required-learning-2027.sql).
//
// The browser never decides a pass. Each graded step starts an attempt on the
// server, which hands out a fictional scenario; what the person did is sent
// back and graded there. Progress is read back from the server, so it follows
// a person to any device. If the training tables are not installed yet,
// `TrainingNotInstalled` is thrown and the screens say so.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '@/integrations/supabase/client';
import { MODULES, MODULES_FOR, type Responsibility } from './modules';

export interface ModuleProgress {
  user_id: string;
  module_id: string;
  version: number;
  /** The step to resume at. The server never lets it pass an unpassed graded step. */
  current_step: number;
  /** Attempts started, passed or not. */
  attempts: number;
  /** Set by the server only when every graded step has a passed attempt. */
  passed_at: string | null;
  updated_at: string;
}

export interface ResponsibilityRow {
  profile_id: string;
  responsibility: Responsibility;
}

export interface Attempt {
  attemptId: string;
  version: number;
  scenario: Record<string, unknown>;
}

export interface Grade {
  passed: boolean;
  score: number;
  missed: { id: string; improve: string }[];
  module_passed: boolean;
}

export class TrainingNotInstalled extends Error {
  constructor() {
    super('Training is not set up yet.');
  }
}

const db = supabase as any;

/**
 * A missing table or function. Any other error, such as a training outage,
 * is not this, so it never opens the app.
 */
const notInstalled = (error: any) =>
  !!error && (error.code === 'PGRST202' || error.code === '42P01' || error.code === '42883' ||
    /does not exist|schema cache|Could not find the function/i.test(String(error.message ?? '')));

function fail(error: any): never {
  if (notInstalled(error)) throw new TrainingNotInstalled();
  throw new Error(error?.message ?? 'Training could not be reached.');
}

export async function loadProgress(userIds?: string[]): Promise<ModuleProgress[]> {
  let q = db.from('training_progress').select('*');
  if (userIds) q = q.in('user_id', userIds);
  const { data, error } = await q;
  if (error) fail(error);
  return (data ?? []) as ModuleProgress[];
}

/** The modules the server assigns to the signed-in person, with their passes. */
export async function loadMyModules(userId: string): Promise<{ module_id: string; version: number; passed_at: string | null }[]> {
  const { data, error } = await db.rpc('training_assigned_modules', { _user_id: userId });
  if (error) fail(error);
  return data ?? [];
}

/** Whether the server lets this person open client records. */
export async function loadCleared(userId: string): Promise<boolean> {
  const { data, error } = await db.rpc('training_cleared', { _user_id: userId });
  if (error) fail(error);
  return data === true;
}

export interface LockSettings {
  lock_enabled: boolean;
  effective_date: string;
  lock_changed_by: string | null;
  lock_changed_at: string | null;
  lock_reason: string | null;
}

export async function loadSettings(): Promise<LockSettings | null> {
  const { data, error } = await db
    .from('training_settings')
    .select('lock_enabled, effective_date, lock_changed_by, lock_changed_at, lock_reason')
    .maybeSingle();
  if (error) fail(error);
  return data ?? null;
}

export interface LockChange {
  changed_at: string;
  changed_by: string;
  lock_enabled: boolean;
  reason: string;
}

/** Admins only; others get an empty list from the database. */
export async function loadLockLog(): Promise<LockChange[]> {
  const { data, error } = await db.from('training_lock_log').select('changed_at, changed_by, lock_enabled, reason');
  if (error) fail(error);
  return ((data ?? []) as LockChange[]).sort((a, b) => b.changed_at.localeCompare(a.changed_at));
}

/** Superadmins only. The database needs a reason and logs the change. */
export async function setLock(enabled: boolean, reason: string): Promise<void> {
  const { error } = await db.rpc('set_training_lock', { _enabled: enabled, _reason: reason });
  if (error) fail(error);
}

export async function startExercise(moduleId: string, step: number): Promise<Attempt> {
  const { data, error } = await db.rpc('start_training_exercise', { _module_id: moduleId, _step: step });
  if (error) fail(error);
  return { attemptId: data.attempt_id, version: data.version, scenario: data.scenario ?? {} };
}

export async function submitExercise(attemptId: string, evidence: Record<string, unknown>): Promise<Grade> {
  const { data, error } = await db.rpc('submit_training_exercise', { _attempt_id: attemptId, _evidence: evidence });
  if (error) fail(error);
  return data as Grade;
}

/** Save where a person paused. Returns the step the server kept. */
export async function savePosition(moduleId: string, step: number): Promise<number> {
  const { data, error } = await db.rpc('save_training_position', { _module_id: moduleId, _step: step });
  if (error) fail(error);
  return data as number;
}

export async function loadResponsibilities(): Promise<ResponsibilityRow[]> {
  const { data, error } = await db.from('training_responsibilities').select('profile_id, responsibility');
  if (error) fail(error);
  return (data ?? []) as ResponsibilityRow[];
}

export async function setResponsibility(profileId: string, r: Responsibility, on: boolean, current: ResponsibilityRow[]): Promise<ResponsibilityRow[]> {
  const next = current.filter((x) => !(x.profile_id === profileId && x.responsibility === r));
  if (on) next.push({ profile_id: profileId, responsibility: r });
  const { error } = on
    ? await db.from('training_responsibilities').insert({ profile_id: profileId, responsibility: r })
    : await db.from('training_responsibilities').delete().eq('profile_id', profileId).eq('responsibility', r);
  if (error) fail(error);
  return next;
}

export interface Person {
  profileId: string;
  userId: string;
  name: string;
  roles: string[];
  activeClients: number;
}

/**
 * A person's responsibilities, as the database works them out
 * (training_responsibilities_for): what an admin set for them, or, when
 * nothing was, what their access implies. Shown on the Staff training card.
 */
export function responsibilitiesFor(p: Person, set: ResponsibilityRow[] | null): Responsibility[] {
  if (p.roles.includes('superadmin')) return [];
  const mine = set?.filter((r) => r.profile_id === p.profileId).map((r) => r.responsibility);
  if (mine && mine.length) return mine;
  const out: Responsibility[] = [];
  if (p.roles.includes('employee') || p.activeClients > 0) out.push('casework');
  if (p.roles.includes('admin')) out.push('billing');
  return out;
}

/** The modules a set of responsibilities brings, current versions only. */
export function assignedModules(resp: Responsibility[]) {
  const ids = new Set(resp.flatMap((r) => MODULES_FOR[r]));
  return MODULES.filter((m) => ids.has(m.id));
}

/** Whether a person's progress covers a module's current version. */
export function isPassed(progress: ModuleProgress[], userId: string, moduleId: string, version: number): boolean {
  return progress.some((r) => r.user_id === userId && r.module_id === moduleId && r.version === version && !!r.passed_at);
}
