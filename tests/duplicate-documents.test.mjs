// The same file is never filed twice: the upload says where it already is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export { duplicateMessage } from './src/lib/duplicateDocuments';`, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'no-supabase',
    setup(b) {
      b.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = {};', loader: 'js' }));
    },
  }],
});
const { duplicateMessage } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const copy = { id: 'f-1', client_id: 'c-1', title: 'Approval letter', form_type: 'Approval Letter', created_at: '2026-11-03T15:00:00Z', clientName: 'Dana Whitfield' };

test('the same client says this client', () => {
  assert.equal(duplicateMessage(copy, 'c-1'), 'This file is already saved on this client as Approval letter, added 11/03/2026.');
});

test('another client is named', () => {
  assert.equal(duplicateMessage(copy, 'c-2'), 'This file is already saved on Dana Whitfield as Approval letter, added 11/03/2026.');
});
