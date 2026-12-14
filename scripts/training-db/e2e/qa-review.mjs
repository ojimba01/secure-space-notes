// QA review module (superadmin trying every module): six practices, failing final, new scenario, passing final
import { open } from './lib.mjs';
import { answerReview } from './review.mjs';
const { b, p, errs } = await open('http://localhost:5198/training?as=admin&reminders=0');
const out = (...a) => console.log(...a);
const status = async () => (await p.locator('main [role=status]').last().innerText()).replace(/\n+/g, ' | ');
const check = async () => { await p.getByRole('button', { name: 'Check my work' }).click(); await p.waitForTimeout(1500); return status(); };
const next = async () => { await p.getByRole('button', { name: /^(Next|Finish module)$/ }).last().click(); await p.waitForTimeout(2000); };
const rec = async () => (((await p.locator('main').innerText()).match(/Record 1: (Morgan|Quinn)/) ?? [])[1] ?? '').toLowerCase();
await p.getByRole('button', { name: 'Try every module' }).click(); await p.waitForTimeout(500);
const card = p.locator('main').getByText('Senior Case Manager QA review').locator('xpath=ancestor::*[.//button][1]');
await card.getByRole('button', { name: /^(Start|Resume)$/ }).click(); await p.waitForTimeout(800);
for (const step of [1, 3, 5, 7, 9, 11]) {
  await next(); if (step > 1) await next();
  const missing = await answerReview(p, 'qa-review', step, 'x');
  out(`qa${step}`, missing.length ? `missing ${missing}` : '', '->', (await check()).split(' | ')[0]);
}
await next();
const r = await rec(); const sid = r === 'morgan' ? 'morgan-avery' : 'quinn-jamie';
out('final scenario', sid);
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/qa-final.png`, fullPage: true });
// Fail: call the missing visit "not done"
await answerReview(p, 'qa-review', 12, sid, { followup: 'mark-not-done' });
out('final with "Mark the visit as not done" ->', await check());
await p.getByRole('button', { name: 'Try again' }).click(); await p.waitForTimeout(2000);
const r2 = await rec(); const sid2 = r2 === 'morgan' ? 'morgan-avery' : 'quinn-jamie';
out('new scenario', sid2, sid2 !== sid ? '(changed)' : '(same)');
// Fail: credit the covering case manager's contact wrongly
const missing = await answerReview(p, 'qa-review', 12, sid2);
out('missing', missing, 'final ->', await check());
await next();
out('back on list:', (await p.locator('main').innerText()).includes('Senior Case Manager QA review'));
out('ERR', errs.slice(0, 5));
await b.close();
