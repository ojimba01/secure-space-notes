// Electronic visit verification (EVV).
//
// Start visit on arrival, End visit on leaving. The database records each time
// from its own clock and, when the person allows it, where the phone was
// (supabase/migrations/20261210120000_visit_verification.sql). The location is
// asked for only at those two presses, never tracked in between.
import { supabase } from '@/integrations/supabase/client';
import { isPracticing } from '@/lib/practiceMode';

export interface Visit {
  id: string;
  client_id: string;
  employee_id: string;
  event_id: string | null;
  started_at: string;
  start_lat: number | null;
  start_lng: number | null;
  start_accuracy_m: number | null;
  ended_at: string | null;
  end_lat: number | null;
  end_lng: number | null;
  end_accuracy_m: number | null;
  state_status: 'not_sent' | 'sent' | 'accepted' | 'rejected';
}

export interface Position {
  lat: number;
  lng: number;
  accuracy: number;
}

/** Newer than the generated types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Fired on window whenever a visit starts or ends, so every screen refreshes. */
export const VISIT_EVENT = 'visit:changed';
const changed = () => window.dispatchEvent(new Event(VISIT_EVENT));

/** Where the phone is now, or null when the person declines or it cannot tell. */
export function currentPosition(timeoutMs = 10000): Promise<Position | null> {
  // Practice never asks the device where it is: the visit is recorded as if
  // location were unavailable, which is what the training shows.
  if (isPracticing()) return Promise.resolve(null);
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

export async function startVisit(clientId: string, eventId: string | null): Promise<{ visit: Visit; located: boolean }> {
  const pos = await currentPosition();
  const { data, error } = await db.rpc('start_visit', {
    _client_id: clientId,
    _event_id: eventId,
    _lat: pos?.lat ?? null,
    _lng: pos?.lng ?? null,
    _accuracy: pos?.accuracy ?? null,
  });
  if (error) throw new Error(error.message);
  changed();
  return { visit: data as Visit, located: !!pos };
}

export async function endVisit(visitId: string): Promise<{ visit: Visit; located: boolean }> {
  const pos = await currentPosition();
  const { data, error } = await db.rpc('end_visit', {
    _visit_id: visitId,
    _lat: pos?.lat ?? null,
    _lng: pos?.lng ?? null,
    _accuracy: pos?.accuracy ?? null,
  });
  if (error) throw new Error(error.message);
  changed();
  return { visit: data as Visit, located: !!pos };
}

/** The person's visit in progress, with the client's name. */
export async function loadOpenVisit(profileId: string): Promise<(Visit & { client_name: string }) | null> {
  const { data } = await db
    .from('visit_verifications')
    .select('*, clients(first_name, last_name)')
    .eq('employee_id', profileId)
    .is('ended_at', null)
    .maybeSingle();
  if (!data) return null;
  const c = data.clients as { first_name?: string; last_name?: string } | null;
  return { ...(data as Visit), client_name: `${c?.first_name ?? ''} ${c?.last_name ?? ''}`.trim() };
}

/** Visits started between two days (inclusive), newest first. */
export async function loadVisits(fromDay: string, toDay: string): Promise<Visit[]> {
  const to = new Date(`${toDay}T00:00:00`);
  to.setDate(to.getDate() + 1);
  const { data, error } = await db
    .from('visit_verifications')
    .select('*')
    .gte('started_at', new Date(`${fromDay}T00:00:00`).toISOString())
    .lt('started_at', to.toISOString())
    .order('started_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Visit[];
}

/** Metres between two points. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "1 h 05 min", "12 min". */
export function durationLabel(fromIso: string, toIso: string | null, now = Date.now()): string {
  const ms = (toIso ? new Date(toIso).getTime() : now) - new Date(fromIso).getTime();
  const min = Math.max(0, Math.round(ms / 60000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

/** Visits as a spreadsheet, one row per visit. */
export function visitsCsv(
  visits: Visit[],
  names: { client: (id: string) => string; staff: (id: string) => string; memberId: (id: string) => string },
): string {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [
    ['Client', 'Member ID', 'Case manager', 'Start', 'End', 'Minutes', 'Start latitude', 'Start longitude', 'End latitude', 'End longitude'],
    ...visits.map((v) => [
      names.client(v.client_id),
      names.memberId(v.client_id),
      names.staff(v.employee_id),
      new Date(v.started_at).toLocaleString('en-US'),
      v.ended_at ? new Date(v.ended_at).toLocaleString('en-US') : '',
      v.ended_at ? Math.round((new Date(v.ended_at).getTime() - new Date(v.started_at).getTime()) / 60000) : '',
      v.start_lat, v.start_lng, v.end_lat, v.end_lng,
    ]),
  ];
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}
