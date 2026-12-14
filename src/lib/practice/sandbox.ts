// The training sandbox: the real screens, over made-up records kept only in
// this browser tab.
//
// While a training exercise runs, every read and write the app makes through
// the database client goes to an in-memory copy of a few tables seeded for
// that exercise (./scenarios.ts) instead of the live database. Server
// functions are answered here too, so nothing reaches the AI wording, email,
// Availity or NJHMIS, and Start visit never asks the device for its location
// (src/lib/visits.ts). The exercise reads the same copy to check the work.
//
// A few things stay real because they are about the person, not the agency's
// work: who they are (user_roles), Support, and their own training progress.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { makeFrom, newId, type Tables } from './query';

/** Tables that keep using the live database during training. */
export const SANDBOX_PASSTHROUGH = new Set([
  'user_roles',
  // Announcements the person has seen, so none is shown again or lost.
  'feature_views',
  'support_tickets',
  'support_ticket_messages',
  'training_progress',
  'training_responsibilities',
  'training_attempts',
  'training_settings',
  'training_modules',
]);
/**
 * Database functions that keep using the live database during training: the
 * ones that start, grade and save training. They read and write only training
 * tables, never client records.
 */
export const TRAINING_RPCS = new Set([
  'start_training_exercise',
  'submit_training_exercise',
  'save_training_position',
  'training_assigned_modules',
  'training_cleared',
]);
/** Server functions that still run during training. */
export const SANDBOX_PASSTHROUGH_FUNCTIONS = new Set(['support-notify']);
/** Storage buckets that stay real during training. */
export const SANDBOX_PASSTHROUGH_BUCKETS = new Set(['support-attachments']);

export interface Trainee {
  userId: string;
  profileId: string;
  firstName: string;
  lastName: string;
  email: string | null;
}

let db: Tables | null = null;
let trainee: Trainee | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
/** Screens that hold a visit or a list refresh when the records are swapped. */
const swapped = () => {
  changed();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('visit:changed'));
};

export const isSandboxActive = (): boolean => db !== null;
/** Sent by a practice-only button on a real screen; detail is the mark's id. */
export const TRAINING_MARK = 'training:mark';
/** The made-up records, for an exercise's checks. Null when no exercise runs. */
export const sandboxTables = (): Tables | null => db;
export const sandboxTrainee = (): Trainee | null => trainee;

/** Start an exercise on a fresh copy of its records. */
export function startSandbox(who: Trainee, tables: Tables): void {
  trainee = who;
  db = tables;
  swapped();
}

/** End the exercise. Its records are dropped. */
export function stopSandbox(): void {
  db = null;
  trainee = null;
  swapped();
}

/** Told after every write, so a check can run again. */
export function onSandboxChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const blankPdf = () =>
  new Blob(
    ['%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'],
    { type: 'application/pdf' },
  );

/** The database functions the practised screens call, answered over the copy. */
const rpcs: Record<string, (args: any) => any> = {
  start_visit: ({ _client_id, _event_id, _lat, _lng, _accuracy }: any) => {
    const row = {
      id: newId(), client_id: _client_id, employee_id: trainee?.profileId, event_id: _event_id ?? null,
      started_at: new Date().toISOString(), start_lat: _lat, start_lng: _lng, start_accuracy_m: _accuracy,
      ended_at: null, end_lat: null, end_lng: null, end_accuracy_m: null, state_status: 'not_sent',
      created_at: new Date().toISOString(),
    };
    (db!.visit_verifications ??= []).push(row);
    return row;
  },
  end_visit: ({ _visit_id, _lat, _lng, _accuracy }: any) => {
    const row = (db!.visit_verifications ?? []).find((v: any) => v.id === _visit_id);
    if (row) Object.assign(row, { ended_at: new Date().toISOString(), end_lat: _lat, end_lng: _lng, end_accuracy_m: _accuracy });
    return row ?? null;
  },
};

const settle = <T,>(value: T, wrote: boolean) => {
  const p: any = Promise.resolve(value).then((v) => {
    if (wrote) changed();
    return v;
  });
  return p;
};

/** The database client's surface, answered from the copy. */
export const sandboxClient = {
  from(table: string) {
    let wrote = false;
    const builder = makeFrom(db!, () => {
      wrote = true;
    })(table);
    // Tell the exercise once a write has landed; reads change nothing.
    const then = builder.then.bind(builder);
    builder.then = (res: any, rej: any) =>
      then((v: any) => {
        if (wrote) changed();
        return v;
      }).then(res, rej);
    return builder;
  },
  rpc(name: string, args: any) {
    const data = rpcs[name] ? rpcs[name](args) : null;
    const call: any = settle({ data, error: null }, !!rpcs[name]);
    call.range = () => settle({ data, error: null }, false);
    call.maybeSingle = () => call;
    call.single = () => call;
    return call;
  },
  storage(bucket: string) {
    void bucket;
    return {
      download: async () => ({ data: blankPdf(), error: null }),
      upload: async () => ({ data: { path: `practice/${newId()}` }, error: null }),
      update: async () => ({ data: { path: 'practice' }, error: null }),
      remove: async () => ({ data: [], error: null }),
      move: async () => ({ data: null, error: null }),
      copy: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: 'about:blank' }, error: null }),
      createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: 'about:blank' })), error: null }),
      getPublicUrl: () => ({ data: { publicUrl: 'about:blank' } }),
    };
  },
  invoke(name: string) {
    void name;
    return Promise.resolve({ data: null, error: { message: 'Not available in practice.' } });
  },
  channel() {
    const ch: any = { __sandbox: true, on: () => ch, subscribe: () => ch, unsubscribe: () => Promise.resolve('ok'), send: () => Promise.resolve('ok') };
    return ch;
  },
};
