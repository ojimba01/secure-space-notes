// Fictional records for the HSP and QA review modules. Every name, date,
// amount and record here is made up. The answer keys are in the database
// (docs/required-learning-2027-seed.sql), never in this file.
import type { ReviewContent, ReviewField, ReviewSource, TrainingModule } from './modules';

const keepRevise = [
  { id: 'keep', label: 'Keep' },
  { id: 'revise', label: 'Revise' },
];
const correctRevise = [
  { id: 'correct', label: 'Correct' },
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
    'Lives with her sister. The sister’s lease ends 01/31/2027, and the sister is moving out of state.',
    'Works 20 hours a week at $15 an hour, about $1,300 a month.',
    'Wants a 1-bedroom in Camden County.',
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
    'Lives alone in a rented room. The owner is selling, and the notice to vacate takes effect 02/28/2027.',
    'Income is SSDI, $1,040 a month.',
    'Wants a studio in Newark.',
    'Owes $900 in rent to the current landlord.',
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

function rebuildFields(facts: { id: string; label: string }[], targets: { id: string; label: string }[], who: string): ReviewField[] {
  return [
    { path: 'rebuilt.facts', label: 'Facts the rebuilt housing goal uses', options: facts, multi: true, ask: 'Rebuild the housing goal' },
    { path: 'rebuilt.target', label: 'Target date', options: targets },
    { path: 'rebuilt.member_action', label: `What ${who} will do`, options: ACTIONS },
    { path: 'rebuilt.scm_action', label: 'What the SCM will do', options: ACTIONS },
  ];
}

const AVERY_FACTS = [
  { id: 'lease-ends', label: 'Sister’s lease ends 01/31/2027' },
  { id: 'one-bedroom', label: '1-bedroom' },
  { id: 'camden', label: 'Camden County' },
  { id: 'income-1300', label: 'About $1,300 a month' },
  { id: 'has-car', label: 'Has a car' },
  { id: 'electric-600', label: 'Owes $600 to the electric company' },
  { id: 'eviction-2023', label: 'Eviction in 2023' },
  { id: 'voucher', label: 'Has a Housing Choice Voucher' },
  { id: 'children', label: 'Two children in the household' },
];
const AVERY_TARGETS = [
  { id: '2027-01-17', label: '01/17/2027' },
  { id: '2027-01-24', label: '01/24/2027' },
  { id: '2027-03-01', label: '03/01/2027' },
  { id: '2027-06-30', label: '06/30/2027' },
];
const JAMIE_FACTS = [
  { id: 'notice-date', label: 'Notice to vacate takes effect 02/28/2027' },
  { id: 'studio', label: 'Studio' },
  { id: 'newark', label: 'Newark' },
  { id: 'income-1040', label: 'SSDI, $1,040 a month' },
  { id: 'bus-pass', label: 'Travels by bus with a monthly pass' },
  { id: 'arrears-900', label: 'Owes $900 in rent' },
  { id: 'eviction-2023', label: 'Eviction in 2023' },
  { id: 'children', label: 'Two children in the household' },
  { id: 'car', label: 'Has a car' },
];
const JAMIE_TARGETS = [
  { id: '2027-02-07', label: '02/07/2027' },
  { id: '2027-02-14', label: '02/14/2027' },
  { id: '2027-03-15', label: '03/15/2027' },
  { id: '2027-06-30', label: '06/30/2027' },
];

const HSP_DEMO: Record<string, ReviewContent> = {
  avery: {
    sources: [AVERY_INTAKE, AVERY_DRAFT],
    fields: [
      { path: 'draft.housing', label: 'Housing goal', options: keepRevise, ask: 'Keep or revise each part of the draft' },
      { path: 'draft.electric', label: 'Income goal: $600 electric balance', options: keepRevise },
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
        'Use only facts in the intake. Never add a diagnosis, history or household member that the intake does not show.',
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
                { id: 'landlord-balance', label: 'Set up a payment plan for the $1,800 landlord balance by 02/28/2027' },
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
      task: 'Review the draft HSP against the intake. Mark each part Keep or Revise, then rebuild the housing goal with a member action and a different SCM action.',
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
const AGREE = [
  { id: 'agrees', label: 'Agrees' },
  { id: 'disagrees', label: 'Disagrees' },
];
const FOLLOW = [
  { id: 'ask-record', label: 'Ask the case manager to record the contact' },
  { id: 'ask-whether', label: 'Ask the case manager whether the visit took place' },
  { id: 'schedule', label: 'Schedule the visit this cycle' },
  { id: 'mark-not-done', label: 'Mark the visit as not done' },
];
const SOURCES = [
  { id: 'contact-record', label: 'Contact record' },
  { id: 'visit-times', label: 'Start visit and End visit times' },
  { id: 'calendar', label: 'Calendar entry' },
  { id: 'note-text', label: 'Note text' },
  { id: 'intake-housing', label: 'Intake: housing' },
  { id: 'intake-income', label: 'Intake: income' },
  { id: 'draft-hsp', label: 'Draft HSP' },
  { id: 'assumption', label: 'What usually happens' },
];

function finalFields(items: string[], issues: { id: string; label: string }[], records: { id: string; label: string }[], facts: { id: string; label: string }[], targets: { id: string; label: string }[], who: string): ReviewField[] {
  const fields: ReviewField[] = [];
  items.forEach((label, i) => {
    const n = i + 1;
    fields.push({ path: `items.${n}`, label: `${n}. ${label}`, options: correctRevise, ask: n === 1 ? 'Which items need correction?' : undefined });
    fields.push({ path: `sources.${n}`, label: `${n}. Source`, options: SOURCES, ask: n === 1 ? 'What in the record supports that finding?' : undefined });
  });
  fields.push(
    { path: 'request.issue', label: 'Issue', options: issues, ask: 'What would you ask the case manager to verify?' },
    { path: 'request.record', label: 'Record', options: records },
    {
      path: 'request.verify',
      label: 'Ask them to',
      options: [
        { id: 'check-own-record', label: 'Check their own record of the visit and correct the note or the contact so they match' },
        { id: 'record-with-date', label: 'Record the contact with the date the visit happened' },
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
            { path: 'answers.goal-1', label: 'Housing goal', options: [{ id: 'generic', label: 'Generic' }, { id: 'repeated', label: 'Repeated' }, { id: 'fine', label: 'Fine' }] },
            { path: 'answers.goal-2', label: 'Income goal: $600 electric balance', options: [{ id: 'generic', label: 'Generic' }, { id: 'repeated', label: 'Repeated' }, { id: 'fine', label: 'Fine' }] },
            { path: 'answers.goal-3', label: 'Health goal', options: [{ id: 'generic', label: 'Generic' }, { id: 'repeated', label: 'Repeated' }, { id: 'fine', label: 'Fine' }] },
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
        'A missing record is not proof that the work was not done.',
        'Work done but not recorded needs a record. Work confirmed not done needs the work.',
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
                { id: 'specific', label: '“Morgan Fiction, 11/18/2026: the contact record says In person, 45 minutes, with Start visit 10:02 and End visit 10:47. The note says by phone for 30 minutes. Please check your own record of the visit and correct the note or the contact so they match.”' },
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
      task: 'Review both records. Mark each item, cite its source, write one correction request, rebuild the generic housing goal, and choose the follow-up for item 5.',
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
              'HSP income goal: $600 electric balance',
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
              'HSP income goal: $900 rent owed',
              'HSP income: $1,040 a month',
              'HSP family: children’s school',
            ],
            [
              { id: 'made-by', label: 'The record names Avery Sample, but Lee Example started the visit' },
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
