// Made-up records for the training exercises. None of these people are real.
//
// Each exercise starts from a fresh copy, so a retry starts clean. The person
// in training appears as themselves (their own user id and name), and every
// practice client is assigned to them.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Tables } from './query';
import type { Trainee } from './sandbox';
import { todayAgency } from '@/lib/billing';
import { AVAILITY_SETTINGS_KEY } from '@/lib/availity';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const at = (iso: string, hour: number) => `${iso}T${String(hour).padStart(2, '0')}:00:00`;

/** Practice clients, by the id the exercises check. */
export const PRACTICE = {
  casey: 'practice-casey',
  riley: 'practice-riley',
  sam: 'practice-sam',
  robin: 'practice-robin',
  jordan: 'practice-jordan',
  avery: 'practice-avery',
} as const;

/** Last Tuesday, never today. */
export function lastTuesday(today = todayAgency()): string {
  const d = new Date(`${today}T12:00:00Z`);
  const back = ((d.getUTCDay() - 2 + 7) % 7) || 7;
  return addDays(today, -back);
}

function client(id: string, first: string, last: string, trainee: Trainee, startOffset: number, extra: Record<string, any> = {}) {
  const today = todayAgency();
  const start = addDays(today, startOffset);
  return {
    id,
    first_name: first,
    last_name: last,
    insurance: 'Horizon',
    member_id: `PR${id.length}${first.length}${last.length}0042`,
    medicaid_id: '777000000000',
    njhmis_id: '50001',
    date_of_birth: '1980-04-12',
    phone: '(555) 010-0100',
    email: null,
    address: '1 Practice Way, Sampletown, NJ 08000',
    assigned_employee_id: trainee.profileId,
    status: 'active',
    workflow_stage: 'active_authorization',
    approval_status: 'Approved',
    level_of_need: 'Low Level',
    lon_score: 15,
    auth_30_start: start,
    auth_30_end: addDays(start, 29),
    auth_30_number: 'PRACTICE-30',
    auth_150_start: addDays(start, 30),
    auth_150_end: addDays(start, 179),
    auth_150_number: 'PRACTICE-150',
    auth_180_start: null,
    auth_180_end: null,
    auth_180_number: null,
    auth_180_approved: null,
    hsp_submitted: true,
    hsp_150_date: addDays(start, 25),
    intake_date: start,
    iat_date: start,
    diagnosis_code: 'Z59.811',
    billing_tracking_start: start,
    intake_status: 'complete',
    closed_date: null,
    reason_closed: null,
    notes: null,
    deleted_at: null,
    created_at: at(start, 9),
    updated_at: at(start, 9),
    county: 'Mercer',
    field_sources: null,
    subscriber_relationship: 'Self',
    gender: 'Female',
    ...extra,
  };
}

function base(trainee: Trainee, role: 'employee' | 'admin'): Tables {
  return {
    profiles: [
      {
        id: trainee.profileId,
        user_id: trainee.userId,
        first_name: trainee.firstName,
        last_name: trainee.lastName,
        email: trainee.email,
        active: true,
        created_at: at(addDays(todayAgency(), -400), 9),
        touchpoint_tutorial_acknowledged_at: at(addDays(todayAgency(), -300), 9),
        touchpoint_go_live_date: addDays(todayAgency(), -300),
      },
    ],
    // Read from the live database during training (sandbox.ts); kept here so
    // the copy is complete if a screen asks it anyway.
    user_roles: [{ id: 'practice-role', user_id: trainee.userId, role }],
    clients: [],
    client_authorizations: [],
    billing_cycles: [],
    client_contacts: [],
    njhmis_progress_notes: [],
    clinical_note_records: [],
    calendar_events: [],
    visit_verifications: [],
    client_forms: [],
    case_logs: [],
    touchpoint_reminders: [],
    notifications: [],
    feature_views: [],
    compliance_settings: [],
    display_settings: [],
    audit_logs: [],
    client_assignments_history: [],
    staff_activity: [],
    intake_calls: [],
    form_comments: [],
    form_corrections: [],
  };
}

function scheduled(id: string, c: any, day: string, hour: number, modality: string) {
  return {
    id,
    client_id: c.id,
    employee_id: c.assigned_employee_id,
    title: `${c.first_name} ${c.last_name}`,
    start_time: new Date(at(day, hour)).toISOString(),
    end_time: new Date(at(day, hour + 1)).toISOString(),
    event_type: 'touch_point',
    status: 'scheduled',
    modality,
    touchpoint_type: 'general_checkin',
    is_auto_generated: false,
    is_manually_adjusted: true,
    description: null,
    note_id: null,
    clients: { first_name: c.first_name, last_name: c.last_name },
  };
}

