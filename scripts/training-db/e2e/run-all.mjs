// Browser tests for 2027 Required Learning against the local training database.
// Start the screenshot app first, with PGlite installed somewhere:
//   PGLITE_DIR=/tmp/pg npx vite --config scripts/help-screenshots/vite.config.ts
// Then: node scripts/training-db/e2e/run-all.mjs
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const here = import.meta.dirname;
const setup = (body) => fetch('http://localhost:5198/__training/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const run = (f) => { console.log(`\n== ${f}`); execFileSync('node', [path.join(here, f)], { stdio: 'inherit' }); };
await setup({ reset: true, lock_enabled: false }); run('staff-casework.mjs');
await setup({ reset: true, lock_enabled: false }); run('hsp.mjs');
await setup({ reset: true, lock_enabled: false }); run('qa-review.mjs');
await setup({ reset: true, lock_enabled: false }); run('billing.mjs');
// Lock on: failures, resume on another device, then the rest, then unlocked.
run('failures.mjs'); run('calendar-visit.mjs'); run('hsp.mjs'); run('unlocked.mjs');
// Phone sizes, screen reader checks and the zero-module account (lock on).
run('phone-a11y.mjs');
// Zero modules, the lock switch and a training outage (sets up its own state).
run('zero-and-lock.mjs');
// Lessons beside a test step, and Read aloud.
await setup({ reset: true, lock_enabled: false }); run('lessons-read-aloud.mjs');
// The narrated HSP guide: no skipping, no muting, a failed recording.
await setup({ reset: true, lock_enabled: false }); run('hsp-guide.mjs');
await setup({ reset: true, lock_enabled: false });
