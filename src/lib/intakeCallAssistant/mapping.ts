// Field-by-field map from an intake call to the Client Intake web form
// (src/lib/webForms/clientIntake.ts). Every field of the form is listed once:
//   - 'call': read from the member's answer to the matching question;
//   - 'never': never taken from a call, whatever was said;
//   - 'derived': worked out by the form itself.
// Fields not asked on a given call simply get no suggestion.
import { CLIENT_INTAKE_WEB_FORM } from '@/lib/webForms/clientIntake';
import { schemaFields } from '@/lib/webForms/types';
import type { AnswerKind } from './types';

/** Reads the value out of the member's answer; it must return words from the answer. */
export type Picker = RegExp | ((answer: string) => string | null);

export interface CallRule {
  field: string;
  source: 'call';
  kind: AnswerKind;
  /** Matches the staff member's question. */
  cue: RegExp;
  /** For text answers: the part of the answer that is the value. Without it, the whole answer. */
  pick?: Picker;
  sensitive?: boolean;
}

export interface NeverRule {
  field: string;
  source: 'never' | 'derived';
  reason: string;
}

export type FieldRule = CallRule | NeverRule;

const RELATION = /\b(?:my\s+)?(sister|brother|mother|mom|father|dad|son|daughter|aunt|uncle|cousin|grandmother|grandfather|friend|partner|wife|husband|niece|nephew)\b/i;
const NJ_COUNTY = /\b(Atlantic|Bergen|Burlington|Camden|Cape May|Cumberland|Essex|Gloucester|Hudson|Hunterdon|Mercer|Middlesex|Monmouth|Morris|Ocean|Passaic|Salem|Somerset|Sussex|Union|Warren)\b/g;
const nthCounty = (n: number) => (answer: string) => [...answer.matchAll(NJ_COUNTY)][n]?.[1] ?? null;
const commaPart = (n: number) => (answer: string) => answer.replace(/\.$/, '').split(',')[n]?.trim() || null;

const call = (field: string, kind: AnswerKind, cue: RegExp, extra: Partial<CallRule> = {}): CallRule => ({
  field,
  source: 'call',
  kind,
  cue,
  ...extra,
});
const never = (field: string, reason: string): NeverRule => ({ field, source: 'never', reason });

