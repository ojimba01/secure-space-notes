// Stands in for '@/integrations/supabase/client' while the Help guide
// screenshots are taken: the real app, signed in as a made-up person, over
// made-up data (./seed.ts). Nothing here talks to the real database.
//
// Sign in as the case manager with ?as=staff (remembered for the tab), or as
// the administrator by default. ?signedout shows the sign-in page.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { makeFrom, type Tables } from './query';
import { ADMIN, STAFF, TEST, seed } from './seed';

const params = new URLSearchParams(window.location.search);
if (params.get('as')) sessionStorage.setItem('helpShotsAs', params.get('as')!);
if (params.has('signedout')) sessionStorage.setItem('helpShotsSignedOut', '1');
const asWho = sessionStorage.getItem('helpShotsAs');
const who = asWho === 'staff' ? STAFF : asWho === 'test' ? TEST : ADMIN;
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

const user = { id: who.user, email: who === STAFF ? 'taylor.brooks@example.org' : who === TEST ? 'test.user@example.org' : 'jordan.price@example.org', user_metadata: {}, app_metadata: {}, aud: 'authenticated', created_at: '' };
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
// latest reminder to the current case manager since the last attempt counts.
const currentCallReminder = (clientId: string) => {
  const c: any = db.clients.find((x: any) => x.id === clientId);
  if (!c) return null;
  const lastCall = (db.intake_calls ?? []).filter((x: any) => x.client_id === clientId).map((x: any) => x.called_at).sort().pop() ?? '';
  return (db.notifications ?? [])
    .filter((n: any) => n.kind === 'call_reminder' && n.client_id === clientId && n.recipient_id === c.assigned_employee_id && n.created_at > lastCall && n.created_at > (c.intake_call_assigned_at ?? ''))
    .sort((x: any, y: any) => y.created_at.localeCompare(x.created_at))[0] ?? null;
};
const profileName = (id: string) => {
  const p: any = db.profiles.find((x: any) => x.id === id);
  return p ? `${p.first_name} ${p.last_name}` : '';
};

const rpcs: Record<string, (args: any) => any> = {
  call_reminder_status: ({ p_client_ids }: any) =>
    (p_client_ids as string[]).flatMap((id) => {
      const n: any = currentCallReminder(id);
      return n ? [{ client_id: id, sent_at: n.created_at, sent_by: profileName(n.actor_id) }] : [];
    }),
  send_call_reminder: ({ p_client_id }: any) => {
    const existing: any = currentCallReminder(p_client_id);
    if (existing) return existing.created_at;
    const c: any = db.clients.find((x: any) => x.id === p_client_id);
    const created_at = new Date().toISOString();
    db.notifications.push({
      id: `n-${Date.now()}`, recipient_id: c.assigned_employee_id, kind: 'call_reminder',
      title: `${profileName(who.profile)} asked you to call ${c.first_name} ${c.last_name} again`,
      body: 'Last attempt.', client_id: c.id, client_form_id: null, actor_id: who.profile, created_at, read_at: null, details: null,
    } as never);
    return created_at;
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

// Training runs against a real copy of the training SQL in the dev server
// (../trainingServer.mjs), shared by every tab, as devices share the database.
const TRAINING_TABLES = new Set(['training_lock_log', 'training_progress', 'training_settings', 'training_responsibilities', 'training_attempts', 'training_modules']);
const TRAINING_RPCS = new Set(['set_training_lock', 'approve_training_scoring', 'start_training_exercise', 'submit_training_exercise', 'save_training_position', 'training_cleared', 'training_assigned_modules']);
const training = async (route: string, payload: Record<string, unknown>) => {
  try {
    const res = await fetch(`/__training/${route}`, { method: 'POST', body: JSON.stringify({ user: who.user, ...payload }) });
    return await res.json();
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : 'Network error' } };
  }
};
/** Reads a training table from the server, then filters it like any other mock table. */
function trainingFrom(table: string) {
  const chain: [string, any[]][] = [];
  const builder: any = new Proxy({}, {
    get(_t, key: string) {
      if (key === 'then') {
        return (res: any, rej: any) =>
          training('table', { table })
            .then((r: any) => {
              if (r.error) return { data: null, error: r.error };
              let q: any = makeFrom({ [table]: r.data } as Tables, () => {})(table);
              for (const [k, a] of chain) q = q[k](...a);
              return q;
            })
            .then(res, rej);
      }
      return (...a: any[]) => {
        chain.push([key, a]);
        return builder;
      };
    },
  });
  return builder;
}
const baseFrom = makeFrom(db, log);
/** Files uploaded this visit, so a picture just attached can be shown. */
const uploads = new Map<string, string>();
(window as any).__helpUploads = uploads;

