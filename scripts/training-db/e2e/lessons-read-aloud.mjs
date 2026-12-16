// Lessons open beside a graded step without losing the answers, and Read aloud
// speaks one sentence at a time (Chrome stops long utterances), with Stop, and
// says so when no sound starts.
import { open } from './lib.mjs';
import { answerReview } from './review.mjs';
// The HSP module opens after the narrated guide; record the guide as passed.
await fetch('http://localhost:5198/__training/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pass: ['hsp-guide'] }) });
const out = (...a) => console.log(...a);
for (const mode of ['works', 'silent']) {
  const { b, p, errs } = await open('http://localhost:5198/training?as=staff&reminders=0', {});
  await p.evaluate((mode) => {
    window.__spoken = [];
    const fake = {
      speaking: false, pending: false, paused: false,
      getVoices: () => [],
      cancel() { window.__cancelled = (window.__cancelled ?? 0) + 1; },
      resume() {},
      speak(u) { window.__spoken.push(u.text); if (mode === 'works') setTimeout(() => { u.onstart?.(); u.onend?.(); }, 20); },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  }, mode);
  await p.evaluate(() => document.querySelectorAll('.fixed.top-0.inset-x-0, [class*="z-[95]"]').forEach((e) => e.remove()));
  await p.getByRole('button', { name: /^(Start|Resume)$/ }).last().click(); await p.waitForTimeout(600);
  // Lesson step: Read aloud reads it one sentence at a time.
  await p.getByRole('button', { name: 'Read aloud' }).first().click(); await p.waitForTimeout(mode === 'works' ? 600 : 4600);
  const spoken = await p.evaluate(() => window.__spoken);
  out(mode, 'lesson sentences spoken', spoken.length, 'longest', Math.max(...spoken.map((s) => s.length)));
  out(mode, 'message', (await p.getByText('Read aloud did not start').count()) ? 'Read aloud did not start shown' : 'no message');
  if (mode === 'silent') { await b.close(); continue; }
  // Graded step 1: answer part, open Lessons, close it, answers are kept.
  await p.getByRole('button', { name: 'Next' }).last().click(); await p.waitForTimeout(2000);
  await answerReview(p, 'hsp', 1, 'dana');
  const before = await p.locator('main button[data-option][aria-pressed=true]').count();
  await p.getByRole('button', { name: 'Lessons' }).click(); await p.waitForTimeout(500);
  const sheet = p.getByRole('dialog');
  out('lessons sheet', (await sheet.innerText()).includes('What makes an HSP individualized') ? 'shows the lesson' : 'MISSING lesson');
  await sheet.getByRole('button', { name: 'Read aloud' }).click(); await p.waitForTimeout(300);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const after = await p.locator('main button[data-option][aria-pressed=true]').count();
  out('answers kept', before, after, before === after && before > 0 ? 'yes' : 'NO');
  await p.getByRole('button', { name: 'Check my work' }).click(); await p.waitForTimeout(1500);
  out('graded after lessons', (await p.locator('main [role=status]').last().innerText()).split('\n')[0]);
  out('ERR', errs.slice(0, 5));
  await b.close();
}
