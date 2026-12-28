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

// ---- Billing dates follow filed claims ----
const { planDateMoves, movePatch, undoMovePatch, movedFrom } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);
const run = () => [
  cycle({ id: 'y-1', cycle_number: 1, cycle_start: '2025-12-11', cycle_end: '2026-01-09' }),
  cycle({ id: 'y-2', cycle_number: 2, cycle_start: '2026-01-10', cycle_end: '2026-02-08' }),
  cycle({ id: 'y-3', cycle_number: 3, cycle_start: '2026-02-09', cycle_end: '2026-03-10' }),
];

test('a claim filed 5 days later moves that period and the unbilled ones after it', () => {
  const moves = planDateMoves([doc()], [client], run());
  assert.deepEqual(moves.map((m) => [m.cycleId, m.toStart, m.toEnd]), [
    ['y-1', '2025-12-16', '2026-01-14'],
    ['y-2', '2026-01-15', '2026-02-13'],
    ['y-3', '2026-02-14', '2026-03-15'],
  ]);
});

test('an exact match moves nothing', () => {
  assert.deepEqual(planDateMoves([doc()], [client], [cycle()]), []);
});

test('a claim more than 15 days off moves nothing', () => {
  assert.deepEqual(planDateMoves([doc({ field_service_start: '2026-01-01', field_service_end: '2026-01-30' })], [client], [cycle({ cycle_start: '2025-12-10', cycle_end: '2026-01-08' })]), []);
});

test('a different member ID moves nothing', () => {
  assert.deepEqual(planDateMoves([doc({ field_member_id: '1' })], [client], run()), []);
});

test('a claim that is not 30 days moves nothing', () => {
  assert.deepEqual(planDateMoves([doc({ field_service_end: '2026-01-20' })], [client], run()), []);
});

test('a billed period is never moved, and the run stops before the next billed one', () => {
  const cycles = run();
  cycles[0].billing_status = 'Submitted';
  assert.deepEqual(planDateMoves([doc()], [client], cycles), []);
  const later = run();
  later[2].billing_status = 'Submitted';
  later[2].cycle_start = '2026-02-20'; later[2].cycle_end = '2026-03-21';
  assert.deepEqual(planDateMoves([doc()], [client], later).map((m) => m.cycleId), ['y-1', 'y-2']);
});

test('a move that would overlap the period before is not made', () => {
  const cycles = [cycle({ id: 'y-0', cycle_number: 0, cycle_start: '2025-11-18', cycle_end: '2025-12-17', billing_status: 'Submitted' }), cycle({ id: 'y-1', cycle_start: '2025-12-20', cycle_end: '2026-01-18' })];
  assert.deepEqual(planDateMoves([doc()], [client], cycles), []);
});

test('moving keeps the old dates for Undo, and Undo puts them back for good', () => {
  const c = run()[0];
  const [m] = planDateMoves([doc()], [client], [c]);
  const moved = { ...c, ...movePatch(c, m) };
  assert.equal(moved.is_auto_generated, false);
  assert.deepEqual(movedFrom(moved), { start: '2025-12-11', end: '2026-01-09' });
  const back = { ...moved, ...undoMovePatch(moved) };
  assert.equal(back.cycle_start, '2025-12-11');
  assert.equal(back.is_auto_generated, true);
  assert.equal(movedFrom(back), null);
  // An undone period is not moved again.
  assert.deepEqual(planDateMoves([doc()], [client], [back]), []);
});
