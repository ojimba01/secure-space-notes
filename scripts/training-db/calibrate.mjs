// Calibrates the proposed passing scores with fictional answer sets: how each
// kind of learner scores on the HSP demonstration and the QA final review, and
// whether they pass at the proposed cutoff and nearby ones. Every answer set is
// made up; nothing here touches the live database.
//   PGLITE_DIR=/tmp/pg node scripts/training-db/calibrate.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { trainingDb } from './local.mjs';

let PGlite;
for (const base of [process.cwd(), process.env.PGLITE_DIR].filter(Boolean)) {
  try { ({ PGlite } = await import(createRequire(path.join(base, 'noop.js')).resolve('@electric-sql/pglite'))); break; } catch { /* next */ }
}
if (!PGlite) { console.error('Set PGLITE_DIR to a PGlite install.'); process.exit(1); }

// The correct answers, shared with the tests.
const src = fs.readFileSync(path.resolve(import.meta.dirname, '../../tests/training-server.test.mjs'), 'utf8');
const body = src.slice(src.indexOf('const DEMO_HSP'), src.indexOf('/** Correct evidence'));
const tmp = path.join(import.meta.dirname, '.calibrate.generated.mjs');
fs.writeFileSync(tmp, `${body}\nexport { DEMO_HSP, FINAL_QA };\n`);
const { DEMO_HSP, FINAL_QA } = await import(tmp);
fs.rmSync(tmp);

const db = await trainingDb(PGlite);
const load = async (module, sid) => (await db.query(
  'select scenario, answer_key from public.training_scenarios where module_id = $1 and scenario_id = $2 and step = $3',
  [module, sid, module === 'hsp' ? 4 : 12])).rows[0];
async function score(sc, ev) {
  let got = 0, critical = [];
  for (const c of sc.answer_key.checks) {
    const [{ ok }] = (await db.query('select public.training_check($1, $2, $3) as ok', [c, ev, sc.scenario])).rows;
    if (ok) got += 1; else if (c.critical) critical.push(c.id);
  }
  return { got, total: sc.answer_key.checks.length, critical };
}
const row = (name, r, cutoffs) =>
  `| ${name} | ${r.got} of ${r.total} | ${r.critical.length ? r.critical.join(', ') : 'none'} | ${cutoffs.map((c) => (!r.critical.length && r.got >= c ? 'Pass' : 'Fail')).join(' | ')} |`;

const out = [];
{
  const cut = [9, 10, 11];
  out.push('### HSP demonstration (Avery Madeup)', '', `| Fictional learner | Score | Critical misses | ${cut.map((c) => `${c} of 11`).join(' | ')} |`, `|---|---|---|${cut.map(() => '---').join('|')}|`);
  const sc = await load('hsp', 'avery');
  const g = () => structuredClone(DEMO_HSP.avery);
  const cases = [
    ['All correct', g()],
    ['Revises the supported $600 balance', (() => { const d = g(); d.draft.electric = 'revise'; return d; })()],
    ['Revises the balance and the income line', (() => { const d = g(); d.draft.electric = 'revise'; d.draft.income = 'revise'; return d; })()],
    ['Keeps the eviction claim', (() => { const d = g(); d.draft.eviction = 'keep'; return d; })()],
    ['Approves the $100 plan as written', (() => { const d = g(); d.draft['electric-plan'] = 'keep'; return d; })()],
    ['Sets an amount ($50) without asking', (() => { const d = g(); d.draft['electric-plan'] = 'revise-50'; return d; })()],
    ['Earlier date justified by the identified unit', (() => { const d = g(); d.rebuilt.target = '2027-01-03'; d.rebuilt.target_reason = 'unit-identified'; return d; })()],
    ['Target date on the day the lease ends', (() => { const d = g(); d.rebuilt.target = '2027-01-31'; d.rebuilt.target_reason = 'deadline-day'; return d; })()],
    ['Shared member and SCM action', (() => { const d = g(); d.rebuilt.member_action = 'search-together'; return d; })()],
  ];
  for (const [n, ev] of cases) out.push(row(n, await score(sc, ev), cut));
}
{
  const cut = [21, 22, 23, 24];
  out.push('', '### QA final review (Morgan Fiction and Avery Madeup)', '', `| Fictional reviewer | Score | Critical misses | ${cut.map((c) => `${c} of 25`).join(' | ')} |`, `|---|---|---|${cut.map(() => '---').join('|')}|`);
  const sc = await load('qa-review', 'morgan-avery');
  const g = () => structuredClone(FINAL_QA['morgan-avery']);
  const cases = [
    ['All correct', g()],
    ['Flags the missing mood as an error', (() => { const d = g(); d.items[4] = 'revise'; return d; })()],
    ['Decides the note is wrong on items 1 and 2 instead of asking', (() => { const d = g(); d.items[1] = 'revise'; d.items[2] = 'revise'; return d; })()],
    ['Decides items 1, 2 and 5 without asking', (() => { const d = g(); d.items[1] = 'revise'; d.items[2] = 'revise'; d.items[5] = 'revise'; return d; })()],
    ['Decides only the timed visit (item 5) without asking', (() => { const d = g(); d.items[5] = 'revise'; return d; })()],
    ['Two ordinary misses (mood flagged, income questioned)', (() => { const d = g(); d.items[4] = 'revise'; d.items[9] = 'verify'; return d; })()],
    ['Three ordinary misses', (() => { const d = g(); d.items[4] = 'revise'; d.items[9] = 'verify'; d.items[1] = 'correct'; return d; })()],
    ['Decides items 1, 2 and 5 and misses item 9', (() => { const d = g(); d.items[1] = 'revise'; d.items[2] = 'revise'; d.items[5] = 'revise'; d.items[9] = 'verify'; return d; })()],
    ['Feasible date not on the old list (01/05) with the follow-up reason', (() => { const d = g(); d.rebuilt.target = '2027-01-05'; return d; })()],
    ['Marks every item Ask to verify', (() => { const d = g(); for (const n of [1, 2, 3, 4, 5, 6, 7, 9, 10]) d.items[n] = 'verify'; return d; })()],
    ['All correct but accepts the eviction (24 of 25)', (() => { const d = g(); d.items[10] = 'correct'; return d; })()],
    ['All correct but approves the $100 plan', (() => { const d = g(); d.items[8] = 'correct'; return d; })()],
    ['Asks for the 12/10 contact without asking what happened', (() => { const d = g(); d.followup = 'ask-record'; return d; })()],
    ['Marks Taylor\'s coverage contact as wrong', (() => { const d = g(); d.items[3] = 'revise'; return d; })()],
  ];
  for (const [n, ev] of cases) out.push(row(n, await score(sc, ev), cut));
}
console.log(out.join('\n'));
