// A made-up intake call for the prototype and the tests. Every name, number
// and address is invented; 555-01xx numbers are reserved for fiction, and
// no Social Security number starts with 000.
import type { Transcript, TranscriptLine } from './types';

type Raw = [TranscriptLine['speaker'], number, string, Partial<Pick<TranscriptLine, 'confidence' | 'speakerUncertain'>>?];

// Consent was asked and logged before recording started (FICTIONAL_CALL.consent).
// The recording opens with staff saying it has started; that exchange is not
// the consent.
const raw: Raw[] = [
  ['staff', 0, 'The recording has started. Before I started it, you agreed to have this call recorded. Is that still okay?'],
  ['member', 6, 'Yes, that is fine.'],
  ['staff', 12, 'Thank you. Can you tell me your full name?'],
  ['member', 15, 'Robin Sample.'],
  ['staff', 18, 'What is your date of birth?'],
  ['member', 21, 'April 3rd, 1984.'],
  ['staff', 25, 'What is the best phone number for you?'],
  ['member', 28, 'It is 609-555-0147.', { confidence: 0.72 }],
  ['staff', 34, 'Who should we call in an emergency?'],
  ['member', 37, 'My sister, Casey Sample. Her number is 609-555-0162.'],
  ['staff', 46, 'Do you have a copy of your birth certificate?'],
  ['member', 49, 'Yes, I have it at home.'],
  ['staff', 52, 'Do you have a valid ID card?'],
  ['member', 55, 'I think it expired last year, I am not sure.'],
  ['staff', 60, 'And your Social Security card?'],
  ['member', 63, 'No, I lost it. The number is 000-12-3456 if you need it.'],
  ['staff', 66, 'Which insurance do you have, and what is your member ID?'],
  ['member', 70, 'Horizon. My member ID is 99012345.'],
  ['staff', 78, 'Where were you born? City, state and country.'],
  ['member', 82, 'Trenton, New Jersey, United States.'],
  ['staff', 86, 'Are you a U.S. citizen?'],
  ['member', 88, 'Yes.'],
  ['staff', 90, 'Who is your primary care doctor?'],
  ['member', 93, 'Dr. Lee at Mercer Family Health.'],
  ['staff', 98, 'Do you have a mental health condition?'],
  ['member', 101, 'Yes, I have depression.'],
  ['staff', 106, 'Do you have proof of income, like SSI, SSDI or pay stubs?'],
  ['member', 110, 'Yes, I get SSI, it is $967 a month.'],
  ['staff', 116, 'Do you have a bank account?'],
  ['member', 118, 'No.'],
  ['staff', 120, 'Are you currently employed?'],
  ['member', 122, 'No, not right now.'],
  ['staff', 125, 'What is your current address?'],
  ['member', 128, 'I am staying with my sister at 22 Elm Street, Trenton, New Jersey 08608.'],
  ['staff', 136, 'Which of these best describes your housing right now: at risk of homelessness, already homeless, temporarily housed, permanently housed, or other?'],
  ['member', 147, 'Temporarily housed.'],
  ['staff', 150, 'How long have you been without your own place?'],
  ['member', 153, 'About four months.'],
  ['staff', 157, 'How much is your phone bill each month?'],
  ['member', 160, 'Around $45.'],
  ['staff', 163, 'How much do you plan to spend on rent each month?'],
  ['member', 166, 'No more than $900.'],
  ['staff', 170, 'Is anyone going to live with you?'],
  ['member', 173, 'Yes, my son. He is 9.'],
  ['staff', 178, 'How many bedrooms do you need?'],
  ['member', 181, 'Two bedrooms, for me and my son.'],
  ['staff', 186, 'Do you have a way to get around, like a car or the bus?'],
  ['member', 190, 'I take the bus.'],
  ['staff', 193, 'Which counties are you interested in?'],
  ['member', 196, 'Mercer or Middlesex.'],
  ['staff', 200, 'Are you a veteran?'],
  ['member', 202, 'No.', { speakerUncertain: true }],
  ['staff', 204, 'Have you used any substances, now or in the past?'],
  ['member', 208, 'No.'],
  ['staff', 210, 'Are you a victim of domestic violence?'],
  ['member', 213, 'I would rather not say.'],
  ['staff', 217, 'Is there anything else you want us to know?'],
  ['member', 220, 'Just that I need a place near my son’s school.'],
  ['staff', 226, 'Thank you, Robin. I will finish your intake and call you back this week.'],
];

export const FICTIONAL_CALL: Transcript = {
  fictional: true,
  consent: {
    askedBy: 'Alex (case manager)',
    askedAt: '2026-12-14T15:00:00-05:00',
    loggedAt: '2026-12-14T15:00:40-05:00',
    wordingVersion: 'Draft 1, not approved by counsel',
    answer: 'yes',
  },
  recordingStartedAt: '2026-12-14T15:01:00-05:00',
  confirmationLineId: 'L1',
  lines: raw.map(([speaker, at, text, extra], i) => ({ id: `L${i + 1}`, speaker, at, text, ...extra })),
};

/** What the fictional member's Client Intake already holds, from the referral. */
export const FICTIONAL_CURRENT_ANSWERS: Record<string, string> = {
  full_name: 'Robin Sample',
  client_phone: '(609) 555-0199',
  mco_number: '99012345',
};
