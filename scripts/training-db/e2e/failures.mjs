// Failure tests with the lock on. Every step uses the shared local training database.
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { panel, screen, result } from './lib.mjs';
const BASE = 'http://localhost:5198';
const out = (...a) => console.log(...a);
const post = (u, body) => fetch(BASE + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const rows = async (table) => (await post('/__training/table', { user: 'u-staff', table })).data?.length;
const cleared = async () => (await post('/__training/rpc', { user: 'u-staff', fn: 'training_cleared', args: {} })).data;
await post('/__training/setup', { reset: true, lock_enabled: true, effective_date: '2026-01-01' });
out('SERVER locked: cleared =', await cleared(), '| clients rows =', await rows('clients'), '| client_contacts rows =', await rows('client_contacts'));

const browser = await chromium.launch();
const failing = new Set();
async function device(label) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/__training/rpc', async (route) => {
    const fn = JSON.parse(route.request().postData() ?? '{}').fn;
    if (failing.has(fn)) return route.abort('failed');
    return route.continue();
  });
  await p.route('**/src/components/StaffTouchpoints.tsx*', async (route) => {
    const res = await route.fetch(); let body = await res.text();
    body = body.replace('export const StaffTouchpoints = ({ onOpenClient })=>{', 'export const StaffTouchpoints = ({ onOpenClient })=>{ if (window.__failScreen) throw new Error("test: practice screen failed");');
    return route.fulfill({ response: res, body });
  });
  return { ctx, p, errs, label };
}
const closeSupportPopup = async (p) => { const c = p.getByRole('button', { name: 'Close' }); if (await c.count()) await c.first().click().catch(() => {}); };
const go = async (p, path) => { await p.goto(BASE + path + (path.includes('?') ? '&' : '?') + 'as=staff&reminders=0'); await p.waitForTimeout(2500); await closeSupportPopup(p); };
const where = (p) => new URL(p.url()).pathname;
const rowBtn = (p, name) => screen(p).getByText(name).locator('xpath=ancestor::div[contains(@class,"cursor-pointer")]').getByRole('button', { name: 'Record contact' });
const bannerText = async (p) => (await p.locator('body').innerText()).match(/(This step did not load\.|Your work could not be checked\.|Your progress could not be saved\.|This practice screen did not load\.|[^\n]*did not load[^\n]*)/)?.[0];
const buttons = async (p) => (await p.locator('body').getByRole('button').allInnerTexts()).filter((t) => /Retry|Contact support/.test(t));

// 1. Lock
const A = await device('A');
let p = A.p;
for (const path of ['/', '/billing', '/calendar', '/clients']) { await go(p, path); out(`LOCK ${path} ->`, where(p)); }
out('LOCK nav links visible:', await p.getByRole('link', { name: /Billing|Calendar|Clients/ }).count());

// 2. Practice screen fails to load
await p.evaluate(() => { window.__failScreen = true; });
await p.getByRole('button', { name: 'Start' }).first().click(); await p.waitForTimeout(600);
await p.getByRole('button', { name: 'Next' }).click(); await p.waitForTimeout(2500);
out('SCREEN FAIL banner:', await bannerText(p), '| buttons:', await buttons(p));
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/f-screen.png` });
await p.getByRole('button', { name: 'Contact support' }).first().click(); await p.waitForTimeout(1000);
out('CONTACT SUPPORT form open:', await p.getByRole('button', { name: 'Send to support' }).isVisible(), '| path', where(p));
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/f-support.png` });
const sendBtn = p.getByRole('button', { name: 'Send to support' });
const panelBox = sendBtn.locator('xpath=ancestor::div[.//*[normalize-space()="Support"]][1]');
await panelBox.getByRole('button').first().click().catch(() => {});
await p.waitForTimeout(500);
if (await sendBtn.isVisible()) { await p.getByRole('button', { name: 'Contact support' }).first().click(); await p.waitForTimeout(500); }
out('support panel closed:', !(await sendBtn.isVisible()));
out('SERVER still locked:', await cleared(), '| clients rows =', await rows('clients'));
await p.evaluate(() => { window.__failScreen = false; });
await p.getByRole('button', { name: 'Retry' }).first().click(); await p.waitForTimeout(2000);
out('RETRY screen shows Casey:', await screen(p).getByText('Casey Example').first().isVisible().catch(() => false));

