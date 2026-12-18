// Phone-size screens and automated screen reader checks for the training pages.
// Not a real phone or a real screen reader: Chromium emulating an iPhone and a
// Pixel, axe-core rules, the accessibility tree a screen reader reads, and
// keyboard-only use. AXE_PATH points at axe.min.js (npm i --prefix /tmp/axe axe-core).
import { createRequire } from 'module';
import fs from 'node:fs';
const require = createRequire(import.meta.url); const { chromium, devices } = require('playwright');
import { answerReview } from './review.mjs';
const BASE = 'http://localhost:5198';
const SHOTS = process.env.SHOTS ?? '/tmp';
const axeSrc = fs.readFileSync(process.env.AXE_PATH ?? '/tmp/axe/node_modules/axe-core/axe.min.js', 'utf8');
const out = (...a) => console.log(...a);
const post = (u, body) => fetch(BASE + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/__training/setup', { reset: true, lock_enabled: true, effective_date: '2026-01-01' });
const browser = await chromium.launch();

async function axe(p, label) {
  await p.addScriptTag({ content: axeSrc });
  const r = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] })).violations
    .map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, where: v.nodes.slice(0, 2).map((n) => n.target.join(' ')) })));
  out(`AXE ${label}:`, r.length ? JSON.stringify(r) : 'no violations');
  return r;
}
async function fits(p, label) {
  const r = await p.evaluate(() => {
    const w = window.innerWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > w + 1 && getComputedStyle(e).position !== 'fixed'; })
      .slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)}`);
    const small = [...document.querySelectorAll('button, a, [role=button], input, [role=checkbox]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.height < 24 || b.width < 24); })
      .slice(0, 5).map((e) => (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30));
    return { width: w, scrollWidth: document.documentElement.scrollWidth, wide, small };
  });
  out(`FIT ${label}:`, JSON.stringify(r));
}
const closePopup = async (p) => {
  const c = p.getByRole('button', { name: 'Close' }); if (await c.count()) await c.first().click().catch(() => {});
  // The mock data has a resolved support request; its banner sits over the top of a phone screen.
  const banner = p.locator('div.pointer-events-auto').filter({ hasText: 'Your request is resolved' });
  if (await banner.count()) { out('NOTE support banner shown over the page; closing it'); await banner.locator('button').last().click({ force: true }).catch(() => {}); await p.waitForTimeout(400); }
};

for (const [name, dev] of [['iPhone 13', devices['iPhone 13']], ['Pixel 7', devices['Pixel 7']]]) {
  await post('/__training/setup', { reset: true, lock_enabled: true, effective_date: '2026-01-01' });
  const ctx = await browser.newContext({ ...dev });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${BASE}/billing?as=staff&reminders=0`); await p.waitForTimeout(3000); await closePopup(p);
  out(`\n== ${name} (${dev.viewport.width}x${dev.viewport.height})`, 'locked /billing ->', new URL(p.url()).pathname);
  await fits(p, 'training list'); if (name === 'iPhone 13') await axe(p, 'training list');
  await p.screenshot({ path: `${SHOTS}/phone-${name.replace(' ', '')}-list.png` });
  // Start Record a touchpoint, go to the practice step.
  await p.getByRole('button', { name: /^(Start|Resume)$/ }).first().tap(); await p.waitForTimeout(800);
  await fits(p, 'instruction'); if (name === 'iPhone 13') await axe(p, 'instruction');
  await p.getByRole('button', { name: 'Next' }).tap(); await p.waitForTimeout(3000);
  await fits(p, 'practice step'); if (name === 'iPhone 13') await axe(p, 'practice step');
  await p.screenshot({ path: `${SHOTS}/phone-${name.replace(' ', '')}-practice.png`, fullPage: true });
  // Do the practice by touch.
  const row = p.locator('section[aria-label="Practice screen"]').getByText('Casey Example').locator('xpath=ancestor::div[contains(@class,"cursor-pointer")]').getByRole('button', { name: 'Record contact' });
  await row.scrollIntoViewIfNeeded(); await row.tap(); await p.waitForTimeout(800);
  const d = p.getByRole('dialog');
  await fits(p, 'Record contact form'); if (name === 'iPhone 13') await axe(p, 'Record contact form');
  await p.screenshot({ path: `${SHOTS}/phone-${name.replace(' ', '')}-form.png` });
  await d.locator('#tp-minutes').fill('20'); await d.locator('textarea').fill('CM spoke with the member by phone.');
  out('safety text visible in form:', await d.getByText('Saving a contact does not file anything in NJHMIS.').isVisible());
  await d.getByRole('button', { name: 'Save contact' }).tap(); await p.waitForTimeout(1500);
  const check = p.getByRole('button', { name: 'Check my work' }); await check.scrollIntoViewIfNeeded(); await check.tap(); await p.waitForTimeout(1500);
  out('practice result:', (await p.locator('aside[aria-label="Exercise"] [role=status]').innerText()).split('\n')[0]);
  out('ERR', errs.slice(0, 3));
  await ctx.close();
}

