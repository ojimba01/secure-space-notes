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

export type ModuleStep = Instruction | Exercise | Question | Review;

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
      title: 'Start visit and Record contact',
      points: [
        'Every client needs one in-person visit each 30-day cycle.',
        'Record phone calls, emails and video too. They do not count as the in-person visit, so the client still needs one that cycle.',
        'Start visit and End visit record the time and place of a visit while you are with the client.',
        'Record contact saves what happened: the date, the contact method, the duration, who made the contact and the note. Every touchpoint needs Record contact.',
        'Saving a contact does not file anything in NJHMIS. The contact goes into your weekly HMIS case log, which you download and file yourself.',
      ],
    },
    {
      kind: 'practice',
      title: 'Practice: record yesterday’s phone call',
      task: 'Record yesterday’s {duration}-minute phone call with Casey Example, with a note built from your selections.',
      hints: [
        'You start on My touchpoints, the screen you see after you sign in. Admins start on Clients: select Team touchpoints in the menu, then My cases.',
        'Find Casey Example and select Record contact.',
        'Check that Contact made by shows your name.',
        'Check the date is yesterday and the contact method is Phone.',
        'Choose the Touchpoint type that fits the call, such as General check-in.',
        'Set the duration: 0 in Hours and {duration} in Minutes.',
        'Select Build note. Answer each question with the buttons that match what happened.',
        'Select Generate note, read the note, then select Use this note.',
        'Check Review NJHMIS details: Service Type, Location, Duration and Progress Note Type. Face-to-Face is No for a phone call.',
        'Select Save contact.',
        'Check that Casey Example’s call shows as done.',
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
  version: 1,
  title: 'Report a client visit from Calendar',
  responsibility: 'casework',
  minutes: 8,
  steps: [
    {
      kind: 'instruction',
      title: 'A visit happening now',
      points: [
        'Open Calendar and select today’s visit. Select Start visit when you arrive.',
        'Start visit records the time and asks your phone for your location. If location is off or cannot be found, the visit still starts and only the time is recorded.',
        'Select End visit when you leave. You can also end it from the bar at the bottom of any page.',
        'Then select Record contact. The client and date are filled in. Check them, write or build the note, and save.',
      ],
    },
    {
      kind: 'instruction',
      title: 'A visit that already happened',
      points: [
        'Start visit records the moment you press it, so it appears only on the visit’s own day.',
        'For a visit that already happened, select it on Calendar, select Record contact, enter the date it happened and save.',
        'Never start a visit after it is over.',
      ],
    },
    {
      kind: 'practice',
      title: 'Practice: today’s visit',
      task: 'You are visiting Riley Placeholder today. Start the visit, end it, then record the contact with a note.',
      hints: [
        'You start on the screen you see after you sign in. On a phone, open the menu with the button at the top left. In the menu, select Calendar.',
        'Today’s visits are listed beside the month. If you do not see them, select Today.',
        'Select today’s visit with Riley Placeholder.',
        'Select Start visit. In practice your location is never asked, so you see what happens when it is unavailable.',
        'Select End visit, here or on the bar at the bottom of the page.',
        'Select the visit again, then Record contact.',
        'Check the client, the date and that the contact method is In person. Set the duration of the visit.',
        'Build the note and select Save contact.',
        'Check that the visit shows as done on Calendar.',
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
        'Check the claim. The member ID, dates of service, level of need and authorization number come from the client record. Fix any orange box first.',
        'Before you copy a box, check it against its source: the client record, the authorization letter or the Payer list in Availity.',
        'An orange box is missing or not confirmed. Fix it or check it before you copy anything from the claim.',
        'Copy only the boxes you checked into Availity, and submit the claim there. The app does not send claims.',
        'Come back and select Mark as billed. It records that you submitted the claim in Availity. It does not submit it.',
        'When the health plan answers, open Waiting for payment and select Paid or Denied. A denied claim inside its filing window goes back to Bill now.',
      ],
    },
    {
      kind: 'practice',
      title: 'Practice: bill Jordan Sample’s claim',
      task: 'Bill Jordan Sample’s claim, then record that the health plan denied it. In practice you never open Availity: the claim window has a “Pretend I submitted it in Availity” button marked Training only instead.',
      hints: [
        'You start on the screen you see after you sign in. On a phone, open the menu with the button at the top left. In the menu, select Billing.',
        'Find Jordan Sample under Bill now and open the claim.',
        'The member ID is missing. Enter A12345678 and select Save to client details.',
        'The Payer box is orange. Check it against the Payer list in Availity before you copy it.',
        'Check the dates of service, the level of need and the authorization number against the client record.',
        'Select the copy buttons to see what you would paste into Availity.',
        'Select “Pretend I submitted it in Availity” at the bottom of the claim window. It stands in for submitting in Availity.',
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

export const MODULES: TrainingModule[] = [recordContact, calendarVisit, HSP_MODULE, billing, QA_MODULE];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id) ?? null;

/** The modules a responsibility brings. The database decides; this mirrors it for display. */
export const MODULES_FOR: Record<Responsibility, string[]> = {
  casework: ['record-contact', 'calendar-visit', 'hsp'],
  billing: ['billing'],
  qa_review: ['qa-review'],
  none: [],
};

/** Whether a step is graded on the server. */
export const isGraded = (s: ModuleStep) => s.kind !== 'instruction';

/** Fill {name} in a task from the scenario the server handed out. */
export const fillIn = (text: string, scenario: Record<string, unknown> | null | undefined) =>
  text.replace(/\{(\w+)\}/g, (all, k) => (scenario && scenario[k] != null ? String(scenario[k]) : all));
