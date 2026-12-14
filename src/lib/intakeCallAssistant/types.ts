// The intake call assistant keeps three things apart:
//   1. the verbatim transcript, exactly as transcribed, never edited;
//   2. suggestions, each quoting the transcript lines it came from;
//   3. the answers a staff member approved, which alone reach the Client Intake.
// Nothing here saves, submits or overwrites anything.

export type Speaker = 'staff' | 'member';

/** One line of the verbatim transcript. */
export interface TranscriptLine {
  id: string;
  speaker: Speaker;
  /** Seconds from the start of the call. */
  at: number;
  text: string;
}

export interface Transcript {
  /** Made-up calls only until recording is approved. */
  fictional: true;
  consentLineId: string | null;
  lines: TranscriptLine[];
}

/** How an answer is read from the member's words. */
export type AnswerKind = 'text' | 'yes_no' | 'choice' | 'phone' | 'date' | 'money' | 'number';

/** Where a suggestion came from: the question asked and the member's answer, word for word. */
export interface Evidence {
  questionLineId: string;
  answerLineIds: string[];
  /** The member's words the value was read from. */
  quote: string;
}

export type SuggestionState =
  /** A value was read, and the box is empty: Accept fills it. */
  | 'fill'
  /** The box already holds the same value. */
  | 'same'
  /** The box holds something different: only Replace changes it. */
  | 'conflict'
  /** The question was asked but the answer gives no clear value. Staff enter it. */
  | 'unclear';

export interface Suggestion {
  /** The Client Intake web form field (the PDF box). */
  field: string;
  label: string;
  section: string;
  kind: AnswerKind;
  /** null when the answer was unclear. */
  value: string | null;
  evidence: Evidence;
  sensitive: boolean;
  state: SuggestionState;
  /** What the form holds now, for 'same' and 'conflict'. */
  current: string | null;
  /** Why no value was read, for 'unclear'. */
  reason?: string;
}

/** A staff member's decision on one suggestion. */
export type Decision = 'accepted' | 'replaced' | 'skipped';