// HSP final review on a phone, and keyboard-only answers.
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/training?as=admin&reminders=0`); await p.waitForTimeout(3000); await closePopup(p);
  await p.getByRole('button', { name: 'Try every module' }).tap(); await p.waitForTimeout(500);
  const card = p.locator('main').getByText('Write an individualized HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]');
  await card.getByRole('button', { name: /^(Start|Resume)$/ }).tap(); await p.waitForTimeout(800);
  await p.getByRole('button', { name: 'Next' }).tap(); await p.waitForTimeout(2500);
  await fits(p, 'HSP review step'); await axe(p, 'HSP review step');
  await p.screenshot({ path: `${SHOTS}/phone-hsp-review.png`, fullPage: true });
  out('HSP practice by touch, missing fields:', await answerReview(p, 'hsp', 1, 'dana'));
  await p.getByRole('button', { name: 'Check my work' }).tap(); await p.waitForTimeout(1500);
  out('HSP practice result:', (await p.locator('main [role=status]').last().innerText()).split('\n')[0]);
  await ctx.close();
}
{
  // Keyboard only, desktop size: Tab to an answer, Space to choose, Tab to Check answer, Enter.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/training?as=staff&reminders=0`); await p.waitForTimeout(3000); await closePopup(p);
  await p.getByRole('button', { name: /^(Start|Resume)$/ }).first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(2500);
  // Go to step 3 (the first question) with the keyboard.
  for (let i = 0; i < 4; i++) {
    const header = await p.locator('header').innerText();
    if (/Step 3 of 5/.test(header)) break;
    const next = p.getByRole('button', { name: 'Next' }).last();
    if (await next.isEnabled().catch(() => false)) { await next.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(2000); } else break;
  }
  out('\n== Keyboard', (await p.locator('header').innerText()).match(/Step \d of \d/)?.[0]);
  const snap = await p.locator('body').ariaSnapshot();
  fs.writeFileSync(`${SHOTS}/aria-snapshot.txt`, snap);
  out('ARIA tree has the question as a group of radios:', /group "You saved/.test(snap) && /radio "Yes, a phone call/.test(snap));
  // Answer with the keyboard only: Tab into the choices, arrow to the second, Tab to Check answer, Enter.
  await p.getByRole('radio').first().focus();
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Tab');
  out('focus after Tab:', await p.evaluate(() => document.activeElement?.textContent?.trim()));
  await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
  const status = p.locator('main [role=status]').last();
  out('keyboard answer result:', (await status.innerText()).split('\n')[0], '| announced as a live region:', await status.getAttribute('role'));
  await ctx.close();
}

// The zero-module test account on a phone.
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/?as=test&reminders=0`); await p.waitForTimeout(3000); await closePopup(p);
  out('\n== Test user with No training, lock on: / ->', new URL(p.url()).pathname);
  out('page says:', (await p.locator('main').innerText()).replace(/\n+/g, ' | ').slice(0, 220));
  await p.goto(`${BASE}/clients?as=test&reminders=0`); await p.waitForTimeout(2500);
  out('/clients ->', new URL(p.url()).pathname);
  await axe(p, 'zero-module page');
  await p.screenshot({ path: `${SHOTS}/phone-zero-modules.png` });
  await ctx.close();
}
await browser.close();
await post('/__training/setup', { reset: true, lock_enabled: false });
