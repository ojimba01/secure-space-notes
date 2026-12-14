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
  /** Seconds from the start of the recording. */
  at: number;
  text: string;
  /** The transcription provider's confidence in the words, 0 to 1, when it gives one. */
  confidence?: number;
  /** The provider was unsure who spoke this line. */
  speakerUncertain?: boolean;
}

/**
 * Consent is asked before recording starts, so the request and the answer are
 * not in the recording. Staff record them here. Once recording starts, staff
 * say so and the member confirms; that exchange is the first recorded line.
 */
export interface ConsentRecord {
  /** The staff member who asked. */
  askedBy: string;
  /** When they asked, before recording started (ISO). */
  askedAt: string;
  /** The approved consent wording that was read, by version. */
  wordingVersion: string;
  answer: 'yes' | 'no';
  /** The staff line, right after recording starts, that asks the member to confirm. */
  confirmationLineId: string | null;
}

export interface Transcript {
  /** Made-up calls only until recording is approved. */
  fictional: true;
  consent: ConsentRecord | null;
  lines: TranscriptLine[];
}

/** A passage removed from the transcript before it was stored or sent anywhere. */
export interface Redaction {
  lineId: string;
  kind: 'ssn';
  /** How many characters were removed. The removed words are never kept. */
  length: number;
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
  /**
   * A matching quote does not prove the words were heard right: names,
   * numbers, dates, IDs, addresses and unsure lines are checked against the
   * audio, a document or the member before they can be accepted.
   */
  mustVerify: boolean;
  /** Why it must be checked. */
  verifyReason?: string;
}

export type DecisionKind = 'accepted' | 'replaced' | 'skipped';

/** What staff checked a value against before accepting it. */
export type CheckSource = 'audio' | 'document' | 'member';

/** A staff member's decision on one suggestion. */
export interface Decision {
  kind: DecisionKind;
  checkedAgainst?: CheckSource;
}
