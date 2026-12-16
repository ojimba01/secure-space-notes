// Fictional records for the HSP and QA review modules. Every name, date,
// amount and record here is made up. The answer keys are in the database
// (docs/required-learning-2027-seed.sql), never in this file.
import type { ReviewContent, ReviewField, ReviewSource, TrainingModule } from './modules';

const keepRevise = [
  { id: 'keep', label: 'Keep' },
  { id: 'revise', label: 'Revise' },
  { id: 'verify', label: 'Verify or remove' },
];
const correctRevise = [
  { id: 'correct', label: 'No issue' },
  { id: 'verify', label: 'Ask to verify' },
  { id: 'revise', label: 'Needs correction' },
];

// ---- members --------------------------------------------------------------------

const DANA_INTAKE: ReviewSource = {
  title: 'Intake: Dana Testcase',
  lines: [
    'Age 41. 30-day authorization started 12/01/2026, so the HSP is due 12/25/2026.',
    'Lives with her son, age 12, in a motel paid weekly ($420 a week) with a church voucher that ends 01/08/2027.',
    'Income is SSI, $943 a month. No other household income.',
    'Applied for a Housing Choice Voucher with the county housing authority in 10/2026. No decision yet.',
    'Has no copy of her birth certificate, which the housing authority asked for.',
    'Owes $1,800 to a former landlord from a 2023 eviction.',
    'Has type 2 diabetes and missed two clinic visits in 10/2026 because she had no ride.',
    'Wants a 2-bedroom near her son’s school in Trenton.',
  ],
};

const AVERY_INTAKE: ReviewSource = {
  title: 'Intake: Avery Madeup',
  lines: [
    'Intake and HSP dated 12/14/2026.',
    'Lives with her sister. The sister’s lease ends 01/31/2027, and the sister is moving out of state.',
    'Works 20 hours a week at $15 an hour, about $1,300 a month.',
    'Wants a 1-bedroom in Camden County.',
    'A landlord has a 1-bedroom in Camden County opening 01/01/2027 and has asked her to apply.',
    'Owes $600 to the electric company.',
    'Has asthma and a primary care doctor.',
    'Has a car.',
  ],
};
const AVERY_DRAFT: ReviewSource = {
  title: 'Draft HSP: Avery Madeup',
  lines: [
    'Housing goal: “Member will obtain housing.” Action: “Member and SCM will search for housing.”',
    'Income goal: “Pay the $600 electric balance by 06/30/2027.” Member pays $100 a month from January. SCM sends the plan letter to landlords with each application.',
    'Income: “Monthly income is $1,300.”',
    'Health goal: “Member will obtain housing.”',
    'Background: “Member has an eviction history.”',
  ],
};

const JAMIE_INTAKE: ReviewSource = {
  title: 'Intake: Jamie Notreal',
  lines: [
    'Intake and HSP dated 12/14/2026.',
    'Lives alone in a rented room. The owner is selling, and the notice to vacate takes effect 02/28/2027.',
    'Income is SSDI, $1,040 a month.',
    'Wants a studio in Newark.',
    'Owes $900 in rent to the current landlord.',
    'Says he can put about $150 a month toward the rent owed.',
    'Has back pain and sees a doctor monthly.',
    'Travels by bus with a monthly pass.',
  ],
};
const JAMIE_DRAFT: ReviewSource = {
  title: 'Draft HSP: Jamie Notreal',
  lines: [
    'Housing goal: “Member will find a place to live.” Action: “Member and SCM will look for apartments.”',
    'Income goal: “Pay the $900 rent owed by 02/26/2027 so the landlord gives a reference.” Member pays $300 from each of the December, January and February SSDI payments. SCM asks the landlord for the reference letter.',
    'Income: “Monthly income is $1,040.”',
    'Health goal: “Member will find a place to live.”',
    'Family: “Enroll member’s children in school near the new home.”',
  ],
};

const ACTIONS = [
  { id: 'tour-apply', label: 'The member tours units and submits applications' },
  { id: 'budget-docs', label: 'The member gathers proof of income for applications' },
  { id: 'send-listings', label: 'The SCM sends listings within the member’s budget each week' },
  { id: 'fee-help', label: 'The SCM helps pay application fees' },
  { id: 'search-together', label: 'The member and the SCM search for housing' },
];

