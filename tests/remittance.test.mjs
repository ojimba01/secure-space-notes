// The payment review reads a remittance into a queue for Billing and changes
// nothing by itself. Tested on a made-up remittance drawn by
// scripts/remittance-sample/make.mjs; no real remittance is kept in the repo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { makeRemittancePdf, sampleSpec } from '../scripts/remittance-sample/make.mjs';

const bundle = await build({
  stdin: {
    contents: `export * from './src/lib/remittance/read'; export * from './src/lib/remittance/match';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  alias: { '@': `${process.cwd()}/src` },
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

async function itemsOf(spec) {
  const bytes = await makeRemittancePdf(spec);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const items = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const c = await (await doc.getPage(n)).getTextContent();
    for (const i of c.items) if (i.str?.trim()) items.push({ page: n, x: i.transform[4], y: i.transform[5], str: i.str });
  }
  await doc.destroy();
  return items;
}

const sample = mod.readRemittance(await itemsOf(sampleSpec()));
const lines = mod.allLines(sample);
const claimOf = (memberId, claimNumber) => sample.claims.find((c) => c.memberId === memberId && (!claimNumber || c.claimNumber === claimNumber));

test('reads the payment, every claim and one line per service period', () => {
  assert.equal(sample.payer, 'Sample Health Plan of New Jersey');
  assert.equal(sample.paymentDate, '2026-12-15');
  assert.equal(sample.paymentNumber, 'SAMPLE0000123');
  assert.equal(sample.paymentAmount, 156800);
  assert.equal(sample.totalPaid, 156800);
  assert.equal(sample.claims.length, 7);
  assert.equal(lines.length, 17);
  assert.deepEqual(sample.problems, []);
  for (const l of lines) assert.equal(l.confidence, 'high', `${l.id}: ${l.problems.join(' ')}`);
});

test('keeps separate service periods and repeated members apart', () => {
  const blake = sample.claims.filter((c) => c.memberId === '900000102');
  assert.equal(blake.length, 2);
  assert.deepEqual(blake.map((c) => c.claimNumber), ['ZZ1000000102', 'ZZ1000000105']);
  assert.deepEqual(blake[0].lines.map((l) => [l.serviceStart, l.serviceEnd]), [
    ['2026-06-22', '2026-07-21'], ['2026-07-22', '2026-08-20'], ['2026-08-21', '2026-10-19'],
  ]);
  assert.equal(blake[0].claimType, 'N54');
});

test('reads an end date printed at the top of the next page', () => {
  const reed = claimOf('900000104');
  const last = reed.lines[reed.lines.length - 1];
  assert.equal(last.serviceStart, '2026-07-17');
  assert.equal(last.serviceEnd, '2026-08-15');
  assert.equal(reed.lines.length, 4);
  assert.deepEqual(reed.problems, []);
});

test('reads amounts, adjustment codes and remark codes', () => {
  const morgan = claimOf('900000103');
  const [late, partial] = morgan.lines;
  assert.equal(late.charged, 32000);
  assert.equal(late.claimAdjustment, -32000);
  assert.equal(late.paid, null);
  assert.deepEqual(late.reasonCodes, ['29']);
  assert.deepEqual(late.remarkCodes, []);
  assert.equal(partial.providerAdjustment, -25600);
  assert.equal(partial.allowed, 6400);
  assert.equal(partial.paid, 6400);
  assert.deepEqual(partial.reasonCodes, ['119']);
  assert.deepEqual(partial.remarkCodes, ['N640']);
  assert.equal(sample.codes.N640, 'Exceeds number/frequency approved/allowed within time period.');
  assert.equal(sample.codes['29'], 'The time limit for filing has expired.');
});

test('paid lines that add up to the payment balance', () => {
  const r = mod.reconcile(sample);
  assert.equal(r.linesPaid, 156800);
  assert.equal(r.difference, 0);
  assert.equal(r.balanced, true);
});

test('a payment amount the lines do not add up to stops every confirmation', async () => {
  const off = mod.readRemittance(await itemsOf({ ...sampleSpec(), paymentAmount: 160000, totalPaid: 160000 }));
  const r = mod.reconcile(off);
  assert.equal(r.balanced, false);
  assert.equal(r.difference, 3200);
  const blockers = mod.confirmBlockers({ outcome: 'paid', cycleId: 'y-1', reason: '' }, 'paid', r.balanced);
  assert.ok(blockers.includes('Resolve the payment total first.'));
});

// ---- matching ---------------------------------------------------------------
const cyc = (id, client_id, start, end, extra = {}) => ({
  id, client_id, cycle_number: 1, cycle_start: start, cycle_end: end, claim_number: null,
  payment_status: 'Unpaid', paid_amount: 0, is_active: true, ...extra,
});
const clients = [
  { id: 'c-quinn', first_name: 'Avery', last_name: 'Quinn', member_id: '900000101' },
  { id: 'c-blake', first_name: 'Jordan', last_name: 'Blake', member_id: '900-000-102' },
  { id: 'c-morgan', first_name: 'Riley', last_name: 'Morgan', member_id: '900000103' },
  { id: 'c-reed', first_name: 'Casey', last_name: 'Reed', member_id: '900000104' },
  { id: 'c-reed2', first_name: 'Casey', last_name: 'Reed', member_id: '900000104' },
  // Same name as the first claim, a different member: the ID decides.
  { id: 'c-quinn2', first_name: 'Avery', last_name: 'Quinn', member_id: '0900000107' },
];
const cycles = [
  cyc('q1', 'c-quinn', '2026-07-06', '2026-08-04', { claim_number: 'ZZ1000000101' }),
  cyc('b1', 'c-blake', '2026-06-22', '2026-07-21', { payment_status: 'Paid', paid_amount: 160 }),
  cyc('b2', 'c-blake', '2026-07-22', '2026-08-20'),
  cyc('b3', 'c-blake', '2026-08-21', '2026-09-19'),
  cyc('b4', 'c-blake', '2026-09-20', '2026-10-19'),
  cyc('b0', 'c-blake', '2026-04-23', '2026-05-22'),
  cyc('b00', 'c-blake', '2026-05-23', '2026-06-21'),
  cyc('m2', 'c-morgan', '2026-05-22', '2026-06-20', { claim_number: 'OTHER999' }),
  cyc('q2', 'c-quinn2', '2026-09-09', '2026-10-08'),
];
const matches = mod.matchRemittance(sample, clients, cycles);
const lineAt = (memberId, start) => lines.find((l) => sample.claims[l.claimIndex].memberId === memberId && l.serviceStart === start);
const matchAt = (memberId, start) => matches.get(lineAt(memberId, start).id);

test('matches on member ID and service start, never on the name', () => {
  const m = matchAt('900000101', '2026-07-06');
  assert.equal(m.state, 'matched');
  assert.equal(m.cycle.id, 'q1');
  assert.deepEqual(m.flags, []);
  const other = matchAt('900000107', '2026-09-09');
  assert.equal(other.state, 'matched');
  assert.equal(other.client.id, 'c-quinn2');
  assert.equal(other.cycle.id, 'q2');
});

test('member IDs match without dashes or leading zeros', () => {
  assert.equal(matchAt('900000102', '2026-07-22').cycle.id, 'b2');
});

test('a line covering two billing periods waits for a person to choose', () => {
  const m = matchAt('900000102', '2026-08-21');
  assert.equal(m.state, 'needs_choice');
  assert.equal(m.cycle, null);
  assert.deepEqual(m.candidates.map((c) => c.id), ['b3', 'b4']);
  assert.ok(m.flags.includes('These dates cover 2 billing periods.'));
});

test('flags a period already marked paid and a different claim number', () => {
  assert.ok(matchAt('900000102', '2026-06-22').flags.includes('This billing period is already marked paid.'));
  assert.ok(matchAt('900000103', '2026-05-22').flags.includes('The claim number differs from the one on the billing period.'));
});

test('a member ID nobody has, or two clients share, is never matched automatically', () => {
  const none = matchAt('900000199', '2026-10-01');
  assert.equal(none.state, 'unmatched');
  assert.ok(none.flags.includes('No client has this member ID.'));
  const shared = matchAt('900000104', '2026-05-18');
  assert.equal(shared.state, 'needs_choice');
  assert.equal(shared.client, null);
  assert.ok(shared.flags.includes('2 clients have this member ID.'));
  assert.equal(matchAt('900000103', '2026-04-22').state, 'needs_choice');
});

test('suggests Paid, Partially paid or No payment from the paid amount, never Denied', () => {
  const s = (id, start) => mod.suggestOutcome(lineAt(id, start), matchAt(id, start));
  assert.equal(s('900000101', '2026-07-06'), 'paid');
  assert.equal(s('900000102', '2026-06-22'), 'partial');
  assert.equal(s('900000102', '2026-07-22'), 'no_payment');
  assert.equal(s('900000199', '2026-10-01'), 'unmatched');
  assert.deepEqual(Object.values(mod.OUTCOME_LABEL), ['Paid', 'Partially paid', 'No payment, needs review', 'Unmatched']);
  for (const label of [...Object.values(mod.OUTCOME_LABEL), ...Object.values(mod.FOLLOW_UP_LABEL)]) assert.doesNotMatch(label, /denied/i);
});

test('no outcome or follow-up label says "or"', () => {
  for (const label of [...Object.values(mod.OUTCOME_LABEL), ...Object.values(mod.FOLLOW_UP_LABEL)]) assert.doesNotMatch(label, /\bor\b/i);
});

test('the payer codes alone never choose a follow-up', () => {
  for (const l of lines) assert.equal('followUp' in l, false);
  assert.equal(mod.isAdjusted(lineAt('900000103', '2026-05-22')), true);
  assert.equal(mod.isAdjusted(lineAt('900000101', '2026-07-06')), false);
});

test('confirming needs an outcome, a billing period, and a reason unless it is a plain Paid', () => {
  assert.deepEqual(mod.confirmBlockers({ outcome: 'paid', cycleId: 'q1', reason: '' }, 'paid', true), []);
  assert.deepEqual(mod.confirmBlockers({}, 'paid', true), ['Choose an outcome.']);
  assert.deepEqual(mod.confirmBlockers({ outcome: 'partial', cycleId: null, reason: '' }, 'partial', true), ['Choose the billing period.', 'Enter a reason.']);
  assert.deepEqual(mod.confirmBlockers({ outcome: 'paid', cycleId: 'b2', reason: '' }, 'no_payment', true), ['Enter a reason.']);
  assert.deepEqual(mod.confirmBlockers({ outcome: 'unmatched', cycleId: null, reason: 'Not our client' }, 'unmatched', true), []);
});
