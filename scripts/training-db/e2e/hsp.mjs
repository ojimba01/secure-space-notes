// HSP module: server grading of review steps, critical miss, new scenario after fail
import { open } from './lib.mjs';
import { answerReview } from './review.mjs';
// The HSP module opens after the narrated guide; record the guide as passed (its own test is hsp-guide.mjs).
await fetch('http://localhost:5198/__training/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pass: ['hsp-guide'] }) });
const { b, p, errs } = await open('http://localhost:5198/training?as=staff&reminders=0');
const out = (...a) => console.log(...a);
const status = async () => (await p.locator('main [role=status]').last().innerText()).replace(/\n+/g, ' | ');
const check = async (name = 'Check my work') => { await p.getByRole('button', { name }).click(); await p.waitForTimeout(1500); return status(); };
const next = async () => { await p.getByRole('button', { name: /^(Next|Finish module)$/ }).last().click(); await p.waitForTimeout(2000); };
const who = async () => ((await p.locator('main').innerText()).match(/Avery|Jamie|Dana|Morgan|Quinn/) ?? [])[0];
await p.getByRole('button', { name: /^(Start|Resume)$/ }).last().click(); await p.waitForTimeout(600);
out('title', await p.locator('main h1, main h2').first().innerText());
await next();
out('hsp1 missing fields', await answerReview(p, 'hsp', 1, 'dana'));
out('hsp1 ->', await check());
await next();
out('hsp2 missing fields', await answerReview(p, 'hsp', 2, 'dana'));
out('hsp2 ->', await check());
await next();
await p.getByText('It does not say what housing, by when, or how anyone will know it is done', { exact: true }).click();
out('hsp3 ->', await check('Check answer'));
await next();
let m = (await who()).toLowerCase(); out('hsp4 scenario', m);
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/hsp4.png`, fullPage: true });
// Wrong: keep the generic housing goal (critical), everything else right
await answerReview(p, 'hsp', 4, m, { 'draft.housing': 'keep' });
out('hsp4 generic kept ->', await check());
await p.getByRole('button', { name: 'Try again' }).click(); await p.waitForTimeout(2000);
const m2 = (await who()).toLowerCase(); out('hsp4 new scenario', m2, m2 !== m ? '(changed)' : '(same)');
out('missing', await answerReview(p, 'hsp', 4, m2));
out('hsp4 ->', await check());
await next();
out('list:', (await p.locator('main').innerText()).match(/\d of \d complete/)?.[0]);
out('ERR', errs.slice(0, 5));
await b.close();
