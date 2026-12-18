// The support assistant (supabase/functions/support-answer) answers a request
// with Help guide screenshots, so every guide step needs its picture, and the
// app must recognise the assistant's replies.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export { GUIDES, shotFor } from './src/lib/helpGuides';`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm',
  alias: { '@': `${process.cwd()}/src` },
});
const { GUIDES, shotFor } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);

const fn = readFileSync('supabase/functions/support-answer/index.ts', 'utf8');
const lib = readFileSync('src/lib/support.ts', 'utf8');

test('every Help guide step has the screenshot the assistant sends', () => {
  const missing = GUIDES.flatMap((g) => g.steps.map((_, i) => shotFor(g, i))).filter((p) => !existsSync(`public${p}`));
  assert.deepEqual(missing, []);
});

test('guide ids pass the function’s id check', () => {
  for (const g of GUIDES) assert.match(g.id, /^[a-z0-9-]{1,60}$/, g.id);
});

test('the app and the function agree on the assistant’s author', () => {
  const id = (src, name) => src.match(new RegExp(`${name} = '([0-9a-f-]+)'`))?.[1];
  assert.ok(id(fn, 'ASSISTANT_AUTHOR'));
  assert.equal(id(fn, 'ASSISTANT_AUTHOR'), id(lib, 'SUPPORT_ASSISTANT'));
});

test('a new request asks the assistant', () => {
  assert.match(lib, /void askSupportAssistant\(data\.id\)/);
});

test('the assistant does not reply without pictures, twice, or after someone else', () => {
  assert.match(fn, /if \(!attachments\.length\) return/);
  assert.match(fn, /if \(count\) return/);
  assert.match(fn, /if \(since\) return/);
  assert.match(fn, /ticket\.created_by !== who\.user\.id/);
});

test('the assistant picks only from guides the person can see', () => {
  assert.match(fn, /sees\(g\.audience\)/);
  assert.match(fn, /from\('user_roles'\)/);
});
