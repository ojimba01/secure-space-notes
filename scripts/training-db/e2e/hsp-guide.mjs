// The HSP guide: reading without audio passes the whole module, the audio path
// marks the paragraph being read, and a recording that fails leaves the text
// and Next working. The questions are what is graded.
import { open } from './lib.mjs';
const out = (...a) => console.log(...a);
const { b, p, errs } = await open('http://localhost:5198/training?as=staff&reminders=0');
const hspStart = () => p.locator('main').getByText('Write an individualized HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]').getByRole('button');
out('HSP module before the guide:', (await p.locator('main').getByText(/^Opens after/).allInnerTexts()).join(' | '), '| HSP Start enabled:', await hspStart().isEnabled());
await p.locator('main').getByText('Guide to completing the HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]').getByRole('button', { name: /^(Start|Resume)$/ }).click();
await p.waitForTimeout(1500);
const lesson = p.locator('section[aria-label^="Lesson"]');
const next = () => p.getByRole('button', { name: /^(Next|Finish module)$/ }).last();

// Audio path on lesson 1.
out('lesson 1:', await lesson.locator('h2').innerText(), '| audio playing on arrival:', await p.evaluate(() => !document.querySelector('audio').paused));
out('Next open without listening:', await next().isEnabled());
await p.getByRole('button', { name: 'Listen' }).click(); await p.waitForTimeout(2500);
out('playing after Listen:', await p.evaluate(() => !document.querySelector('audio').paused), '| marked paragraph:', await lesson.locator('p.bg-amber-50').getAttribute('data-paragraph'));
await p.evaluate(() => { document.querySelector('audio').currentTime = 14; }); await p.waitForTimeout(1500);
out('after 14 s, marked paragraph:', await lesson.locator('p.bg-amber-50').getAttribute('data-paragraph'));
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/hsp-guide-lesson.png` });
await p.getByRole('button', { name: 'Pause audio' }).click(); await p.waitForTimeout(500);
out('paused:', await p.evaluate(() => document.querySelector('audio').paused));

// Text-only path through the whole module: read, answer, Next.
const answers = [
  ['There is no deadline, because Kai has somewhere to stay', '02/28/2027, the date Kai must leave'],
  [null, 'Kai reports a $600 balance. Confirm the amount and what Kai can pay before adding a monthly payment.'],
  [null, 'Verify it with Kai, or remove it from the plan'],
  [null, 'Kai will review suitable Trenton listings and submit applications. The case manager will send one-bedroom Trenton listings that fit Kai’s confirmed budget.'],
  [null, 'Review each goal’s purpose and replace the repeated action with a distinct step supported by Kai’s reported needs. If there is no supported health need, verify it or remove that goal.'],
];
for (const [i, [wrong, right]] of answers.entries()) {
  if (i > 0) out(`lesson ${i + 1}:`, await lesson.locator('h2').innerText(), '| Next open without listening:', await next().isEnabled());
  await next().click(); await p.waitForTimeout(1800);
  if (wrong) {
    await p.getByText(wrong, { exact: true }).click();
    await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
    out(`question ${i + 1} wrong ->`, (await p.locator('main [role=status]').last().innerText()).replace(/\n+/g, ' | '));
    await p.getByRole('button', { name: 'Try again' }).click(); await p.waitForTimeout(1200);
  }
  await p.getByText(right, { exact: true }).click();
  await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
  out(`question ${i + 1} ->`, (await p.locator('main [role=status]').last().innerText()).split('\n')[0]);
  if (i === 0) {
    // Back to the lesson from its question.
    await p.getByRole('button', { name: 'Back' }).last().click(); await p.waitForTimeout(1500);
    out('Back from question 1 shows:', await lesson.locator('h2').innerText());
    await next().click(); await p.waitForTimeout(1800);
    await p.getByText(right, { exact: true }).click();
    await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
  }
  await next().click(); await p.waitForTimeout(2000);
}
out('back on the list, guide:', (await p.locator('main').innerText()).match(/Guide to completing the HSP\s+About \d+ minutes · Version 1\s+(Completed[^\n]*)/)?.[1], '| HSP Start enabled:', await hspStart().isEnabled());

// A recording that does not load: the text and Next still work.
await p.route('**/slide-0*.mp3', (r) => r.abort());
await p.locator('main').getByText('Guide to completing the HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]').getByRole('button').click(); await p.waitForTimeout(1500);
await p.getByRole('button', { name: 'Listen' }).click(); await p.waitForTimeout(1500);
out('failed recording:', await p.getByText('The recording did not play. You can read the lesson above.').isVisible(), '| text shown:', (await lesson.locator('p[data-paragraph]').count()) > 0, '| Next open:', await next().isEnabled());
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/hsp-guide-failed.png` });
out('ERR', errs.filter((e) => !/slide-0\d\.mp3|ERR_FAILED|NotSupportedError|no supported source/i.test(e)).slice(0, 5));
await b.close();
