// Made-up people for the Help guide screenshots. None of them are real.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Tables } from './query';

const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const at = (n: number, h = 10) => `${day(n)}T${String(h).padStart(2, '0')}:00:00.000Z`;

export const ADMIN = { user: 'u-admin', profile: 'p-admin' };
export const STAFF = { user: 'u-staff', profile: 'p-staff' };
/** A test account set to No training: no modules, no clients. */
export const TEST = { user: 'u-test', profile: 'p-test' };

const staff = [
  { id: 'p-admin', user_id: 'u-admin', first_name: 'Jordan', last_name: 'Price', email: 'jordan.price@example.org', role: 'superadmin' },
  { id: 'p-staff', user_id: 'u-staff', first_name: 'Taylor', last_name: 'Brooks', email: 'taylor.brooks@example.org', role: 'employee' },
  { id: 'p-test', user_id: 'u-test', first_name: 'test', last_name: 'user', email: 'test.user@example.org', role: 'employee' },
  { id: 'p-riley', user_id: 'u-riley', first_name: 'Riley', last_name: 'Chen', email: 'riley.chen@example.org', role: 'employee' },
  { id: 'p-morgan', user_id: 'u-morgan', first_name: 'Morgan', last_name: 'Diaz', email: 'morgan.diaz@example.org', role: 'employee' },
  // A deactivated account, for the reactivate guide.
  { id: 'p-sam', user_id: 'u-sam', first_name: 'Sam', last_name: 'Ellis', email: 'sam.ellis@example.org', role: 'employee', active: false },
];

interface C { f: string; l: string; mco: string; mem: string; owner: string; start: number; level?: string; status?: string; approval?: string; lapsed?: boolean; deleted?: number }
const people: C[] = [
  { f: 'Dana', l: 'Whitfield', mco: 'Horizon', mem: '70114238', owner: 'p-staff', start: -140, level: 'Low Level' },
  { f: 'Marcus', l: 'Bell', mco: 'Aetna', mem: '042219388101', owner: 'p-staff', start: -95, level: 'Low Level' },
  { f: 'Renee', l: 'Park', mco: 'Wellpoint', mem: 'WP88210473', owner: 'p-staff', start: -25, approval: 'Submitted' },
  { f: 'Kwame', l: 'Asante', mco: 'Aetna', mem: '042300571902', owner: 'p-staff', start: -200, level: 'High Level' },
  { f: 'Priya', l: 'Nair', mco: 'Wellpoint', mem: 'WP90012288', owner: 'p-riley', start: -60, level: 'Low Level' },
  { f: 'Luis', l: 'Ortega', mco: 'Horizon', mem: '70281190', owner: 'p-riley', start: -170, level: 'Low Level' },
  { f: 'Anita', l: 'Rowe', mco: 'UnitedHealthcare', mem: 'UH4410078', owner: 'p-morgan', start: -120, level: 'Low Level' },
  { f: 'Samuel', l: 'Otieno', mco: 'Horizon', mem: '70331876', owner: 'p-morgan', start: -12 },
  { f: 'Helen', l: 'Brooks', mco: 'Wellpoint', mem: 'WP90550127', owner: 'p-riley', start: -75, level: 'Low Level', lapsed: true },
  // No level of need yet, for Billing's Add a level of need.
  { f: 'Grace', l: 'Holloway', mco: 'Aetna', mem: '042551203307', owner: 'p-morgan', start: -70 },
  // Deleted three days ago, for Billing's Recently deleted.
  { f: 'Owen', l: 'Pratt', mco: 'Horizon', mem: '70419902', owner: 'p-riley', start: -90, level: 'Low Level', deleted: -3 },
  { f: 'Carla', l: 'Mendes', mco: 'Aetna', mem: '031550982201', owner: 'p-staff', start: -300, level: 'Low Level', status: 'closed' },
];

