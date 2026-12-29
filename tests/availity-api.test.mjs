// Requests the app sends to Availity's API, and how it reads the answers.
// The answers are Availity's own demo responses (tests/fixtures/availity),
// recorded from its mock server; all names in them are Availity's test data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export * from './src/lib/availityApi'; export * from './src/lib/remittance/read'; export * from './src/lib/remittance/match'; export * from './src/lib/claimFile837'; export * from './src/lib/mcoRoutes'; export * from './supabase/functions/_shared/mailbox'; export * from './src/lib/remittance/x12'; export { replyFileKind, canSend, mailboxWarning } from './src/lib/availityMailbox';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  alias: { '@': `${process.cwd()}/src` },
  plugins: [{
    name: 'no-supabase',
    setup(b) {
      b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {};', loader: 'js' }));
    },
  }],
});
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const fx = (name) => JSON.parse(readFileSync(`tests/fixtures/availity/${name}.json`, 'utf8'));

// A made-up agency and client.
const settings = {
  organization: 'Example Housing Services', providerName: 'Example Housing Services', contactName: 'Billing Office',
  specialtyCode: '251E00000X', providerNpi: '1234567893', providerEin: '12-3456789',
  addressLine1: '1 Main Street', city: 'Trenton', state: 'NJ', zip: '08608', phone: '(609) 555-0100', fax: '',
  defaultModifier: 'U5', payersEligibility: {}, payersClaims: {},
  customerIdentifier: '99999', payerIdsApi: { Aetna: 'TESTAETNA' },
};
const client = {
  first_name: 'Pat', last_name: 'Sample', member_id: '000111222333', date_of_birth: '1980-02-03',
  address: null, insurance: 'Aetna', level_of_need: 'Low Level',
};
const selected = {
  cycle: {
    id: 'c1', client_id: 'x', cycle_number: 2, phase: 'active', cycle_start: '2026-09-01', cycle_end: '2026-09-30',
    billed_amount: 320, paid_amount: 0, billing_status: 'Not Billed', payment_status: 'Unpaid',
    claim_number: null, submitted_date: null, paid_date: null, is_auto_generated: true, notes: null,
  },
  deadline: '2027-03-30', daysLeft: 92, billable: true, priorAuthNumber: '#UM85730060', modifier: null,
};

test('the eligibility request uses the payer ID, Case Management and the relationship code', () => {
  const { body, missing } = m.coverageRequest({ client, settings, gender: 'Female', relationship: 'Self', asOfDate: '2026-12-28' });
  assert.deepEqual(missing, []);
  assert.equal(body.payerIdentifier, 'TESTAETNA');
  assert.equal(body.providerNpi, '1234567893');
  assert.equal(body.providerTaxIdentifier, '123456789');
  assert.deepEqual(body.serviceTypes, ['CQ']);
  assert.equal(body.subscriberRelationshipCode, '18');
  assert.equal(body.patientGender, 'Female');
  assert.equal(body.asOfDate, '2026-12-28');
});

test('the eligibility request names what is missing instead of guessing', () => {
  const { body, missing } = m.coverageRequest({
    client: { ...client, insurance: 'Fidelis', member_id: '' }, settings: { ...settings, providerNpi: '123' },
    gender: '', relationship: 'Self',
  });
  assert.equal(body, null);
  assert.deepEqual(missing, ['Availity payer ID for Fidelis', 'Agency NPI (10 digits)', 'Member ID']);
});

test('a professional claim carries H0044, place of service 12, Medicaid and the authorization', () => {
  const { body, missing } = m.claimRequest({ client, settings, gender: 'Female', relationship: 'Self', selected, diagnosisCode: 'Z5900' });
  assert.deepEqual(missing, []);
  assert.equal(body.type, 'PC');
  assert.equal(body.customerIdentifier, '99999');
  assert.equal(body.payerIdentifier, 'TESTAETNA');
  const c = body.claim;
  assert.equal(c.patient.genderCode, 'F');
  assert.equal(c.payer.claimFilingIndicatorCode, 'MC');
  assert.equal(c.claimInformation.controlNumber, 'PS000111222333');
  assert.equal(c.claimInformation.placeOfServiceCode, '12');
  assert.equal(c.claimInformation.priorAuthorizationNumber, 'UM85730060');
  assert.deepEqual(c.claimInformation.diagnoses, [{ code: 'Z59.00' }]);
  const line = c.claimInformation.serviceLines[0];
  assert.equal(line.procedureCode, 'H0044');
  assert.equal(line.modifierCode1, 'U5');
  assert.equal(line.amount, '320.00');
  assert.equal(line.fromDate, '2026-09-01');
  assert.equal(line.toDate, '2026-09-30');
  assert.equal(line.diagnosisCodePointer1, 'Z59.00');
  assert.equal(c.billingProvider.taxIdentifier.ein, '123456789');
  assert.equal(c.billingProvider.contactInformation.methods.phone, '6095550100');
});