export const supabase: any = {
  from: (table: string) => (TRAINING_TABLES.has(table) ? trainingFrom(table) : baseFrom(table)),
  // Thenable, with range() for calls the app reads a page at a time.
  rpc: (name: string, args: any) => {
    if (TRAINING_RPCS.has(name)) return training('rpc', { fn: name, args });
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
    // A made-up failed renewal, for showing a sign-in that has ended.
    refreshSession: () =>
      Promise.resolve((globalThis as any).__helpRefreshFails
        ? { data: { session: null }, error: { message: 'Refresh failed' } }
        : { data: { session }, error: null }),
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
      upload: (path: string, blob: Blob) => {
        uploads.set(`${bucket}/${path}`, URL.createObjectURL(blob));
        return Promise.resolve({ data: { path }, error: null });
      },
      createSignedUrl: (path: string) =>
        Promise.resolve({
          data: {
            signedUrl:
              uploads.get(`${bucket}/${path}`) ??
              (bucket === 'signatures' || bucket === 'support-attachments' ? signaturePng(path) : 'about:blank'),
          },
          error: null,
        }),
      getPublicUrl: () => ({ data: { publicUrl: 'about:blank' } }),
      list: () => Promise.resolve({ data: [], error: null }),
      remove: () => Promise.resolve({ data: [], error: null }),
    }),
  },
  functions: {
    invoke: (name: string, opts?: { body?: any }) =>
      name === 'availity' ? availityDemo(opts?.body ?? {})
        : name === 'availity-mailbox' ? mailboxDemo(opts?.body ?? {})
        : Promise.resolve({ data: null, error: null }),
  },
  channel: () => {
    const ch: any = { on: () => ch, subscribe: () => ch, unsubscribe: () => {} };
    return ch;
  },
  removeChannel: () => {},
};

// The availity edge function in test-data mode: the same calls, answered by
// Availity's public demo server (made-up data). The page asks for
// /__availity_demo__/..., which the capture script passes on to
// https://build.api.availity.com/demo.
const AVAILITY_ACTIONS: Record<string, { method: 'GET' | 'POST'; path: string; query?: string[] }> = {
  coverageSubmit: { method: 'POST', path: '/api/v1/coverages' },
  coverageGet: { method: 'GET', path: '/api/v1/coverages/{identifier}' },
  claimSubmit: { method: 'POST', path: '/api/v1/claims' },
  claimGet: { method: 'GET', path: '/api/v1/claims', query: ['identifier', 'type', 'payerIdentifier'] },
  statusSearch: { method: 'POST', path: '/api/v1/claim-status/summarySearch' },
  statusResult: { method: 'GET', path: '/api/v1/claim-status/summarySearch', query: ['identifier'] },
  checkSearch: { method: 'POST', path: '/api/v1/remittance/checks/search' },
  checkDetails: { method: 'POST', path: '/api/v1/remittance/checks/details' },
};

async function availityDemo(input: { action?: string; body?: unknown; params?: Record<string, string>; scenario?: string }) {
  if (input.action === 'mode') return { data: { mode: 'demo' }, error: null };
  const a = AVAILITY_ACTIONS[input.action ?? ''];
  if (!a) return { data: null, error: new Error('Unknown action') };
  const params = input.params ?? {};
  const path = a.path.replace('{identifier}', encodeURIComponent(params.identifier ?? ''));
  const qs = new URLSearchParams();
  for (const k of a.query ?? []) if (params[k]) qs.append(k, params[k]);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (input.scenario) headers['x-scenario-id'] = input.scenario;
  const res = await fetch(`/__availity_demo__${path}${qs.size ? `?${qs}` : ''}`, {
    method: a.method, headers, body: a.method === 'POST' ? JSON.stringify(input.body ?? {}) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* keep text */ }
  return { data: { status: res.status, body, mode: 'demo' }, error: null };
}

// The availity-mailbox edge function over a made-up mailbox. Off unless the
// page address has ?mailbox=live or ?mailbox=read, so the usual screenshots
// show the download path.
const MAILBOX_FILES: Record<string, string> = {
  'EXAMPLE_20261229050000.EBT': 'AVAILITY ELECTRONIC BATCH REPORT (MADE-UP)\n\nBATCH 000000101   RECEIVED 12/29/2026\nCLAIM SAMPLEP0101   ACCEPTED\n',
  'EXAMPLE_835_20261228.txt': [
    'ISA*00*          *00*          *ZZ*030240928      *ZZ*99999          *261229*0500*^*00501*000000101*0*P*:~',
    'GS*HP*030240928*99999*20261229*0500*101*X*005010X221A1~', 'ST*835*0001~',
    'BPR*I*412.50*C*ACH*CCP*01*999999999*DA*123456*1234567890**01*999999999*DA*654321*20261228~',
    'TRN*1*EFT0001234*1234567890~', 'N1*PR*EXAMPLE HEALTH PLAN~', 'LX*1~',
    'CLP*SAMPLEP0101*1*412.50*412.50**MC*PAYER0001~', 'NM1*QC*1*ORTEGA*LUIS****MI*000111222333~',
    'SVC*HC:H0044:U5*412.50*412.50**1~', 'DTM*472*20261101~', 'SE*10*0001~', 'GE*1*101~', 'IEA*1*000000101~',
  ].join('\n'),
};
async function mailboxDemo(input: { action?: string; name?: string; fileName?: string }) {
  const mode = new URLSearchParams(location.search).get('mailbox');
  if (input.action === 'status') {
    const m = mode === 'live' || mode === 'read' || mode === 'test' ? mode : 'off';
    return { data: { mode: m, ready: m !== 'off', problem: m === 'off' ? 'Sending files to Availity is turned off.' : null }, error: null };
  }
  if (input.action === 'list') {
    return { data: { mode, files: Object.entries(MAILBOX_FILES).map(([name, text], i) => ({ name, size: text.length, modified: new Date(Date.UTC(2026, 11, 29 - i, 10)).toISOString() })) }, error: null };
  }
  if (input.action === 'get') return { data: { name: input.name, text: MAILBOX_FILES[input.name ?? ''] ?? '' }, error: null };
  if (input.action === 'send') return { data: { sent: true, fileName: input.fileName, mode }, error: null };
  return { data: null, error: null };
}
