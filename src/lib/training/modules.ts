// 2027 Required Learning: what each module teaches and how it is passed.
//
// A module is instruction, fictional practice and a scored demonstration of
// the real skill, in that order. Practice and the demonstration run on the
// real screens over made-up records (src/lib/practice/sandbox.ts), and are
// passed by checking those records, never by pages read or time spent.
//
// Raise a module's version when what it teaches changes. A completion counts
// only for the version it was earned on; requiresRetake says whether people
// who passed an earlier version must take it again.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Tables } from '@/lib/practice/query';
import { PRACTICE, lastTuesday } from '@/lib/practice/scenarios';
import { todayAgency, daysToFinalDeadline } from '@/lib/billing';

export const PROGRAM = {
  id: 'required-learning-2027',
  title: '2027 Required Learning',
  /** From this day, a person with unfinished modules sees only training. */
  effectiveDate: '2027-01-01',
} as const;

/**
 * The lock itself. Off until the owner approves the tested prototype; with it
 * off, training can be taken but nothing is locked.
 */
export const LOCK_ENABLED = false;

/** What a person does in their job, which decides their modules. */
export type Responsibility = 'casework' | 'billing' | 'qa_review';

export interface CheckContext {
  db: Tables;
  traineeProfileId: string;
  /** Set by the exercise's own buttons, such as "I submitted it in Availity (practice)". */
  marks: Record<string, string>;
}

export interface Check {
  id: string;
  /** Said when the check fails: what to do differently. */
  improve: string;
  /** A failed critical check fails the exercise whatever the score. */
  critical?: boolean;
  test: (c: CheckContext) => boolean;
}

export type Screen = 'touchpoints' | 'calendar' | 'billing';

export interface Instruction {
  kind: 'instruction';
  title: string;
  points: string[];
}

export interface Exercise {
  kind: 'practice' | 'demonstration';
  title: string;
  /** What to do, shown throughout. */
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
  checks: Check[];
  /** Share of checks to pass, with every critical one. Practice needs them all. */
  passScore: number;
}

export interface Question {
  kind: 'question';
  question: string;
  options: string[];
  correct: number;
  /** Shown after a wrong answer. */
  explain: string;
}

export type ModuleStep = Instruction | Exercise | Question;

export interface TrainingModule {
  id: string;
  version: number;
  title: string;
  responsibility: Responsibility;
  minutes: number;
  steps: ModuleStep[];
}

// ---- helpers over the made-up records -----------------------------------------

