// One live check of what Availity Extend can do for each of our MCOs.
//
// Runs once, with the production keys (AVAILITY_LIVE_CLIENT_ID and
// AVAILITY_LIVE_CLIENT_SECRET), whatever AVAILITY_MODE says, so the rest of
// the site stays on the sandbox. It takes no input.
//
// 1. Payer List (free, no client data): the routes Availity lists for Horizon
//    NJ Health 22326, UnitedHealthcare Community Plan NJ 86047, Wellpoint
//    WLPNT and Aetna Better Health NJ 46320.
// 2. One eligibility (270) request per MCO, for the open client with a member
//    ID and date of birth who was added first. That sends one real client's
//    name, member ID and date of birth to Availity per MCO.
//
// The answer holds only the routes, the coverage state, Availity's status and
// its messages: no names, member IDs or birth dates. Each call is written to
// availity_requests without bodies, and a second run is refused once a
// liveCheck row exists. It has no sign-in check (verify_jwt = false) so it can
// be started from outside the app. Delete it once the check has run.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BASE, TOKEN_URL, token } from '../_shared/availity.ts';

const PAYERS: { mco: string; payerId: string }[] = [
  { mco: 'Horizon', payerId: '22326' },
  { mco: 'UnitedHealthcare', payerId: '86047' },
  { mco: 'Wellpoint', payerId: 'WLPNT' },
  { mco: 'Aetna', payerId: '46320' },
];
const NOBODY = '00000000-0000-0000-0000-000000000000';
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b, null, 2), { status, headers: { 'Content-Type': 'application/json' } });
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '');
const clean = (s: unknown) => String(s ?? '').trim();
const STATE_CODE: Record<string, string> = { 'alabama': 'AL', 'alaska': 'AK', 'arizona': 'AZ', 'arkansas': 'AR', 'california': 'CA', 'colorado': 'CO', 'connecticut': 'CT', 'delaware': 'DE', 'district of columbia': 'DC', 'florida': 'FL', 'georgia': 'GA', 'hawaii': 'HI', 'idaho': 'ID', 'illinois': 'IL', 'indiana': 'IN', 'iowa': 'IA', 'kansas': 'KS', 'kentucky': 'KY', 'louisiana': 'LA', 'maine': 'ME', 'maryland': 'MD', 'massachusetts': 'MA', 'michigan': 'MI', 'minnesota': 'MN', 'mississippi': 'MS', 'missouri': 'MO', 'montana': 'MT', 'nebraska': 'NE', 'nevada': 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', 'ohio': 'OH', 'oklahoma': 'OK', 'oregon': 'OR', 'pennsylvania': 'PA', 'puerto rico': 'PR', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', 'tennessee': 'TN', 'texas': 'TX', 'utah': 'UT', 'vermont': 'VT', 'virginia': 'VA', 'washington': 'WA', 'west virginia': 'WV', 'wisconsin': 'WI', 'wyoming': 'WY' };
/** "New Jersey" or "nj" → "NJ"; anything else that is not two letters → "". */
function stateCode(s: string | null | undefined): string {
  const t = (s ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  return STATE_CODE[t.toLowerCase().replace(/\s+/g, ' ')] ?? '';
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { count } = await db.from('availity_requests').select('id', { count: 'exact', head: true }).eq('action', 'liveCheck2');
  if ((count ?? 0) > 0) return json({ error: 'The live check has already run. Nothing was sent.' }, 409);
  if (!Deno.env.get('AVAILITY_LIVE_CLIENT_ID') || !Deno.env.get('AVAILITY_LIVE_CLIENT_SECRET')) {
    return json({ error: 'AVAILITY_LIVE_CLIENT_ID and AVAILITY_LIVE_CLIENT_SECRET are not set. Nothing was sent.' }, 412);
  }
  const audit = (action: string, http_status: number, trace_id: string | null = null) =>
    db.from('availity_requests').insert({ user_id: NOBODY, action, mode: 'standard', http_status, trace_id }).then(() => undefined, () => undefined);
  await audit('liveCheck2', 0);

  let bearer: string;
  try {
    bearer = await token('standard');
  } catch (e) {
    return json({ error: (e as Error).message, tokenUrl: TOKEN_URL }, 502);
  }
  const call = async (action: string, method: 'GET' | 'POST', path: string, body?: unknown) => {
    const res = await fetch(`${BASE.standard}${path}`, {
      method,
      headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let out: any = null;
    try { out = JSON.parse(text); } catch { out = { text: text.slice(0, 300) }; }
    await audit(action, res.status, res.headers.get('x-availity-trace-id') ?? out?.traceIds?.AVAILITY_TRACE_ID ?? null);
    return { status: res.status, body: out };
  };
  const messages = (b: any): string[] =>
    [...(b?.errors ?? []), ...(b?.validationMessages ?? [])].map((m: any) => clean(m?.errorMessage ?? m?.message ?? m)).filter(Boolean);

  const { data: settingsRow } = await db.from('compliance_settings').select('value').eq('key', 'availity_provider').maybeSingle();
  const s: any = settingsRow?.value ?? {};

  const results = [];
  for (const p of PAYERS) {
    const list = await call('payerList', 'GET', `/api/v1/payer-list?limit=50&payerIdentifier=${encodeURIComponent(p.payerId)}`);
    const routes = (list.body?.payers ?? []).flatMap((payer: any) =>
      (payer.processingRoutes ?? []).map((r: any) => ({
        payer: payer.name, transaction: r.transactionDescription, mode: r.submissionMode, availability: r.availability,
        enrollmentRequired: r.enrollmentRequired,
      })));

    const { data: client } = await db.from('clients')
      .select('first_name,last_name,member_id,date_of_birth')
      .eq('insurance', p.mco).or('status.is.null,status.neq.closed').not('member_id', 'is', null).not('date_of_birth', 'is', null)
      .order('created_at', { ascending: true }).limit(1).maybeSingle();
    let eligibility: Record<string, unknown> = { state: 'not sent', reason: 'No open client with a member ID and date of birth.' };
    if (client && clean(client.member_id)) {
      const request: Record<string, unknown> = {
        payerIdentifier: p.payerId, providerNpi: digits(s.providerNpi), providerLastName: clean(s.providerName),
        providerType: 'Professional', memberIdentifier: clean(client.member_id), patientFirstName: clean(client.first_name),
        patientLastName: clean(client.last_name), patientBirthDate: String(client.date_of_birth).slice(0, 10),
        subscriberRelationshipCode: '18', asOfDate: today, serviceTypes: ['30'],
      };
      if (digits(s.providerEin).length === 9) request.providerTaxIdentifier = digits(s.providerEin);
      if (clean(s.city)) request.providerCity = clean(s.city);
      if (stateCode(s.state)) request.providerState = stateCode(s.state);
      if (digits(s.zip)) request.providerZipCode = digits(s.zip);

      const sent = await call('coverageSubmit', 'POST', '/api/v1/coverages', request);
      let last = sent;
      const id = sent.body?.identifier;
      for (let i = 0; id && sent.status < 300 && i < 5 && !['4', '19'].includes(String(last.body?.statusCode)); i++) {
        await new Promise((r) => setTimeout(r, 2000));
        last = await call('coverageGet', 'GET', `/api/v1/coverages/${encodeURIComponent(id)}`);
      }
      const plans = (last.body?.plans ?? []).map((pl: any) => ({ status: pl.status, statusCode: pl.statusCode, planName: pl.planName }));
      const code = String(last.body?.statusCode ?? '');
      eligibility = {
        httpStatus: sent.status,
        availityStatus: last.body?.status ?? null,
        statusCode: code || null,
        state: plans.some((x: any) => String(x.statusCode) === '1') ? 'active'
          : plans.some((x: any) => String(x.statusCode) === '6') ? 'inactive'
          : code === '19' || sent.status >= 400 ? 'error or not found' : code === '4' ? 'complete, no plan' : 'still waiting',
        plans,
        payerName: last.body?.payer?.name ?? null,
        messages: messages(last.body).concat(last === sent ? [] : messages(sent.body)),
      };
    }
    results.push({ mco: p.mco, payerId: p.payerId, payerListStatus: list.status, routes, eligibility });
  }
  return json({ ran: new Date().toISOString(), results });
});
