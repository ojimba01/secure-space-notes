// Remind on the admin's New referrals list: when the button shows, and when
// it reads "Reminder sent" instead (src/lib/callReminders.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export { remindState } from './src/lib/callReminders';`, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'no-supabase',
    setup(b) {
      b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {};', loader: 'js' }));
    },
  }],
});
const { remindState } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const waiting = { managerId: 'p-staff', awaitingAnother: true };
const sent = { sentAt: '2026-12-14T14:05:00Z', sentBy: 'Jordan Price' };

test('a waiting client with a case manager can be reminded', () => {
  assert.equal(remindState(waiting, undefined, true), 'available');
});

test('a reminder that still counts turns the button off', () => {
  assert.equal(remindState(waiting, sent, true), 'sent');
});

test('no case manager: no Remind', () => {
  assert.equal(remindState({ ...waiting, managerId: null }, undefined, true), 'hidden');
});

test('not waiting for another call: no Remind', () => {
  assert.equal(remindState({ ...waiting, awaitingAnother: false }, undefined, true), 'hidden');
  assert.equal(remindState({ ...waiting, awaitingAnother: false }, sent, true), 'hidden');
});

test('before the reminder functions are in the database: no Remind', () => {
  assert.equal(remindState(waiting, undefined, false), 'hidden');
  assert.equal(remindState(waiting, sent, false), 'hidden');
});
