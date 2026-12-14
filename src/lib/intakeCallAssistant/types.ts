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
 * The member's consent, logged by staff before recording starts. This log is
 * the consent. Nothing said after recording starts can stand in for it.
 */
export interface ConsentRecord {
  /** The staff member who asked. */
  askedBy: string;
  /** When they asked (ISO). */
  askedAt: string;
  /** When the answer was logged (ISO). Must be before recording started. */
  loggedAt: string;
  /** The consent wording that was read, by version. */
  wordingVersion: string;
  answer: 'yes' | 'no';
}

export interface Transcript {
  /** Made-up calls only until recording is approved. */
  fictional: true;
  consent: ConsentRecord | null;
  /** When recording started (ISO), or null when nothing was recorded. */
  recordingStartedAt: string | null;
  /**
   * Optional: the staff line, once recording starts, that says so and asks the
   * member to confirm. A No here stops the assistant; a Yes adds nothing to
   * the logged consent. Whether to use it at all is for counsel.
   */
  confirmationLineId: string | null;
  lines: TranscriptLine[];
}

export type ConsentStatus =
  /** Yes, logged before recording started. The only status that allows suggestions. */
  | 'logged'
  | 'not_logged'
  | 'declined'
  /** Logged at or after the start of recording: does not count. */
  | 'logged_late'
  /** The member said no when asked to confirm on the recording. */
  | 'withdrawn';

/** A passage removed from the transcript before it was stored or sent anywhere. */
export interface Redaction {
  lineId: string;
  /** 'ssn': removed by the rules. 'reported': a staff member reported a number the rules missed. */
  kind: 'ssn' | 'reported';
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