test('a claim is not built without gender, a billable code or the customer ID', () => {
  const { body, missing } = m.claimRequest({
    client, settings: { ...settings, customerIdentifier: '' }, gender: '', relationship: 'Self', selected, diagnosisCode: 'Z590',
  });
  assert.equal(body, null);
  assert.ok(missing.includes('Availity customer ID'));
  assert.ok(missing.includes('Gender'));
  assert.ok(missing.includes('Z590 is a category, not a billable diagnosis code'));
});

test('a claim past the six-month window is not built', () => {
  const { missing } = m.claimRequest({ client, settings, gender: 'Male', relationship: 'Self', selected: { ...selected, billable: false }, diagnosisCode: 'Z5900' });
  assert.ok(missing.includes('Billing period is past the six-month window'));
});

test('coverage answers: active, inactive, waiting and refused', () => {
  const ok = fx('coverage-post-200_success');
  assert.equal(m.summarizeCoverage(ok.status, ok.response, 'MBR000000001').state, 'active');
  const off = fx('coverage-post-200_inactive');
  assert.equal(m.summarizeCoverage(off.status, off.response).state, 'inactive');
  const wait = fx('coverage-post-202_accepted');
  assert.equal(m.summarizeCoverage(wait.status, wait.response).state, 'pending');
  const npi = fx('coverage-post-400_invalid_npi');
  const s = m.summarizeCoverage(npi.status, npi.response);
  assert.equal(s.state, 'error');
  assert.ok(s.messages.length > 0);
});

test('coverage flags a member ID the payer answers differently', () => {
  const ok = fx('coverage-post-200_success');
  assert.equal(m.summarizeCoverage(ok.status, ok.response, 'OTHER1').memberIdChanged, 'MBR000000001');
});

test('claim submission answers: received, rejected, duplicate, unavailable', () => {
  const ok = fx('claim-post-200_professional_claim');
  const r = m.summarizeSubmission(ok.status, ok.response);
  assert.equal(r.state, 'received');
  assert.equal(r.transactionId, '550e8400-e29b-41d4-a716-446655440001');
  const bad = fx('claim-post-400_bad_request');
  const b = m.summarizeSubmission(bad.status, bad.response);
  assert.equal(b.state, 'rejected');
  assert.deepEqual(b.messages, ['claim.patient.lastName is required.', 'claim.billingProvider.npi is required.']);
  const dup = fx('claim-get-400_duplicate_claim');
  assert.equal(m.summarizeSubmission(dup.status, dup.response).state, 'duplicate');
  const down = fx('claim-post-503_service_unavailable');
  assert.equal(m.summarizeSubmission(down.status, down.response).state, 'unavailable');
});

test('claim status: waiting, finalized with amounts, none found, expired', () => {
  const wait = fx('status-summary-post-202');
  const w = m.summarizeStatus(wait.status, wait.response);
  assert.equal(w.pending, true);
  assert.equal(w.identifier, '550e8400-e29b-41d4-a716-446655440001');
  const ok = fx('status-summary-get-200_success');
  const s = m.summarizeStatus(ok.status, ok.response);
  assert.equal(s.items.length, 2);
  assert.equal(s.items[0].status, 'Finalized · Accepted for processing');
  assert.equal(s.items[0].billed, 500);
  assert.equal(s.items[0].paid, 420);
  assert.equal(m.statusForPeriod(s.items, '2026-01-01', '2026-01-30').length, 2);
  assert.equal(m.statusForPeriod(s.items, '2026-02-01', '2026-02-28').length, 0);
  const none = fx('status-summary-get-200_no_claims_found');
  assert.equal(m.summarizeStatus(none.status, none.response).items.length, 0);
  const gone = fx('status-summary-get-410_request_expired');
  assert.equal(m.summarizeStatus(gone.status, gone.response).expired, true);
});

test('claim detail status reads the single claim', () => {
  const d = fx('status-detail-get-200_success');
  const s = m.summarizeStatus(d.status, d.response);
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].paid, 69.99);
});

