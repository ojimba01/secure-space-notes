// Suggestions from a transcript, and the checks every suggestion must pass.
//
// The prototype reads answers with fixed rules (mapping.ts). A production
// version may ask a model for suggestions instead; its output goes through the
// same grounded() check, so a value that the quoted words do not say is
// dropped, whoever proposed it.
import { FIELD_INFO, FIELD_RULES, SHORT_LABEL, VERIFY_TEXT_FIELDS, type CallRule, type Picker } from './mapping';
import { redactTranscript } from './redact';
import type { AnswerKind, ConsentStatus, Decision, Suggestion, Transcript, TranscriptLine } from './types';

/** Below this, the provider was unsure of the words. */
export const LOW_CONFIDENCE = 0.85;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUMBER_WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6' };

const pad = (n: number | string) => String(n).padStart(2, '0');
const digits = (s: string) => s.replace(/\D/g, '');

/** "Yes", "No", or null when the answer does not open with either. */
export function readYesNo(answer: string): 'Yes' | 'No' | null {
  if (/^\s*(yes|yeah|yep|i do|i am|i have)\b/i.test(answer)) return 'Yes';
  if (/^\s*(no|nope|i don'?t|i do not|i'?m not|i am not|i haven'?t)\b/i.test(answer)) return 'No';
  return null;
}

/** "(609) 555-0147" from a spoken or typed number, or null. */
export function readPhone(answer: string): string | null {
  const m = answer.match(/\(?\b(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})\b/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : null;
}

/** MM/DD/YYYY, from "04/03/1984" or "April 3rd, 1984". A month alone is not a date. */
export function readDate(answer: string): string | null {
  const num = answer.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (num) return `${pad(num[1])}/${pad(num[2])}/${num[3]}`;
  const words = answer.match(new RegExp(String.raw`\b(${MONTHS.join('|')})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b`, 'i'));
  if (words) return `${pad(MONTHS.indexOf(words[1].toLowerCase()) + 1)}/${pad(words[2])}/${words[3]}`;
  return null;
}

/** "967" from "$967 a month", or null. Only an amount with a $ sign counts. */
export function readMoney(answer: string): string | null {
  const all = [...answer.matchAll(/\$\s?([\d,]+(?:\.\d{2})?)/g)];
  return all.length === 1 ? all[0][1].replace(/,/g, '') : null;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six)\b/g, (w) => NUMBER_WORDS[w])
    .replace(/[^a-z0-9+ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The one option whose label the answer says, or null when none or several. */
export function readChoice(answer: string, options: { value: string; label: string }[]): string | null {
  const said = normalize(answer);
  const hits = options.filter((o) => new RegExp(`\\b${normalize(o.label).replace(/\+/g, '\\+')}\\b`).test(said));
  return hits.length === 1 ? hits[0].value : null;
}

function runPicker(pick: Picker | undefined, answer: string): string | null {
  if (!pick) return answer.trim().replace(/\.$/, '') || null;
  if (typeof pick === 'function') return pick(answer);
  return answer.match(pick)?.[1]?.trim() ?? null;
}

/** The value for one rule from the member's answer, or why there is none. */
function readValue(rule: CallRule, answer: string): { value: string | null; reason?: string } {
  const options = FIELD_INFO.get(rule.field)?.options ?? [];
  switch (rule.kind) {
    case 'yes_no': {
      const v = readYesNo(answer);
      return v ? { value: v } : { value: null, reason: 'The answer has no clear yes or no.' };
    }
    case 'phone': {
      const v = readPhone(answer);
      return v ? { value: v } : { value: null, reason: 'No phone number was said.' };
    }
    case 'date': {
      const v = readDate(answer);
      return v ? { value: v } : { value: null, reason: 'No full date was said.' };
    }
    case 'money': {
      const v = readMoney(answer);
      return v ? { value: v } : { value: null, reason: 'No single dollar amount was said.' };
    }
    case 'number': {
      const v = runPicker(rule.pick ?? /\b(\d+)\b/, answer);
      return v && /^\d+$/.test(v) ? { value: v } : { value: null, reason: 'No number was said.' };
    }
    case 'choice': {
      const v = readChoice(answer, options);
      return v ? { value: v } : { value: null, reason: 'The answer does not name one of the form’s options.' };
    }
    case 'text': {
      const v = runPicker(rule.pick, answer);
      return v ? { value: v } : { value: null, reason: 'The answer does not say this.' };
    }
  }
}

/**
 * True when the quoted words say the value. Text must appear word for word;
 * other kinds must read back to the same value. Applied to every suggestion.
 */
export function grounded(kind: AnswerKind, value: string, quote: string, field?: string): boolean {
  if (!value.trim() || !quote.trim()) return false;
  switch (kind) {
    case 'text':
      return quote.toLowerCase().includes(value.toLowerCase());
    case 'yes_no':
      return readYesNo(quote) === value;
    case 'phone':
      return digits(quote).includes(digits(value)) && digits(value).length === 10;
    case 'date':
      return readDate(quote) === value;
    case 'money':
      return readMoney(quote) === value;
    case 'number':
      return new RegExp(`\\b${value}\\b`).test(quote);
    case 'choice': {
      const options = (field && FIELD_INFO.get(field)?.options) || [];
      return readChoice(quote, options) === value;
    }
  }
}

/** The member's answer to each staff question: the member's lines until staff speak again. */
export function questionAnswers(lines: TranscriptLine[]): { question: TranscriptLine; answer: TranscriptLine[] }[] {
  const out: { question: TranscriptLine; answer: TranscriptLine[] }[] = [];
  for (const line of lines) {
    if (line.speaker === 'staff') out.push({ question: line, answer: [] });
    else out.at(-1)?.answer.push(line);
  }
  return out.filter((qa) => qa.answer.length);
}

/** The value as the form shows it: a choice's label, an amount with $. */
export function displayValue(field: string, kind: AnswerKind, value: string | null): string {
  if (value == null || value === '') return '';
  if (kind === 'choice') return FIELD_INFO.get(field)?.options?.find((o) => o.value === value)?.label ?? value;
  if (kind === 'money') return `$${value}`;
  return value;
}

/**
 * Where consent stands. Only a Yes logged before recording started counts;
 * a recorded confirmation never stands in for it, but a No there stops the
 * assistant.
 */
export function consentStatus(transcript: Transcript): ConsentStatus {
  const c = transcript.consent;
  if (!c) return 'not_logged';
  if (c.answer !== 'yes') return 'declined';
  if (!transcript.recordingStartedAt || Date.parse(c.loggedAt) >= Date.parse(transcript.recordingStartedAt)) return 'logged_late';
  if (transcript.confirmationLineId) {
    const qa = questionAnswers(transcript.lines).find((q) => q.question.id === transcript.confirmationLineId);
    if (qa && readYesNo(qa.answer.map((l) => l.text).join(' ')) === 'No') return 'withdrawn';
  }
  return 'logged';
}

export const consentGiven = (transcript: Transcript): boolean => consentStatus(transcript) === 'logged';

/** Why a value must be checked before Accept, or null. */
function verifyReason(field: string, kind: AnswerKind, answer: TranscriptLine[]): string | null {
  if (answer.some((l) => l.speakerUncertain)) return 'Unsure who spoke';
  if (answer.some((l) => (l.confidence ?? 1) < LOW_CONFIDENCE)) return 'Unclear audio';
  if (kind === 'phone') return 'Phone number';
  if (kind === 'date') return 'Date';
  if (kind === 'money' || kind === 'number') return 'Number';
  if (VERIFY_TEXT_FIELDS.has(field)) return /address/.test(field) ? 'Address' : /number/.test(field) ? 'ID' : 'Name';
  return null;
}

/**
 * Suggestions for the form, compared with what it already holds. Without the
 * member's consent on record, there are none.
 */
export function suggestAnswers(transcript: Transcript, current: Record<string, string> = {}): Suggestion[] {
  if (!consentGiven(transcript)) return [];
  // Suggestions are only ever read from the redacted transcript.
  const safe = redactTranscript(transcript).transcript;
  const qas = questionAnswers(safe.lines).filter((qa) => qa.question.id !== transcript.confirmationLineId);
  const out: Suggestion[] = [];
  for (const rule of FIELD_RULES) {
    if (rule.source !== 'call') continue;
    // The last time the question was asked wins: a member may correct themselves.
    const qa = [...qas].reverse().find((q) => rule.cue.test(q.question.text));
    if (!qa) continue;
    const quote = qa.answer.map((l) => l.text).join(' ');
    const read = readValue(rule, quote);
    // Nothing reported for a follow-up box the answer simply does not fill.
    if (read.value === null && rule.kind === 'text' && rule.pick) continue;
    if (read.value === null && /^member_\d+_|^county_[2-4]$/.test(rule.field)) continue;
    const value = read.value !== null && grounded(rule.kind, read.value, quote, rule.field) ? read.value : null;
    const info = FIELD_INFO.get(rule.field);
    const existing = (current[rule.field] ?? '').trim();
    const why = value === null ? null : verifyReason(rule.field, rule.kind, qa.answer);
    out.push({
      field: rule.field,
      label: info?.label ?? rule.field,
      section: info?.section ?? '',
      kind: rule.kind,
      value,
      evidence: { questionLineId: qa.question.id, answerLineIds: qa.answer.map((l) => l.id), quote },
      sensitive: !!rule.sensitive,
      current: existing || null,
      state: value === null ? 'unclear' : !existing ? 'fill' : existing === value ? 'same' : 'conflict',
      reason: value === null ? read.reason ?? 'The answer does not say this.' : undefined,
      mustVerify: !!why,
      verifyReason: why ?? undefined,
    });
  }
  return out;
}

/** The decision counts: a value that must be checked needs what it was checked against. */
export function decisionStands(s: Suggestion, d: Decision | undefined): boolean {
  if (!d || d.kind === 'skipped' || s.value === null) return false;
  if (s.mustVerify && !d.checkedAgainst) return false;
  return (d.kind === 'accepted' && s.state === 'fill') || (d.kind === 'replaced' && s.state === 'conflict');
}

/**
 * The answers staff approved, to place in the Client Intake as a draft.
 * Accept only fills an empty box; only Replace changes a filled one; a name,
 * number, date, ID, address or unsure line counts only once checked.
 * Nothing is saved or submitted here.
 */
export function approvedAnswers(suggestions: Suggestion[], decisions: Record<string, Decision>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of suggestions) if (decisionStands(s, decisions[s.field])) out[s.field] = s.value as string;
  return out;
}

export interface SummaryLine {
  heading: string;
  text: string;
  /** The transcript lines the sentence rests on. */
  lineIds: string[];
}

/**
 * A suggested summary, one sentence per answer that was read, and one listing
 * what was asked but not answered clearly. It repeats only values that passed
 * grounded(); it adds nothing.
 */
export function suggestedSummary(suggestions: Suggestion[]): SummaryLine[] {
  const lines: SummaryLine[] = [];
  const read = suggestions.filter((s) => s.value !== null);
  const sections = [...new Set(read.map((s) => s.section))];
  for (const section of sections) {
    const items = read.filter((s) => s.section === section);
    lines.push({
      heading: section,
      text: items.map((s) => `${shortLabel(s)}: ${displayValue(s.field, s.kind, s.value).replace(/\.$/, '')}.`).join(' '),
      lineIds: [...new Set(items.flatMap((s) => s.evidence.answerLineIds))],
    });
  }
  const unclear = suggestions.filter((s) => s.value === null);
  if (unclear.length)
    lines.push({
      heading: 'Asked, not answered clearly',
      text: `${unclear.map(shortLabel).join(', ')}.`,
      lineIds: [...new Set(unclear.flatMap((s) => s.evidence.answerLineIds))],
    });
  return lines;
}

/** "3. Do you have a valid ID card?" -> "Do you have a valid ID card?" */
export const plainLabel = (label: string) => label.replace(/^\d+\.\s*/, '').replace(/\?$/, '');

/** The summary's name for a field. */
export const shortLabel = (s: Pick<Suggestion, 'field' | 'label'>) => SHORT_LABEL[s.field] ?? plainLabel(s.label);
