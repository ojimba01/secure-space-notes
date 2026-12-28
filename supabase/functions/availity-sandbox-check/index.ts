// Runs Availity's sandbox scenarios and answers with what Availity said.
//
// Works only while AVAILITY_MODE is sandbox; in any other mode it refuses and
// calls nothing. It takes no input: every request is a fixed one built from
// the test members, payers and NPI that Availity's sandbox page lists
// (Michael Smith MBR1001 at Evergreen Choice Health EGCH01, Availity Clinic
// NPI 2154879631, and so on). No client data is read or sent, and nothing is
// written. The answers are Availity's made-up sandbox data.
//
// It has no sign-in check (verify_jwt = false in supabase/config.toml) so the
// run can be started from outside the app. Delete it once the sandbox run is
// done, before AVAILITY_MODE is set to standard.
import { BASE, mode, token } from '../_shared/availity.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const NPI = '2154879631';
const TIN = '000000001';
const PROVIDER = 'Availity Clinic';

/** Dates for searches: the last year, inside Availity's two-year limit. */
const today = new Date().toISOString().slice(0, 10);
const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
const threeYearsAgo = new Date(Date.now() - 3 * 365 * 864e5).toISOString().slice(0, 10);

const coverage = (memberIdentifier: string, payerIdentifier: string, first: string, last: string, npi = NPI) => ({
  payerIdentifier, providerNpi: npi, providerTaxIdentifier: TIN, providerLastName: PROVIDER, providerType: 'Professional',
  memberIdentifier, patientFirstName: first, patientLastName: last, patientBirthDate: '1980-01-01',
  subscriberRelationshipCode: '18', asOfDate: today, serviceTypes: ['30'],
});

const claim = (memberIdentifier: string, first: string, last: string, control: string) => ({
  claim: {
    patient: { lastName: last, firstName: first, birthDate: '1980-01-01', genderCode: 'U', subscriberRelationshipCode: '18' },
    subscriber: { memberIdentifier },
    billingProvider: {
      lastName: PROVIDER, npi: NPI, taxIdentifier: { ein: TIN }, addressLine1: '1 Test Street', city: 'Jacksonville',
      stateCode: 'FL', zipCode: '32256', countryCode: 'US',
    },
    payer: { identifier: 'EGCH01', claimFilingIndicatorCode: 'MC', responsibilitySequenceCode: 'P' },
    claimInformation: {
      controlNumber: control, placeOfServiceCode: '12', frequencyTypeCode: '1', benefitsAssignmentCertification: 'Y',
      providerAcceptAssignmentCode: 'A', informationReleaseCode: 'Y', providerSignatureOnFile: 'Y',
      diagnoses: [{ code: 'Z59.00' }],
      serviceLines: [{
        procedureCode: 'H0044', modifierCode1: 'U5', amount: '320.00', quantity: '1', quantityTypeCode: 'UN',
        fromDate: yearAgo, toDate: yearAgo, placeOfServiceCode: '12', diagnosisCodePointer1: 'Z59.00',
      }],
    },
    submitter: {},
  },
  type: 'PC', customerIdentifier: '0', payerIdentifier: 'EGCH01',
});

const detail = (payerIdentifier: string, claimNumber: string, memberIdentifier: string) => ({
  payerIdentifier, requestType: 'CLAIM_NUMBER', claimNumber, memberIdentifier, providerNpi: NPI, providerTaxIdentifier: TIN,
});

const checks = (payerIdentifier: string, extra: Record<string, unknown> = {}) => ({
  checkDateFrom: yearAgo, checkDateTo: today, organizationIdentifier: TIN, taxIdentifier: TIN, npi: NPI, payerIdentifier, ...extra,
});

interface Step { method: 'GET' | 'POST'; path: string; body?: unknown; poll?: 'coverage' | 'query' }
interface Scenario { name: string; expect: string; steps: Step[] }