test('the check search refuses more than two years and lists each payment once', () => {
  assert.ok(m.checkSearchRequest({ settings, from: '2024-01-01', to: '2026-06-01' }).missing.includes('Check dates span more than two years'));
  assert.deepEqual(m.checkSearchRequest({ settings, from: '2026-01-01', to: '2026-12-28' }).missing, []);
  const ok = fx('remit-checks-search-200_success');
  const s = m.summarizeCheckSearch(ok.status, ok.response);
  assert.equal(s.checks.length, 1);
  assert.equal(s.checks[0].checkNumber, 'EFT3256976450');
  assert.equal(s.checks[0].amount, 1500);
  const none = fx('remit-checks-search-200_empty');
  assert.equal(m.summarizeCheckSearch(none.status, none.response).checks.length, 0);
  const denied = fx('remit-checks-search-401_tax_id_not_associated');
  assert.ok(m.summarizeCheckSearch(denied.status, denied.response).messages.length > 0);
});

test('an 835 from Availity becomes the same review queue as a remittance PDF', () => {
  const d = fx('remit-check-details-200_success');
  const r = m.remittanceFromCheck(d.response);
  assert.equal(r.paymentNumber, 'EFT3256976450');
  assert.equal(r.paymentAmount, 150000);
  assert.equal(r.claims.length, 1);
  const c = r.claims[0];
  assert.equal(c.memberId, 'MBR000000001');
  assert.equal(c.claimNumber, 'ACC-2024-78901');
  const l = c.lines[0];
  assert.equal(l.serviceStart, '2024-01-01');
  assert.equal(l.charged, 15000);
  assert.equal(l.paid, 10000);
  assert.equal(l.claimAdjustment, 10000);
  assert.deepEqual(l.reasonCodes, ['CO45']);
  assert.equal(l.procedure, 'HC:99213:MOD1:MOD2');
  // One claim of the 54 on the payment is in the demo answer, so it cannot balance.
  assert.equal(m.reconcile(r).balanced, false);
});

test('Availity payment lines match on member ID and service start, never on name', () => {
  const d = fx('remit-check-details-200_success');
  const r = m.remittanceFromCheck(d.response);
  const clients = [{ id: 'k1', first_name: 'Someone', last_name: 'Else', member_id: 'MBR000000001' }];
  const cycles = [{ id: 'p1', client_id: 'k1', cycle_number: 1, cycle_start: '2024-01-01', cycle_end: '2024-01-30', claim_number: 'ACC-2024-78901', payment_status: 'Unpaid', paid_amount: 0 }];
  const match = m.matchRemittance(r, clients, cycles).get(r.claims[0].lines[0].id);
  assert.equal(match.state, 'matched');
  assert.equal(match.cycle.id, 'p1');
  assert.ok(!match.flags.includes('The claim number differs from the one on the billing period.'));
  assert.equal(m.suggestOutcome(r.claims[0].lines[0], match), 'partial');
});

test('error bodies become plain sentences', () => {
  assert.deepEqual(m.errorMessages({ userMessage: 'Required field is missing', developerMessage: 'x' }), ['Required field is missing']);
  assert.deepEqual(m.errorMessages(null), []);
});

test('agency state is sent as a two-letter code', () => {
  assert.equal(m.stateCode('New Jersey'), 'NJ');
  assert.equal(m.stateCode('nj'), 'NJ');
  assert.equal(m.stateCode('Jersey'), '');
});

test('client address splits into street, city, state and ZIP, or is refused', () => {
  assert.deepEqual(m.parseAddress('12 Elm Street, Trenton, NJ 08608'), { line1: '12 Elm Street', city: 'Trenton', state: 'NJ', zip: '08608' });
  assert.deepEqual(m.parseAddress('12 Elm Street, Trenton NJ 08608-1234'), { line1: '12 Elm Street', city: 'Trenton', state: 'NJ', zip: '086081234' });
  assert.equal(m.parseAddress('12 Elm Street Trenton NJ 08608'), null);
  assert.equal(m.parseAddress('Trenton'), null);
  assert.equal(m.parseAddress(null), null);
});

test('routes by MCO: eligibility and claim status, and payer IDs from the live Payer List', () => {
  assert.equal(m.routeFor('Horizon').eligibility, 'api');
  assert.equal(m.routeFor('Wellpoint').claimStatus, 'api');
  assert.equal(m.routeFor('Aetna').eligibility, 'availity');
  assert.equal(m.routeFor('Aetna').claimStatus, 'api');
  assert.equal(m.routeFor('UnitedHealthcare').eligibility, 'uhc');
  assert.equal(m.routeFor('unitedhealthcare').payerId, '86047');
  assert.equal(m.routeFor('Fidelis'), null);
  assert.equal(m.payerIdFor({ ...settings, payerIdsApi: {} }, 'Horizon'), '22326');
});