export function seed(): Tables {
  const clients = people.map((p, i) => {
    // A lapsed client never got past the 30-day authorization.
    const has150 = p.start < -35 && !p.lapsed;
    return {
      id: `c-${i + 1}`,
      first_name: p.f,
      last_name: p.l,
      insurance: p.mco,
      member_id: p.mem,
      medicaid_id: `77700014${String(4229 + i * 37).padStart(6, '0')}`,
      njhmis_id: i === 0 ? null : String(51200 + i * 13),
      date_of_birth: `19${70 + i}-0${(i % 9) + 1}-1${i % 9}`,
      phone: `(609) 555-01${String(10 + i).padStart(2, '0')}`,
      email: null,
      address: `${12 + i * 7} Grove St, Trenton, NJ 08618`,
      assigned_employee_id: p.owner,
      status: p.status ?? 'active',
      workflow_stage: p.status === 'closed' ? 'closed' : has150 ? 'active_authorization' : 'initial_30_active',
      approval_status: p.approval ?? 'Approved',
      level_of_need: p.level ?? null,
      lon_score: p.level === 'High Level' ? 26 : p.level ? 15 : null,
      auth_30_start: day(p.start),
      auth_30_end: day(p.start + 29),
      auth_30_number: `${p.mco.slice(0, 2).toUpperCase()}-77${i}0321`,
      auth_150_start: has150 ? day(p.start + 30) : null,
      auth_150_end: has150 ? day(p.start + 179) : null,
      auth_150_number: has150 ? `${p.mco.slice(0, 2).toUpperCase()}-78${i}0398` : null,
      auth_180_start: null,
      auth_180_end: null,
      auth_180_number: null,
      auth_180_approved: null,
      hsp_submitted: has150,
      intake_date: day(p.start - 2),
      iat_date: day(p.start),
      diagnosis_code: 'Z59.811',
      billing_tracking_start: day(p.start),
      intake_status: 'complete',
      closed_date: p.status === 'closed' ? day(-20) : null,
      reason_closed: p.status === 'closed' ? 'Housed' : null,
      notes: null,
      deleted_at: p.deleted !== undefined ? at(p.deleted) : null,
      created_at: at(p.start - 5),
      updated_at: at(-1),
      county: 'Mercer',
      field_sources: null,
      subscriber_relationship: 'Self',
    };
  });

  const authorizations = clients.flatMap((c) => [
    { id: `a30-${c.id}`, client_id: c.id, authorization_type: 'initial_30', sequence_number: 1, start_date: c.auth_30_start, end_date: c.auth_30_end, authorization_number: c.auth_30_number, status: 'active', mco: c.insurance, level_of_need: c.level_of_need },
    ...(c.auth_150_start
      ? [{ id: `a150-${c.id}`, client_id: c.id, authorization_type: 'continuation_150', sequence_number: 1, start_date: c.auth_150_start, end_date: c.auth_150_end, authorization_number: c.auth_150_number, status: 'active', mco: c.insurance, level_of_need: c.level_of_need }]
      : []),
  ]);

  // Thirty-day cycles from the start of each authorization.
  const cycles: any[] = [];
  clients.forEach((c) => {
    const start = c.auth_30_start;
    for (let k = 0; k < 6; k++) {
      const s = new Date(`${start}T12:00:00Z`);
      s.setUTCDate(s.getUTCDate() + k * 30);
      const e = new Date(s);
      e.setUTCDate(e.getUTCDate() + 29);
      if (s > new Date()) break;
      const billed = k < 2 && c.status !== 'closed';
      cycles.push({
        id: `y-${c.id}-${k + 1}`,
        client_id: c.id,
        cycle_number: k + 1,
        phase: k === 0 ? 'Initial 30-Day' : '150-Day',
        cycle_start: s.toISOString().slice(0, 10),
        cycle_end: e.toISOString().slice(0, 10),
        billed_amount: c.level_of_need === 'High Level' ? 640 : c.level_of_need ? 320 : null,
        paid_amount: k === 0 && billed ? 320 : 0,
        billing_status: billed ? 'Submitted' : 'Not Billed',
        payment_status: k === 0 && billed ? 'Paid' : 'Unpaid',
        claim_number: billed ? `CLM${4400 + k}` : null,
        submitted_date: billed ? day(-40 + k * 10) : null,
        paid_date: k === 0 && billed ? day(-20) : null,
        is_auto_generated: true,
        is_active: true,
        notes: null,
        approval_state: null,
      });
    }
  });

  // One period typed with a two-digit year (12/22/26 saved as 0026), for
  // Billing's Dates to correct, and one never billed past its last day to
  // bill, for Missed deadlines.
  cycles.push(
    { id: 'y-bad-year', client_id: 'c-1', cycle_number: 7, phase: '150-Day', cycle_start: '0026-12-22', cycle_end: '0027-01-20', final_deadline: '0027-07-20', billed_amount: 320, paid_amount: 0, billing_status: 'Not Billed', payment_status: 'Unpaid', claim_number: null, submitted_date: null, paid_date: null, is_auto_generated: true, is_active: true, notes: null, approval_state: null },
    { id: 'y-due-soon', client_id: 'c-3', cycle_number: 9, phase: '150-Day', cycle_start: day(-205), cycle_end: day(-176), final_deadline: day(19), billed_amount: 320, paid_amount: 0, billing_status: 'Not Billed', payment_status: 'Unpaid', claim_number: null, submitted_date: null, paid_date: null, is_auto_generated: true, is_active: true, notes: null, approval_state: null },
    { id: 'y-missed', client_id: 'c-2', cycle_number: 8, phase: '150-Day', cycle_start: day(-260), cycle_end: day(-231), final_deadline: day(-48), billed_amount: 320, paid_amount: 0, billing_status: 'Not Billed', payment_status: 'Unpaid', claim_number: null, submitted_date: null, paid_date: null, is_auto_generated: true, is_active: true, notes: null, approval_state: null },
  );

  // Availity "Claim Submitted" pages from before the app tracked claims, for
  // Billing's Claims found in documents (src/lib/claimConfirmations.ts).
  const third = (id: string) => cycles.find((y) => y.id === `y-${id}-3`);
  const shift = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const payer: Record<string, string> = { Horizon: 'HORIZON NJ HEALTH', Aetna: 'AETNA BETTER HEALTH OF NEW JERSEY', Wellpoint: 'WELLPOINT NEW JERSEY', UnitedHealthcare: 'UNITEDHEALTHCARE COMMUNITY PLAN' };
  const confirmations = [
    { client: 'c-1', off: 0 }, { client: 'c-2', off: 0 }, { client: 'c-4', off: 9 }, { client: 'c-6', off: 1 },
    { client: 'c-7', off: 0, member: 'UH4410999' }, { client: 'c-5', off: 9 },
  ].flatMap((x, i) => {
    const y = third(x.client); const c = clients.find((k) => k.id === x.client);
    if (!y || !c) return [];
    const start = shift(y.cycle_start, x.off); const end = shift(y.cycle_end, x.off);
    return [{
      id: `cc-${i}`, client_id: x.client, employee_id: 'p-admin', form_type: 'Claim Confirmation', title: 'Claim Confirmation', status: 'submitted',
      file_path: `forms/${x.client}/cc-${i}/claim.pdf`, source: 'bulk_import', source_filename: `${c.last_name.toUpperCase()}_${c.first_name.toUpperCase()} - BILLING 3.pdf`,
      field_member_id: x.member ?? c.member_id, field_service_start: start, field_service_end: end, field_submission_date: [shift(y.cycle_end, 12), day(-1)].sort()[0],
      field_total_charges: 320, created_at: at(-30), processing_status: 'done',
      extracted_text: `Claim Submitted\nYour claim has been successfully submitted to ${payer[c.insurance] ?? 'HORIZON NJ HEALTH'} for further processing.\nTransaction ID 9001${4400 + i}\nPatient Account Number ${c.first_name[0]}${c.last_name[0]}${c.member_id}`,
    }];
  });

  const contacts = [
    { client: 'c-1', d: -3, m: 'in_person', t: 'housing_application', n: 'Met at the library. Reviewed two listings and booked a viewing for Friday.' },
    { client: 'c-2', d: -5, m: 'phone', t: 'general_checkin', n: 'Checked in by phone. Income documents are ready for the voucher application.' },
    { client: 'c-4', d: -2, m: 'in_person', t: 'landlord_tenant', n: 'Joined the landlord call about the lease start date.' },
    { client: 'c-5', d: -4, m: 'virtual', t: 'benefits_income', n: 'Video call to complete the SNAP recertification.' },
  ].map((x, i) => ({
    id: `k-${i}`, client_id: x.client, employee_id: clients.find((c) => c.id === x.client)!.assigned_employee_id,
    contact_date: day(x.d), modality: x.m, touchpoint_type: x.t, notes: x.n, created_at: at(x.d, 15), entered_by: null, duration_minutes: 45,
  }));

  // Scheduled touchpoints: two a client, one this week and one later.
  const events = clients.filter((c) => c.status === 'active').flatMap((c, i) =>
    [-(i % 6) - 1, (i % 3), 8 + (i % 6)].map((d, k) => ({
      id: `e-${c.id}-${k}`, client_id: c.id, employee_id: c.assigned_employee_id,
      title: `${k === 1 ? 'Phone call' : 'Visit'}: ${c.first_name} ${c.last_name}`,
      start_time: at(d, 13 + (i % 4)), end_time: at(d, 14 + (i % 4)), event_type: 'touch_point', status: 'scheduled',
      modality: k === 1 ? 'phone' : 'in_person', touchpoint_type: 'general_checkin', is_auto_generated: false, is_manually_adjusted: true,
      description: null, note_id: null,
    })),
  );

  const forms = [
    { client: 'c-1', type: 'Client Intake', status: 'submitted', d: -142, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-1', type: 'Initial Assessment (IAT)', status: 'submitted', d: -140, by: 'p-staff', src: 'created_in_app', ext: 'accepted' },
    { client: 'c-1', type: 'Level of Need (LON)', status: 'submitted', d: -120, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-1', type: 'Housing Stabilization Plan (HSP)', status: 'draft', d: -1, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-1', type: 'Approval Letter', status: 'submitted', d: -110, by: 'p-riley', src: 'manual_upload', title: 'Approval letter · 150-day', fields: { field_njhmis_id: '51277', fields_extracted_at: at(-110) } },
    { client: 'c-2', type: 'Initial Assessment (IAT)', status: 'submitted', d: -94, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-3', type: 'Client Intake', status: 'submitted', d: -1, by: 'p-riley', src: 'created_in_app' },
    { client: 'c-4', type: 'Client Intake', status: 'submitted', d: -3, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-4', type: 'Level of Need (LON)', status: 'submitted', d: -2, by: 'p-staff', src: 'created_in_app' },
    // A new member's package, ready for review (Intake calls page).
    { client: 'c-rv1', type: 'Client Intake', status: 'submitted', d: -2, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-rv1', type: 'Initial Assessment (IAT)', status: 'submitted', d: -1, by: 'p-staff', src: 'created_in_app' },
    { client: 'c-rv1', type: 'Level of Need (LON)', status: 'draft', d: 0, by: 'p-staff', src: 'created_in_app' },
  ].map((f, i) => ({
    id: `f-${i}`, client_id: f.client, employee_id: f.by, form_type: f.type, title: f.title ?? f.type, status: f.status,
    file_path: `forms/${f.client}/f-${i}/form.pdf`, original_file_path: null, external_status: f.ext ?? 'not_sent',
    sent_to_mco_at: null, mco_response_at: null, due_date: null, workflow_purpose: null, source: f.src, source_filename: null,
    template_version: null, authorization_id: null, signature_name: null, signed_at: f.status === 'submitted' ? at(f.d, 11) : null, approved_at: null, review_note: null,
    created_at: at(f.d, 11), processing_status: 'done', processing_error: null, text_char_count: 1200, page_count: 4,
    ocr_applied: false, text_truncated: false, ...((f as any).fields ?? {}),
  }));

  // Waiting for their intake call (src/lib/intakeCalls.ts): one called twice
  // without an answer, one not called yet.
  const awaiting = [
    { id: 'c-aw1', first_name: 'Marisol', last_name: 'Vega', phone: '(609) 555-0181', created_at: at(-3, 9) },
    { id: 'c-aw2', first_name: 'Darnell', last_name: 'Hayes', phone: '(609) 555-0193', created_at: at(-1, 14) },
    // Did not answer: one with no case manager and no follow-up date, one
    // with a follow-up date next week.
    { id: 'c-aw3', first_name: 'Lena', last_name: 'Ortiz', phone: '(609) 555-0122', created_at: at(-6, 9), assigned_employee_id: null },
    { id: 'c-aw4', first_name: 'Kofi', last_name: 'Mensah', phone: '(609) 555-0175', created_at: at(-5, 9) },
  ].map((c) => ({
    assigned_employee_id: 'p-staff',
    ...c, email: null, address: null, member_id: null, medicaid_id: null, insurance: null, county: null,
    status: 'active', workflow_stage: 'referred', approval_status: null,
    level_of_need: null, intake_status: 'not_started', intake_date: null, date_of_birth: null, deleted_at: null,
    updated_at: c.created_at, intake_call_status: 'awaiting',
  }));
  clients.push(...(awaiting as never[]));
  // Reached, with their intake completed: their package is ready for review.
  clients.push({
    ...(awaiting[0] as object), id: 'c-rv1', first_name: 'Tobias', last_name: 'Reed', phone: '(609) 555-0147',
    created_at: at(-4, 10), updated_at: at(-2, 11), intake_call_status: 'reached', intake_status: 'completed',
  } as never);
  const intakeCalls = [
    { id: 'ic-1', client_id: 'c-aw1', called_by: 'p-staff', called_at: at(-2, 15), outcome: 'no_answer' },
    { id: 'ic-2', client_id: 'c-aw1', called_by: 'p-staff', called_at: at(-1, 19), outcome: 'voicemail', method: 'phone', next_follow_up: day(0), notes: 'Left a voicemail with the office number.' },
    { id: 'ic-5', client_id: 'c-aw3', called_by: 'p-admin', called_at: at(-4, 10), outcome: 'voicemail', method: 'phone', next_follow_up: null, notes: null },
    { id: 'ic-6', client_id: 'c-aw4', called_by: 'p-staff', called_at: at(-2, 11), outcome: 'no_answer', method: 'text', next_follow_up: day(6), notes: 'Asked to call back next week.' },
    { id: 'ic-3', client_id: 'c-rv1', called_by: 'p-staff', called_at: at(-3, 10), outcome: 'no_answer' },
    { id: 'ic-4', client_id: 'c-rv1', called_by: 'p-staff', called_at: at(-2, 9), outcome: 'answered' },
  ];

  // A supervisor's comment and correction on the case manager's forms (src/lib/formComments.ts).
  const formComments = [
    { id: 'fc-1', client_form_id: 'f-0', client_id: 'c-1', field: 'emergency_contact_phone', field_label: 'Phone', preset: 'missing', body: 'This answer is missing', author_id: 'p-admin', recipient_id: 'p-staff', created_at: at(-1, 16), resolved_at: null, resolved_by: null },
    { id: 'fc-2', client_form_id: 'f-0', client_id: 'c-1', field: 'race', field_label: '7. Race', preset: 'update', body: 'Please update this answer. Use the wording from the IAT', author_id: 'p-admin', recipient_id: 'p-staff', created_at: at(-1, 16), resolved_at: null, resolved_by: null },
    { id: 'fc-3', client_form_id: 'f-1', client_id: 'c-1', field: '1 Name as written on Medicaid ID', field_label: '1. Name (as written on Medicaid ID)', preset: 'mismatch', body: "This doesn't match the client record", quote: 'Dana', author_id: 'p-admin', recipient_id: 'p-staff', created_at: at(-1, 10), resolved_at: null, resolved_by: null },
  ];
  const notifications = [
    { id: 'n-1', recipient_id: 'p-staff', kind: 'form_comment', title: 'Jordan Price left a comment on your Client Intake', body: 'Dana Whitfield, Phone: This answer is missing', client_id: 'c-1', client_form_id: 'f-0', actor_id: 'p-admin', created_at: at(-1, 16), read_at: null },
    { id: 'n-2', recipient_id: 'p-staff', kind: 'form_corrected', title: 'Jordan Price made changes to your Initial Assessment (IAT)', body: 'Dana Whitfield: changed 2 answers: 5. Medicaid ID, 8. Location (county)', client_id: 'c-1', client_form_id: 'f-1', actor_id: 'p-admin', created_at: at(-2, 11), read_at: null,
      details: { changes: [
        { field: '5 Medicaid ID', label: '5. Medicaid ID', before: '70114238', after: '777000144229' },
        { field: '8 Location county', label: '8. Location (county)', before: 'Camdem', after: 'Camden' },
      ] } },
    { id: 'n-3', recipient_id: 'p-admin', kind: 'form_submitted', title: 'Taylor Brooks submitted the Initial Assessment (IAT)', body: 'Tobias Reed', client_id: 'c-rv1', client_form_id: 'f-10', actor_id: 'p-staff', created_at: at(-1, 9), read_at: null, details: null },
  ];

  return {
    intake_calls: intakeCalls,
    form_comments: formComments,
    // A supervisor's changes to the case manager's IAT (tracked changes).
    form_corrections: [
      { id: 'cr-1', client_form_id: 'f-1', client_id: 'c-1', form_type: 'Initial Assessment (IAT)', field: '5 Medicaid ID', field_label: '5. Medicaid ID', before_value: '70114238', after_value: '777000144229', corrected_by: 'p-admin', recipient_id: 'p-staff', created_at: at(-2, 11) },
      { id: 'cr-2', client_form_id: 'f-1', client_id: 'c-1', form_type: 'Initial Assessment (IAT)', field: '8 Location county', field_label: '8. Location (county)', before_value: 'Camdem', after_value: 'Camden', corrected_by: 'p-admin', recipient_id: 'p-staff', created_at: at(-2, 11) },
    ],
    notifications,
    profiles: staff.map(({ role: _r, ...p }) => ({ active: true, ...p, created_at: at(-400), touchpoint_tutorial_acknowledged_at: at(-300), touchpoint_go_live_date: day(-300) })),
    user_roles: staff.map((s) => ({ id: `r-${s.id}`, user_id: s.user_id, role: s.role })),
    clients,
    client_authorizations: authorizations,
    billing_cycles: cycles,
    client_contacts: contacts,
    calendar_events: events,
    // Verified visits (EVV), with made-up places in Camden, NJ.
    visit_verifications: [
      { id: 'vv-1', client_id: 'c-1', employee_id: 'p-staff', event_id: null, started_at: at(-1, 10), start_lat: 39.9259, start_lng: -75.1196, start_accuracy_m: 12, ended_at: at(-1, 11), end_lat: 39.9261, end_lng: -75.1193, end_accuracy_m: 9, state_status: 'not_sent', created_at: at(-1, 10) },
      { id: 'vv-2', client_id: 'c-2', employee_id: 'p-staff', event_id: null, started_at: at(-2, 14), start_lat: 39.9402, start_lng: -75.1051, start_accuracy_m: 20, ended_at: at(-2, 15), end_lat: null, end_lng: null, end_accuracy_m: null, state_status: 'not_sent', created_at: at(-2, 14) },
      { id: 'vv-3', client_id: 'c-5', employee_id: 'p-riley', event_id: null, started_at: at(-3, 9), start_lat: 39.9312, start_lng: -75.1102, start_accuracy_m: 15, ended_at: at(-3, 10), end_lat: 39.9581, end_lng: -75.0702, end_accuracy_m: 30, state_status: 'not_sent', created_at: at(-3, 9) },
    ],
    client_forms: [...forms, ...confirmations],
    compliance_settings: [],
    user_tutorial_progress: staff.map((s) => ({ user_id: s.user_id, completed: true, current_step: 10 })),
    user_onboarding: staff.map((s) => ({ id: `o-${s.id}`, user_id: s.user_id, completed_at: at(-300) })),
    onboarding_content: [],
    tutorial_steps: [],
    touchpoint_reminders: [
      { id: 'tr-1', client_id: 'c-1', employee_id: 'p-staff', sent_by: 'p-admin', note: 'Please complete the in-person visit this week.', created_at: at(-1, 16), snoozed_until: null, completed_at: null, completed_how: null },
      { id: 'tr-2', client_id: 'c-2', employee_id: 'p-staff', sent_by: 'p-admin', note: null, created_at: at(-1, 16), snoozed_until: null, completed_at: null, completed_how: null },
    ],
    support_tickets: [
      {
        id: 'st-1', created_by: 'u-staff', title: 'Upload button does nothing', message: 'The Upload documents button does nothing on a client’s Forms tab.',
        page_url: '/?view=clients', status: 'open', created_at: at(-1, 15), updated_at: at(-1, 15), requester_seen_at: at(-1, 15), last_support_reply_at: null,
        attachments: [
          { kind: 'screenshot', path: 'st-1/shot-1.png', name: 'Screenshot 1' },
          { kind: 'screenshot', path: 'st-1/shot-2.png', name: 'Screenshot 2' },
        ],
      },
      // A reply the case manager has not read yet, and a request just resolved:
      // what the support pop-up and banner are shown on.
      {
        id: 'st-2', created_by: 'u-staff', title: 'Form will not save', message: 'Complete form does nothing on the IAT.',
        page_url: '/?view=clients', status: 'action_required', created_at: at(-1, 10), updated_at: at(0, 9), requester_seen_at: at(-1, 10), last_support_reply_at: at(0, 9), resolved_at: null,
        attachments: [],
      },
      {
        id: 'st-3', created_by: 'u-staff', title: 'Calendar shows too many visits', message: 'Every visit is on the same three days.',
        page_url: '/?view=calendar', status: 'resolved', created_at: at(-2, 10), updated_at: at(0, 8), requester_seen_at: at(-2, 10), last_support_reply_at: null, resolved_at: at(0, 8),
        attachments: [],
      },
    ],
    display_settings: [],
    support_ticket_messages: [
      { id: 'sm-1', ticket_id: 'st-2', author: 'u-admin', body: 'Thanks for letting us know. Which client’s IAT were you completing, and does a message appear when you select Complete form?', from_support: true, attachments: [], created_at: at(0, 9) },
    ],
    client_assignments_history: [],
    case_logs: [],
    // Made-up activity for Taylor Brooks, for the Staff activity guide.
    // Already seen, so the notice and ribbons stay out of the screenshots.
    feature_views: [
      { user_id: 'u-admin', feature: 'staff-activity-60-days', notified_at: at(-30), first_seen_at: at(-30) },
      ...staff.map((p) => ({ user_id: p.user_id, feature: 'client-forms-moved', notified_at: at(-30), first_seen_at: at(-30) })),
      ...staff.map((p) => ({ user_id: p.user_id, feature: 'forms-update-nov-17', notified_at: at(-30), first_seen_at: at(-30) })),
      // Every popup announcement, already seen, so none covers a screenshot.
      ...['form-comments', 'form-edit-history', 'forms-autosave', 'intake-calls', 'intake-calls-page', 'web-client-intake'].flatMap((feature) =>
        staff.map((p) => ({ user_id: p.user_id, feature, notified_at: at(-30), first_seen_at: at(-30) })),
      ),
    ],
    staff_activity: [
      { id: 'sa-1', user_id: 'u-staff', kind: 'task', area: 'form', label: 'Progress note', client_id: 'c-1', started_at: at(-1, 14), last_seen_at: at(-1, 14), active_seconds: 1260, outcome: 'completed' },
      { id: 'sa-2', user_id: 'u-staff', kind: 'task', area: 'touchpoint', label: 'Touchpoint', client_id: 'c-2', started_at: at(-1, 13), last_seen_at: at(-1, 13), active_seconds: 540, outcome: 'completed' },
      { id: 'sa-3', user_id: 'u-staff', kind: 'task', area: 'form', label: 'IAT', client_id: 'c-3', started_at: at(-2, 15), last_seen_at: at(-2, 15), active_seconds: 1800, outcome: 'draft' },
      { id: 'sa-4', user_id: 'u-staff', kind: 'task', area: 'upload', label: 'Upload document', client_id: 'c-4', started_at: at(-2, 11), last_seen_at: at(-2, 11), active_seconds: 180, outcome: 'closed' },
      { id: 'sa-5', user_id: 'u-staff', kind: 'page', area: 'client', label: 'Client record', client_id: 'c-1', started_at: at(-1, 12), last_seen_at: at(-1, 12), active_seconds: 420, outcome: null },
      { id: 'sa-6', user_id: 'u-staff', kind: 'page', area: 'calendar', label: 'Calendar', client_id: null, started_at: at(-2, 10), last_seen_at: at(-2, 10), active_seconds: 300, outcome: null },
    ],
    audit_logs: [],
    signatures: [],
    staff_signatures: [
      { id: 'sig-1', profile_id: STAFF.profile, label: 'Taylor Brooks', kind: 'signature', image_path: 'p-staff/sig-1.png', is_default: true, created_at: '2026-05-01T12:00:00Z' },
      { id: 'sig-2', profile_id: STAFF.profile, label: 'TB', kind: 'initial', image_path: 'p-staff/sig-2.png', is_default: false, created_at: '2026-05-02T12:00:00Z' },
    ],
    form_template_registry: [],
    client_form_checklist: [],
    client_intakes: [],
    client_visit_availability: [],
    availity_provider_settings: [],
    billing_workbook_layout: [],
  };
}
