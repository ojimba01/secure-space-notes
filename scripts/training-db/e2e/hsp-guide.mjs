// Narrated HSP guide: Next stays closed until the narration plays to the end,
// jumping the recording forward does not count, and a recording that fails to
// load shows Retry and Contact support.
import { open } from './lib.mjs';
const out = (...a) => console.log(...a);
const { b, p, errs } = await open('http://localhost:5198/training?as=staff&reminders=0');
out('HSP module before the guide:', (await p.locator('main').getByText(/^Opens after/).allInnerTexts()).join(' | '), '| HSP Start enabled:', await p.locator('main').getByText('Write an individualized HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]').getByRole('button').isEnabled());
const card = p.locator('main').getByText('Guide to completing the HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]');
await card.getByRole('button', { name: /^(Start|Resume)$/ }).click(); await p.waitForTimeout(1500);
const next = p.getByRole('button', { name: 'Next' });
out('slide 1 title:', await p.locator('section[aria-label^="Slide"] h2').innerText());
out('controls:', (await p.locator('main').getByRole('button').allInnerTexts()).join(' / '));
out('mute or seek control on the page:', await p.locator('audio[controls], input[type=range]').count());
out('Next open before listening:', await next.isEnabled());
const play = p.getByRole('button', { name: 'Play narration' });
if (await play.count()) await play.click();
await p.waitForTimeout(1500);
out('playing:', await p.evaluate(() => !document.querySelector('audio').paused));
out('transcript open:', await p.locator('section[aria-label="Transcript"]').isVisible());
await p.waitForTimeout(4000);
out('sentence marked as it is read:', await p.locator('section[aria-label="Transcript"] .bg-amber-100').innerText().catch(() => 'none'));
// Jump to the end: does not count as listening.
await p.evaluate(() => { const a = document.querySelector('audio'); a.currentTime = a.duration - 0.2; });
await p.waitForTimeout(1500);
out('after jumping to the end, Next open:', await next.isEnabled(), '| time back at', await p.evaluate(() => Math.round(document.querySelector('audio').currentTime)));
// Muting from outside is undone.
await p.evaluate(() => { const a = document.querySelector('audio'); a.muted = true; a.volume = 0; });
await p.waitForTimeout(1200);
out('muted after a script mutes it:', await p.evaluate(() => { const a = document.querySelector('audio'); return a.muted || a.volume < 1; }));
// Listen to the end.
if (await p.getByRole('button', { name: /^(Play|Resume) narration$/ }).count()) await p.getByRole('button', { name: /^(Play|Resume) narration$/ }).click();
await p.waitForFunction(() => document.querySelector('audio').ended, null, { timeout: 60000 });
await p.waitForTimeout(2000);
out('after listening, Next open:', await next.isEnabled(), '|', (await p.locator('main').innerText()).match(/Narration complete/)?.[0]);
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/hsp-guide-slide.png` });
await next.click(); await p.waitForTimeout(1500);
out('question 1:', (await p.locator('main').innerText()).match(/Kai Example[^?]*\?/)?.[0]);
out('Lessons button on the question:', await p.getByRole('button', { name: 'Lessons' }).count());
await p.getByText('There is no deadline, because Kai has somewhere to stay', { exact: true }).click();
await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
out('wrong answer ->', (await p.locator('main [role=status]').last().innerText()).replace(/\n+/g, ' | '));
await p.getByRole('button', { name: 'Try again' }).click(); await p.waitForTimeout(1200);
await p.getByText('02/28/2027, when the cousin’s lease ends', { exact: true }).click();
await p.getByRole('button', { name: 'Check answer' }).click(); await p.waitForTimeout(1200);
out('right answer ->', (await p.locator('main [role=status]').last().innerText()).split('\n')[0]);
await p.getByRole('button', { name: 'Next' }).last().click(); await p.waitForTimeout(2000);
out('lesson 2:', await p.locator('section[aria-label^="Slide"] h2').innerText(), '| Next open:', await next.isEnabled());
await p.waitForTimeout(12000);
out('lesson 2 marked sentence:', (await p.locator('section[aria-label="Transcript"] .bg-amber-100').innerText().catch(() => 'none')).slice(0, 70));
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/hsp-guide-transcript.png` });
// Back to lesson 1: already heard, Next open without listening again.
await p.getByRole('button', { name: 'Back' }).click(); await p.waitForTimeout(1500);
await p.getByRole('button', { name: 'Back' }).last().click(); await p.waitForTimeout(1500);
out('back on lesson 1, Next open:', await next.isEnabled(), '|', await p.locator('section[aria-label^="Slide"] h2').innerText());
// A recording that does not load.
await p.route('**/slide-01.mp3', (r) => r.abort());
await p.reload(); await p.waitForTimeout(2500);
const c2 = p.locator('main').getByText('Guide to completing the HSP', { exact: true }).locator('xpath=ancestor::*[.//button][1]');
if (await c2.count()) { await c2.getByRole('button', { name: /^(Start|Resume)$/ }).click(); await p.waitForTimeout(2000); }
out('load failure:', (await p.locator('body').innerText()).match(/This step did not load|narration did not load/)?.[0], '| Retry:', await p.getByRole('button', { name: 'Retry' }).count(), '| Contact support:', await p.getByRole('button', { name: 'Contact support' }).count(), '| Next:', await next.count() ? await next.isEnabled() : 'not shown');
await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/hsp-guide-failed.png` });
await p.unroute('**/slide-01.mp3');
await p.getByRole('button', { name: 'Retry' }).first().click(); await p.waitForTimeout(2000);
out('after Retry, slide:', await p.locator('section[aria-label^="Slide"] h2').innerText().catch(() => 'none'));
out('ERR', errs.filter((e) => !/slide-01\.mp3|ERR_FAILED/.test(e)).slice(0, 5));
await b.close();
