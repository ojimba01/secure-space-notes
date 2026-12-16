// What a person did in practice, as facts sent to the database for grading.
//
// These are plain facts about the made-up records (the date saved, the
// contact method, whether Start visit was pressed), never a verdict. The
// database compares them with the answer key, which the browser never sees.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Tables } from '@/lib/practice/query';
import type { ReviewField } from './modules';
import { PRACTICE } from '@/lib/practice/scenarios';
import { daysToFinalDeadline } from '@/lib/billing';

const rows = (db: Tables, table: string) => (db[table] ?? []) as any[];

/** The calendar entry each practice client's exercise starts from. */
const EVENT_FOR: Record<string, string | undefined> = {
  casey: 'practice-event-casey',
  riley: 'practice-event-today',
  sam: 'practice-event-past',
  robin: 'practice-event-robin',
};

export interface EvidenceContext {
  db: Tables;
  traineeProfileId: string;
  /** Set by the exercise's own Training only buttons. */
  marks: Record<string, string>;
  scenario: Record<string, unknown>;
}

export function contactEvidence(c: EvidenceContext) {
  const key = String(c.scenario.client ?? '');
  const clientId = (PRACTICE as Record<string, string>)[key];
  const contact = rows(c.db, 'client_contacts').filter((r) => r.client_id === clientId).at(-1);
  const njhmis = contact ? rows(c.db, 'njhmis_progress_notes').find((r) => r.contact_id === contact.id) : undefined;
  const visits = rows(c.db, 'visit_verifications').filter((v) => v.client_id === clientId);
  const eventId = EVENT_FOR[key];
  return {
    contact: {
      saved: !!contact,
      date: contact?.contact_date ?? null,
      method: contact?.modality ?? null,
      duration: contact?.duration_minutes ?? null,
      has_note: !!contact?.notes,
      made_by_self: !!contact && contact.employee_id === c.traineeProfileId,
      face_to_face: njhmis ? njhmis.face_to_face : null,
      njhmis_duration: njhmis?.duration_minutes ?? null,
    },
    schedule_done: !!eventId && rows(c.db, 'calendar_events').find((e) => e.id === eventId)?.status === 'completed',
    visit: { started: visits.length > 0, ended: visits.some((v) => !!v.ended_at) },
  };
}

export function billingEvidence(c: EvidenceContext) {
  const claim = rows(c.db, 'billing_cycles').find((r) => r.id === 'practice-claim');
  return {
    member_id_filled: !!rows(c.db, 'clients').find((r) => r.id === PRACTICE.jordan)?.member_id,
    // The Training only button closes once the claim is marked as billed, so a
    // mark always came first.
    availity_before_billed: !!c.marks.availity,
    billing_status: claim?.billing_status ?? null,
    payment_status: claim?.payment_status ?? null,
    in_window: !!claim && daysToFinalDeadline(claim) >= 0,
  };
}

export const EVIDENCE = { contact: contactEvidence, billing: billingEvidence } as const;

/** Put an answer at a dotted path: setPath({}, 'items.3', 'correct') → { items: { 3: 'correct' } }. */
export function setPath(target: Record<string, any>, path: string, value: unknown): Record<string, any> {
  const parts = path.split('.');
  const out = structuredClone(target);
  let at: Record<string, any> = out;
  for (const p of parts.slice(0, -1)) {
    at[p] = at[p] && typeof at[p] === 'object' ? at[p] : {};
    at = at[p];
  }
  at[parts[parts.length - 1]] = value;
  return out;
}

export function getPath(source: Record<string, any>, path: string): unknown {
  return path.split('.').reduce<any>((at, p) => (at == null ? undefined : at[p]), source);
}

/** Whether a review field is shown, given the answers so far. */
export function fieldShown(f: ReviewField, answers: Record<string, any>): boolean {
  if (!f.showWhen) return true;
  const v = getPath(answers, f.showWhen.path);
  return typeof v === 'string' && !f.showWhen.notIn.includes(v);
}

/** Remove answers to fields that are no longer shown, so they are not sent for grading. */
export function dropHidden(answers: Record<string, any>, fields: ReviewField[]): Record<string, any> {
  let out = answers;
  for (const f of fields) {
    if (fieldShown(f, out) || getPath(out, f.path) === undefined) continue;
    const parts = f.path.split('.');
    out = structuredClone(out);
    const parent = getPath(out, parts.slice(0, -1).join('.')) as Record<string, any> | undefined;
    if (parent) delete parent[parts[parts.length - 1]];
  }
  return out;
}
