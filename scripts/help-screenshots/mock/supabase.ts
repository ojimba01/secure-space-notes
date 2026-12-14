// Stands in for '@/integrations/supabase/client' while the Help guide
// screenshots are taken: the real app, signed in as a made-up person, over
// made-up data (./seed.ts). Nothing here talks to the real database.
//
// Sign in as the case manager with ?as=staff (remembered for the tab), or as
// the administrator by default. ?signedout shows the sign-in page.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { makeFrom, type Tables } from './query';
import { ADMIN, STAFF, seed } from './seed';

const params = new URLSearchParams(window.location.search);
if (params.get('as')) sessionStorage.setItem('helpShotsAs', params.get('as')!);
if (params.has('signedout')) sessionStorage.setItem('helpShotsSignedOut', '1');
const who = sessionStorage.getItem('helpShotsAs') === 'staff' ? STAFF : ADMIN;
const signedOut = sessionStorage.getItem('helpShotsSignedOut') === '1';

const db: Tables = seed();
// ?reminders=0 leaves out the touchpoint reminders that pop up on Clients,
// for the rest of the tab.
if (params.get('reminders') === '0') sessionStorage.setItem('helpShotsNoReminders', '1');
if (sessionStorage.getItem('helpShotsNoReminders') === '1') db.touchpoint_reminders = [];
// The admin tours start by themselves and would cover every screenshot, so
// they count as finished unless the tab was opened with ?tours=1.
if (params.get('tours')) sessionStorage.setItem('helpShotsTours', params.get('tours')!);
if (sessionStorage.getItem('helpShotsTours') !== '1') {
  for (const feature of ['dashboard-tour', 'billing-tour', 'revenue-tour', 'billing-simplified']) {
    for (const user_id of ['u-admin', 'u-staff']) {
      db.feature_views.push({ user_id, feature, notified_at: new Date().toISOString(), first_seen_at: new Date().toISOString() });
    }
  }
}
(window as any).__helpDb = db;
const log = (m: string) => console.debug('[mock]', m);

const user = { id: who.user, email: who === STAFF ? 'taylor.brooks@example.org' : 'jordan.price@example.org', user_metadata: {}, app_metadata: {}, aud: 'authenticated', created_at: '' };
const session = signedOut ? null : { user, access_token: 'mock', refresh_token: 'mock', expires_in: 3600, token_type: 'bearer' };

/** The blank template each saved form opens as. */
const FORM_TEMPLATE: Record<string, string> = {
  'Client Intake': '/form-templates/client-intake.pdf',
  'Initial Assessment (IAT)': '/form-templates/initial-assessment-tool.pdf',
  'Level of Need (LON)': '/form-templates/level-of-need-assessment-tool.pdf',
  'Housing Stabilization Plan (HSP)': '/form-templates/housing-stabilization-plan.pdf',
};

const blankPdf = () =>
  new Blob(
    ['%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'],
    { type: 'application/pdf' },
  );