const SCENARIOS: Scenario[] = [
  { name: 'Payer list: who takes 270 by API', expect: 'Payers listed', steps: [{ method: 'GET', path: '/api/v1/payer-list?transactionType=270&submissionMode=API' }] },
  { name: 'Active coverage', expect: 'Active coverage', steps: [{ method: 'POST', path: '/api/v1/coverages', body: coverage('MBR1001', 'EGCH01', 'Michael', 'Smith'), poll: 'coverage' }] },
  { name: 'Inactive coverage', expect: 'Coverage not active (status 6)', steps: [{ method: 'POST', path: '/api/v1/coverages', body: coverage('MBR1002', 'BPHP01', 'Sarah', 'Johnson'), poll: 'coverage' }] },
  { name: 'Member not found', expect: 'Member not found', steps: [{ method: 'POST', path: '/api/v1/coverages', body: coverage('NOTFOUND-1001', 'NSBP01', 'Unknown', 'Unknown'), poll: 'coverage' }] },
  { name: 'Invalid provider', expect: 'Rejected for the provider', steps: [{ method: 'POST', path: '/api/v1/coverages', body: coverage('MBR1001', 'EGCH01', 'Michael', 'Smith', '1234500000') }] },
  { name: 'Submit claim', expect: 'Received by Availity', steps: [{ method: 'POST', path: '/api/v1/claims', body: claim('MBR1001', 'Michael', 'Smith', 'MS1001TEST') }] },
  { name: 'Duplicate claim', expect: 'Rejected as a duplicate', steps: [{ method: 'POST', path: '/api/v1/claims', body: claim('MBR1008', 'Karen', 'Diaz', 'KD1008TEST') }] },
  { name: 'Claim status: paid', expect: 'Finalized, paid', steps: [{ method: 'POST', path: '/api/v1/claim-status/detailSearch', body: detail('EGCH01', 'CLM100201', 'MBR1001'), poll: 'query' }] },
  { name: 'Claim status: in review', expect: 'Pending, in review', steps: [{ method: 'POST', path: '/api/v1/claim-status/detailSearch', body: detail('NSBP01', 'CLMREVIEW1002', 'MBR1007'), poll: 'query' }] },
  { name: 'Claim status: rejected', expect: 'Rejected at payer', steps: [{ method: 'POST', path: '/api/v1/claim-status/detailSearch', body: detail('HVH001', 'CLMREJECT', 'MBR1018'), poll: 'query' }] },
  { name: 'Claim status: duplicate', expect: 'Duplicate claim', steps: [{ method: 'POST', path: '/api/v1/claim-status/detailSearch', body: detail('EGCH01', 'CLMDUP100201', 'MBR1008'), poll: 'query' }] },
  { name: 'Claim status: not found', expect: 'No claim found', steps: [{ method: 'POST', path: '/api/v1/claim-status/detailSearch', body: detail('SCB001', 'CLMNOTFOUND', 'MBR1017'), poll: 'query' }] },
  {
    name: 'Claim status: search by member', expect: 'Several claims', steps: [{
      method: 'POST', path: '/api/v1/claim-status/summarySearch', poll: 'query',
      body: { payerIdentifier: 'EGCH01', requestType: 'MEMBER_ID', memberIdentifier: 'MBR1001', providerNpi: NPI, providerTaxIdentifier: TIN, fromDate: yearAgo, toDate: today },
    }],
  },
  { name: 'Payments: check search', expect: 'Payments found', steps: [{ method: 'POST', path: '/api/v1/remittance/checks/search', body: checks('EGCH01') }] },
  { name: 'Payments: none found', expect: 'Empty result', steps: [{ method: 'POST', path: '/api/v1/remittance/checks/search', body: checks('SCB001') }] },
  { name: 'Payments: no start date', expect: '400 validation error', steps: [{ method: 'POST', path: '/api/v1/remittance/checks/search', body: { ...checks('EGCH01'), checkDateFrom: undefined } }] },
  { name: 'Payments: over two years', expect: '400 validation error', steps: [{ method: 'POST', path: '/api/v1/remittance/checks/search', body: checks('EGCH01', { checkDateFrom: threeYearsAgo }) }] },
  { name: 'Payments: claim lookup', expect: 'Claim found', steps: [{ method: 'POST', path: '/api/v1/remittance/claims/search', body: checks('HVH001', { claimNumber: 'CLM200301' }) }] },
  { name: 'Payments: payee not authorized', expect: '401', steps: [{ method: 'POST', path: '/api/v1/remittance/claims/search', body: { ...checks('EGCH01'), organizationIdentifier: '999999999', taxIdentifier: '999999999' } }] },
];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: 'GET' | 'POST', path: string, body?: unknown) {
  const res = await fetch(`${BASE.sandbox}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, Accept: 'application/json', ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: res.status, body: parsed as Record<string, any> | string | null };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (mode() !== 'sandbox') return Response.json({ error: 'Runs only while AVAILITY_MODE is sandbox.' }, { status: 403, headers: cors });

  const only = new URL(req.url).searchParams.get('only');
  const results = [];
  for (const s of SCENARIOS) {
    if (only && !s.name.toLowerCase().includes(only.toLowerCase())) continue;
    const calls = [];
    try {
      for (const step of s.steps) {
        let r = await call(step.method, step.path, step.body);
        calls.push({ method: step.method, path: step.path, status: r.status, body: r.body });
        const id = typeof r.body === 'object' && r.body ? r.body.identifier : null;
        if (step.poll && id && (r.status === 202 || (step.poll === 'coverage' && (r.body as any)?.statusCode === '0'))) {
          const next = step.poll === 'coverage'
            ? `/api/v1/coverages/${encodeURIComponent(id)}`
            : `${step.path}?identifier=${encodeURIComponent(id)}`;
          for (let i = 0, delay = 1500; i < 4; i++, delay *= 2) {
            await wait(delay);
            r = await call('GET', next);
            calls.push({ method: 'GET', path: next, status: r.status, body: r.body });
            if (r.status !== 202 && (r.body as any)?.statusCode !== '0') break;
          }
        }
      }
    } catch (err) {
      calls.push({ error: err instanceof Error ? err.message : String(err) });
    }
    results.push({ name: s.name, expect: s.expect, calls });
  }
  return Response.json({ mode: 'sandbox', ran: new Date().toISOString(), results }, { headers: cors });
});
