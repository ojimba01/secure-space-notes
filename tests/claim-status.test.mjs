// Every billing period has one status, Not billed, Billed or Paid, and the
// Billing page and a client's Billing tab both read it from src/lib/claims.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export { claimStatus, deniedPatch, paidPatch } from './src/lib/claims';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  // The database client is not needed to work out a status.
  plugins: [{
    name: 'no-supabase',
    setup(b) {
      b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {};', loader: 'js' }));
    },
  }],
});
const { claimStatus, deniedPatch, paidPatch } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);

const TODAY = '2026-12-13';
const cycle = (fields) => ({
  cycle_start: '2026-10-01', cycle_end: '2026-10-30', final_deadline: null,
  billing_status: 'Not Billed', payment_status: 'Unpaid', approval_state: null,
  billed_amount: 320, paid_date: null, submitted_date: null, ...fields,
});

test('a period still running is in progress', () => {
  assert.equal(claimStatus(cycle({ cycle_end: '2026-12-20' }), TODAY), 'running');
});

test('an ended period inside its filing window is not billed', () => {
  assert.equal(claimStatus(cycle(), TODAY), 'not_billed');
});

test('an unbilled period past its last day to bill is past deadline, not work', () => {
  assert.equal(claimStatus(cycle({ cycle_start: '2025-01-01', cycle_end: '2025-01-30' }), TODAY), 'missed');
});

test('a submitted claim is billed until it is paid', () => {
  assert.equal(claimStatus(cycle({ billing_status: 'Submitted', submitted_date: '2026-11-05' }), TODAY), 'billed');
  const paid = cycle({ billing_status: 'Submitted', ...paidPatch(cycle(), '2026-12-01') });
  assert.equal(claimStatus(paid, TODAY), 'paid');
  assert.equal(paid.paid_date, '2026-12-01');
});

test('a denied claim goes back to not billed', () => {
  assert.equal(claimStatus(cycle({ billing_status: 'Submitted', ...deniedPatch }), TODAY), 'not_billed');
});
