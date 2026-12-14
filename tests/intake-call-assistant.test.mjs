// The intake call assistant suggests answers only from what the member said,
// shows the words each came from, never overwrites a filled box without
// Replace, and never fills fields that must not come from a call.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export * from './src/lib/intakeCallAssistant/suggest'; export * from './src/lib/intakeCallAssistant/mapping'; export * from './src/lib/intakeCallAssistant/fictionalCall';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
  alias: { '@': `${process.cwd()}/src` },
  external: ['pdf-lib'],
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const { suggestAnswers, approvedAnswers, suggestedSummary, grounded, FIELD_RULES, unmappedFields, FICTIONAL_CALL, FICTIONAL_CURRENT_ANSWERS } = mod;

const suggestions = suggestAnswers(FICTIONAL_CALL, FICTIONAL_CURRENT_ANSWERS);
const by = Object.fromEntries(suggestions.map((s) => [s.field, s]));

test('every Client Intake field has a rule', () => {
  assert.deepEqual(unmappedFields(), []);
});

test('fields that must never come from a call get no suggestion', () => {
  for (const f of ['ssn', 'alien_number', 'cert_client_signature', 'cert_staff_signature', 'exp_total', 'member_1_name']) {
    assert.equal(FIELD_RULES.find((r) => r.field === f).source === 'call', false, f);
    assert.equal(by[f], undefined, f);
  }
});

test('answers the member gave are read, word for word or as the form needs them', () => {
  assert.equal(by.birth_date.value, '04/03/1984');
  assert.equal(by.emergency_contact_name.value, 'Casey Sample');
  assert.equal(by.emergency_contact_relationship.value, 'sister');
  assert.equal(by.emergency_contact_phone.value, '(609) 555-0162');
  assert.equal(by.birth_certificate.value, 'Yes');
  assert.equal(by.ss_card.value, 'No');
  assert.equal(by.birth_city.value, 'Trenton');
  assert.equal(by.pcp_name.value, 'Dr. Lee');
  assert.equal(by.pcp_practice.value, 'Mercer Family Health');
  assert.equal(by.income_type.value, 'SSI');
  assert.equal(by.income_monthly.value, '967');
  assert.equal(by.present_address.value, '22 Elm Street, Trenton, New Jersey 08608');
  assert.equal(by.housing_status.value, 'Temporarily_Housed');
  assert.equal(by.bedrooms.value, '2_Bedrooms');
  assert.equal(by.county_1.value, 'Mercer');
  assert.equal(by.county_2.value, 'Middlesex');
  assert.equal(by.member_1_age.value, '9');
  assert.equal(by.member_1_relationship.value, 'son');
});

test('every suggestion shows its evidence, and its value is in the quoted words', () => {
  const ids = new Set(FICTIONAL_CALL.lines.map((l) => l.id));
  for (const s of suggestions) {
    assert.ok(ids.has(s.evidence.questionLineId), s.field);
    assert.ok(s.evidence.answerLineIds.length && s.evidence.answerLineIds.every((id) => ids.has(id)), s.field);
    assert.ok(s.evidence.quote.length, s.field);
    if (s.value !== null) assert.ok(grounded(s.kind, s.value, s.evidence.quote, s.field), s.field);
  }
});

test('unclear answers stay empty with a reason, never guessed', () => {
  assert.equal(by.valid_id.state, 'unclear');
  assert.equal(by.valid_id.value, null);
  assert.equal(by.transportation.value, null);
  assert.equal(by.transportation_type.value, null);
  assert.equal(by.domestic_violence.value, null);
  assert.ok(by.domestic_violence.sensitive);
  // Depression was mentioned, but the diagnoses question was never asked.
  assert.equal(by.mental_health_diagnoses, undefined);
  // A name the member never said stays empty.
  assert.equal(by.member_1_name, undefined);
  // Questions not asked get nothing.
  assert.equal(by.veteran.value, 'No');
  assert.equal(by.hiv_status, undefined);
});

test('a filled box is never overwritten: same, conflict, and Accept fills only empty boxes', () => {
  assert.equal(by.full_name.state, 'same');
  assert.equal(by.mco_number.state, 'same');
  assert.equal(by.client_phone.state, 'conflict');
  assert.equal(by.client_phone.current, '(609) 555-0199');
  assert.equal(by.client_phone.value, '(609) 555-0147');
  const accepted = Object.fromEntries(suggestions.map((s) => [s.field, 'accepted']));
  const out = approvedAnswers(suggestions, accepted);
  assert.equal(out.client_phone, undefined, 'Accept does not replace');
  assert.equal(out.full_name, undefined);
  assert.equal(out.valid_id, undefined);
  assert.equal(out.birth_date, '04/03/1984');
  const replaced = approvedAnswers(suggestions, { client_phone: 'replaced' });
  assert.deepEqual(replaced, { client_phone: '(609) 555-0147' });
});

test('nothing is approved without a decision', () => {
  assert.deepEqual(approvedAnswers(suggestions, {}), {});
  assert.deepEqual(approvedAnswers(suggestions, { birth_date: 'skipped' }), {});
});

test('no consent, no suggestions', () => {
  const declined = { ...FICTIONAL_CALL, lines: FICTIONAL_CALL.lines.map((l) => (l.id === 'L2' ? { ...l, text: 'No, please do not record.' } : l)) };
  assert.deepEqual(suggestAnswers(declined, {}), []);
  assert.deepEqual(suggestAnswers({ ...FICTIONAL_CALL, consentLineId: null }, {}), []);
});

test('the grounding check rejects invented values', () => {
  assert.equal(grounded('text', 'Casey Sample', 'My sister, Casey Sample.'), true);
  assert.equal(grounded('text', 'Casey Smith', 'My sister, Casey Sample.'), false);
  assert.equal(grounded('yes_no', 'Yes', 'I think it expired.'), false);
  assert.equal(grounded('date', '03/01/2026', 'March of this year.'), false);
  assert.equal(grounded('money', '1000', 'Around $900.'), false);
  assert.equal(grounded('phone', '(609) 555-0100', 'It is 609-555-0147.'), false);
  assert.equal(grounded('choice', 'Already_Homeless', 'I stay with my sister.', 'housing_status'), false);
});

test('every field asked on a call has a short summary name', () => {
  for (const r of FIELD_RULES) if (r.source === 'call') assert.ok(mod.SHORT_LABEL[r.field], r.field);
});

test('the suggested summary repeats only read values and lists unclear ones', () => {
  const summary = suggestedSummary(suggestions);
  const text = summary.map((l) => `${l.heading}: ${l.text}`).join(' ');
  assert.match(text, /Temporarily housed/);
  assert.match(text, /Asked, not answered clearly: Has valid ID/);
  assert.doesNotMatch(text, /depression/i, 'nothing beyond the read answers');
  for (const l of summary) assert.ok(l.lineIds.length);
});
