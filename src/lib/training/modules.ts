// 2027 Required Learning: what each module teaches.
//
// A module is instruction, fictional practice and a scored demonstration of
// the real skill, in that order. Practice runs on the real screens over
// made-up records (src/lib/practice/sandbox.ts), or on fictional records shown
// beside the questions (review steps).
//
// Grading happens in the database, never here: each graded step starts an
// attempt that hands out a fictional scenario, and what the person did is sent
// back and checked against an answer key the browser never sees
// (docs/required-learning-2027.sql and docs/required-learning-2027-seed.sql).
// Step numbers in that seed must match the steps below.
//
// Raise a module's version when what it teaches changes. A completion counts
// only for the version it was earned on.
import type { Tables } from '@/lib/practice/query';
import { HSP_MODULE, QA_MODULE } from './content';
import { HSP_GUIDE_SLIDES } from './hspGuide';

export const PROGRAM = {
  id: 'required-learning-2027',
  title: '2027 Required Learning',
  /** From this day, with the lock on, a person with unfinished modules sees only training. */
  effectiveDate: '2027-01-01',
} as const;

/** What a person does in their job, which decides their modules. */
/** 'none' is set on purpose for an account with no modules, such as a test user. */
export type Responsibility = 'casework' | 'billing' | 'qa_review' | 'none';

export type Screen = 'touchpoints' | 'calendar' | 'billing';

export interface Instruction {
  kind: 'instruction';
  title: string;
  points: string[];
}

export interface Exercise {
  kind: 'practice' | 'demonstration';
  title: string;
  /** What to do, shown throughout. {name} is filled in from the scenario. */
  task: string;
  /** Step-by-step help. Practice shows it; a demonstration does not. */
  hints: string[];
  screen: Screen;
  /**
   * Buttons the exercise adds, which record a mark instead of doing anything.
   * `until` closes the button once the records show the next step was taken,
   * so a mark can only come before it.
   */
  marks?: { id: string; label: string; until?: (db: Tables) => boolean }[];
  /** Which facts about the practice records are sent for grading (./evidence.ts). */
  evidence: 'contact' | 'billing';
}

export interface Question {
  kind: 'question';
  question: string;
  options: string[];
}

/** A choice from a list. `path` is where the answer goes in what is sent for grading. */
export interface ReviewField {
  path: string;
  label: string;
  options: { id: string; label: string }[];
  /** Several answers may be chosen. */
  multi?: boolean;
  /** A heading shown above this field, such as a question the voice guide asks. */
  ask?: string;
  /** Show this field only once the field at `path` has an answer outside `notIn`. */
  showWhen?: { path: string; notIn: string[] };
}

export interface ReviewSource {
  title: string;
  lines: string[];
}

export interface ReviewContent {
  sources: ReviewSource[];
  fields: ReviewField[];
}

/** Fictional records with questions about them, answered by choosing. */
export interface Review {
  kind: 'review';
  title: string;
  task: string;
  /** Content for each scenario the server can hand out, by scenario id. */
  content: Record<string, ReviewContent>;
}

/**
 * A slide read aloud from recorded audio. Next opens only once the narration
 * has played to the end; there is no mute, seek or skip. The server checks
 * that the slide was open at least as long as its audio.
 */
export interface Slide {
  kind: 'slide';
  title: string;
  /** The main points shown on the slide. */
  points: string[];
  /** What the audio says, shown as the transcript. */
  narration: string;
  /** The recording, under public/. */
  audio: string;
}

export type ModuleStep = Instruction | Exercise | Question | Review | Slide;

export interface TrainingModule {
  id: string;
  version: number;
  title: string;
  responsibility: Responsibility;
  /** Modules that must be passed before this one opens. */
  prerequisites?: string[];
  minutes: number;
  steps: ModuleStep[];
}

/** The practice claim has been marked as billed (or answered since). */
const claimFiled = (db: Tables) => {
  const r = (db.billing_cycles ?? []).find((x: { id: string }) => x.id === 'practice-claim') as { billing_status?: string } | undefined;
  return !!r && r.billing_status !== 'Not Billed';
};

// ---- modules ------------------------------------------------------------------

