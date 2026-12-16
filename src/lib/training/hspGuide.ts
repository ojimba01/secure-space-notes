// "Guide to completing the HSP": five short narrated lessons, each followed by
// one question about a fictional member (Kai Example). Built from Shade's
// "Guide to Completing HSP-Member Care Plan", reworked for listening at
// Misky's review (12/16/2026): one idea per lesson, a sequence instead of a
// checklist, and an example in each.
//
// Each lesson's audio is in public/training/hsp-guide/, made on this computer
// with scripts/training-audio/narrate.mjs from the narration below. Change the
// narration, then make the audio again and update the seconds in
// docs/required-learning-2027-hsp-guide.sql: the server checks that each
// lesson was open at least as long as its audio.
import type { Question, Slide } from './modules';

const audio = (n: number) => `/training/hsp-guide/slide-${String(n).padStart(2, '0')}.mp3`;

type Lesson = { slide: Omit<Slide, 'kind' | 'audio'>; question: Omit<Question, 'kind'> };

const LESSONS: Lesson[] = [
  {
    slide: {
      title: 'Lesson 1. The housing situation and the deadline',
      points: [
        'Where the member stays now, with whom, and for how long',
        'What housing the member wants: area, bedrooms and type',
        'The deadline: a lease, voucher or shelter stay that ends',
        'No deadline in the intake: ask, do not assume',
      ],
      narration:
        'Lesson one: the housing situation and the deadline. Every HSP starts with the member’s intake. First, find where the member is staying now, who they are staying with, and how long they can stay. Then find what the member wants: the area, the number of bedrooms, and the type of housing. Last, look for a deadline, such as a lease, a voucher, or a shelter stay that ends on a set date. The deadline shapes the whole plan. If the intake does not show a deadline, there may still be one. Ask the member. Do not assume there is none.',
    },
    question: {
      question: 'Kai Example is staying with a cousin. The cousin’s lease ends on 02/28/2027. Kai wants a one-bedroom in Trenton. What is the housing deadline?',
      options: ['There is no deadline, because Kai has somewhere to stay', '02/28/2027, when the cousin’s lease ends', '30 days after the intake'],
    },
  },
  {
    slide: {
      title: 'Lesson 2. Income and barriers',
      points: [
        'Each source of income and its monthly amount',
        'What the member says they can pay toward rent',
        'Barriers the member reports',
        'Document what is relevant and reported',
        'A debt balance is not a payment plan',
      ],
      narration:
        'Lesson two: income and barriers. Write down each source of income the member reports, and the monthly amount. Note what the member says they can pay toward rent. Then note the barriers the member reports, such as a missing document, a debt, or no ride to appointments. Document what is relevant and reported. Not every member has a medical condition, children, or a mental health need, so do not fill a section just because the form has one. A debt balance and a payment plan are different. A balance the member reports can go in the plan. A monthly payment amount is a commitment. It needs the member’s stated ability to pay, and their confirmation.',
    },
    question: {
      question: 'Kai reports owing $600 to a former landlord. Kai has not said how much they can pay each month. What can the plan say?',
      options: [
        'Kai will pay $100 a month',
        'Kai owes $600. The monthly amount is set once Kai says what they can pay and confirms it.',
        'Leave the debt out of the plan',
      ],
    },
  },
  {
    slide: {
      title: 'Lesson 3. Supported and unverified facts',
      points: [
        'Supported: from the intake or another verified source',
        'Not in the intake: unverified',
        'Verify it with the member, or remove it',
        'Missing information is unknown, not false',
      ],
      narration:
        'Lesson three: supported and unverified facts. A fact is supported when it comes from the intake or another verified source. If a plan includes something the intake does not show, such as an eviction or a diagnosis, that fact is unverified. Verify it with the member, or remove it. Do not assume it is false. Missing information is unknown. It is not proof that something did or did not happen. Never add a fact to make a plan look complete.',
    },
    question: {
      question: 'A draft plan says Kai was evicted in 2024. Kai’s intake does not mention an eviction. What do you do?',
      options: ['Keep it, because evictions are common', 'Verify it with Kai, or remove it from the plan', 'Write that Kai was never evicted'],
    },
  },
  {
    slide: {
      title: 'Lesson 4. Goals, dates and actions',
      points: [
        'A goal names the housing outcome and a target date',
        'One member action and a different SCM action',
        'Each action: one owner, one step you can see happen',
        'Target date: before the deadline, with a reason',
      ],
      narration:
        'Lesson four: goals, dates, and actions. First, read the member’s intake. What housing does the member want? What is the deadline, if there is one? What barriers did the member report? Now write a goal that names the housing outcome and a target date. Give the member one action they will do. Give the case manager a different action they will do. Each action has one owner and one step you can see happen. Working together is a good principle, but it is not an action. For example, the intake says a member needs a one-bedroom in Camden County before their current housing ends. The member will tour suitable units and submit applications. The case manager will send listings within the member’s budget each week. Choose a target date before the housing deadline, and explain why it leaves time for those steps. There is no set formula for the date. It comes before the deadline, with a reason the member’s situation supports.',
    },
    question: {
      question: 'Which pair of actions fits Kai’s housing goal?',
      options: [
        'Kai and the case manager will work together to find housing',
        'Kai will apply to two suitable units each week. The case manager will send Trenton listings within Kai’s budget each week.',
        'The case manager will find Kai an apartment',
      ],
    },
  },
  {
    slide: {
      title: 'Lesson 5. Check the plan',
      points: [
        'Every fact comes from the intake or a verified source',
        'Each goal covers a different need',
        'No action is copied under another goal',
        'Each action says who does what',
        'The housing date comes before the deadline, with a reason',
      ],
      narration:
        'Lesson five: check the plan before you submit it. Read each goal against the intake, and check yourself. Does every fact come from the intake or another verified source? Does each goal cover a different need? Is any action copied under another goal? Does each action say who does what? Does the housing date come before the deadline, with a reason? If a claim is not supported, verify it or remove it. Do not assume it is false. A plan that passes these checks tells the member’s own story.',
    },
    question: {
      question: 'Kai’s draft has the action “Attend all appointments” under both the housing goal and the health goal. What do you do?',
      options: ['Leave it, since it applies to both goals', 'Write a different, specific action for each goal', 'Delete the health goal'],
    },
  },
];

/** The module's steps in order: each lesson's slide, then its question. */
export const HSP_GUIDE_STEPS: (Slide | Question)[] = LESSONS.flatMap((l, i) => [
  { kind: 'slide' as const, ...l.slide, audio: audio(i + 1) },
  { kind: 'question' as const, ...l.question },
]);

export const HSP_GUIDE_SLIDES = HSP_GUIDE_STEPS.filter((s): s is Slide => s.kind === 'slide');