/** A handwritten-looking signature, so saved signatures have something to show. */
const signaturePng = (path: string) => {
  const text = path.endsWith('sig-2.png') ? 'TB' : 'Taylor Brooks';
  const font = 'italic 600 64px "Brush Script MT", "Segoe Script", cursive';
  const c = document.createElement('canvas');
  const m = c.getContext('2d')!;
  m.font = font;
  // Cropped close to the ink, as a saved signature is.
  c.width = Math.ceil(m.measureText(text).width) + 8;
  c.height = 76;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1e3a8a';
  g.font = font;
  g.textBaseline = 'middle';
  g.fillText(text, 4, 40);
  return c.toDataURL('image/png');
};
const dataUrlBlob = (url: string) => {
  const bin = atob(url.split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
};

// Call reminders, by the same rule as docs/call-reminders-migration.sql: the
// latest reminder to the current case manager, after the last attempt and the
// last assignment.
const currentReminder = (clientId: string) => {
  const c: any = db.clients.find((x: any) => x.id === clientId);
  if (!c?.assigned_employee_id) return null;
  const after = [
    ...(db as any).intake_calls.filter((k: any) => k.client_id === clientId).map((k: any) => k.called_at),
    c.intake_call_assigned_at ?? '',
  ].reduce((m: string, d: string) => (d > m ? d : m), '');
  return (db as any).notifications
    .filter((n: any) => n.kind === 'call_reminder' && n.client_id === clientId && n.recipient_id === c.assigned_employee_id && n.created_at > after)
    .sort((x: any, y: any) => y.created_at.localeCompare(x.created_at))[0] ?? null;
};
const profileName = (id: string) => {
  const p: any = db.profiles.find((x: any) => x.id === id);
  return p ? `${p.first_name} ${p.last_name}` : '';
};

const rpcs: Record<string, (args: any) => any> = {
  call_reminder_status: ({ p_client_ids }: any) =>
    p_client_ids
      .map((id: string) => ({ id, n: currentReminder(id) }))
      .filter((x: any) => x.n)
      .map((x: any) => ({ client_id: x.id, sent_at: x.n.created_at, sent_by: profileName(x.n.actor_id) })),
  send_call_reminder: ({ p_client_id }: any) => {
    const existing = currentReminder(p_client_id);
    if (existing) return existing.created_at;
    const c: any = db.clients.find((x: any) => x.id === p_client_id);
    const last = (db as any).intake_calls.filter((k: any) => k.client_id === p_client_id).sort((x: any, y: any) => y.called_at.localeCompare(x.called_at))[0];
    const row = {
      id: `n-${Date.now()}`, recipient_id: c.assigned_employee_id, kind: 'call_reminder', client_id: p_client_id, client_form_id: null, actor_id: who.profile,
      title: `${profileName(who.profile)} asked you to call ${c.first_name} ${c.last_name}${last ? ' again' : ''}`,
      body: last ? `Last attempt ${new Date(last.called_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.` : 'No attempt recorded yet.',
      details: null, created_at: new Date().toISOString(), read_at: null,
    };
    (db as any).notifications.push(row);
    return row.created_at;
  },
  can_view_staff_activity: (args: any) => (args?._user_id ?? who.user) === ADMIN.user || (args?._user_id && db.staff_activity_viewers?.some((v: any) => v.user_id === args._user_id)),
  staff_activity_people: () => db.profiles.filter((p) => p.id !== ADMIN.profile && p.active !== false),
  staff_activity_client_names: ({ _ids }: any) => db.clients.filter((c) => _ids.includes(c.id)).map((c) => ({ id: c.id, name: `${c.first_name} ${c.last_name}` })),
  staff_activity_changes: () => [],
  start_staff_activity: () => null,
  start_visit: ({ _client_id, _event_id, _lat, _lng, _accuracy }: any) => {
    const row = { id: `vv-${Date.now()}`, client_id: _client_id, employee_id: who.profile, event_id: _event_id ?? null, started_at: new Date().toISOString(), start_lat: _lat, start_lng: _lng, start_accuracy_m: _accuracy, ended_at: null, end_lat: null, end_lng: null, end_accuracy_m: null, state_status: 'not_sent', created_at: new Date().toISOString() };
    (db as any).visit_verifications.push(row);
    return row;
  },
  end_visit: ({ _visit_id, _lat, _lng, _accuracy }: any) => {
    const row = (db as any).visit_verifications.find((v: any) => v.id === _visit_id);
    Object.assign(row, { ended_at: new Date().toISOString(), end_lat: _lat, end_lng: _lng, end_accuracy_m: _accuracy });
    return row;
  },
};

export const supabase: any = {
  from: makeFrom(db, log),
  // Thenable, with range() for calls the app reads a page at a time.
  rpc: (name: string, args: any) => {
    const result = (a?: number, b?: number) => {
      const data = rpcs[name] ? rpcs[name](args) : null;
      return { data: Array.isArray(data) && a != null ? data.slice(a, (b ?? a) + 1) : data, error: null };
    };
    const call: any = Promise.resolve(result());
    call.range = (a: number, b: number) => Promise.resolve(result(a, b));
    return call;
  },
  auth: {
    getSession: () => Promise.resolve({ data: { session }, error: null }),
    getUser: () => Promise.resolve({ data: { user: session ? user : null }, error: null }),
    onAuthStateChange: (cb: any) => {
      setTimeout(() => cb(session ? 'SIGNED_IN' : 'SIGNED_OUT', session), 0);
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signInWithPassword: () => Promise.resolve({ data: { session }, error: null }),
    signOut: () => Promise.resolve({ error: null }),
    signUp: () => Promise.resolve({ data: {}, error: null }),
    resetPasswordForEmail: () => Promise.resolve({ data: {}, error: null }),
    updateUser: () => Promise.resolve({ data: {}, error: null }),
  },
  storage: {
    from: (bucket: string) => ({
      download: async (path: string) => {
        if (bucket === 'signatures') return { data: dataUrlBlob(signaturePng(path)), error: null };
        // A saved form opens as its blank template, so it can be read and edited.
        const form = (db.client_forms ?? []).find((f: any) => f.file_path === path);
        const template = form && FORM_TEMPLATE[form.form_type as string];
        if (template) {
          const res = await fetch(template);
          if (res.ok) return { data: await res.blob(), error: null };
        }
        return { data: blankPdf(), error: null };
      },
      upload: () => Promise.resolve({ data: { path: 'x' }, error: null }),
      createSignedUrl: (path: string) =>
        Promise.resolve({ data: { signedUrl: bucket === 'signatures' || bucket === 'support-attachments' ? signaturePng(path) : 'about:blank' }, error: null }),
      getPublicUrl: () => ({ data: { publicUrl: 'about:blank' } }),
      list: () => Promise.resolve({ data: [], error: null }),
      remove: () => Promise.resolve({ data: [], error: null }),
    }),
  },
  functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
  channel: () => {
    const ch: any = { on: () => ch, subscribe: () => ch, unsubscribe: () => {} };
    return ch;
  },
  removeChannel: () => {},
};