/** Record a touchpoint and write its note. */
export function recordContactScenario(trainee: Trainee): Tables {
  const db = base(trainee, 'employee');
  const today = todayAgency();
  const casey = client(PRACTICE.casey, 'Casey', 'Example', trainee, -60);
  const riley = client(PRACTICE.riley, 'Riley', 'Placeholder', trainee, -45);
  db.clients.push(casey, riley);
  db.calendar_events.push(
    scheduled('practice-event-casey', casey, addDays(today, -1), 10, 'phone'),
    scheduled('practice-event-riley', riley, addDays(today, 3), 14, 'in_person'),
  );
  return db;
}

/** Report a visit from Calendar: one today and two that already happened. */
export function calendarVisitScenario(trainee: Trainee): Tables {
  const db = base(trainee, 'employee');
  const today = todayAgency();
  const riley = client(PRACTICE.riley, 'Riley', 'Placeholder', trainee, -45);
  const sam = client(PRACTICE.sam, 'Sam', 'Fictional', trainee, -80);
  const robin = client(PRACTICE.robin, 'Robin', 'Mockup', trainee, -50);
  db.clients.push(riley, sam, robin);
  db.calendar_events.push(
    scheduled('practice-event-today', riley, today, 11, 'in_person'),
    scheduled('practice-event-robin', robin, addDays(today, -2), 15, 'in_person'),
    scheduled('practice-event-past', sam, lastTuesday(today), 13, 'in_person'),
  );
  return db;
}

/**
 * Bill a claim. Jordan Sample's claim is 20 days from its last day to bill, so
 * it is in Claims to submit, and is still inside the window after a denial.
 * The member ID is missing, for the person to find and fill in.
 */
export function billingScenario(trainee: Trainee): Tables {
  const db = base(trainee, 'admin');
  const today = todayAgency();
  const deadline = addDays(today, 20);
  const cycleEnd = (() => {
    const d = new Date(`${deadline}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 6);
    return d.toISOString().slice(0, 10);
  })();
  const cycleStart = addDays(cycleEnd, -29);
  const start = addDays(today, -260);
  const jordan = client(PRACTICE.jordan, 'Jordan', 'Sample', trainee, -260, {
    member_id: null,
    // An approved extension, so nothing else on the page asks for attention.
    auth_180_start: addDays(start, 180),
    auth_180_end: addDays(start, 359),
    auth_180_number: 'PRACTICE-180',
    auth_180_approved: true,
  });
  db.clients.push(jordan);
  db.client_intakes = [{ id: 'practice-intake', client_id: jordan.id, gender: 'Female' }];
  // A made-up agency, so every box on the claim has a value to copy.
  db.compliance_settings.push({
    key: AVAILITY_SETTINGS_KEY,
    value: {
      organization: 'Practice Housing Agency',
      providerName: 'Practice Housing Agency',
      contactName: 'Practice Contact',
      specialtyCode: '',
      providerNpi: '0000000000',
      providerEin: '00-0000000',
      addressLine1: '1 Practice Way',
      city: 'Sampletown',
      state: 'NJ',
      zip: '08000',
      phone: '(555) 010-0199',
      fax: '',
      defaultModifier: '',
      payersEligibility: {},
      payersClaims: {},
    },
  });
  db.billing_cycles.push({
    id: 'practice-claim',
    client_id: jordan.id,
    cycle_number: 4,
    phase: '150-Day',
    cycle_start: cycleStart,
    cycle_end: cycleEnd,
    final_deadline: deadline,
    billed_amount: 320,
    paid_amount: 0,
    billing_status: 'Not Billed',
    payment_status: 'Unpaid',
    claim_number: null,
    submitted_date: null,
    paid_date: null,
    is_auto_generated: true,
    is_active: true,
    notes: null,
    approval_state: null,
  });
  return db;
}

/** The scenario for each module, by module id. */
export const SCENARIOS: Record<string, (t: Trainee) => Tables> = {
  'record-contact': recordContactScenario,
  'calendar-visit': calendarVisitScenario,
  billing: billingScenario,
};