test('837P claim file: envelope, one claim, counts that match', () => {
  const { body, missing } = m.claimRequest({ client: { ...client, insurance: 'Horizon' }, settings: { ...settings, payerIdsApi: {} }, gender: 'Female', relationship: 'Self', selected, diagnosisCode: 'Z5900' });
  assert.deepEqual(missing, []);
  const file = m.claimFile837({
    claim: body, payerName: m.routeFor('Horizon').payerName,
    subscriberAddress: m.parseAddress('12 Elm Street, Trenton, NJ 08608'),
    now: new Date('2026-12-29T18:00:00Z'),
  });
  const segs = file.text.trim().split('~\n').map((x) => x.replace(/~$/, '').split('*'));
  const isa = file.text.split('~')[0];
  assert.equal(isa.length, 105, 'ISA is fixed width');
  assert.equal(segs[0][8].trim(), '030240928');
  assert.equal(segs[0][5], 'ZZ');
  assert.equal(segs[0][6], 'AV09311993     ', 'ISA06 per the EDI Connection Guide');
  assert.equal(segs[0][7], '01');
  assert.equal(segs[0][8], '030240928      ');
  const st = segs.findIndex((x) => x[0] === 'ST');
  const se = segs.findIndex((x) => x[0] === 'SE');
  assert.equal(Number(segs[se][1]), se - st + 1, 'SE counts ST through SE');
  assert.equal(segs.at(-1)[2], segs[0][13], 'IEA matches ISA control number');
  const get = (id, q) => segs.find((x) => x[0] === id && (q === undefined || x[1] === q));
  assert.deepEqual(get('NM1', 'PR').slice(-2), ['PI', '22326']);
  assert.deepEqual(get('NM1', 'IL').slice(3, 5), ['SAMPLE', 'PAT']);
  assert.equal(get('CLM')[2], '320.00');
  assert.equal(get('CLM')[5], '12:B:1');
  assert.equal(get('HI')[1], 'ABK:Z5900');
  assert.equal(get('SV1')[1], 'HC:H0044:U5');
  assert.deepEqual(get('DTP', '472'), ['DTP', '472', 'RD8', '20260901-20260930']);
  assert.deepEqual(get('REF', 'G1'), ['REF', 'G1', 'UM85730060']);
  assert.equal(get('DMG')[2], '19800203');
  assert.ok(!/[^\x20-\x7E\n]/.test(file.text), 'plain ASCII only');
});

test('Availity mailbox: off unless set, read only sends nothing, file flag must match the mailbox', () => {
  const env = (o) => (k) => o[k];
  assert.equal(m.mailboxConfig(env({})).mode, 'off');
  assert.match(m.mailboxProblem(m.mailboxConfig(env({}))), /turned off/);
  const read = m.mailboxConfig(env({ AVAILITY_MAILBOX: 'read', AVAILITY_SFTP_USER: 'u', AVAILITY_SFTP_PASSWORD: 'p' }));
  assert.equal(read.host, 'files.availity.com');
  assert.equal(read.port, 22);
  assert.equal(m.mailboxProblem(read), null);
  assert.equal(m.mailboxConfig(env({ AVAILITY_MAILBOX: 'test' })).host, 'qa-ftp.availity.com');
  assert.match(m.mailboxProblem(m.mailboxConfig(env({ AVAILITY_MAILBOX: 'live' }))), /login/);

  const { body } = m.claimRequest({ client: { ...client, insurance: 'Horizon' }, settings: { ...settings, payerIdsApi: {} }, gender: 'Female', relationship: 'Self', selected, diagnosisCode: 'Z5900' });
  const make = (usage) => m.claimFile837({ claim: body, payerName: 'HORIZON NEW JERSEY HEALTH', subscriberAddress: m.parseAddress('12 Elm Street, Trenton, NJ 08608'), usage });
  const prod = make('P'), testFile = make('T');
  assert.equal(m.claimFileProblem(prod.fileName, prod.text, 'live'), null);
  assert.equal(m.claimFileProblem(testFile.fileName, testFile.text, 'test'), null);
  assert.match(m.claimFileProblem(testFile.fileName, testFile.text, 'live'), /test file/);
  assert.match(m.claimFileProblem(prod.fileName, prod.text, 'test'), /test files/);
  assert.match(m.claimFileProblem(prod.fileName, prod.text, 'read'), /turned off/);
  assert.match(m.claimFileProblem('../x.txt', prod.text, 'live'), /file name/);
  assert.match(m.claimFileProblem(prod.fileName, 'hello', 'live'), /Not a claim file/);
  assert.equal(m.safeFileName('a/b'), null);

  assert.equal(m.canSend({ mode: 'read', ready: true, problem: null }), false);
  assert.equal(m.canSend({ mode: 'live', ready: true, problem: null }), true);
  assert.equal(m.mailboxWarning({ mode: 'live', ready: true, problem: null, passwordDaysLeft: 40 }), null);
  assert.match(m.mailboxWarning({ mode: 'live', ready: true, problem: null, passwordDaysLeft: 5 }), /expires in 5 days/);
  assert.match(m.mailboxWarning({ mode: 'live', ready: true, problem: null, passwordDaysLeft: 0 }), /expired/);
  assert.match(m.mailboxWarning({ mode: 'live', ready: false, problem: 'Availity refused the mailbox login.' }), /refused/);
  assert.equal(m.mailboxWarning({ mode: 'off', ready: false, problem: 'off' }), null);
  assert.equal(m.replyFileKind('ABC_20261229.EBT'), 'Batch report');
  assert.equal(m.replyFileKind('x.txt', 'ISA*00*...~ST*835*0001~'), 'Payment (835)');
});

