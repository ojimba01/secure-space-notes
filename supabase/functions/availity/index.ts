// Availity's API (Availity Extend), called on behalf of Billing.
//
// The browser never holds Availity's credentials: it sends the request it
// built (src/lib/availityApi.ts) here, and this function adds the token and
// forwards it to one of a fixed list of Availity endpoints. Admins and
// superadmins only, checked against user_roles in the database.
//
// Settings (Supabase function secrets):
//   AVAILITY_MODE           demo (default) | sandbox | standard
//   AVAILITY_CLIENT_ID      sandbox or standard credential
//   AVAILITY_CLIENT_SECRET
//
// demo     Availity's mock server. No credentials, no real data. The app sends
//          a fixed test scenario with each call so the answers are predictable.
// sandbox  Availity's sandbox scenarios with the sandbox credential. Mock data.
// standard Real payers and real member data. Needs the signed Availity
//          agreement, and runs only under the HIPAA BAA that covers this
//          project's database and functions.
//
// Each call is written to availity_requests when that table exists (see
// docs/proposals/NOT-APPLIED-availity.sql): who, which endpoint, the HTTP
// status and Availity's trace ID. Request and response bodies are not stored,
// because they carry member details.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

type Mode = 'demo' | 'sandbox' | 'standard';

const API_HOST = 'https://build.api.availity.com';
const TOKEN_URL = 'https://avlogin.availity.com/oauth/v1/token';
const BASE: Record<Mode, string> = {
  demo: `${API_HOST}/demo`,
  sandbox: `${API_HOST}/sandbox`,
  standard: API_HOST,
};

/** The only calls this function makes. Anything else is refused. */
const ACTIONS: Record<string, { method: 'GET' | 'POST'; path: string; query?: string[] }> = {
  payerList: { method: 'GET', path: '/api/v1/payer-list', query: ['payerIdentifier', 'transactionType', 'submissionMode', 'offset', 'limit'] },
  coverageSubmit: { method: 'POST', path: '/api/v1/coverages' },
  coverageGet: { method: 'GET', path: '/api/v1/coverages/{identifier}' },
  claimValidate: { method: 'POST', path: '/api/v1/payment-accuracy/x12/edits' },
  claimSubmit: { method: 'POST', path: '/api/v1/claims' },
  claimGet: { method: 'GET', path: '/api/v1/claims', query: ['identifier', 'type', 'payerIdentifier'] },
  statusSearch: { method: 'POST', path: '/api/v1/claim-status/summarySearch' },
  statusResult: { method: 'GET', path: '/api/v1/claim-status/summarySearch', query: ['identifier', 'offset', 'limit'] },
  statusDetail: { method: 'POST', path: '/api/v1/claim-status/detailSearch' },
  statusDetailResult: { method: 'GET', path: '/api/v1/claim-status/detailSearch', query: ['identifier', 'offset', 'limit'] },
  checkSearch: { method: 'POST', path: '/api/v1/remittance/checks/search' },
  checkDetails: { method: 'POST', path: '/api/v1/remittance/checks/details' },
  remitClaimSearch: { method: 'POST', path: '/api/v1/remittance/claims/search' },
  remitClaimDetails: { method: 'POST', path: '/api/v1/remittance/claims/details' },
};

function mode(): Mode {
  const m = (Deno.env.get('AVAILITY_MODE') ?? 'demo').trim().toLowerCase();
  return m === 'sandbox' || m === 'standard' ? m : 'demo';
}

let cached: { token: string; until: number } | null = null;

/** A bearer token, reused until a minute before it expires (Availity's last 15 minutes). */
async function token(): Promise<string> {
  if (cached && Date.now() < cached.until) return cached.token;
  const id = Deno.env.get('AVAILITY_CLIENT_ID');
  const secret = Deno.env.get('AVAILITY_CLIENT_SECRET');
  if (!id || !secret) throw new Error('Availity credentials are not set.');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'auth_extend_m2m' }),
  });
  if (!res.ok) throw new Error(res.status === 401 ? 'Availity refused the Client ID or Client Secret.' : `Availity sign-in failed (${res.status}).`);
  const body = await res.json();
  const life = Number(body.expires_in) || 900;
  cached = { token: body.access_token, until: Date.now() + Math.max(life - 60, 30) * 1000 };
  return cached.token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: who } = await asCaller.auth.getUser();
  if (!who?.user) return json({ error: 'Sign in again.' }, 401);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: roleRows } = await admin.from('user_roles').select('role').eq('user_id', who.user.id);
  const roles = new Set((roleRows ?? []).map((r: { role: string }) => r.role));
  if (!roles.has('admin') && !roles.has('superadmin')) return json({ error: 'Only admins can use Availity.' }, 403);

  let input: { action?: string; body?: unknown; params?: Record<string, string>; scenario?: string };
  try {
    input = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const current = mode();
  if (input.action === 'mode') return json({ mode: current });

  const action = ACTIONS[input.action ?? ''];
  if (!action) return json({ error: 'Unknown action' }, 400);

  const params = input.params ?? {};
  let path = action.path;
  if (path.includes('{identifier}')) {
    const id = String(params.identifier ?? '');
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(id)) return json({ error: 'Bad identifier' }, 400);
    path = path.replace('{identifier}', encodeURIComponent(id));
  }
  const qs = new URLSearchParams();
  for (const k of action.query ?? []) if (params[k] !== undefined && params[k] !== '') qs.append(k, String(params[k]));
  const target = `${BASE[current]}${path}${qs.size ? `?${qs}` : ''}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (action.method === 'POST') headers['Content-Type'] = 'application/json';
  if (current === 'demo') {
    // The mock server answers by scenario; only its listed names are passed on.
    if (input.scenario && /^[0-9]{3}_[a-z0-9_]{1,60}$/.test(input.scenario)) headers['x-scenario-id'] = input.scenario;
  } else {
    try {
      headers.Authorization = `Bearer ${await token()}`;
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Availity sign-in failed.', mode: current }, 502);
    }
  }

  let status = 0;
  let body: unknown = null;
  let trace: string | null = null;
  try {
    const res = await fetch(target, {
      method: action.method,
      headers,
      body: action.method === 'POST' ? JSON.stringify(input.body ?? {}) : undefined,
    });
    status = res.status;
    if (res.status === 401 && current !== 'demo') cached = null;
    const text = await res.text();
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    const b = body as Record<string, any> | null;
    trace = res.headers.get('x-availity-trace-id') ?? b?.traceIds?.AVAILITY_TRACE_ID ?? b?.identifier ?? null;
  } catch (err) {
    return json({ error: 'Could not reach Availity.', detail: err instanceof Error ? err.message : String(err), mode: current }, 502);
  }

  // The audit row. Missing table: skipped, the call still answers.
  await admin.from('availity_requests').insert({
    user_id: who.user.id, action: input.action, mode: current, http_status: status, trace_id: trace,
  }).then(() => undefined, () => undefined);

  return json({ status, body, mode: current });
});