const recordContact: TrainingModule = {
  id: 'record-contact',
  version: 1,
  title: 'Record a touchpoint and write its note',
  responsibility: 'casework',
  minutes: 8,
  steps: [
    {
      kind: 'instruction',
      title: 'Record a contact',
      points: [
        'Record every contact, including phone, email and video. These do not replace the in-person visit required in each 30-day cycle.',
        'For an in-person visit, select Start visit when you arrive and End visit when you leave. Then record what happened with Record contact.',
        'Start and End times alone are not a contact note.',
        'Before you save, check the contact date, method, duration, person who made it, note and NJHMIS details.',
        'Saving a contact does not file anything in NJHMIS. You download the weekly HMIS case log and file it yourself.',
      ],
    },
    {
      kind: 'practice',
      title: 'Practice: record yesterday’s phone call',
      task: 'Record yesterday’s {duration}-minute phone call with Casey Example, with a note built from your selections.',
      hints: [
        'You start on My touchpoints, the screen you see after you sign in. Admins start on Clients: select Team touchpoints in the menu, then My cases.',
        'Find Casey Example and select Record contact.',
        'Confirm that Contact made by is you. Check that the date is yesterday and the contact method is Phone. Enter the call’s duration: 0 in Hours and {duration} in Minutes.',
        'Select Build note. Choose only what happened, then select Generate note.',
        'Read the note. Check “I reviewed this note and confirm that it accurately reflects the contact”, then select Use this note.',
        'In Review NJHMIS details, check the values against the call. Face-to-Face must be No.',
        'Select Save contact and confirm that the call shows as Completed.',
      ],
      screen: 'touchpoints',
      evidence: 'contact',
    },
    {
      kind: 'question',
      question: 'You saved Casey’s phone call. Does Casey still need an in-person visit this cycle?',
      options: ['No, the call counts as this cycle’s touchpoint', 'Yes, a phone call does not count as the in-person visit', 'Only if the call was shorter than 15 minutes'],
    },
    {
      kind: 'question',
      question: 'Who sends your HMIS case log to NJHMIS?',
      options: ['The app sends it when I save a contact', 'I do, after downloading it', 'My supervisor does'],
    },
    {
      kind: 'demonstration',
      title: 'Show the skill',
      task: 'Riley Placeholder phoned you today for {duration} minutes. Record the contact with a note, and make sure the NJHMIS details are right.',
      hints: [],
      screen: 'touchpoints',
      evidence: 'contact',
    },
  ],
};

const calendarVisit: TrainingModule = {
  id: 'calendar-visit',
  version: 2,
  title: 'Report a client visit from Calendar',
  responsibility: 'casework',
  minutes: 10,
  steps: [
    {
      kind: 'instruction',
      title: 'A visit happening now',
      points: [
        'Open Calendar and select today’s visit. Select Start visit when you arrive.',
        'Start visit records the time and asks your phone for your location. If location is off or cannot be found, the visit still starts and only the time is recorded.',
        'Select End visit when you leave. You can also end it from the bar at the bottom of any page.',
        'Then select Record contact. The client and date are filled in. Check them, build the note and save.',
      ],
    },
    {
      kind: 'instruction',
      title: 'A visit that already happened',
      points: [
        'For a visit that already happened, find its Calendar entry and select Record contact.',
        'Enter the actual visit date, confirm In person, add the duration and note, then save.',
        'Do not press Start visit afterward. It records the time you press it, not the time of the earlier visit.',
      ],
    },
    {
      kind: 'practice',
      title: 'Practice: today’s visit',
      task: 'You are visiting Riley Placeholder today. Start the visit, end it, then record the contact with a note.',
      hints: [
        'In the menu, select Calendar. On a phone, open the menu first with the button at the top left.',
        'Today’s appointments are listed under today’s date, beside the calendar on a computer and below it on a phone. Select the visit with Riley Placeholder.',
        'Select Start visit. In practice your location is never asked, so you see what happens when it is unavailable.',
        'Select End visit, here or on the bar at the bottom of the page.',
        'Select the visit again, then Record contact.',
        'Check the client, that the date is today and that the contact method is In person. Enter the duration of the visit.',
        'Select Build note. Choose only what happened, then select Generate note.',
        'Read the note. Check “I reviewed this note and confirm that it accurately reflects the contact”, then select Use this note.',
        'In Review NJHMIS details, check the values against the visit. Face-to-Face must be Yes.',
        'Select Save contact.',
      ],
      screen: 'calendar',
      evidence: 'contact',
    },
    {
      kind: 'practice',
      title: 'Practice: a visit that already happened',
      task: 'You visited Robin Mockup two days ago for {duration} minutes and did not use Start visit. Record the visit.',
      hints: [
        'In the menu, select Calendar. On a phone, open the menu first with the button at the top left.',
        'Find the visit with Robin Mockup two days ago and select it. If it falls in last month, select Previous month first.',
        'Select Record contact. Do not use Start visit for a visit that is over.',
        'Check that the date is the day the visit happened and that the contact method is In person.',
        'Enter the duration: {duration} minutes.',
        'Select Build note. Choose only what happened, then select Generate note.',
        'Read the note. Check “I reviewed this note and confirm that it accurately reflects the contact”, then select Use this note.',
        'In Review NJHMIS details, check the values against the visit. Face-to-Face must be Yes.',
        'Select Save contact.',
      ],
      screen: 'calendar',
      evidence: 'contact',
    },
    {
      kind: 'question',
      question: 'You visited a client yesterday and forgot to select Start visit. What do you do?',
      options: ['Select Start visit and End visit now', 'Select Record contact with yesterday’s date', 'Leave it unrecorded'],
    },
    {
      kind: 'demonstration',
      title: 'Show the skill',
      task: 'You visited Sam Fictional last Tuesday for {duration} minutes. Record it.',
      hints: [],
      screen: 'calendar',
      evidence: 'contact',
    },
  ],
};