test('835 payment file: payment, claims and lines read like a remittance', () => {
  // A made-up payment: one claim paid in full, one denied.
  const isa = 'ISA*00*          *00*          *ZZ*030240928      *ZZ*99999          *261229*0500*^*00501*000000101*0*P*:~';
  const text = [isa,
    'GS*HP*030240928*99999*20261229*0500*101*X*005010X221A1~', 'ST*835*0001~',
    'BPR*I*412.50*C*ACH*CCP*01*999999999*DA*123456*1234567890**01*999999999*DA*654321*20261228~',
    'TRN*1*EFT0001234*1234567890~', 'N1*PR*EXAMPLE HEALTH PLAN~', 'N1*PE*EXAMPLE HOUSING SERVICES*XX*1234567893~',
    'LX*1~', 'CLP*SAMPLEP0101*1*412.50*412.50**MC*PAYER0001~', 'NM1*QC*1*SAMPLE*PAT****MI*000111222333~',
    'SVC*HC:H0044:U5*412.50*412.50**1~', 'DTM*472*20261101~', 'AMT*B6*412.50~',
    'CLP*SAMPLEP0102*4*412.50*0**MC*PAYER0002~', 'NM1*QC*1*SAMPLE*PAT****MI*000111222333~',
    'SVC*HC:H0044:U5*412.50*0**1~', 'DTM*150*20261201~', 'DTM*151*20261230~', 'CAS*CO*29*412.50~', 'LQ*HE*N211~',
    'SE*20*0001~', 'GE*1*101~', 'IEA*1*000000101~'].join('\n');
  assert.equal(m.isPaymentFile(text), true);
  assert.equal(m.isPaymentFile('ISA*00*' + ' '.repeat(120)), false);
  const [r, ...more] = m.readPaymentFile(text);
  assert.equal(more.length, 0);
  assert.equal(r.payer, 'EXAMPLE HEALTH PLAN');
  assert.equal(r.paymentNumber, 'EFT0001234');
  assert.equal(r.paymentDate, '2026-12-28');
  assert.equal(r.paymentAmount, 41250);
  assert.equal(r.totalPaid, 41250);
  assert.equal(r.claims.length, 2);
  const [paid, denied] = r.claims;
  assert.equal(paid.claimNumber, 'SAMPLEP0101');
  assert.equal(paid.memberId, '000111222333');
  assert.equal(paid.lines[0].procedure, 'HC:H0044:U5');
  assert.equal(paid.lines[0].serviceStart, '2026-11-01');
  assert.equal(paid.lines[0].serviceEnd, '2026-11-01');
  assert.equal(paid.lines[0].confidence, 'high');
  assert.equal(denied.claimType, 'Denied');
  assert.equal(denied.lines[0].paid, 0);
  assert.equal(denied.lines[0].claimAdjustment, 41250);
  assert.deepEqual(denied.lines[0].reasonCodes, ['CO29']);
  assert.deepEqual(denied.lines[0].remarkCodes, ['N211']);
  assert.equal(denied.lines[0].serviceEnd, '2026-12-30');
  assert.equal(denied.lines[0].confidence, 'high');
});
