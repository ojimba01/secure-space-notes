import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
export async function open(url, opts = {}) {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: opts.viewport ?? { width: 1400, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(url); await p.waitForTimeout(2500);
  const close = p.getByRole('button', { name: 'Close' }); if (await close.count()) await close.first().click().catch(() => {});
  await p.waitForTimeout(300);
  return { b, p, errs };
}
export const panel = (p) => p.locator('aside[aria-label="Exercise"]');
export const screen = (p) => p.locator('section[aria-label="Practice screen"]');
export async function result(p) { await panel(p).getByRole('button', { name: 'Check my work' }).click(); await p.waitForTimeout(500); return (await panel(p).locator('[role=status]').innerText()); }
/** Use the practice app's menu, as staff do after signing in. */
export async function menu(p, name) {
  await p.locator('[aria-label="Practice app"]').getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).first().click();
  await p.waitForTimeout(1200);
}
/** The guided past-visit practice (Robin Mockup), done the way its steps say: Build note, Generate note, review, Use this note. */
export async function pastVisitPractice(p) {
  const dur = (await panel(p).innerText()).match(/for (\d+) minutes/)?.[1];
  await menu(p, 'Calendar');
  await screen(p).getByText('Robin Mockup').first().click(); await p.waitForTimeout(700);
  let d = p.getByRole('dialog');
  const startShown = await d.getByRole('button', { name: 'Start visit' }).count();
  await d.getByRole('button', { name: 'Record contact' }).click(); await p.waitForTimeout(700);
  d = p.getByRole('dialog');
  await d.locator('#tp-minutes').fill(dur);
  await d.getByRole('button', { name: 'Build note' }).click(); await p.waitForTimeout(700);
  const nd = p.getByRole('dialog').last();
  await nd.getByRole('button', { name: 'Housing assistance', exact: true }).click(); await p.waitForTimeout(300);
  await nd.getByRole('button', { name: 'Searched for available housing' }).click(); await p.waitForTimeout(300);
  await nd.getByRole('button', { name: 'Ongoing', exact: true }).click(); await p.waitForTimeout(300);
  await nd.getByRole('button', { name: 'Generate note' }).click(); await p.waitForTimeout(700);
  await nd.getByText('I reviewed this note').click(); await p.waitForTimeout(200);
  await nd.getByRole('button', { name: 'Use this note' }).click(); await p.waitForTimeout(700);
  await p.getByRole('dialog').getByRole('button', { name: 'Save contact' }).click(); await p.waitForTimeout(1200);
  return { startShown, result: (await result(p)).split('\n')[0] };
}
