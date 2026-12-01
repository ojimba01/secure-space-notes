// The Housing Stabilization Plan's action rows print readably.
//
// Each row is about two lines tall. A printed row uses one size (8pt, smaller
// only as far as keeps a long answer to two lines), and a goal's person
// responsible is printed once, not on every action row.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { build } from 'esbuild';
import { PDFDocument, PDFRawStream } from 'pdf-lib';

const bundle = await build({
  stdin: {
    contents: `export { fitMultilineText } from './src/lib/pdfFormFields'; export * from './src/lib/pdfTwoLineCells';`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const lib = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const filled = async (values) => {
  const doc = await PDFDocument.load(readFileSync('public/form-templates/housing-stabilization-plan.pdf'));
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values)) form.getTextField(name).setText(value);
  return doc.save({ updateFieldAppearances: false });
};

/** What the printed page draws for a field: its text and type size. */
const drawn = async (bytes, name) => {
  const doc = await PDFDocument.load(bytes);
  const field = doc.getForm().getTextField(name);
  const ap = doc.context.lookup(field.acroField.getWidgets()[0].getNormalAppearance());
  const raw = ap instanceof PDFRawStream ? ap.contents : ap.getContents();
  let text;
  try { text = new TextDecoder().decode(inflateSync(raw)); } catch { text = new TextDecoder().decode(raw); }
  const sizes = [...text.matchAll(/([\d.]+) Tf/g)].map((m) => Number(m[1]));
  const lines = [...text.matchAll(/(?:<([0-9A-Fa-f]+)>|\(((?:\\.|[^\\)])+)\)) Tj/g)].length;
  return { size: sizes[0], lines, value: field.getText() };
};

test('a short row prints at 8pt on one line', async () => {
  const out = await lib.fitMultilineText(await filled({ ActionsRow1: 'Gather documents', 'Progress updateRow1': 'In progress' }));
  for (const name of ['ActionsRow1', 'Progress updateRow1']) {
    const d = await drawn(out, name);
    assert.equal(d.size, 8, name);
    assert.equal(d.lines, 1, name);
  }
});

test('a longer row wraps to two lines at 8pt instead of shrinking', async () => {
  const out = await lib.fitMultilineText(
    await filled({ ActionsRow1: 'Contact housing authority and submit applications for three affordable units in the county' }),
  );
  const d = await drawn(out, 'ActionsRow1');
  assert.equal(d.size, 8);
  assert.equal(d.lines, 2);
});

test('a goal’s person responsible prints once, and the saved answer is kept', async () => {
  const out = await lib.fitMultilineText(
    await filled({
      ActionsRow1: 'Apply', 'Person ResponsibleRow1': 'Jordan Ellis',
      ActionsRow2: 'Follow up', 'Person ResponsibleRow2': 'Jordan Ellis',
      ActionsRow4: 'Budget', 'Person ResponsibleRow4': 'Jordan Ellis',
    }),
  );
  assert.equal((await drawn(out, 'Person ResponsibleRow1')).lines, 1);
  const second = await drawn(out, 'Person ResponsibleRow2');
  assert.equal(second.lines, 0, 'the repeated name is drawn again');
  assert.equal(second.value, 'Jordan Ellis', 'the field lost its answer');
  // Goal 2 starts at row 4: its first name prints.
  assert.equal((await drawn(out, 'Person ResponsibleRow4')).lines, 1);
});

test('a different person on the same goal still prints', () => {
  const repeated = lib.repeatedResponsible(new Map([
    ['Person ResponsibleRow1', 'Jordan Ellis'],
    ['Person ResponsibleRow2', 'Member'],
    ['Person ResponsibleRow3', 'jordan  ellis'],
    ['Person ResponsibleRow1_2', 'Jordan Ellis'],
  ]));
  assert.deepEqual([...repeated], ['Person ResponsibleRow3']);
});
