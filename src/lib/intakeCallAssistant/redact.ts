// Removes Social Security numbers from a transcript before it is stored,
// shown, summarised or sent to any AI service. The assistant never takes an
// SSN from a call, but a member may still say one. Removal here does not
// reach the audio or a provider's copy: each removal is reported so the
// incident steps in the design can be followed.
import type { Redaction, Transcript, TranscriptLine } from './types';

export const SSN_REMOVED = '[SSN removed]';

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};
const DIGIT_WORD = String.raw`(?:zero|oh|o|one|two|three|four|five|six|seven|eight|nine)`;
/** Nine or more spoken digits in a row ("one two three, four five ..."). */
const SPOKEN_RUN = new RegExp(String.raw`\b${DIGIT_WORD}(?:[\s,.-]+${DIGIT_WORD}){8,}\b`, 'gi');
/** 123-45-6789, 123 45 6789. Phone numbers (3-3-4) do not match. */
const GROUPED = /\b\d{3}[\s-]\d{2}[\s-]\d{4}\b/g;
/** Any nine digits together, removed only when the talk is about a Social Security number. */
const NINE = /\b\d{9}\b/g;
const SSN_TALK = /social security|\bSSN\b|\bsocial\b/i;

/** The line with any SSN replaced, and how many characters were removed. */
export function redactLine(text: string, ssnContext: boolean): { text: string; removed: number } {
  let removed = 0;
  const cut = (m: string) => {
    removed += m.length;
    return SSN_REMOVED;
  };
  let out = text.replace(GROUPED, cut);
  out = out.replace(SPOKEN_RUN, (m) => {
    const digits = m.toLowerCase().match(new RegExp(DIGIT_WORD, 'g')) ?? [];
    return digits.map((d) => DIGIT_WORDS[d]).join('').length === 9 || ssnContext ? cut(m) : m;
  });
  if (ssnContext) out = out.replace(NINE, cut);
  return { text: out, removed };
}

/**
 * A copy of the transcript with SSNs removed, and a record of each removal
 * (where and how long, never what). Talk counts as being about an SSN when
 * the line or the question before it mentions one.
 */
export function redactTranscript(transcript: Transcript): { transcript: Transcript; redactions: Redaction[] } {
  const redactions: Redaction[] = [];
  let lastQuestion = '';
  const lines: TranscriptLine[] = transcript.lines.map((line) => {
    if (line.speaker === 'staff') lastQuestion = line.text;
    const { text, removed } = redactLine(line.text, SSN_TALK.test(line.text) || SSN_TALK.test(lastQuestion));
    if (!removed) return line;
    redactions.push({ lineId: line.id, kind: 'ssn', length: removed });
    return { ...line, text };
  });
  return { transcript: { ...transcript, lines }, redactions };
}

export const REPORTED_REMOVED = '[Removed: reported by staff]';

/**
 * Lines a staff member reported because they still hold an SSN the rules
 * missed: the whole line is removed from the copy everyone reads, and each
 * report is logged like a removal. The rules then get a new test for the
 * pattern they missed.
 */
export function removeReportedLines(transcript: Transcript, lineIds: ReadonlySet<string>): { transcript: Transcript; redactions: Redaction[] } {
  const redactions: Redaction[] = [];
  const lines = transcript.lines.map((line) => {
    if (!lineIds.has(line.id)) return line;
    redactions.push({ lineId: line.id, kind: 'reported', length: line.text.length });
    return { ...line, text: REPORTED_REMOVED };
  });
  return { transcript: { ...transcript, lines }, redactions };
}
