// "Guide to completing the HSP": five short lessons, each followed by one
// question about a fictional member (Kai Example). Built from Shade's "Guide to
// Completing HSP-Member Care Plan", reworked at Misky's reviews (12/16 and
// 12/21/2026): one idea per lesson, an example, then a question.
//
// The words on screen are the words read aloud. Staff may read, listen, or
// both: the lesson never waits for the audio, and the question after it is
// what is graded. Each lesson's audio is in public/training/hsp-guide/, made on
// this computer with scripts/training-audio/narrate.mjs, which also writes
// hspGuideTimings.ts (when each paragraph starts). Change a paragraph, then
// make the audio again.
import type { Question, Slide } from './modules';

const audio = (n: number) => `/training/hsp-guide/slide-${String(n).padStart(2, '0')}.mp3`;

type Lesson = { slide: Omit<Slide, 'kind' | 'audio'>; question: Omit<Question, 'kind'> };

const LESSONS: Lesson[] = [
  {
    slide: {
      title: 'The housing situation and the deadline',
      paragraphs: [
        'Every HSP starts with the member’s intake. Find where the member is staying now, who they are staying with, and how long they can stay. Then find what the member wants: the area, the number of bedrooms, and the type of housing.',
        'Look for a deadline, such as a lease, a voucher, or a shelter stay that ends on a set date. The deadline shapes the whole plan. A date in the intake is a risk to ask about: confirm with the member whether they must leave by then. If the intake shows no deadline, ask. Do not assume there is none.',
      ],
    },
    question: {
      question: 'Kai Example is staying with a cousin. The cousin’s lease ends on 02/28/2027, and the cousin has confirmed that Kai must leave by then. Kai wants a one-bedroom in Trenton. What is the housing deadline?',
      options: ['There is no deadline, because Kai has somewhere to stay', '02/28/2027, the date Kai must leave', '30 days after the intake'],
    },
  },
  {
    slide: {
      title: 'Income and barriers',
      paragraphs: [
        'Write down each source of income the member reports, and the monthly amount. Note what the member says they can pay toward rent. Then note the barriers the member reports, such as a missing document, a debt, or no ride to appointments.',
        'Document what is relevant and reported. Not every member has a medical condition, children, or a mental health need, so do not fill a section just because the form has one.',
        'A debt balance and a payment plan are different. Write a balance as the member reported it. Confirm the amount, and what the member can afford to pay, before a monthly payment goes in the plan.',
      ],
    },
    question: {
      question: 'Kai reports owing $600 to a former landlord. Kai has not said what they can pay each month. What can the plan say?',
      options: [
        'Kai will pay $100 a month',
        'Kai reports a $600 balance. Confirm the amount and what Kai can pay before adding a monthly payment.',
        'Leave the debt out of the plan',
      ],
    },
  },
  {
    slide: {
      title: 'Supported and unverified facts',
      paragraphs: [
        'A fact is supported when it comes from the intake or another verified source. If a plan includes something the intake does not show, such as an eviction or a diagnosis, that fact is unverified.',
        'Verify it with the member, or remove it. Do not assume it is false. Missing information is unknown. It is not proof that something did or did not happen. Never add a fact to make a plan look complete.',
      ],
    },
    question: {
      question: 'A draft plan says Kai was evicted in 2024. Kai’s intake does not mention an eviction. What do you do?',
      options: ['Keep it, because evictions are common', 'Verify it with Kai, or remove it from the plan', 'Write that Kai was never evicted'],
    },
  },
  {
    slide: {
      title: 'Goals, dates and actions',
      paragraphs: [
        'Start from the intake. What housing does the member want? What is the deadline, if there is one? What barriers did the member report?',
        'Write a goal that names the housing outcome and a target date. Give the member one action. Give the case manager a different action. Each action has one owner and one step you can see happen. Working together is a good principle, but it is not an action.',
        'For example, the intake says a member needs a one-bedroom in Camden County before their current housing ends, and the member has confirmed a rental budget. The member will tour suitable units and submit applications. The case manager will send one-bedroom Camden County listings that fit the member’s confirmed budget.',
        'Choose a target date before the housing deadline, and explain why it leaves time for those steps. There is no set formula for the date.',
      ],
    },
    question: {
      question: 'Kai wants a one-bedroom in Trenton. Kai has confirmed a rental budget and is ready to apply. Which actions assign separate work?',
      options: [
        'Kai and the case manager will work together to find housing',
        'Kai will review suitable Trenton listings and submit applications. The case manager will send one-bedroom Trenton listings that fit Kai’s confirmed budget.',
        'The case manager will find Kai an apartment',
      ],
    },
  },
  {
    slide: {
      title: 'Check the plan',
      paragraphs: [
        'Before you submit the plan, read each goal against the intake. Does every fact come from the intake or another verified source? Does each goal cover a different need? Does each action say who does what? Does the housing date come before the deadline, with a reason?',
        'If the same action appears under two goals, review each goal’s purpose. Replace the repeated action with a distinct step that the member’s reported needs support. If a goal has no supported need, verify it or remove the goal. Do not invent an action to fill it.',
      ],
    },
    question: {
      question: 'Kai’s draft has the action “Attend all appointments” under both the housing goal and the health goal. What do you do?',
      options: [
        'Leave it, since it applies to both goals',
        'Review each goal’s purpose and replace the repeated action with a distinct step supported by Kai’s reported needs. If there is no supported health need, verify it or remove that goal.',
        'Write a new health action, so each goal has its own',
      ],
    },
  },
];

/** The module's steps in order: each lesson's slide, then its question. */
export const HSP_GUIDE_STEPS: (Slide | Question)[] = LESSONS.flatMap((l, i) => [
  { kind: 'slide' as const, ...l.slide, audio: audio(i + 1) },
  { kind: 'question' as const, ...l.question },
]);

export const HSP_GUIDE_SLIDES = HSP_GUIDE_STEPS.filter((s): s is Slide => s.kind === 'slide');