export const FIELD_RULES: FieldRule[] = [
  // Client information
  call('full_name', 'text', /full name/i, { pick: /^([A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+)+)/ }),
  call('birth_date', 'date', /date of birth|birthday/i),
  never('ssn', 'Staff type it from the card. A spoken SSN is removed from the transcript (redact.ts).'),
  call('client_phone', 'phone', /phone number/i),
  call('gender', 'choice', /\bgender\b/i),
  call('marital_status', 'choice', /marital status|married/i),
  never('marital_status_other', 'Staff type it when Other is chosen.'),
  call('emergency_contact_name', 'text', /emergency/i, { pick: /,\s*([A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+)+)/ }),
  call('emergency_contact_relationship', 'text', /emergency/i, { pick: RELATION }),
  call('emergency_contact_phone', 'phone', /emergency/i),
  call('birth_certificate', 'yes_no', /birth certificate/i),
  call('valid_id', 'yes_no', /valid ID/i),
  call('ss_card', 'yes_no', /social security card/i),
  call('mco_number', 'text', /member ID/i, { pick: /\bID (?:is |number is )?([A-Z0-9]{6,})\b/i }),
  call('medicaid_number', 'text', /medicaid number/i, { pick: /\b(\d{12})\b/ }),
  call('birth_city', 'text', /where were you born/i, { pick: commaPart(0) }),
  call('birth_state', 'text', /where were you born/i, { pick: commaPart(1) }),
  call('birth_country', 'text', /where were you born/i, { pick: commaPart(2) }),
  call('race', 'text', /\brace\b/i),
  call('us_citizen', 'yes_no', /citizen/i),
  never('alien_number', 'Staff type it from the document.'),

  // Medical information
  call('pcp_name', 'text', /primary care/i, { pick: /\b(Dr\.? [A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+)?)/ }),
  call('pcp_phone', 'phone', /doctor'?s phone/i),
  call('pcp_practice', 'text', /primary care/i, { pick: /\bat ([A-Z][\w'’ ]+?)\.?$/ }),
  call('medical_diagnoses', 'text', /medical (?:diagnoses|conditions)/i, { sensitive: true }),
  call('developmental_disability', 'yes_no', /developmental disability/i, { sensitive: true }),
  call('developmental_disability_explain', 'text', /developmental disability/i, { sensitive: true, pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('physical_condition', 'yes_no', /physical condition/i, { sensitive: true }),
  call('physical_condition_explain', 'text', /physical condition/i, { sensitive: true, pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('mental_health_condition', 'yes_no', /mental health condition/i, { sensitive: true }),
  call('mh_provider_name', 'text', /mental health provider|therapist'?s name/i, { sensitive: true }),
  call('mh_provider_phone', 'phone', /mental health provider|therapist'?s (?:phone|number)/i, { sensitive: true }),
  call('therapy_schedule', 'text', /schedule with your therapist|see your therapist/i, { sensitive: true }),
  call('psychiatrist_name', 'text', /psychiatrist/i, { sensitive: true, pick: /\b(Dr\.? [A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+)?)/ }),
  call('psychiatrist_phone', 'phone', /psychiatrist/i, { sensitive: true }),
  call('mental_health_diagnoses', 'text', /mental health diagnos/i, { sensitive: true }),

  // Income and benefits
  call('income_proof', 'yes_no', /proof of income/i),
  call('income_type', 'text', /proof of income/i, { pick: /\b(SSI|SSDI|pay stubs?|wages|pension|unemployment)\b/i }),
  call('income_monthly', 'money', /proof of income|income each month/i),
  call('bank_account', 'yes_no', /bank account/i),
  call('bank_name', 'text', /which bank|name of (?:the |your )?bank/i),
  call('voucher_applied', 'yes_no', /applied for a housing voucher/i),
  call('voucher_county', 'text', /voucher.*county|county.*voucher/i, { pick: nthCounty(0) }),
  call('employed', 'yes_no', /employed|working right now/i),
  call('employer_name', 'text', /where do you work|employer/i),
  call('employer_hours', 'number', /hours (?:a|per) week/i),
  call('employer_wage', 'money', /hourly wage|how much do you make/i),
  call('last_hospitalization', 'date', /hospital/i, { sensitive: true }),

  // Housing
  call('last_address', 'text', /last address|previous address/i),
  call('last_address_duration', 'text', /how long did you live/i),
  call('present_address', 'text', /current address|where are you staying/i, { pick: /\b(\d+ [A-Z][\w .,'’-]+?\d{5})\b/ }),
  call('benefits', 'yes_no', /food stamps|SNAP|other benefits/i),
  call('benefit_type', 'text', /food stamps|SNAP|other benefits/i, { pick: /\b(SNAP|food stamps|WIC|TANF|GA)\b/i }),
  call('benefit_amount', 'money', /food stamps|SNAP|other benefits/i),
  call('housing_status', 'choice', /describes your housing/i),
  never('housing_status_other', 'Staff type it when Other is chosen.'),
  call('health_impact', 'text', /health .*(?:affected|impacted)|affect(?:ing)? your health/i, { sensitive: true }),
  call('homeless_duration', 'text', /how long have you been (?:homeless|without)/i),
  call('homeless_reason', 'text', /what caused|reason (?:you|for)/i),
  call('living_outside', 'yes_no', /living outside|in a car|shelter/i),
  call('living_outside_explain', 'text', /living outside|in a car|shelter/i, { pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('history_flags', 'yes_no', /eviction|criminal|probation|credit/i, { sensitive: true }),
  call('history_flags_explain', 'text', /eviction|criminal|probation|credit/i, { sensitive: true, pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('accommodation_needed', 'yes_no', /special accommodation/i),
  never('accom_wheelchair', 'A tick box: staff tick it from the answer to Q33.'),
  never('accom_walker', 'A tick box: staff tick it from the answer to Q33.'),
  never('accom_elevator', 'A tick box: staff tick it from the answer to Q33.'),
  never('accom_ground', 'A tick box: staff tick it from the answer to Q33.'),
  never('accom_other', 'A tick box: staff tick it from the answer to Q33.'),
  never('accom_other_text', 'Staff type it when Other is ticked.'),

  // Expenses and housing preferences
  call('exp_phone', 'money', /phone bill/i),
  call('exp_car_note', 'money', /car note|car payment/i),
  call('exp_car_insurance', 'money', /car insurance/i),
  call('exp_internet', 'money', /internet|wi-?fi/i),
  call('exp_utilities', 'money', /utilit/i),
  call('exp_other', 'money', /other (?:monthly )?(?:expenses|bills)/i),
  { field: 'exp_total', source: 'derived', reason: 'The form adds up the expenses.' },
  call('app_fee_available', 'yes_no', /application fee/i),
  call('app_fee_amount', 'money', /application fee/i),
  call('rent_budget', 'money', /spend on rent/i),
  call('voucher_type', 'choice', /type of voucher|which voucher/i),
  never('voucher_type_other', 'Staff type it when Other is chosen.'),
  call('housing_self_only', 'yes_no', /only for yourself/i),
  call('county_1', 'text', /which count(?:y|ies)/i, { pick: nthCounty(0) }),
  call('county_2', 'text', /which count(?:y|ies)/i, { pick: nthCounty(1) }),
  call('county_3', 'text', /which count(?:y|ies)/i, { pick: nthCounty(2) }),
  call('county_4', 'text', /which count(?:y|ies)/i, { pick: nthCounty(3) }),
  never('county_other', 'Staff type an out-of-state county.'),

  // Other information
  call('hiv_status', 'yes_no', /HIV/i, { sensitive: true }),
  call('substance_use', 'yes_no', /substances?|drugs or alcohol/i, { sensitive: true }),
  call('substance_use_explain', 'text', /substances?|drugs or alcohol/i, { sensitive: true, pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('domestic_violence', 'yes_no', /domestic violence/i, { sensitive: true }),
  call('pregnant', 'choice', /pregnant/i, { sensitive: true }),
  call('veteran', 'yes_no', /veteran/i),
  call('education_level', 'text', /highest grade|school did you finish/i),
  call('in_school', 'yes_no', /in school/i),
  call('school_program', 'text', /in school/i, { pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('vocational_training', 'yes_no', /vocational|apprenticeship/i),
  call('vocational_program', 'text', /vocational|apprenticeship/i, { pick: /^(?:yes|yeah)[,.]?\s+(.+)$/i }),
  call('housing_type', 'choice', /type of housing/i),
  never('housing_type_other', 'Staff type it when Other is chosen.'),
  call('transportation', 'yes_no', /transportation|way to get around/i),
  call('transportation_type', 'choice', /transportation|way to get around/i),
  never('transportation_other', 'Staff type it when Other is chosen.'),
  call('apartment_type', 'choice', /apartment type|which floor/i),
  call('bedrooms', 'choice', /bedrooms/i),
  call('household_members', 'yes_no', /live with you/i),
  ...[1, 2, 3, 4, 5, 6].flatMap((n): FieldRule[] => [
    never(`member_${n}_name`, 'Staff type it, so no name is guessed.'),
    call(`member_${n}_age`, 'number', /live with you/i, { pick: (a) => [...a.matchAll(/\b(\d{1,2})\b/g)][n - 1]?.[1] ?? null }),
    call(`member_${n}_relationship`, 'text', /live with you/i, {
      pick: (a) => [...a.matchAll(new RegExp(RELATION.source, 'gi'))][n - 1]?.[1] ?? null,
    }),
  ]),
  call('additional_comments', 'text', /anything else/i),

  // Client certification: signatures are never taken from a call.
  never('cert_client_name', 'Part of the signed certification.'),
  never('cert_client_date', 'Part of the signed certification.'),
  never('cert_client_signature', 'Signatures are never taken from a call.'),
  never('cert_staff_name', 'Part of the signed certification.'),
  never('cert_staff_date', 'Part of the signed certification.'),
  never('cert_staff_signature', 'Signatures are never taken from a call.'),
  never('additional_notes', 'Staff notes, not the member’s answers.'),
];

type FieldInfo = { label: string; section: string; options?: { value: string; label: string }[] };

/** The form's label for a field, and its section. */
export const FIELD_INFO: Map<string, FieldInfo> = new Map(
  CLIENT_INTAKE_WEB_FORM.flatMap((section) => {
    let heading = '';
    return section.items.flatMap((item): [string, FieldInfo][] => {
      if (item.kind === 'heading') {
        heading = item.label;
        return [];
      }
      if (item.kind === 'checks') return item.options.map((o) => [o.field, { label: `${item.label}: ${o.label}`, section: section.title }]);
      const numbered = /^\d+\.\s+\S/.test(item.label);
      const label = numbered || !heading ? item.label : `${heading}: ${item.label}`;
      if (numbered) heading = '';
      return [[item.field, { label, section: section.title, options: item.kind === 'choice' ? item.options : undefined }]];
    });
  }),
);

/** Every form field the rules do not cover, for the test that keeps the map complete. */
export function unmappedFields(): string[] {
  const covered = new Set(FIELD_RULES.map((r) => r.field));
  return schemaFields(CLIENT_INTAKE_WEB_FORM).filter((f) => !covered.has(f));
}

/** Short names for the suggested summary, as a person would say them. */
export const SHORT_LABEL: Record<string, string> = {
  full_name: 'Name', birth_date: 'Date of birth', client_phone: 'Phone', gender: 'Gender', marital_status: 'Marital status',
  emergency_contact_name: 'Emergency contact', emergency_contact_relationship: 'Emergency contact relationship',
  emergency_contact_phone: 'Emergency contact phone', birth_certificate: 'Has birth certificate', valid_id: 'Has valid ID',
  ss_card: 'Has Social Security card', mco_number: 'MCO #', medicaid_number: 'Medicaid #', birth_city: 'Birth city',
  birth_state: 'Birth state', birth_country: 'Birth country', race: 'Race', us_citizen: 'U.S. citizen',
  pcp_name: 'PCP', pcp_phone: 'PCP phone', pcp_practice: 'PCP practice', medical_diagnoses: 'Medical diagnoses',
  developmental_disability: 'Developmental disability', developmental_disability_explain: 'Developmental disability details',
  physical_condition: 'Physical condition', physical_condition_explain: 'Physical condition details',
  mental_health_condition: 'Mental health condition', mh_provider_name: 'Mental health provider',
  mh_provider_phone: 'Mental health provider phone', therapy_schedule: 'Therapy schedule', psychiatrist_name: 'Psychiatrist',
  psychiatrist_phone: 'Psychiatrist phone', mental_health_diagnoses: 'Mental health diagnoses', income_proof: 'Has proof of income',
  income_type: 'Income type', income_monthly: 'Monthly income', bank_account: 'Has bank account', bank_name: 'Bank',
  voucher_applied: 'Applied for housing voucher', voucher_county: 'Voucher county', employed: 'Employed', employer_name: 'Employer',
  employer_hours: 'Hours per week', employer_wage: 'Wage', last_hospitalization: 'Last hospitalization', last_address: 'Last address',
  last_address_duration: 'Time at last address', present_address: 'Present address', benefits: 'Receives benefits',
  benefit_type: 'Benefit type', benefit_amount: 'Benefit amount', housing_status: 'Housing status', health_impact: 'Health impact',
  homeless_duration: 'Time without housing', homeless_reason: 'Cause of homelessness', living_outside: 'Living outside or in a shelter',
  living_outside_explain: 'Where the member is staying', history_flags: 'Eviction, criminal or credit history',
  history_flags_explain: 'History details', accommodation_needed: 'Needs accommodation', exp_phone: 'Phone bill',
  exp_car_note: 'Car note', exp_car_insurance: 'Car insurance', exp_internet: 'Internet', exp_utilities: 'Utilities',
  exp_other: 'Other expenses', app_fee_available: 'Has application fee money', app_fee_amount: 'Application fee money',
  rent_budget: 'Rent budget', voucher_type: 'Voucher type', housing_self_only: 'Housing for self only', county_1: 'County 1',
  county_2: 'County 2', county_3: 'County 3', county_4: 'County 4', hiv_status: 'HIV/AIDS', substance_use: 'Substance use',
  substance_use_explain: 'Substance use details', domestic_violence: 'Domestic violence', pregnant: 'Pregnant', veteran: 'Veteran',
  education_level: 'Highest grade', in_school: 'In school', school_program: 'School', vocational_training: 'Vocational training',
  vocational_program: 'Vocational program', housing_type: 'Housing type', transportation: 'Has transportation',
  transportation_type: 'Transportation type', apartment_type: 'Apartment type', bedrooms: 'Bedrooms',
  household_members: 'Household members', additional_comments: 'Additional comments',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((n) => [[`member_${n}_age`, `Household member ${n} age`], [`member_${n}_relationship`, `Household member ${n} relationship`]])),
};

/**
 * Text answers that are names, IDs or addresses. Transcription often mishears
 * these, so staff check them before accepting, like every phone number,
 * date, amount and number.
 */
export const VERIFY_TEXT_FIELDS: ReadonlySet<string> = new Set([
  'full_name',
  'emergency_contact_name',
  'mco_number',
  'medicaid_number',
  'birth_city',
  'birth_state',
  'birth_country',
  'pcp_name',
  'pcp_practice',
  'mh_provider_name',
  'psychiatrist_name',
  'bank_name',
  'employer_name',
  'last_address',
  'present_address',
]);