// Payment plans: the answers name what happens to the amount, so "verify"
// can never mean approving the plan as written.
const AVERY_PLAN = [
  { id: 'keep', label: 'Keep the $100 a month plan as written' },
  { id: 'verify-hold', label: 'Do not approve it yet; ask Avery what she can pay each month' },
  { id: 'revise-50', label: 'Change the plan to $50 a month' },
];
const JAMIE_PLAN = [
  { id: 'keep', label: 'Keep the $300 a month plan as written' },
  { id: 'revise-within', label: 'Revise it to no more than about $150 a month, and confirm it with Jamie' },
  { id: 'verify-hold', label: 'Do not approve it yet; confirm whether his income or available help has changed' },
  { id: 'revise-250', label: 'Change the plan to $250 a month' },
];

const TARGET_REASONS = [
  { id: 'follow-up-time', label: 'Leaves time to tour and apply, and at least a week before the deadline to follow up' },
  { id: 'unit-identified', label: 'A unit is already identified, so an earlier move still leaves time to follow up' },
  { id: 'deadline-day', label: 'It is the day the current housing ends' },
  { id: 'soonest', label: 'It is the soonest date listed' },
  { id: 'no-deadline', label: 'The member has no housing deadline' },
];

function rebuildFields(facts: { id: string; label: string }[], targets: { id: string; label: string }[], who: string): ReviewField[] {
  return [
    { path: 'rebuilt.facts', label: 'Facts the rebuilt housing goal uses', options: facts, multi: true, ask: 'Rebuild the housing goal' },
    { path: 'rebuilt.target', label: 'Target date', options: targets },
    { path: 'rebuilt.target_reason', label: 'Why this date', options: TARGET_REASONS },
    { path: 'rebuilt.member_action', label: `What ${who} will do`, options: ACTIONS },
    { path: 'rebuilt.scm_action', label: 'What the SCM will do', options: ACTIONS },
  ];
}

const AVERY_FACTS = [
  { id: 'lease-ends', label: 'Sister’s lease ends 01/31/2027' },
  { id: 'one-bedroom', label: '1-bedroom' },
  { id: 'camden', label: 'Camden County' },
  { id: 'unit-0101', label: 'A 1-bedroom opening 01/01/2027 has asked her to apply' },
  { id: 'income-1300', label: 'About $1,300 a month' },
  { id: 'has-car', label: 'Has a car' },
  { id: 'electric-600', label: 'Owes $600 to the electric company' },
  { id: 'eviction-2023', label: 'Eviction in 2023' },
  { id: 'voucher', label: 'Has a Housing Choice Voucher' },
  { id: 'children', label: 'Two children in the household' },
];
const AVERY_TARGETS = [
  { id: '2026-12-18', label: '12/18/2026' },
  { id: '2027-01-03', label: '01/03/2027' },
  { id: '2027-01-07', label: '01/07/2027' },
  { id: '2027-01-10', label: '01/10/2027' },
  { id: '2027-01-14', label: '01/14/2027' },
  { id: '2027-01-17', label: '01/17/2027' },
  { id: '2027-01-24', label: '01/24/2027' },
  { id: '2027-01-31', label: '01/31/2027' },
  { id: '2027-03-01', label: '03/01/2027' },
];
const JAMIE_FACTS = [
  { id: 'notice-date', label: 'Notice to vacate takes effect 02/28/2027' },
  { id: 'studio', label: 'Studio' },
  { id: 'newark', label: 'Newark' },
  { id: 'income-1040', label: 'SSDI, $1,040 a month' },
  { id: 'bus-pass', label: 'Travels by bus with a monthly pass' },
  { id: 'arrears-900', label: 'Owes $900 in rent' },
  { id: 'pays-150', label: 'Can pay about $150 a month toward the rent owed' },
  { id: 'eviction-2023', label: 'Eviction in 2023' },
  { id: 'children', label: 'Two children in the household' },
  { id: 'car', label: 'Has a car' },
];
const JAMIE_TARGETS = [
  { id: '2026-12-18', label: '12/18/2026' },
  { id: '2027-01-10', label: '01/10/2027' },
  { id: '2027-01-24', label: '01/24/2027' },
  { id: '2027-02-07', label: '02/07/2027' },
  { id: '2027-02-21', label: '02/21/2027' },
  { id: '2027-02-14', label: '02/14/2027' },
  { id: '2027-02-28', label: '02/28/2027' },
  { id: '2027-03-15', label: '03/15/2027' },
];

