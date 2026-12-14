// Where training progress and job responsibilities are kept.
//
// They belong in the database (docs/required-learning-2027.sql), so progress
// follows a person to any device. Until those tables exist the same records
// are kept in this browser, and `storageMode()` says so, so the prototype can
// be tried without changing the live database.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '@/integrations/supabase/client';
import { MODULES, MODULES_FOR, type Responsibility } from './modules';

export interface ModuleProgress {
  user_id: string;
  module_id: string;
  version: number;
  /** The step to resume at. */
  current_step: number;
  /** Exercise attempts, passed or not. */
  attempts: number;
  /** Set only when every exercise and question in the module has been passed. */
  passed_at: string | null;
  /** The last demonstration score, 0 to 1. */
  last_score: number | null;
  updated_at: string;
}

export interface ResponsibilityRow {
  profile_id: string;
  responsibility: Responsibility;
}

const db = supabase as any;
let mode: 'database' | 'device' | null = null;

/** Whether progress is saved to the account or, until the tables exist, to this browser. */
export const storageMode = () => mode ?? 'device';

const LOCAL_PROGRESS = 'training-progress';
const LOCAL_RESP = 'training-responsibilities';
const readLocal = <T,>(key: string): T[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as T[];
  } catch {
    return [];
  }
};
const writeLocal = (key: string, rows: unknown[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    // Storage full or blocked: the next save tries again.
  }
};

/** A missing table reads as an error naming it; anything else is a real failure. */
const tableMissing = (error: any) => !!error && /training_(progress|responsibilities)|does not exist|schema cache/i.test(String(error.message ?? ''));

export async function loadProgress(userIds?: string[]): Promise<ModuleProgress[]> {
  if (mode !== 'device') {
    let q = db.from('training_progress').select('*');
    if (userIds) q = q.in('user_id', userIds);
    const { data, error } = await q;
    if (!error) {
      mode = 'database';
      return (data ?? []) as ModuleProgress[];
    }
    if (!tableMissing(error)) throw new Error(error.message);
    mode = 'device';
  }
  const all = readLocal<ModuleProgress>(LOCAL_PROGRESS);
  return userIds ? all.filter((r) => userIds.includes(r.user_id)) : all;
}

export async function saveProgress(row: Omit<ModuleProgress, 'updated_at'>): Promise<void> {
  const full = { ...row, updated_at: new Date().toISOString() };
  if (mode === 'database') {
    const { error } = await db.from('training_progress').upsert(full, { onConflict: 'user_id,module_id,version' });
    if (error) throw new Error(error.message);
    return;
  }
  const all = readLocal<ModuleProgress>(LOCAL_PROGRESS).filter(
    (r) => !(r.user_id === row.user_id && r.module_id === row.module_id && r.version === row.version),
  );
  writeLocal(LOCAL_PROGRESS, [...all, full]);
}

export async function loadResponsibilities(): Promise<ResponsibilityRow[] | null> {
  if (mode !== 'device') {
    const { data, error } = await db.from('training_responsibilities').select('profile_id, responsibility');
    if (!error) {
      mode = 'database';
      return (data ?? []) as ResponsibilityRow[];
    }
    if (!tableMissing(error)) throw new Error(error.message);
    mode = 'device';
  }
  const local = localStorage.getItem(LOCAL_RESP);
  return local === null ? null : readLocal<ResponsibilityRow>(LOCAL_RESP);
}

export async function setResponsibility(profileId: string, r: Responsibility, on: boolean, current: ResponsibilityRow[]): Promise<ResponsibilityRow[]> {
  const next = current.filter((x) => !(x.profile_id === profileId && x.responsibility === r));
  if (on) next.push({ profile_id: profileId, responsibility: r });
  if (mode === 'database') {
    const { error } = on
      ? await db.from('training_responsibilities').insert({ profile_id: profileId, responsibility: r })
      : await db.from('training_responsibilities').delete().eq('profile_id', profileId).eq('responsibility', r);
    if (error) throw new Error(error.message);
  } else {
    writeLocal(LOCAL_RESP, next);
  }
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
 * A person's responsibilities: what was set for them, or, when nothing was,
 * what their access implies. Every admin bills; anyone carrying clients, and
 * every case manager, does casework. Superadmins are never assigned training.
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

/** The modules a person must pass, current versions only. */
export function assignedModules(resp: Responsibility[]) {
  const ids = new Set(resp.flatMap((r) => MODULES_FOR[r]));
  return MODULES.filter((m) => ids.has(m.id));
}

/** Whether a person's progress covers a module's current version. */
export function isPassed(progress: ModuleProgress[], userId: string, moduleId: string, version: number): boolean {
  return progress.some((r) => r.user_id === userId && r.module_id === moduleId && r.version === version && !!r.passed_at);
}
