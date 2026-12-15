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
