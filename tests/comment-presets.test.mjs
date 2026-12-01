// The ready-made comments offered on a question fit that question: "check
// this date" only on a date, "check the spelling" only on words, "add more
// detail" only where an answer has room for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export { presetsFor, COMMENT_PRESETS } from './src/lib/formComments';`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  // The Supabase client is not needed to choose comments.
  plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^@\/integrations/ }, () => ({ path: 'stub', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {};' })); } }],
});
const { presetsFor, COMMENT_PRESETS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const keys = (field, label) => presetsFor({ field, label }).map((p) => p.key);

test('a name is never asked to check a date', () => {
  for (const [field, label] of [['full_name', 'Full name'], ['Member Name', 'Member name'], ['Provider Case Manager Name', 'Provider case manager name']]) {
    const k = keys(field, label);
    assert.ok(!k.includes('date'), `${label}: ${k}`);
    assert.ok(!k.includes('detail'), `${label}: ${k}`);
    assert.ok(k.includes('spelling'), `${label}: ${k}`);
    assert.ok(k.includes('mismatch'), `${label}: ${k}`);
  }
});

test('a date gets the date comment, not spelling or detail', () => {
  for (const [field, label] of [['birth_date', 'Date of birth'], ['Date1_af_date', 'Date'], ['Target Date to CompleteRow1', 'Target date to complete'], ['Date CompletedRow2', 'Date completed']]) {
    const k = keys(field, label);
    assert.ok(k.includes('date'), `${label}: ${k}`);
    assert.ok(!k.includes('spelling') && !k.includes('detail'), `${label}: ${k}`);
  }
});

test('a written answer can ask for more detail, and is not a date', () => {
  const k = keys('Progress updateRow1', 'Progress update');
  assert.ok(k.includes('detail') && k.includes('spelling') && !k.includes('date'), String(k));
  const goal = keys('What is your overall goal for housing Required field please limit to couple of sentencesRow1', 'What is your overall goal for housing? (Required, a couple of sentences)');
  assert.ok(goal.includes('detail') && !goal.includes('date') && !goal.includes('mismatch'), String(goal));
});

test('an ID or phone gets neither spelling nor detail', () => {
  for (const [field, label] of [['Medicaid ID', 'Medicaid ID'], ['Provider Case Manager Phone', 'Provider case manager phone']]) {
    const k = keys(field, label);
    assert.ok(!k.includes('spelling') && !k.includes('detail') && !k.includes('date') && k.includes('mismatch'), `${label}: ${k}`);
  }
});

test('the whole form keeps every comment, and every question keeps the two general ones', () => {
  assert.equal(presetsFor(null).length, COMMENT_PRESETS.length);
  for (const [f, l] of [['x', 'Full name'], ['y', 'Date'], ['z', 'Notes']]) {
    const k = keys(f, l);
    assert.ok(k.includes('update') && k.includes('missing'));
  }
});
