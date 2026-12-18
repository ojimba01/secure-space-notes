// An account with zero modules, the training lock switch, and recovery from a
// training outage, in the browser against the local training database.
// Made-up people and records only. Run by run-all.mjs, or on its own with the
// screenshot app on port 5198.
import { createRequire } from 'module';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const BASE = 'http://localhost:5198';
const SHOTS = process.env.SHOTS ?? '/tmp';
const out = (...a) => console.log(...a);
const post = async (u, body) => (await fetch(BASE + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const rows = async (user, table) => (await post('/__training/table', { user, table }));
const rpc = async (user, fn, args = {}) => (await post('/__training/rpc', { user, fn, args }));
let failures = 0;
const check = (ok, label) => { out(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

const browser = await chromium.launch();
// practice: the owner's practice switch, on by default for a superadmin with no clients.
const page = async (as, { practice } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (practice !== undefined) await ctx.addInitScript((v) => localStorage.setItem('practice-mode:u-admin', v), practice ? 'on' : 'off');
  const p = await ctx.newPage();
  await p.goto(`${BASE}/training?as=${as}&reminders=0`); await p.waitForTimeout(2500);
  const close = p.getByRole('button', { name: 'Close' }); if (await close.count()) await close.first().click().catch(() => {});
  return { ctx, p };
};

// A run that stopped during the outage left it on.
if ((await rpc('u-admin', 'training_assigned_modules')).error) await post('/__training/setup', { outage: false });

// 1. Zero modules, lock on: every address goes to training; the APIs return nothing.
await post('/__training/setup', { reset: true, approve_all: true, lock_enabled: true, effective_date: '2026-01-01' });
{
  const { ctx, p } = await page('test');
  const urls = ['/', '/clients', '/clients/c-1', '/calendar', '/admin', '/billing', '/workbook', '/clinical-notes',
    '/advanced-tools', '/visits', '/staff-activity', '/support-tickets', '/onboarding', '/no-such-page'];
  const landed = [];
  for (const u of urls) {
    await p.goto(`${BASE}${u}?reminders=0`); await p.waitForTimeout(1200);
    landed.push(`${u} -> ${new URL(p.url()).pathname}`);
  }
  check(landed.every((l) => l.endsWith('-> /training')), `test user: all ${urls.length} addresses go to /training`);
  out('  ' + landed.join('\n  '));
  const card = p.locator('main [role=status]').first();
  const text = (await card.innerText()).replace(/\n+/g, ' | ');
  out('  screen:', text);
  check(/Training has not been assigned/.test(text), 'screen says "Training has not been assigned"');
  check(/Client records stay closed/.test(text), 'screen says client records stay closed');
  await card.getByRole('button', { name: 'Contact support' }).click(); await p.waitForTimeout(800);
  check(await p.getByRole('button', { name: 'Send to support' }).isVisible(), 'Contact support opens the support form');
  await p.screenshot({ path: `${SHOTS}/zero-modules-support.png` });
  await ctx.close();

  // Direct API calls, as the browser would make them, past the page entirely.
  for (const t of ['clients', 'client_contacts']) {
    const r = await rows('u-test', t);
    check(!r.error && r.data.length === 0, `test user API: ${t} returns 0 rows`);
  }
  check((await rpc('u-test', 'training_cleared')).data === false, 'test user API: training_cleared is false');
  check((await rows('u-admin', 'clients')).data.length === 3, 'superadmin API: clients returns all 3 made-up clients');
}

// 2. The lock switch.
await post('/__training/setup', { reset: true, lock_enabled: false, approve_all: true });
{
  // With the owner's practice switch on, the lock does not change.
  const { ctx: c0, p: p0 } = await page('admin', { practice: true });
  await p0.locator('section[aria-label="Training lock"]').getByRole('button', { name: 'Turn on lock' }).click();
  await p0.getByRole('dialog').getByLabel('Reason').fill('Trying while practicing');
  await p0.getByRole('dialog').getByRole('button', { name: 'Turn on lock' }).click(); await p0.waitForTimeout(1200);
  check(/Practice mode: nothing was saved/.test(await p0.getByRole('dialog').locator('[role=alert]').innerText().catch(() => '')), 'practice switch on: lock change refused, nothing saved');
  check((await rows('u-admin', 'training_settings')).data[0].lock_enabled === false, 'practice switch on: lock still off on the server');
  await c0.close();
}
await post('/__training/setup', { reset: true, lock_enabled: false });
{
  const { ctx, p } = await page('admin', { practice: false });
  const panel = p.locator('section[aria-label="Training lock"]');
  check(/Training lock off/.test(await panel.innerText()), 'superadmin sees "Training lock off"');
  await panel.getByRole('button', { name: 'Turn on lock' }).click();
  const dlg = p.getByRole('dialog');
  const confirm = dlg.getByRole('button', { name: 'Turn on lock' });
  check(await confirm.isDisabled(), 'Turn on lock is disabled with no reason');
  await dlg.getByLabel('Reason').fill('too short');
  check(await confirm.isDisabled(), 'Turn on lock is disabled with a 9-character reason');
  await dlg.getByLabel('Reason').fill('Starting the 2027 program');
  await confirm.click(); await p.waitForTimeout(1200);
  const refusal = await dlg.locator('[role=alert]').innerText().catch(() => '');
  out('  refusal:', refusal.slice(0, 120));
  check(/Passing scores are not approved/.test(refusal), 'lock refuses to turn on before passing scores are approved');
  await post('/__training/setup', { approve_all: true });
  await confirm.click(); await p.waitForTimeout(1500);
  const shown = (await panel.innerText()).replace(/\n+/g, ' | ');
  out('  panel:', shown);
  check(/Training lock on/.test(shown) && /Jordan Price/.test(shown) && /Starting the 2027 program/.test(shown), 'panel shows lock on, who changed it and why');
  await p.screenshot({ path: `${SHOTS}/lock-panel.png` });
  await ctx.close();
  const { ctx: c2, p: p2 } = await page('staff');
  check(/Training lock on/.test(await p2.locator('section[aria-label="Training lock"]').innerText()), 'staff see "Training lock on"');
  check((await p2.getByRole('button', { name: /Turn (on|off) lock/ }).count()) === 0, 'staff have no lock switch');
  await c2.close();
}

// 3. A training outage with the lock on, and recovery.
await post('/__training/setup', { outage: true });
{
  const { ctx, p } = await page('staff');
  await p.goto(`${BASE}/clients?reminders=0`); await p.waitForTimeout(2000);
  check(new URL(p.url()).pathname === '/training', 'outage: staff opening /clients go to /training');
  const alert = (await p.locator('main [role=alert]').first().innerText().catch(() => '')).replace(/\n+/g, ' | ');
  out('  staff see:', alert);
  check(/Training did not load/.test(alert) && /Retry/.test(alert) && /Contact support/.test(alert), 'outage: staff see Retry and Contact support');
  check(!!(await rows('u-staff', 'clients')).error, 'outage: staff API for clients returns an error, not rows');
  await p.screenshot({ path: `${SHOTS}/outage-staff.png` });

  const { ctx: a, p: ap } = await page('admin', { practice: false });
  const panel = ap.locator('section[aria-label="Training lock"]');
  check(/Training lock on/.test(await panel.innerText()), 'outage: superadmin still reaches the lock switch');
  await panel.getByRole('button', { name: 'Turn off lock' }).click();
  await ap.getByRole('dialog').getByLabel('Reason').fill('Training outage, lock off until fixed');
  await ap.getByRole('dialog').getByRole('button', { name: 'Turn off lock' }).click(); await ap.waitForTimeout(1500);
  const after = (await panel.innerText()).replace(/\n+/g, ' | ');
  out('  panel:', after);
  check(/Training lock off/.test(after) && /Training outage, lock off until fixed/.test(after), 'outage: lock off, reason logged');
  await ap.screenshot({ path: `${SHOTS}/outage-lock-off.png` });
  await a.close();

  await p.goto(`${BASE}/clients?reminders=0`); await p.waitForTimeout(2000);
  check(new URL(p.url()).pathname === '/clients', 'recovered: staff open /clients while training is still down');
  check((await rows('u-staff', 'clients')).data?.length === 2, 'recovered: staff API returns their 2 clients');
  await ctx.close();
}
await post('/__training/setup', { outage: false });
await post('/__training/setup', { reset: true, lock_enabled: false });
await browser.close();
out(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
