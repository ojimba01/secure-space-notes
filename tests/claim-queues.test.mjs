// Where a billing period belongs on the admin overview and the Billing lists,
// and which typed dates are refused. Everything is worked out as of
// 12/14/2026, so the day counts are fixed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `
      export { claimQueue, claimStatus, cycleDateProblem } from './src/lib/claims';
      export { enteredDateProblem, isImpossibleDate } from './src/lib/dateSanity';
      export { daysToFinalDeadline } from './src/lib/billing';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'no-supabase',
    setup(b) {
      b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {};', loader: 'js' }));
    },
  }],
});
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const TODAY = '2026-12-14';
const cycle = (over) => ({
  id: 'c', client_id: 'x', cycle_number: 3,
  cycle_start: '2026-06-04', cycle_end: '2026-07-02', final_deadline: '2027-01-02',
  billing_status: 'Not Billed', payment_status: 'Unpaid', approval_state: null,
  submitted_date: null, paid_date: null, billed_amount: 320,
  ...over,
});

test('a deadline of 1/2/2027 is 19 days after 12/14/2026 and needs submitting', () => {
  const c = cycle();
  assert.equal(m.daysToFinalDeadline(c, TODAY), 19);
  assert.equal(m.claimQueue(c, TODAY), 'to_submit');
});

test('the 28-day window: day 28 is to submit, day 29 is not yet', () => {
  assert.equal(m.claimQueue(cycle({ final_deadline: '2027-01-11' }), TODAY), 'to_submit');
  assert.equal(m.claimQueue(cycle({ final_deadline: '2027-01-12' }), TODAY), 'not_billed');
});

test('a deadline today is still to submit, yesterday is missed', () => {
  assert.equal(m.claimQueue(cycle({ final_deadline: TODAY }), TODAY), 'to_submit');
  assert.equal(m.claimQueue(cycle({ final_deadline: '2026-12-13' }), TODAY), 'missed');
});

test('a period still running is in no queue', () => {
  assert.equal(m.claimQueue(cycle({ cycle_start: '2026-12-01', cycle_end: '2026-12-30', final_deadline: '2027-06-30' }), TODAY), null);
});

test('billed, paid and settled periods are in no queue, even past the deadline', () => {
  const late = { final_deadline: '2026-01-01' };
  assert.equal(m.claimQueue(cycle({ ...late, billing_status: 'Submitted', submitted_date: '2025-12-01' }), TODAY), null);
  assert.equal(m.claimQueue(cycle({ ...late, payment_status: 'Paid' }), TODAY), null);
  assert.equal(m.claimQueue(cycle({ ...late, approval_state: 'Closed' }), TODAY), null);
});

test('the year 0027 is a date to correct, never missed or to submit', () => {
  const bad = cycle({ cycle_start: '0026-12-22', cycle_end: '0027-01-20', final_deadline: '0027-07-20' });
  assert.equal(m.claimStatus(bad, TODAY), 'date_error');
  assert.equal(m.claimQueue(bad, TODAY), 'date_error');
  assert.deepEqual(m.cycleDateProblem(bad, TODAY), { field: 'cycle_start', value: '0026-12-22' });
});

test('a date more than 2 years ahead is a date to correct', () => {
  assert.equal(m.isImpossibleDate('2028-12-31', TODAY), false);
  assert.equal(m.isImpossibleDate('2029-01-01', TODAY), true);
  assert.equal(m.isImpossibleDate('1999-12-31', TODAY), true);
  assert.equal(m.isImpossibleDate(null, TODAY), false);
});

test('each period lands in exactly one queue', () => {
  const samples = [
    cycle(),
    cycle({ final_deadline: '2027-03-01' }),
    cycle({ final_deadline: '2026-11-01' }),
    cycle({ cycle_start: '0026-12-22', cycle_end: '0027-01-20', final_deadline: '0027-07-20' }),
  ];
  assert.deepEqual(samples.map((c) => m.claimQueue(c, TODAY)), ['to_submit', 'not_billed', 'missed', 'date_error']);
});

test('typing 12/22/0026 as a 150-day start is refused with a clear message', () => {
  assert.equal(
    m.enteredDateProblem({ auth_150_start: '0026-12-22' }, TODAY),
    'The 150-day start box shows 12/22/0026, which is too far in the past. Type all four digits of the year, such as 12/22/2026.',
  );
});

test('a year more than 3 years ahead is refused, a real date is not', () => {
  assert.match(m.enteredDateProblem({ end_date: '2030-01-01' }, TODAY), /The End date box shows 01\/01\/2030, which is more than 3 years from today/);
  assert.equal(m.enteredDateProblem({ auth_150_start: '2026-12-22', auth_150_end: '2027-05-20' }, TODAY), null);
  assert.equal(m.enteredDateProblem({ auth_150_start: null, first_name: 'Jane' }, TODAY), null);
});

test('a date of birth before 2000 is accepted, a future or two-digit one is not', () => {
  assert.equal(m.enteredDateProblem({ date_of_birth: '1985-06-02' }, TODAY), null);
  assert.equal(m.enteredDateProblem({ date_of_birth: '1931-01-01', intake_date: '2026-12-10' }, TODAY), null);
  assert.equal(m.enteredDateProblem({ date_of_birth: '2026-12-14' }, TODAY), null);
  assert.equal(
    m.enteredDateProblem({ date_of_birth: '0085-06-02' }, TODAY),
    'The Date of birth box shows 06/02/0085, which is too far in the past. Type all four digits of the year, such as 06/02/1985.',
  );
  assert.equal(
    m.enteredDateProblem({ date_of_birth: '2027-01-01' }, TODAY),
    'The Date of birth box shows 01/01/2027, which is after today. Check the date of birth and correct it.',
  );
  // The other dates keep their own rule.
  assert.match(m.enteredDateProblem({ date_of_birth: '1985-06-02', intake_date: '1999-01-01' }, TODAY), /The Intake date box shows 01\/01\/1999/);
});
