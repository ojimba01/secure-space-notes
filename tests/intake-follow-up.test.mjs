// Clients who did not answer: where each stands with their next call, and the
// overview's "Calls needing follow-up" count. As of 12/14/2026.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export { followUpState, followUpLabel, followUpSummary, followUpBreakdown } from './src/lib/intakeCalls';`,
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
const waiting = (next) => ({ status: 'waiting', intakeStarted: false, calls: [{ next_follow_up: next }] });

test('the four states', () => {
  assert.equal(m.followUpState({ next_follow_up: '2026-12-13' }, TODAY), 'overdue');
  assert.equal(m.followUpState({ next_follow_up: '2026-12-14' }, TODAY), 'due_today');
  assert.equal(m.followUpState({ next_follow_up: null }, TODAY), 'not_scheduled');
  assert.equal(m.followUpState({ next_follow_up: '2026-12-20' }, TODAY), 'scheduled');
});

test('a missing date reads as not scheduled, not as missed', () => {
  assert.equal(m.followUpLabel('not_scheduled', null), 'No follow-up scheduled');
  assert.equal(m.followUpLabel('overdue', '2026-12-13'), 'Overdue (12/13)');
  assert.equal(m.followUpLabel('scheduled', '2026-12-20'), 'Scheduled 12/20');
});

test('the wireframe example: 2 needing follow-up, 3 awaiting another call', () => {
  const rows = [waiting('2026-12-14'), waiting(null), waiting('2026-12-20')];
  const s = m.followUpSummary(rows, TODAY);
  assert.deepEqual(s, { overdue: 0, dueToday: 1, notScheduled: 1, scheduled: 1, needing: 2, awaiting: 3 });
  assert.equal(m.followUpBreakdown(s), '1 due today · 1 not scheduled');
});

test('a scheduled date in the future is not counted as needing follow-up', () => {
  const s = m.followUpSummary([waiting('2026-12-15')], TODAY);
  assert.equal(s.needing, 0);
  assert.equal(m.followUpBreakdown(s), 'None due');
});

test('clients never called, or with the intake started, are not awaiting another call', () => {
  const s = m.followUpSummary([
    { status: 'not_called', intakeStarted: false, calls: [] },
    { status: 'waiting', intakeStarted: true, calls: [] },
    { status: 'review', intakeStarted: false, calls: [{ next_follow_up: null }] },
  ], TODAY);
  assert.equal(s.awaiting, 0);
});