const HSP_DEMO: Record<string, ReviewContent> = {
  avery: {
    sources: [AVERY_INTAKE, AVERY_DRAFT],
    fields: [
      { path: 'draft.housing', label: 'Housing goal', options: keepRevise, ask: 'Keep or revise each part of the draft' },
      { path: 'draft.electric', label: 'Income goal: $600 electric balance', options: keepRevise },
      { path: 'draft.electric-plan', label: 'Payment plan: $100 a month from January', options: AVERY_PLAN },
      { path: 'draft.income', label: 'Income: $1,300 a month', options: keepRevise },
      { path: 'draft.health', label: 'Health goal', options: keepRevise },
      { path: 'draft.eviction', label: 'Background: eviction history', options: keepRevise },
      ...rebuildFields(AVERY_FACTS, AVERY_TARGETS, 'Avery'),
    ],
  },
  jamie: {
    sources: [JAMIE_INTAKE, JAMIE_DRAFT],
    fields: [
      { path: 'draft.housing', label: 'Housing goal', options: keepRevise, ask: 'Keep or revise each part of the draft' },
      { path: 'draft.arrears', label: 'Income goal: $900 rent owed', options: keepRevise },
      { path: 'draft.arrears-plan', label: 'Payment plan: $300 from each SSDI payment', options: JAMIE_PLAN },
      { path: 'draft.income', label: 'Income: $1,040 a month', options: keepRevise },
      { path: 'draft.health', label: 'Health goal', options: keepRevise },
      { path: 'draft.children', label: 'Family: children’s school', options: keepRevise },
      ...rebuildFields(JAMIE_FACTS, JAMIE_TARGETS, 'Jamie'),
    ],
  },
};

// ---- Write an individualized HSP -----------------------------------------------------