const billing: TrainingModule = {
  id: 'billing',
  version: 1,
  title: 'Bill a claim',
  responsibility: 'billing',
  minutes: 10,
  steps: [
    {
      kind: 'instruction',
      title: 'How a claim is billed',
      points: [
        'Bill now lists every claim due within 28 days of its last day to bill. A claim can be filed until 6 months after its cycle ends.',
        'Check each claim field against its source before copying it: the client record, the authorization letter or the Payer list in Availity.',
        'Resolve missing or unconfirmed fields first. They are shown in orange.',
        'Submit the claim in Availity yourself. Mark as billed only records that submission in Clinical Notes. It does not submit the claim.',
        'In training, use the Training only button “Pretend I submitted it in Availity” instead. Nothing goes to Availity.',
        'When the health plan responds, open Waiting for payment and select Paid or Denied. A denied claim inside its filing window goes back to Bill now.',
      ],
    },
    {
      kind: 'practice',
      title: 'Practice: bill Jordan Sample’s claim',
      task: 'Bill Jordan Sample’s claim, then record that the health plan denied it. Training never opens Availity and never submits a claim.',
      hints: [
        'In the menu, select Billing. On a phone, open the menu first with the button at the top left.',
        'Find Jordan Sample under Bill now and open the claim.',
        'The member ID is missing. Enter A12345678 and select Save to client details.',
        'The Payer box is orange. Check it against the Payer list in Availity before you copy it.',
        'Check the dates of service, the level of need and the authorization number against the client record.',
        'At the bottom of the claim window, select the Training only button “Pretend I submitted it in Availity”. It stands in for submitting the claim in Availity.',
        'Select Mark as billed, then close the claim window.',
        'Open Waiting for payment and select Denied on Jordan Sample’s claim.',
        'Check that the claim is back under Bill now.',
      ],
      screen: 'billing',
      marks: [{ id: 'availity', label: 'Pretend I submitted it in Availity', until: claimFiled }],
      evidence: 'billing',
    },
    {
      kind: 'question',
      question: 'The Payer box is orange. What do you do before you copy it into Availity?',
      options: ['Copy it as shown', 'Check it against the Payer list in Availity and correct it if it differs', 'Leave the Payer box empty in Availity'],
    },
    {
      kind: 'question',
      question: 'What does Mark as billed do?',
      options: ['Sends the claim to Availity', 'Records that I submitted the claim in Availity', 'Asks the health plan for payment'],
    },
    {
      kind: 'demonstration',
      title: 'Show the skill',
      task: 'Bill Jordan Sample’s claim from the start, then record that the health plan paid it.',
      hints: [],
      screen: 'billing',
      marks: [{ id: 'availity', label: 'Pretend I submitted it in Availity', until: claimFiled }],
      evidence: 'billing',
    },
  ],
};

const hspGuide: TrainingModule = {
  id: 'hsp-guide',
  version: 1,
  title: 'Guide to completing the HSP',
  responsibility: 'casework',
  minutes: 7,
  steps: HSP_GUIDE_SLIDES.map((s) => ({ kind: 'slide' as const, ...s })),
};

export const MODULES: TrainingModule[] = [recordContact, calendarVisit, hspGuide, HSP_MODULE, billing, QA_MODULE];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id) ?? null;

/** The modules a responsibility brings. The database decides; this mirrors it for display. */
export const MODULES_FOR: Record<Responsibility, string[]> = {
  casework: ['record-contact', 'calendar-visit', 'hsp-guide', 'hsp'],
  billing: ['billing'],
  qa_review: ['qa-review'],
  none: [],
};

/** Whether a step is graded on the server. */
export const isGraded = (s: ModuleStep) => s.kind !== 'instruction';

/** Fill {name} in a task from the scenario the server handed out. */
export const fillIn = (text: string, scenario: Record<string, unknown> | null | undefined) =>
  text.replace(/\{(\w+)\}/g, (all, k) => (scenario && scenario[k] != null ? String(scenario[k]) : all));