// 3. Check fails (submit_training_exercise unreachable)
await rowBtn(p, 'Casey Example').click(); await p.waitForTimeout(700);
let d = p.getByRole('dialog');
await d.locator('#tp-minutes').fill('20'); await d.locator('textarea').fill('CM spoke with the member by phone.');
await d.getByRole('button', { name: 'Save contact' }).click(); await p.waitForTimeout(1200);
failing.add('submit_training_exercise');
await panel(p).getByRole('button', { name: 'Check my work' }).click(); await p.waitForTimeout(1500);
out('CHECK FAIL banner:', await bannerText(p), '| buttons:', await buttons(p));
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/f-check.png` });
const prog = async () => (await post('/__training/table', { user: 'u-staff', table: 'training_attempts' })).data.map((a) => `${a.module_id}:${a.step}:${a.passed === null ? 'open' : a.passed ? 'passed' : 'failed'}`).join(', ');
out('SERVER attempts after failed check:', await prog());
failing.delete('submit_training_exercise');
await p.getByRole('button', { name: 'Retry' }).first().click(); await p.waitForTimeout(1500);
out('RETRY check ->', (await panel(p).locator('[role=status]').innerText()).split('\n')[0]);

// 4. Progress fails to save
failing.add('save_training_position');
await panel(p).getByRole('button', { name: 'Next' }).click(); await p.waitForTimeout(1500);
out('SAVE FAIL banner:', await bannerText(p), '| buttons:', await buttons(p), '| still on step:', (await p.locator('header').innerText()).match(/Step \d+ of \d+/)?.[0]);
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/f-save.png` });
failing.delete('save_training_position');
await p.getByRole('button', { name: 'Retry' }).first().click(); await p.waitForTimeout(1500);
out('RETRY save -> now on', (await p.locator('header').innerText()).match(/Step \d+ of \d+/)?.[0]);

// 5. Step fails to load (start_training_exercise unreachable)
await p.getByText('Yes, a phone call does not count as the in-person visit', { exact: true }).click();
await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
failing.add('start_training_exercise');
await p.getByRole('button', { name: 'Next' }).last().click(); await p.waitForTimeout(1500);
out('STEP LOAD FAIL banner:', await bannerText(p), '| buttons:', await buttons(p));
failing.delete('start_training_exercise');
await p.getByRole('button', { name: 'Retry' }).first().click(); await p.waitForTimeout(1500);
out('RETRY step shows question:', await p.getByText('Who sends your HMIS case log to NJHMIS?').isVisible());
await p.getByText('I do, after downloading it', { exact: true }).click();
await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
await p.getByRole('button', { name: 'Next' }).last().click(); await p.waitForTimeout(2500);

// 6. Browser closes mid-exercise (demo step: dialog open, nothing saved)
await rowBtn(p, 'Riley Placeholder').click(); await p.waitForTimeout(700);
await p.getByRole('dialog').locator('textarea').fill('Half-written note');
out('CLOSE at', (await p.locator('header').innerText()).match(/Step \d+ of \d+/)?.[0], '| attempts:', await prog());
await A.ctx.close();

// 7. Resume on another device (new browser profile, same server)
const B = await device('B'); p = B.p;
await go(p, '/billing');
out('DEVICE B /billing ->', where(p));
out('DEVICE B list:', (await p.locator('main').innerText()).match(/\d of \d complete/)?.[0], '| first card:', (await p.locator('main').getByRole('button', { name: /^(Start|Resume|Review)$/ }).first().innerText()));
await p.getByRole('button', { name: 'Resume' }).first().click(); await p.waitForTimeout(2500);
out('DEVICE B resumed at', (await p.locator('header').innerText()).match(/Step \d+ of \d+/)?.[0], '| half-written note gone:', !(await p.getByText('Half-written note').count()));
const m = (await panel(p).innerText()).match(/(\d+)[- ]minute/)[1];
await rowBtn(p, 'Riley Placeholder').click(); await p.waitForTimeout(700);
d = p.getByRole('dialog');
await d.getByRole('combobox').nth(0).click(); await p.getByRole('option', { name: 'Phone' }).click();
await d.locator('#tp-minutes').fill(m); await d.locator('textarea').fill('CM took a call from the member.');
await d.getByRole('button', { name: 'Save contact' }).click(); await p.waitForTimeout(1200);
out('DEVICE B demo ->', (await result(p)).split('\n')[0]);
await p.getByRole('button', { name: 'Finish module' }).click(); await p.waitForTimeout(2000);
out('DEVICE B list:', (await p.locator('main').innerText()).match(/\d of \d complete/)?.[0]);
out('SERVER after 1 of 3: cleared =', await cleared(), '| clients rows =', await rows('clients'));
await go(p, '/');
out('DEVICE B / ->', where(p));
out('ERR A', A.errs.filter((e) => !e.includes('test: practice screen failed')).slice(0, 4), 'ERR B', B.errs.slice(0, 4));
await browser.close();