const rows = (db: Tables, table: string) => (db[table] ?? []) as any[];
const yesterday = () => {
  const d = new Date(`${todayAgency()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const contactFor = (c: CheckContext, clientId: string) =>
  rows(c.db, 'client_contacts').filter((r) => r.client_id === clientId).at(-1) as any | undefined;
const njhmisFor = (c: CheckContext, contactId: string | undefined) =>
  contactId ? rows(c.db, 'njhmis_progress_notes').find((r) => r.contact_id === contactId) : undefined;
const eventStatus = (c: CheckContext, id: string) => rows(c.db, 'calendar_events').find((e) => e.id === id)?.status;
const claim = (c: CheckContext) => rows(c.db, 'billing_cycles').find((r) => r.id === 'practice-claim');
/** The practice claim has been marked as billed (or answered since). */
const claimFiled = (db: Tables) => {
  const r = rows(db, 'billing_cycles').find((x) => x.id === 'practice-claim');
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
      task: 'Record yesterday’s 20-minute phone call with Casey Example, with a note built from your selections.',
      hints: [
        'On My touchpoints, find Casey Example and select Record contact.',
        'Check the date is yesterday and the contact method is Phone.',
        'Set the duration to 20 minutes.',
        'Select Build note, choose what happened, then select Use this note.',
        'Check Review NJHMIS details. Face-to-Face is No for a phone call.',
        'Select Save contact.',
      ],
      screen: 'touchpoints',
      checks: [
        { id: 'saved', critical: true, improve: 'Save a contact for Casey Example.', test: (c) => !!contactFor(c, PRACTICE.casey) },
        { id: 'date', critical: true, improve: 'Use the date the call happened: yesterday.', test: (c) => contactFor(c, PRACTICE.casey)?.contact_date === yesterday() },
        { id: 'method', improve: 'The contact method is Phone.', test: (c) => contactFor(c, PRACTICE.casey)?.modality === 'phone' },
        { id: 'duration', improve: 'The call took 20 minutes.', test: (c) => contactFor(c, PRACTICE.casey)?.duration_minutes === 20 },
        { id: 'note', critical: true, improve: 'Build a note before you save.', test: (c) => !!contactFor(c, PRACTICE.casey)?.notes },
        { id: 'by', improve: 'Record the contact as your own.', test: (c) => contactFor(c, PRACTICE.casey)?.employee_id === c.traineeProfileId },
        { id: 'f2f', improve: 'Face-to-Face is No for a phone call.', test: (c) => njhmisFor(c, contactFor(c, PRACTICE.casey)?.id)?.face_to_face === false },
        { id: 'done', improve: 'Record it from the scheduled phone call, so the call is marked done.', test: (c) => eventStatus(c, 'practice-event-casey') === 'completed' },
      ],
      passScore: 1,
    },
    {
      kind: 'question',
      question: 'You saved Casey’s phone call. Does Casey still need an in-person visit this cycle?',
      options: ['No, the call counts as this cycle’s touchpoint', 'Yes, a phone call does not count as the in-person visit', 'Only if the call was shorter than 15 minutes'],
      correct: 1,
      explain: 'Every client needs one in-person visit each 30-day cycle. A phone call is recorded, but the visit is still owed.',
    },
    {
      kind: 'question',
      question: 'Who sends your HMIS case log to NJHMIS?',
      options: ['The app sends it when I save a contact', 'I do, after downloading it', 'My supervisor does'],
      correct: 1,
      explain: 'Nothing is sent to NJHMIS automatically. You download the weekly case log and file it yourself.',
    },
    {
      kind: 'demonstration',
      title: 'Show the skill',
      task: 'Riley Placeholder phoned you today for 15 minutes. Record the contact with a note, and make sure the NJHMIS details are right.',
      hints: [],
      screen: 'touchpoints',
      checks: [
        { id: 'saved', critical: true, improve: 'Save a contact for Riley Placeholder.', test: (c) => !!contactFor(c, PRACTICE.riley) },
        { id: 'date', critical: true, improve: 'The call was today, so the date is today.', test: (c) => contactFor(c, PRACTICE.riley)?.contact_date === todayAgency() },
        { id: 'method', improve: 'Riley phoned, so the contact method is Phone.', test: (c) => contactFor(c, PRACTICE.riley)?.modality === 'phone' },
        { id: 'duration', improve: 'The call took 15 minutes.', test: (c) => contactFor(c, PRACTICE.riley)?.duration_minutes === 15 },
        { id: 'note', critical: true, improve: 'Build or write a note before you save.', test: (c) => !!contactFor(c, PRACTICE.riley)?.notes },
        { id: 'f2f', improve: 'Face-to-Face is No for a phone call.', test: (c) => njhmisFor(c, contactFor(c, PRACTICE.riley)?.id)?.face_to_face === false },
        { id: 'nj-duration', improve: 'The NJHMIS duration is 15 minutes too.', test: (c) => njhmisFor(c, contactFor(c, PRACTICE.riley)?.id)?.duration_minutes === 15 },
        { id: 'no-visit', critical: true, improve: 'A phone call is not a visit. Do not use Start visit for it.', test: (c) => !rows(c.db, 'visit_verifications').some((v) => v.client_id === PRACTICE.riley) },
      ],
      passScore: 0.8,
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
        'On Calendar, select today’s visit with Riley Placeholder.',
        'Select Start visit. In practice your location is never asked, so you see what happens when it is unavailable.',
        'Select End visit, here or on the bar at the bottom of the page.',
        'Select the visit again, then Record contact.',
        'Build the note and select Save contact.',
      ],
      screen: 'calendar',
      checks: [
        { id: 'started', critical: true, improve: 'Select Start visit on today’s visit.', test: (c) => rows(c.db, 'visit_verifications').some((v) => v.client_id === PRACTICE.riley) },
        { id: 'ended', critical: true, improve: 'Select End visit when the visit is over.', test: (c) => rows(c.db, 'visit_verifications').some((v) => v.client_id === PRACTICE.riley && v.ended_at) },
        { id: 'saved', critical: true, improve: 'Select Record contact and save it.', test: (c) => contactFor(c, PRACTICE.riley)?.contact_date === todayAgency() },
        { id: 'method', improve: 'A visit is In person.', test: (c) => contactFor(c, PRACTICE.riley)?.modality === 'in_person' },
        { id: 'note', improve: 'Build or write a note before you save.', test: (c) => !!contactFor(c, PRACTICE.riley)?.notes },
        { id: 'done', improve: 'Record it from the visit on Calendar, so it is marked done.', test: (c) => eventStatus(c, 'practice-event-today') === 'completed' },
      ],
      passScore: 1,
    },
    {
      kind: 'question',
      question: 'You visited a client yesterday and forgot to select Start visit. What do you do?',
      options: ['Select Start visit and End visit now', 'Select Record contact with yesterday’s date', 'Leave it unrecorded'],
      correct: 1,
      explain: 'Start visit records the moment you press it, so starting it late records the wrong time. Record contact with the date the visit happened.',
    },
    {
      kind: 'demonstration',
      title: 'Show the skill',
      task: 'You visited Sam Fictional last Tuesday for 45 minutes. Record it.',
      hints: [],
      screen: 'calendar',
      checks: [
        { id: 'no-late-start', critical: true, improve: 'Never start a visit after it is over. Use Record contact.', test: (c) => !rows(c.db, 'visit_verifications').some((v) => v.client_id === PRACTICE.sam) },
        { id: 'saved', critical: true, improve: 'Save a contact for Sam Fictional.', test: (c) => !!contactFor(c, PRACTICE.sam) },
        { id: 'date', critical: true, improve: 'Use the date the visit happened: last Tuesday.', test: (c) => contactFor(c, PRACTICE.sam)?.contact_date === lastTuesday() },
        { id: 'method', improve: 'A visit is In person.', test: (c) => contactFor(c, PRACTICE.sam)?.modality === 'in_person' },
        { id: 'duration', improve: 'The visit took 45 minutes.', test: (c) => contactFor(c, PRACTICE.sam)?.duration_minutes === 45 },
        { id: 'note', improve: 'Build or write a note before you save.', test: (c) => !!contactFor(c, PRACTICE.sam)?.notes },
      ],
      passScore: 0.8,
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
      task: 'Bill Jordan Sample’s claim, then record that the health plan denied it. In practice you never open Availity: the claim window has an “Pretend I submitted it in Availity” button instead.',
      hints: [
        'In Billing, find Jordan Sample under Bill now and open the claim.',
        'The member ID is missing. Enter A12345678 and select Save to client details.',
        'The Payer box is orange. Check it against the Payer list in Availity before you copy it.',
        'Select the copy buttons to see what you would paste into Availity.',
        'Select “Pretend I submitted it in Availity” at the bottom of the claim window. It stands in for submitting in Availity.',
        'Select Mark as billed.',
        'Open Waiting for payment and select Denied on Jordan Sample’s claim.',
      ],
      screen: 'billing',
      marks: [{ id: 'availity', label: 'Pretend I submitted it in Availity', until: claimFiled }],
      checks: [
        { id: 'member-id', critical: true, improve: 'Fill in the missing member ID before billing.', test: (c) => !!rows(c.db, 'clients').find((r) => r.id === PRACTICE.jordan)?.member_id },
        { id: 'submitted-first', critical: true, improve: 'Submit the claim in Availity before you select Mark as billed.', test: (c) => !!c.marks.availity },
        { id: 'denied', critical: true, improve: 'Open Waiting for payment and select Denied.', test: (c) => claim(c)?.billing_status === 'Denied' },
        { id: 'back-in-window', improve: 'A denied claim inside its window goes back to Bill now.', test: (c) => !!claim(c) && daysToFinalDeadline(claim(c)) >= 0 },
      ],
      passScore: 1,
    },
    {
      kind: 'question',
      question: 'The Payer box is orange. What do you do before you copy it into Availity?',
      options: ['Copy it as shown', 'Check it against the Payer list in Availity and correct it if it differs', 'Leave the Payer box empty in Availity'],
      correct: 1,
      explain: 'An orange box is missing or not confirmed. Check it against its source before you copy it.',
    },
    {
      kind: 'question',
      question: 'What does Mark as billed do?',
      options: ['Sends the claim to Availity', 'Records that I submitted the claim in Availity', 'Asks the health plan for payment'],
      correct: 1,
      explain: 'The app never sends claims. Mark as billed only records that you already submitted the claim in Availity.',
    },
    {
      kind: 'demonstration',
      title: 'Show the skill',
      task: 'Bill Jordan Sample’s claim from the start, then record that the health plan paid it.',
      hints: [],
      screen: 'billing',
      marks: [{ id: 'availity', label: 'Pretend I submitted it in Availity', until: claimFiled }],
      checks: [
        { id: 'member-id', critical: true, improve: 'Fill in the missing member ID before billing.', test: (c) => !!rows(c.db, 'clients').find((r) => r.id === PRACTICE.jordan)?.member_id },
        { id: 'availity', critical: true, improve: 'Submit the claim in Availity (in practice, the practice button) before Mark as billed.', test: (c) => !!c.marks.availity },
        { id: 'billed', critical: true, improve: 'Select Mark as billed after submitting.', test: (c) => claim(c)?.billing_status === 'Submitted' },
        { id: 'paid', improve: 'Open Waiting for payment and select Paid.', test: (c) => claim(c)?.payment_status === 'Paid' },
      ],
      passScore: 0.75,
    },
  ],
};

export const MODULES: TrainingModule[] = [recordContact, calendarVisit, billing];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id) ?? null;

/** The modules a responsibility brings. */
export const MODULES_FOR: Record<Responsibility, string[]> = {
  casework: ['record-contact', 'calendar-visit'],
  billing: ['billing'],
  qa_review: [],
};

/** Score an exercise: share of checks passed, and whether it passes. */
export function scoreExercise(ex: Exercise, ctx: CheckContext): { score: number; passed: boolean; failed: Check[] } {
  const failed = ex.checks.filter((c) => {
    try {
      return !c.test(ctx);
    } catch {
      return true;
    }
  });
  const score = (ex.checks.length - failed.length) / ex.checks.length;
  const passed = score >= ex.passScore && !failed.some((c) => c.critical);
  return { score, passed, failed };
}
