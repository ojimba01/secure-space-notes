// The intake call assistant suggests answers only from what the member said,
// shows the words each came from, never overwrites a filled box without
// Replace, and never fills fields that must not come from a call.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export * from './src/lib/intakeCallAssistant/suggest'; export * from './src/lib/intakeCallAssistant/mapping'; export * from './src/lib/intakeCallAssistant/fictionalCall'; export * from './src/lib/intakeCallAssistant/redact';`,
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

const ok = (kind, checkedAgainst) => ({ kind, checkedAgainst });

test('a filled box is never overwritten: same, conflict, and Accept fills only empty boxes', () => {
  assert.equal(by.full_name.state, 'same');
  assert.equal(by.mco_number.state, 'same');
  assert.equal(by.client_phone.state, 'conflict');
  assert.equal(by.client_phone.current, '(609) 555-0199');
  assert.equal(by.client_phone.value, '(609) 555-0147');
  const accepted = Object.fromEntries(suggestions.map((s) => [s.field, ok('accepted', 'audio')]));
  const out = approvedAnswers(suggestions, accepted);
  assert.equal(out.client_phone, undefined, 'Accept does not replace');
  assert.equal(out.full_name, undefined);
  assert.equal(out.valid_id, undefined);
  assert.equal(out.birth_date, '04/03/1984');
  const replaced = approvedAnswers(suggestions, { client_phone: ok('replaced', 'member') });
  assert.deepEqual(replaced, { client_phone: '(609) 555-0147' });
});

test('nothing is approved without a decision', () => {
  assert.deepEqual(approvedAnswers(suggestions, {}), {});
  assert.deepEqual(approvedAnswers(suggestions, { birth_date: ok('skipped', 'audio') }), {});
});

test('names, numbers, dates, IDs, addresses and unsure lines need a check before they count', () => {
  for (const f of ['birth_date', 'emergency_contact_name', 'emergency_contact_phone', 'pcp_name', 'income_monthly', 'present_address', 'member_1_age', 'client_phone']) {
    assert.ok(by[f].mustVerify, f);
  }
  assert.equal(by.client_phone.verifyReason, 'Unclear audio');
  assert.equal(by.veteran.verifyReason, 'Unsure who spoke');
  assert.equal(by.birth_certificate.mustVerify, false);
  assert.equal(by.housing_status.mustVerify, false);
  assert.deepEqual(approvedAnswers(suggestions, { birth_date: ok('accepted') }), {}, 'no check, no answer');
  assert.deepEqual(approvedAnswers(suggestions, { birth_date: ok('accepted', 'document') }), { birth_date: '04/03/1984' });
  assert.deepEqual(approvedAnswers(suggestions, { birth_certificate: ok('accepted') }), { birth_certificate: 'Yes' });
});

test('consent: only a Yes logged before recording counts; a recorded confirmation never replaces it', () => {
  assert.equal(mod.consentStatus(FICTIONAL_CALL), 'logged');
  assert.ok(suggestions.length > 0);
  // No log: a recorded Yes is not consent.
  assert.equal(mod.consentStatus({ ...FICTIONAL_CALL, consent: null }), 'not_logged');
  assert.deepEqual(suggestAnswers({ ...FICTIONAL_CALL, consent: null }, {}), []);
  // Logged No.
  assert.equal(mod.consentStatus({ ...FICTIONAL_CALL, consent: { ...FICTIONAL_CALL.consent, answer: 'no' } }), 'declined');
  // Logged at or after the start of recording.
  const late = { ...FICTIONAL_CALL, consent: { ...FICTIONAL_CALL.consent, loggedAt: FICTIONAL_CALL.recordingStartedAt } };
  assert.equal(mod.consentStatus(late), 'logged_late');
  assert.deepEqual(suggestAnswers(late, {}), []);
  assert.equal(mod.consentStatus({ ...FICTIONAL_CALL, recordingStartedAt: null }), 'logged_late');
  // A No on the recording stops the assistant.
  const withdrawn = { ...FICTIONAL_CALL, lines: FICTIONAL_CALL.lines.map((l) => (l.id === 'L2' ? { ...l, text: 'No, please stop.' } : l)) };
  assert.equal(mod.consentStatus(withdrawn), 'withdrawn');
  assert.deepEqual(suggestAnswers(withdrawn, {}), []);
  // No recorded confirmation: the logged consent still stands on its own.
  assert.equal(mod.consentStatus({ ...FICTIONAL_CALL, confirmationLineId: null }), 'logged');
});

test('a line staff report is removed whole and logged without its words', () => {
  const { transcript, redactions } = mod.removeReportedLines(FICTIONAL_CALL, new Set(['L28']));
  assert.equal(transcript.lines.find((l) => l.id === 'L28').text, mod.REPORTED_REMOVED);
  assert.deepEqual(Object.keys(redactions[0]).sort(), ['kind', 'length', 'lineId']);
  assert.equal(redactions[0].kind, 'reported');
  const after = suggestAnswers(transcript, FICTIONAL_CURRENT_ANSWERS);
  assert.ok(after.every((s) => !s.evidence.quote.includes('967')), 'nothing is read from a removed line');
});

test('the prototype calls no outside service', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const dirs = ['src/lib/intakeCallAssistant', 'src/components/intakeCallAssistant', 'prototypes/intake-call-assistant'];
  for (const dir of dirs) {
    for (const f of await readdir(dir)) {
      const code = await readFile(`${dir}/${f}`, 'utf8');
      assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|supabase|anthropic|functions\.invoke|https?:\/\/(?!localhost)/i, `${dir}/${f}`);
    }
  }
});

test('a spoken SSN is removed before anything reads the transcript', () => {
  const { transcript, redactions } = mod.redactTranscript(FICTIONAL_CALL);
  assert.equal(redactions.length, 1);
  assert.deepEqual(Object.keys(redactions[0]).sort(), ['kind', 'length', 'lineId'], 'the removed words are not kept');
  const all = transcript.lines.map((l) => l.text).join(' ');
  assert.doesNotMatch(all, /000-12-3456/);
  assert.match(all, /\[SSN removed\]/);
  for (const s of suggestions) assert.doesNotMatch(s.evidence.quote, /000-12-3456/, s.field);
  assert.equal(by.ss_card.value, 'No');
  // The original is untouched; only the copy is redacted.
  assert.match(FICTIONAL_CALL.lines.find((l) => l.id === redactions[0].lineId).text, /000-12-3456/);
});

test('SSN redaction: grouped digits, spoken digits, nine digits in SSN talk; phone numbers and IDs stay', () => {
  const r = (text, ctx = false) => mod.redactLine(text, ctx).text;
  assert.equal(r('It is 000-12-3456.'), 'It is [SSN removed].');
  assert.equal(r('It is 000 12 3456.'), 'It is [SSN removed].');
  assert.equal(r('zero zero zero, one two, three four five six'), '[SSN removed]');
  assert.equal(r('My social is 000123456', true), 'My social is [SSN removed]');
  assert.equal(r('Call me at 609-555-0147.'), 'Call me at 609-555-0147.');
  assert.equal(r('My member ID is 99012345.'), 'My member ID is 99012345.');
  assert.equal(r('Medicaid number 000012345678.', true), 'Medicaid number 000012345678.');
  assert.equal(r('Unit 123456789 on the form.'), 'Unit 123456789 on the form.', 'nine digits outside SSN talk stay');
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
