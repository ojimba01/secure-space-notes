// Claims filed on Availity before the app tracked them are matched to their
// billing period by member ID and dates of service, never by name.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export * from './src/lib/claimConfirmations';`, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { matchConfirmations, readConfirmation, recordedPatch } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);

// Made-up member and numbers.
const TEXT = `Professional Claim
Claim Submitted
Your claim has been successfully submitted to HORIZON NJ HEALTH for further processing.
Transaction ID 90011223344
Patient Account Number DW70114238
Date(s) Of Service 12/16/2025 - 1/14/2026
Total Charges 320.00`;

const client = { id: 'c-1', member_id: '70114238' };
const cycle = (fields) => ({
  id: 'y-1', client_id: 'c-1', cycle_number: 1, phase: '150-Day', cycle_start: '2025-12-16', cycle_end: '2026-01-14',
  billed_amount: null, paid_amount: 0, billing_status: 'Not Billed', payment_status: 'Unpaid', claim_number: null,
  submitted_date: null, paid_date: null, is_auto_generated: true, notes: null, is_active: true, ...fields,
});
const doc = (fields) => ({
  id: 'd-1', client_id: 'c-1', field_member_id: '70114238', field_service_start: '2025-12-16', field_service_end: '2026-01-14',
  field_submission_date: '2026-05-25', field_total_charges: 320, extracted_text: TEXT, file_path: 'x.pdf', source_filename: null, ...fields,
});

test('reads the transaction ID, account number and payer off the page', () => {
  assert.deepEqual(readConfirmation(TEXT), { transactionId: '90011223344', patientAccountNumber: 'DW70114238', payer: 'HORIZON NJ HEALTH' });
});

test('an exact match is ready to record', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle()]);
  assert.equal(row.outcome.kind, 'ready');
  assert.equal(row.outcome.daysOff, 0);
});

test('a period a day or two off still matches, and says by how much', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle({ cycle_start: '2025-12-17', cycle_end: '2026-01-15' })]);
  assert.equal(row.outcome.kind, 'ready');
  assert.equal(row.outcome.daysOff, 1);
});

test('a period more than three days off does not match', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle({ cycle_start: '2025-12-20', cycle_end: '2026-01-18' })]);
  assert.equal(row.outcome.kind, 'no_period');
});

test('a different member ID is never matched, whatever the name says', () => {
  const [row] = matchConfirmations([doc({ field_member_id: '70999999' })], [client], [cycle()]);
  assert.equal(row.outcome.kind, 'member_id_differs');
});

test('member IDs match regardless of spaces and dashes', () => {
  const [row] = matchConfirmations([doc({ field_member_id: '7011-4238' })], [client], [cycle()]);
  assert.equal(row.outcome.kind, 'ready');
});

test('a period already billed is not offered again', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle({ billing_status: 'Submitted' })]);
  assert.equal(row.outcome.kind, 'already_billed');
});

test('an inactive period is ignored', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle({ is_active: false })]);
  assert.equal(row.outcome.kind, 'no_period');
});

test('a resubmitted claim is recorded once, from the earliest submission', () => {
  const rows = matchConfirmations(
    [doc({ id: 'd-late', field_submission_date: '2026-06-01' }), doc({ id: 'd-early', field_submission_date: '2026-05-25' })],
    [client], [cycle()],
  );
  assert.equal(rows.find((r) => r.doc.id === 'd-early').outcome.kind, 'ready');
  assert.deepEqual(rows.find((r) => r.doc.id === 'd-late').outcome.kind, 'duplicate');
});

test('recording marks the period billed with the date, charges, account number and transaction ID', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle()]);
  assert.deepEqual(recordedPatch(row), {
    billing_status: 'Submitted',
    submitted_date: '2026-05-25',
    billed_source: 'claim_confirmation',
    billed_amount: 320,
    claim_number: 'DW70114238',
    notes: 'Availity transaction ID 90011223344',
  });
});

test('recording keeps a claim number and notes already on the period', () => {
  const [row] = matchConfirmations([doc()], [client], [cycle({ claim_number: 'CLM1', notes: 'Called MCO' })]);
  const patch = recordedPatch(row);
  assert.equal(patch.claim_number, undefined);
  assert.equal(patch.notes, 'Called MCO\nAvaility transaction ID 90011223344');
});

test('only a matched confirmation can be recorded', () => {
  const [row] = matchConfirmations([doc({ field_member_id: '1' })], [client], [cycle()]);
  assert.throws(() => recordedPatch(row));
});