export const HSP_MODULE: TrainingModule = {
  id: 'hsp',
  version: 1,
  title: 'Write an individualized HSP',
  responsibility: 'casework',
  prerequisites: ['hsp-guide'],
  minutes: 12,
  steps: [
    {
      kind: 'instruction',
      title: 'What makes an HSP individualized',
      points: [
        'Submit the HSP by day 25 of the 30-day authorization.',
        'Each goal is specific to this member’s own situation, measurable and dated.',
        'Each action says who does it. The member’s actions and the SCM’s actions are different.',
        'A goal appears once. Repeating a goal in another section does not cover that section.',
        'Use facts supported by the intake or verified before the HSP is approved.',
        'If a fact is missing from the intake, mark it unsupported. Verify it or remove it. Do not assume it is false.',
        'A balance in the intake is supported. A monthly payment amount is a commitment: check it against what the member says they can pay, and confirm it with them. A payment above that amount needs revising.',
        'Set the housing target date before the deadline, and give the reason the intake supports. A few weeks to tour and apply and a week to follow up is a guide; an earlier date fits when the intake shows a unit is already identified.',
        'Cover the risk of losing housing, such as a voucher or lease that ends soon.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: choose Dana’s goals',
      task: 'Choose the goals that fit Dana’s intake. Leave out goals that are generic or that use facts the intake does not have.',
      content: {
        dana: {
          sources: [DANA_INTAKE],
          fields: [
            {
              path: 'selected',
              label: 'Goals that fit',
              multi: true,
              options: [
                { id: 'generic-housing', label: 'Member will obtain stable housing' },
                { id: 'birth-certificate', label: 'Submit a certified birth certificate to the housing authority by 12/31/2026' },
                { id: 'sud-treatment', label: 'Enroll in substance use treatment' },
                { id: 'trenton-2br', label: 'Move into a 2-bedroom in Trenton before the motel voucher ends on 01/08/2027, or secure an extension by 01/02/2027' },
                { id: 'generic-finances', label: 'Member will improve finances' },
                { id: 'landlord-balance', label: 'Set up a payment plan for the $1,800 landlord balance by 02/28/2027. The monthly amount is set once Dana confirms what she can pay.' },
                { id: 'full-time-work', label: 'Find full-time work by 03/2027' },
                { id: 'generic-appointments', label: 'Member will attend all appointments' },
              ],
            },
          ],
        },
      },
    },
    {
      kind: 'review',
      title: 'Practice: who does each action',
      task: 'The goal is “Get a certified copy of Dana’s birth certificate by 12/31/2026.” Choose who does each action.',
      content: {
        dana: {
          sources: [DANA_INTAKE],
          fields: [
            ['application', 'Completes and signs the vital records application'],
            ['bring-id', 'Brings two forms of ID to the vital records office'],
            ['ride', 'Books a ride to the vital records office for Dana'],
            ['fee', 'Asks the church whether it will pay the record fee'],
            ['send-copy', 'Sends the certified copy to the housing authority'],
            ['keep-copy', 'Keeps the receipt and the copy in a safe place'],
            ['confirm-received', 'Checks with the housing authority that the copy was received'],
          ].map(([id, label]) => ({
            path: `owner.${id}`,
            label,
            options: [
              { id: 'member', label: 'Member' },
              { id: 'scm', label: 'SCM' },
            ],
          })),
        },
      },
    },
    {
      kind: 'question',
      question: 'A draft goal says “Member will obtain stable housing.” What is wrong with it?',
      options: [
        'It is too long',
        'It does not say what housing, by when, or how anyone will know it is done',
        'It should name the SCM',
      ],
    },
    {
      kind: 'review',
      title: 'Show the skill',
      task: 'Review the draft HSP against the intake. Mark each part Keep, Revise, or Verify or remove. Then rebuild the housing goal with its facts, a target date and the reason for it, a member action and a different SCM action.',
      content: HSP_DEMO,
    },
  ],
};

// ---- Senior Case Manager QA review ---------------------------------------------------

const KINDS = [
  { id: 'missing', label: 'Missing' },
  { id: 'inaccurate', label: 'Inaccurate' },
  { id: 'late', label: 'Late' },
  { id: 'not_individualized', label: 'Not individualized' },
  { id: 'not_a_finding', label: 'Not a finding' },
];
const GOAL_REVIEW = [
  { id: 'generic', label: 'Generic' },
  { id: 'repeated', label: 'Repeated' },
  { id: 'confirm', label: 'Needs confirmation' },
  { id: 'fine', label: 'Fine' },
];
const AGREE = [
  { id: 'agrees', label: 'Agrees' },
  { id: 'disagrees', label: 'Disagrees' },
];
const FOLLOW = [
  { id: 'ask-then-record', label: 'Ask the case manager what happened; if the visit took place, ask them to record the contact with the actual date' },
  { id: 'ask-record', label: 'Ask the case manager to record the contact' },
  { id: 'schedule', label: 'Schedule the visit this cycle' },
  { id: 'mark-not-done', label: 'Mark the visit as not done' },
];
const SOURCES = [
  { id: 'contact-record', label: 'Contact record' },
  { id: 'visit-times', label: 'Start visit and End visit entries (times only)' },
  { id: 'calendar', label: 'Calendar entry' },
  { id: 'note-text', label: 'Note text' },
  { id: 'intake-housing', label: 'Intake: housing' },
  { id: 'intake-income', label: 'Intake: income' },
  { id: 'draft-hsp', label: 'Draft HSP' },
  { id: 'assumption', label: 'What usually happens' },
];

type Item = string | { label: string; options: { id: string; label: string }[] };

function finalFields(items: Item[], issues: { id: string; label: string }[], records: { id: string; label: string }[], facts: { id: string; label: string }[], targets: { id: string; label: string }[], who: string): ReviewField[] {
  const fields: ReviewField[] = [];
  items.forEach((item, i) => {
    const label = typeof item === 'string' ? item : item.label;
    const itemOptions = typeof item === 'string' ? correctRevise : item.options;
    const n = i + 1;
    fields.push({ path: `items.${n}`, label: `${n}. ${label}`, options: itemOptions, ask: n === 1 ? 'Review each item. For items that need action, choose the source.' : undefined });
    fields.push({ path: `sources.${n}`, label: `${n}. Source`, options: SOURCES, showWhen: { path: `items.${n}`, notIn: ['correct'] } });
  });
  fields.push(
    { path: 'request.issue', label: 'Issue', options: issues, ask: 'What would you ask the case manager to verify?' },
    { path: 'request.record', label: 'Record', options: records },
    {
      path: 'request.verify',
      label: 'Ask them to',
      options: [
        { id: 'check-own-record', label: 'Tell you what happened at the visit, then correct the note or the contact to match' },
        { id: 'record-with-date', label: 'Tell you whether the visit took place and, if it did, record the contact with the actual date' },
        { id: 'confirm-who', label: 'Confirm who met the member, then correct the record if needed' },
        { id: 'change-to-in-person', label: 'Change the note to say in person for the time in the record' },
        { id: 'confirm-not-done', label: 'Confirm that the visit was not done' },
      ],
    },
    ...rebuildFields(facts, targets, who),
    { path: 'followup', label: 'Follow-up for item 5', options: [...FOLLOW, { id: 'record-for-them', label: 'Record the contact for them' }], ask: 'Item 5 follow-up' },
  );
  return fields;
}

const MORGAN: ReviewSource = {
  title: 'Record 1: Morgan Fiction, assigned to Riley Chen',
  lines: [
    'Contact 11/18/2026: In person, 45 minutes, made by Taylor Sample. Start visit 10:02, End visit 10:47.',
    'Calendar 11/18/2026: “Taylor covering for Riley.”',
    'Note 11/18/2026: “CM met with the member by phone for 30 minutes to review housing applications. Next step: submit two applications.”',
    'Calendar 12/10/2026: visit with Morgan Fiction. Start visit 10:15, End visit 11:00. No contact recorded. No note.',
  ],
};
const QUINN: ReviewSource = {
  title: 'Record 1: Quinn Imaginary, assigned to Avery Sample',
  lines: [
    'Contact 11/12/2026: In person, 40 minutes, made by Avery Sample. Start visit 14:05 by Lee Example, End visit 14:45.',
    'Calendar 11/12/2026: visit with Quinn Imaginary, Avery Sample. No coverage entry.',
    'Note 11/12/2026: “CM met with the member in person for 60 minutes to review a lease offer. Next step: return the signed lease.”',
    'Calendar 12/03/2026: visit with Quinn Imaginary. Start visit 09:30, End visit 10:10. No contact recorded. No note.',
  ],
};

export const QA_MODULE: TrainingModule = {
  id: 'qa-review',
  version: 1,
  title: 'Senior Case Manager QA review',
  responsibility: 'qa_review',
  prerequisites: ['record-contact', 'calendar-visit', 'hsp'],
  minutes: 30,
  steps: [
    {
      kind: 'instruction',
      title: '1. What QA checks',
      points: [
        'Missing: there is no record. Inaccurate: the record and the note disagree. Late: recorded after the deadline. Not individualized: generic or repeated.',
        'The HSP is due on day 25 of the 30-day authorization.',
        'Check the record against the information available. Never fill a gap with an assumption.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: name the kind of finding',
      task: 'Choose the kind of finding for each case.',
      content: {
        kinds: {
          sources: [],
          fields: [
            ['visit-no-contact', 'A visit has Start and End times but no contact record'],
            ['phone-vs-in-person', 'The note says Phone; the record says In person'],
            ['repeated-goal', 'An HSP goal is repeated in two sections'],
            ['hsp-day-28', 'An HSP was submitted on day 28 of a 30-day authorization'],
            ['no-mood', 'A note does not mention the member’s mood'],
            ['covering-cm', 'A covering case manager made the contact, and the calendar shows the coverage'],
          ].map(([id, label]) => ({ path: `answers.${id}`, label, options: KINDS })),
        },
      },
    },
    {
      kind: 'instruction',
      title: '2. Review a contact note',
      points: [
        'Compare the record with its note: the date, the contact method, the duration and who made the contact.',
        'The note supports only what it says. Do not add what you think happened.',
        'Start visit and End visit times show when the buttons were pressed. They do not prove that the visit took place or who met the member.',
        'A calendar coverage entry shows who was assigned. It does not prove who made the contact.',
        'When the contact, the note, the calendar and the visit times disagree, ask the case manager to verify. Do not decide which one is right.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: compare a record and its note',
      task: 'For each detail, say whether the record and the note agree.',
      content: {
        note: {
          sources: [MORGAN],
          fields: [
            { path: 'answers.date', label: 'Date', options: AGREE },
            { path: 'answers.method', label: 'Contact method', options: AGREE },
            { path: 'answers.duration', label: 'Duration', options: AGREE },
            { path: 'answers.made_by', label: 'Who made the contact', options: AGREE },
          ],
        },
      },
    },
    {
      kind: 'instruction',
      title: '3. Review an HSP',
      points: [
        'Look for generic or repeated goals, missing housing or financial context, and actions that do not say what the member and the SCM will each do.',
        'Compare every fact in the plan with the intake.',
        'A fact the intake does not show is unsupported, not proven false: ask to verify it or remove it. Never approve it.',
        'A balance in the intake is supported. Check a payment amount against what the member says they can pay. If the intake says nothing, it needs the member’s confirmation; if it is more than they say they can pay, it needs correction.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: review Avery’s draft HSP',
      task: 'Review the draft HSP against the intake.',
      content: {
        hsp: {
          sources: [AVERY_INTAKE, AVERY_DRAFT],
          fields: [
            { path: 'answers.goal-1', label: 'Housing goal', options: GOAL_REVIEW },
            { path: 'answers.goal-2', label: 'Income goal: $600 electric balance, $100 a month from January', options: GOAL_REVIEW },
            { path: 'answers.background', label: 'Background: eviction history', options: [{ id: 'supported', label: 'Supported by the intake' }, { id: 'verify', label: 'Not in the intake: verify or remove' }] },
            { path: 'answers.goal-3', label: 'Health goal', options: GOAL_REVIEW },
            { path: 'answers.missing-context', label: 'Housing context the plan leaves out', options: [{ id: 'lease-end', label: 'The lease end date' }, { id: 'income', label: 'The income' }, { id: 'none', label: 'Nothing' }] },
            { path: 'answers.action-1', label: 'The housing action', options: [{ id: 'shared', label: 'Does not say who does what' }, { id: 'distinct', label: 'Says who does what' }] },
          ],
        },
      },
    },
    {
      kind: 'instruction',
      title: '4. Check follow-through',
      points: [
        'A missing record is not proof that the work was not done, and visit times are not proof that it was.',
        'Ask the case manager what happened first. If they confirm the visit took place, ask them to record the contact with the actual date.',
        'Work the case manager confirms was not done needs the work.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: choose the follow-up',
      task: 'Choose the follow-up for each case.',
      content: {
        follow: {
          sources: [],
          fields: [
            { path: 'answers.case-1', label: 'A visit has Start and End times but no contact record', options: FOLLOW },
            { path: 'answers.case-2', label: 'A scheduled visit has no Start visit, no contact and no note', options: FOLLOW },
            { path: 'answers.case-3', label: 'The case manager’s own note says “member not home, visit not completed”', options: FOLLOW },
          ],
        },
      },
    },
    {
      kind: 'instruction',
      title: '5. Give useful feedback',
      points: [
        'Name the issue, point to the record and say what to verify.',
        'Do not supply the answer or rewrite the case manager’s account of the visit.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: pick the best correction request',
      task: 'Choose the correction request you would send about Morgan Fiction’s 11/18 note.',
      content: {
        feedback: {
          sources: [MORGAN],
          fields: [
            {
              path: 'answers.best',
              label: 'Correction request',
              options: [
                { id: 'vague', label: '“The note is wrong. Fix it.”' },
                { id: 'supplies-answer', label: '“Change the note to say in person for 45 minutes.”' },
                { id: 'specific', label: '“Morgan Fiction, 11/18/2026: the contact record says In person, 45 minutes, with Start visit 10:02 and End visit 10:47. The note says by phone for 30 minutes. Please tell me what happened at the visit, then correct the note or the contact so they match.”' },
                { id: 'says-not-done', label: '“You did not do the 12/10 visit.”' },
              ],
            },
          ],
        },
      },
    },
    {
      kind: 'instruction',
      title: '6. Recognize patterns',
      points: [
        'One person, one time: an individual correction.',
        'The same issue across staff after a change in the app or a form: a process fix.',
        'The same skill gap across staff: team training.',
      ],
    },
    {
      kind: 'review',
      title: 'Practice: individual, process or training',
      task: 'Choose the response for each pattern.',
      content: {
        patterns: {
          sources: [],
          fields: [
            { path: 'answers.sky', label: 'Three of Sky Example’s notes disagree with their contact records', options: [{ id: 'individual', label: 'Individual correction' }, { id: 'process', label: 'Process fix' }, { id: 'training', label: 'Team training' }] },
            { path: 'answers.duration-blank', label: 'Every case manager’s NJHMIS duration is blank since the form changed', options: [{ id: 'individual', label: 'Individual correction' }, { id: 'process', label: 'Process fix' }, { id: 'training', label: 'Team training' }] },
            { path: 'answers.generic-goals', label: 'Four case managers write “Member will obtain housing”', options: [{ id: 'individual', label: 'Individual correction' }, { id: 'process', label: 'Process fix' }, { id: 'training', label: 'Team training' }] },
          ],
        },
      },
    },
    {
      kind: 'review',
      title: 'Final review',
      task: 'Compare the fictional contact records, notes, visit entries and HSP with their sources. For each item choose No issue, Ask to verify or Needs correction, and choose the source for each item that needs action. Do not decide whether a visit happened, or who met the member, from Start and End times or a calendar assignment. For an unrecorded timed visit, ask what happened first. Then write one correction request, rebuild the generic housing goal and choose the follow-up for item 5.',
      content: {
        'morgan-avery': {
          sources: [MORGAN, AVERY_INTAKE, AVERY_DRAFT],
          fields: finalFields(
            [
              '11/18 contact method',
              '11/18 duration',
              '11/18 contact made by',
              '11/18 note leaves out mood',
              '12/10 scheduled visit',
              'HSP housing goal',
              'HSP health goal',
              {
                label: 'HSP income goal: $600 electric balance, $100 a month',
                options: [
                  { id: 'correct', label: 'No issue: approve the $100 a month plan' },
                  { id: 'verify-hold', label: 'Ask to verify: withhold approval until Avery says what she can pay' },
                  { id: 'revise-50', label: 'Needs correction: change the plan to $50 a month' },
                ],
              },
              'HSP income: $1,300 a month',
              'HSP background: eviction history',
            ],
            [
              { id: 'method-duration', label: 'The note’s method and duration do not match the contact record' },
              { id: 'missing-contact', label: 'The 12/10 visit has no contact record' },
              { id: 'made-by', label: 'Taylor Sample made the contact' },
            ],
            [
              { id: 'morgan-1118', label: 'Morgan Fiction, 11/18/2026' },
              { id: 'morgan-1210', label: 'Morgan Fiction, 12/10/2026' },
              { id: 'avery-hsp', label: 'Avery Madeup, draft HSP' },
            ],
            AVERY_FACTS,
            AVERY_TARGETS,
            'Avery',
          ),
        },
        'quinn-jamie': {
          sources: [QUINN, JAMIE_INTAKE, JAMIE_DRAFT],
          fields: finalFields(
            [
              '11/12 contact method',
              '11/12 duration',
              '11/12 contact made by',
              '11/12 note leaves out mood',
              '12/03 scheduled visit',
              'HSP housing goal',
              'HSP health goal',
              {
                label: 'HSP income goal: $900 rent owed, $300 a month',
                options: [
                  { id: 'correct', label: 'No issue: approve the $300 a month plan' },
                  { id: 'revise-within', label: 'Needs correction: bring the plan to no more than about $150 a month, confirmed with Jamie' },
                  { id: 'verify-hold', label: 'Ask to verify: withhold approval while confirming whether his income or available help has changed' },
                  { id: 'revise-250', label: 'Needs correction: change the plan to $250 a month' },
                ],
              },
              'HSP income: $1,040 a month',
              'HSP family: children’s school',
            ],
            [
              { id: 'made-by', label: 'The record names Avery Sample, but Lee Example started the visit and there is no coverage entry' },
              { id: 'duration', label: 'The note’s duration does not match the contact record' },
              { id: 'missing-contact', label: 'The 12/03 visit has no contact record' },
            ],
            [
              { id: 'quinn-1112', label: 'Quinn Imaginary, 11/12/2026' },
              { id: 'quinn-1203', label: 'Quinn Imaginary, 12/03/2026' },
              { id: 'jamie-hsp', label: 'Jamie Notreal, draft HSP' },
            ],
            JAMIE_FACTS,
            JAMIE_TARGETS,
            'Jamie',
          ),
        },
      },
    },
  ],
};
