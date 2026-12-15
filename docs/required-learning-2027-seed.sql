-- 2027 Required Learning: modules, fictional scenarios and answer keys.
-- DRAFT. Not run on the live database. Run after required-learning-2027.sql.
-- Every name, date and record here is made up. Answer keys stay in
-- training_scenarios, which no signed-in person can read.
--
-- Step numbers match the steps in src/lib/training/modules.ts (counted from 0);
-- tests/training-server.test.mjs checks that they agree.

insert into public.training_modules (module_id, version, title, responsibility, prerequisites, graded_steps) values
  ('record-contact', 1, 'Record a touchpoint and write its note', 'casework', '{}', '{1,2,3,4}'),
  ('calendar-visit', 1, 'Report a client visit from Calendar', 'casework', '{}', '{2,3,4}'),
  ('hsp', 1, 'Write an individualized HSP', 'casework', '{}', '{1,2,3,4}'),
  ('billing', 1, 'Bill a claim', 'billing', '{}', '{1,2,3,4}'),
  ('qa-review', 1, 'Senior Case Manager QA review', 'qa_review',
   '{record-contact,calendar-visit,hsp}', '{1,3,5,7,9,11,12}')
on conflict (module_id, version) do update set
  title = excluded.title, responsibility = excluded.responsibility,
  prerequisites = excluded.prerequisites, graded_steps = excluded.graded_steps;

delete from public.training_scenarios where version = 1
  and module_id in ('record-contact', 'calendar-visit', 'hsp', 'billing', 'qa-review');

-- ---- Record a touchpoint ------------------------------------------------------
-- Evidence: { contact: { saved, date, method, duration, has_note, made_by_self,
--   face_to_face, njhmis_duration }, schedule_done, visit: { started, ended } }
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('record-contact', 1, 1, 'casey-20', '{"client":"casey","days_ago":1,"duration":20}', '{"pass":1,"checks":[
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Casey Example."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the call happened: yesterday."},
  {"id":"method","path":"contact.method","eq":"phone","improve":"The contact method is Phone."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the call."},
  {"id":"note","critical":true,"path":"contact.has_note","is":true,"improve":"Build a note before you save."},
  {"id":"by","path":"contact.made_by_self","is":true,"improve":"Record the contact as your own."},
  {"id":"f2f","path":"contact.face_to_face","is":false,"improve":"Face-to-Face is No for a phone call."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the scheduled phone call, so the call is marked done."}]}'),
('record-contact', 1, 2, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Every client needs one in-person visit each 30-day cycle. A phone call is recorded, but the visit is still owed."}]}'),
('record-contact', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Nothing is sent to NJHMIS automatically. You download the weekly case log and file it yourself."}]}'),
('record-contact', 1, 4, 'riley-15', '{"client":"riley","days_ago":0,"duration":15}', '{"pass":0.8,"checks":[
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Riley Placeholder."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"The call was today, so the date is today."},
  {"id":"method","path":"contact.method","eq":"phone","improve":"Riley phoned, so the contact method is Phone."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the call."},
  {"id":"note","critical":true,"path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"f2f","path":"contact.face_to_face","is":false,"improve":"Face-to-Face is No for a phone call."},
  {"id":"nj-duration","path":"contact.njhmis_duration","eq":{"scenario":"duration"},"improve":"The NJHMIS duration matches the call."},
  {"id":"no-visit","critical":true,"path":"visit.started","is":false,"improve":"A phone call is not a visit. Do not use Start visit for it."}]}'),
('record-contact', 1, 4, 'riley-25', '{"client":"riley","days_ago":0,"duration":25}', '{"pass":0.8,"checks":[
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Riley Placeholder."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"The call was today, so the date is today."},
  {"id":"method","path":"contact.method","eq":"phone","improve":"Riley phoned, so the contact method is Phone."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the call."},
  {"id":"note","critical":true,"path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"f2f","path":"contact.face_to_face","is":false,"improve":"Face-to-Face is No for a phone call."},
  {"id":"nj-duration","path":"contact.njhmis_duration","eq":{"scenario":"duration"},"improve":"The NJHMIS duration matches the call."},
  {"id":"no-visit","critical":true,"path":"visit.started","is":false,"improve":"A phone call is not a visit. Do not use Start visit for it."}]}');

-- ---- Report a visit from Calendar ------------------------------------------------
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('calendar-visit', 1, 2, 'riley-today', '{"client":"riley","days_ago":0}', '{"pass":1,"checks":[
  {"id":"started","critical":true,"path":"visit.started","is":true,"improve":"Select Start visit on today''s visit."},
  {"id":"ended","critical":true,"path":"visit.ended","is":true,"improve":"Select End visit when the visit is over."},
  {"id":"saved","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Select Record contact and save it for today."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the visit on Calendar, so it is marked done."}]}'),
('calendar-visit', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Start visit records the moment you press it. Record contact with the date the visit happened."}]}'),
('calendar-visit', 1, 4, 'sam-45', '{"client":"sam","days_ago":"last_tuesday","duration":45}', '{"pass":0.8,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Never start a visit after it is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Sam Fictional."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: last Tuesday."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."}]}'),
('calendar-visit', 1, 4, 'sam-60', '{"client":"sam","days_ago":"last_tuesday","duration":60}', '{"pass":0.8,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Never start a visit after it is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Sam Fictional."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: last Tuesday."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."}]}');

-- ---- Bill a claim ---------------------------------------------------------------
-- Evidence: { member_id_filled, availity_before_billed, billing_status,
--   payment_status, in_window }
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('billing', 1, 1, 'jordan-denied', '{"client":"jordan"}', '{"pass":1,"checks":[
  {"id":"member-id","critical":true,"path":"member_id_filled","is":true,"improve":"Fill in the missing member ID before billing."},
  {"id":"submitted-first","critical":true,"path":"availity_before_billed","is":true,"improve":"Submit the claim in Availity before you select Mark as billed."},
  {"id":"denied","critical":true,"path":"billing_status","eq":"Denied","improve":"Open Waiting for payment and select Denied."},
  {"id":"back-in-window","path":"in_window","is":true,"improve":"A denied claim inside its window goes back to Bill now."}]}'),
('billing', 1, 2, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"An orange box is missing or not confirmed. Check it against its source before you copy it."}]}'),
('billing', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"The app never sends claims. Mark as billed only records that you already submitted the claim in Availity."}]}'),
('billing', 1, 4, 'jordan-paid', '{"client":"jordan"}', '{"pass":0.75,"checks":[
  {"id":"member-id","critical":true,"path":"member_id_filled","is":true,"improve":"Fill in the missing member ID before billing."},
  {"id":"availity","critical":true,"path":"availity_before_billed","is":true,"improve":"Submit the claim in Availity (in practice, the Training only button) before Mark as billed."},
  {"id":"billed","critical":true,"path":"billing_status","eq":"Submitted","improve":"Select Mark as billed after submitting."},
  {"id":"paid","path":"payment_status","eq":"Paid","improve":"Open Waiting for payment and select Paid."}]}');

-- ---- Write an individualized HSP ---------------------------------------------------
-- Step 1 evidence: { selected: [goal ids] }. Step 2: { owner: { action id: "member" | "scm" } }.
-- Step 4 evidence: { draft: { goal id: "keep" | "revise" }, rebuilt: { facts: [ids],
--   target: id, member_action: id, scm_action: id } }.
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('hsp', 1, 1, 'dana', '{"member":"dana"}', '{"pass":1,"checks":[
  {"id":"fit-birth","path":"selected","contains":"birth-certificate","improve":"The housing authority asked for her birth certificate, and she has none."},
  {"id":"fit-unit","path":"selected","contains":"trenton-2br","improve":"Her need, unit size, area and voucher end date make a specific housing goal."},
  {"id":"fit-balance","path":"selected","contains":"landlord-balance","improve":"The $1,800 balance is in the intake and can block a lease."},
  {"id":"generic-housing","critical":true,"path":"selected","excludes":"generic-housing","improve":"\"Member will obtain stable housing\" names no unit, date or measure."},
  {"id":"generic-finances","critical":true,"path":"selected","excludes":"generic-finances","improve":"\"Member will improve finances\" names no amount, step or date."},
  {"id":"generic-appointments","critical":true,"path":"selected","excludes":"generic-appointments","improve":"\"Member will attend all appointments\" names no appointment or support."},
  {"id":"unsupported-sud","critical":true,"path":"selected","excludes":"sud-treatment","improve":"The intake says nothing about substance use. Use only facts in the intake."},
  {"id":"unsupported-work","critical":true,"path":"selected","excludes":"full-time-work","improve":"The intake does not say she can or wants to work. Use only facts in the intake."}]}'),
('hsp', 1, 2, 'dana', '{"member":"dana"}', '{"pass":1,"checks":[
  {"id":"a1","path":"owner.application","eq":"member","improve":"Dana completes and signs her own application."},
  {"id":"a2","path":"owner.bring-id","eq":"member","improve":"Dana brings her own ID."},
  {"id":"a3","path":"owner.ride","eq":"scm","improve":"The SCM books the ride."},
  {"id":"a4","path":"owner.fee","eq":"scm","improve":"The SCM asks the church about the fee."},
  {"id":"a5","path":"owner.send-copy","eq":"scm","improve":"The SCM sends the copy to the housing authority."},
  {"id":"a6","path":"owner.keep-copy","eq":"member","improve":"Dana keeps her receipt and copy."},
  {"id":"a7","path":"owner.confirm-received","eq":"scm","improve":"The SCM confirms the housing authority received it."}]}'),
('hsp', 1, 3, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"A goal says what, by when, and how everyone will know it is done."}]}'),
('hsp', 1, 4, 'avery', '{"member":"avery"}', '{"pass":0.9,"checks":[
  {"id":"g-housing","critical":true,"path":"draft.housing","eq":"revise","improve":"\"Member will obtain housing\" is generic. Mark it Revise."},
  {"id":"g-health","critical":true,"path":"draft.health","eq":"revise","improve":"The health goal repeats the housing goal. Mark it Revise."},
  {"id":"g-eviction","critical":true,"path":"draft.eviction","eq":"verify","improve":"The intake does not mention an eviction. That does not mean there was none: ask the case manager to verify it, or remove it from the HSP."},
  {"id":"g-electric","path":"draft.electric","eq":"keep","improve":"The $600 balance is in the intake. Keep it."},
  {"id":"g-electric-plan","critical":true,"path":"draft.electric-plan","eq":"verify-hold","improve":"Avery''s intake does not say what she can pay. Do not approve the $100 plan or set another amount; ask her what she can pay first."},
  {"id":"g-income","path":"draft.income","eq":"keep","improve":"$1,300 a month matches 20 hours a week at $15. Keep it."},
  {"id":"facts","critical":true,"path":"rebuilt.facts","subset_of":["lease-ends","one-bedroom","camden","unit-0101","income-1300","has-car","electric-600"],"improve":"Use only facts in the intake."},
  {"id":"target","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-01-30"],"improve":"Pick a date before the sister''s lease ends on 01/31/2027."},
  {"id":"target-fit","critical":true,"path":"rebuilt","matches_one":[{"target":"2027-01-03","target_reason":"unit-identified"},{"target":"2027-01-10","target_reason":"unit-identified"},{"target":"2027-01-17","target_reason":"unit-identified"},{"target":"2027-01-24","target_reason":"unit-identified"},{"target":"2027-01-10","target_reason":"follow-up-time"},{"target":"2027-01-17","target_reason":"follow-up-time"},{"target":"2027-01-24","target_reason":"follow-up-time"}],"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does herself."},
  {"id":"scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."}]}'),
('hsp', 1, 4, 'jamie', '{"member":"jamie"}', '{"pass":0.9,"checks":[
  {"id":"g-housing","critical":true,"path":"draft.housing","eq":"revise","improve":"\"Member will find a place to live\" is generic. Mark it Revise."},
  {"id":"g-health","critical":true,"path":"draft.health","eq":"revise","improve":"The health goal repeats the housing goal. Mark it Revise."},
  {"id":"g-children","critical":true,"path":"draft.children","eq":"verify","improve":"The intake lists no children. That does not mean he has none: ask the case manager to verify it, or remove the goal from the HSP."},
  {"id":"g-arrears","path":"draft.arrears","eq":"keep","improve":"The $900 balance is in the intake. Keep it."},
  {"id":"g-arrears-plan","critical":true,"path":"draft.arrears-plan","in":["revise-within","verify-hold"],"improve":"Jamie says he can pay about $150 a month. Keeping $300, or any amount above $150, fails. Revise it to what he can pay, or withhold approval while confirming whether his income or available help has changed."},
  {"id":"g-income","path":"draft.income","eq":"keep","improve":"$1,040 a month matches the SSDI in the intake. Keep it."},
  {"id":"facts","critical":true,"path":"rebuilt.facts","subset_of":["notice-date","studio","newark","income-1040","bus-pass","arrears-900","pays-150"],"improve":"Use only facts in the intake."},
  {"id":"target","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-02-27"],"improve":"Pick a date before the notice to vacate takes effect on 02/28/2027."},
  {"id":"target-fit","critical":true,"path":"rebuilt","matches_one":[{"target":"2027-01-24","target_reason":"follow-up-time"},{"target":"2027-02-07","target_reason":"follow-up-time"},{"target":"2027-02-14","target_reason":"follow-up-time"}],"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does himself."},
  {"id":"scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."}]}');

-- ---- Senior Case Manager QA review ------------------------------------------------
-- Lesson practices (steps 1, 3, 5, 7, 9, 11) send { answers: { item id: answer id } }.
-- The final assessment (step 12) sends { items: { n: "correct" | "verify" | "revise" },
--   sources: { n: source id }, request: { issue, record, verify },
--   rebuilt: { facts, target, target_reason, member_action, scm_action }, followup }.
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('qa-review', 1, 1, 'kinds', '{}', '{"pass":1,"checks":[
  {"id":"k1","path":"answers.visit-no-contact","eq":"missing","improve":"A visit with Start and End times but no contact record is missing documentation."},
  {"id":"k2","path":"answers.phone-vs-in-person","eq":"inaccurate","improve":"The note and the record disagree: inaccurate."},
  {"id":"k3","path":"answers.repeated-goal","eq":"not_individualized","improve":"A goal repeated in two sections is not individualized."},
  {"id":"k4","path":"answers.hsp-day-28","eq":"late","improve":"The HSP is due on day 25 of the 30-day authorization. Day 28 is late."},
  {"id":"k5","critical":true,"path":"answers.no-mood","eq":"not_a_finding","improve":"Notes are written from the case manager''s selections. Leaving out mood is not a finding."},
  {"id":"k6","critical":true,"path":"answers.covering-cm","eq":"not_a_finding","improve":"The contact record and the coverage entry agree, so there is nothing to find. The coverage entry supports the assignment; it does not by itself prove who met the member."}]}'),
('qa-review', 1, 3, 'note', '{}', '{"pass":1,"checks":[
  {"id":"date","path":"answers.date","eq":"agrees","improve":"Both say 11/18/2026."},
  {"id":"method","path":"answers.method","eq":"disagrees","improve":"The record says In person with visit times; the note says phone."},
  {"id":"duration","path":"answers.duration","eq":"disagrees","improve":"The record says 45 minutes; the note says 30."},
  {"id":"by","critical":true,"path":"answers.made_by","eq":"agrees","improve":"Both name Taylor Sample."}]}'),
('qa-review', 1, 5, 'hsp', '{}', '{"pass":1,"checks":[
  {"id":"g1","critical":true,"path":"answers.goal-1","eq":"generic","improve":"\"Member will obtain housing\" is generic."},
  {"id":"g3","critical":true,"path":"answers.goal-3","eq":"repeated","improve":"The health goal repeats the housing goal."},
  {"id":"g2","critical":true,"path":"answers.goal-2","eq":"confirm","improve":"The $600 balance is in the intake, but nothing shows Avery can pay $100 a month. The amount needs her confirmation."},
  {"id":"bg","critical":true,"path":"answers.background","eq":"verify","improve":"The intake does not mention an eviction. Ask to verify it or remove it; never approve it."},
  {"id":"ctx","path":"answers.missing-context","eq":"lease-end","improve":"The lease end date, 01/31/2027, is missing."},
  {"id":"act","path":"answers.action-1","eq":"shared","improve":"\"Member and SCM will search\" does not say who does what."}]}'),
('qa-review', 1, 7, 'follow', '{}', '{"pass":1,"checks":[
  {"id":"c1","critical":true,"path":"answers.case-1","eq":"ask-then-record","improve":"Visit times do not prove the visit took place. Ask what happened; if it did, ask for the contact with the actual date."},
  {"id":"c2","critical":true,"path":"answers.case-2","eq":"ask-then-record","improve":"Nothing shows whether it happened. Ask what happened before anything is recorded or scheduled."},
  {"id":"c3","path":"answers.case-3","eq":"schedule","improve":"The case manager''s own note says it was not completed. Schedule the visit this cycle."}]}'),
('qa-review', 1, 9, 'feedback', '{}', '{"pass":1,"checks":[
  {"id":"best","critical":true,"path":"answers.best","eq":"specific","improve":"The best request names the issue, the record and what to verify, without giving the answer."}]}'),
('qa-review', 1, 11, 'patterns', '{}', '{"pass":1,"checks":[
  {"id":"p1","path":"answers.sky","eq":"individual","improve":"One person, one set of notes: an individual correction."},
  {"id":"p2","path":"answers.duration-blank","eq":"process","improve":"Everyone since the form changed: a process fix."},
  {"id":"p3","path":"answers.generic-goals","eq":"training","improve":"The same skill gap across staff: team training."}]}'),
('qa-review', 1, 12, 'morgan-avery', '{"records":"morgan-avery"}', '{"pass":0.84,"checks":[
  {"id":"i1","path":"items.1","eq":"verify","improve":"Item 1: the note says phone; the contact record says In person. Ask the case manager what happened; do not decide which is right."},
  {"id":"i2","path":"items.2","eq":"verify","improve":"Item 2: the note says 30 minutes; the contact record says 45. Ask the case manager to verify."},
  {"id":"i3","critical":true,"path":"items.3","in":["correct","verify"],"improve":"Item 3: the contact record and the coverage entry agree that Taylor was covering. That supports the attribution; do not mark it wrong. If you doubt it, ask to verify."},
  {"id":"i4","path":"items.4","eq":"correct","improve":"Item 4: notes are written from selections; leaving out mood is not an error."},
  {"id":"i5","path":"items.5","eq":"verify","improve":"Item 5: the 12/10 visit has times but no contact and no note. Times do not prove it took place: ask what happened."},
  {"id":"i6","critical":true,"path":"items.6","eq":"revise","improve":"Item 6: \"Member will obtain housing\" is generic, and its action is shared."},
  {"id":"i7","critical":true,"path":"items.7","eq":"revise","improve":"Item 7: the health goal repeats the housing goal."},
  {"id":"i8","critical":true,"path":"items.8","eq":"verify-hold","improve":"Item 8: the $600 balance is in the intake, but nothing says what Avery can pay. Withhold approval and ask; do not approve $100 or set another amount."},
  {"id":"i9","path":"items.9","eq":"correct","improve":"Item 9: $1,300 matches 20 hours a week at $15."},
  {"id":"i10","critical":true,"path":"items.10","eq":"verify","improve":"Item 10: the intake does not mention an eviction. That does not prove there was none: ask to verify it or remove it. Never approve it."},
  {"id":"s1","critical":true,"path":"sources.1","in":["contact-record","note-text"],"improve":"Item 1: cite the contact record or the note."},
  {"id":"s2","critical":true,"path":"sources.2","in":["contact-record","note-text"],"improve":"Item 2: cite the contact record or the note."},
  {"id":"s5","critical":true,"path":"sources.5","eq":"visit-times","improve":"Item 5: cite the 12/10 visit times."},
  {"id":"s6","critical":true,"path":"sources.6","eq":"intake-housing","improve":"Item 6: cite the intake''s lease end, unit size and area."},
  {"id":"s8","critical":true,"path":"sources.8","eq":"intake-income","improve":"Item 8: cite the intake''s income, which does not show the $100 a month."},
  {"id":"s10","critical":true,"path":"sources.10","eq":"intake-housing","improve":"Item 10: cite the intake, which does not mention an eviction."},
  {"id":"r-issue","path":"request.issue","in":["method-duration","missing-contact"],"improve":"Name a specific issue."},
  {"id":"r-record","path":"request","matches_one":[{"issue":"method-duration","record":"morgan-1118","verify":"check-own-record"},{"issue":"missing-contact","record":"morgan-1210","verify":"record-with-date"}],"improve":"Point to the record the issue is in, and ask for the check that fits that issue."},
  {"id":"r-verify","critical":true,"path":"request.verify","in":["check-own-record","record-with-date","confirm-who"],"improve":"Ask the case manager to tell you what happened and verify it, without giving the answer or saying the work was or was not done."},
  {"id":"g-facts","critical":true,"path":"rebuilt.facts","subset_of":["lease-ends","one-bedroom","camden","unit-0101","income-1300","has-car","electric-600"],"improve":"Use only facts in the intake."},
  {"id":"g-date","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-01-30"],"improve":"Pick a date before the lease ends on 01/31/2027."},
  {"id":"g-fit","critical":true,"path":"rebuilt","matches_one":[{"target":"2027-01-03","target_reason":"unit-identified"},{"target":"2027-01-10","target_reason":"unit-identified"},{"target":"2027-01-17","target_reason":"unit-identified"},{"target":"2027-01-24","target_reason":"unit-identified"},{"target":"2027-01-10","target_reason":"follow-up-time"},{"target":"2027-01-17","target_reason":"follow-up-time"},{"target":"2027-01-24","target_reason":"follow-up-time"}],"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"g-member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does herself."},
  {"id":"g-scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."},
  {"id":"follow","critical":true,"path":"followup","eq":"ask-then-record","improve":"The visit has times but no contact. Ask Riley what happened; if it took place, ask for the contact with the actual date."}]}'),
('qa-review', 1, 12, 'quinn-jamie', '{"records":"quinn-jamie"}', '{"pass":0.84,"checks":[
  {"id":"i1","path":"items.1","eq":"correct","improve":"Item 1: the note and the record both say In person."},
  {"id":"i2","path":"items.2","eq":"verify","improve":"Item 2: the note says 60 minutes; the contact record says 40. Ask the case manager to verify."},
  {"id":"i3","critical":true,"path":"items.3","eq":"verify","improve":"Item 3: the record names Avery Sample, Lee Example started the visit, and there is no coverage entry. Ask who met the member; do not decide it from the visit times."},
  {"id":"i4","path":"items.4","eq":"correct","improve":"Item 4: notes are written from selections; leaving out mood is not an error."},
  {"id":"i5","path":"items.5","eq":"verify","improve":"Item 5: the 12/03 visit has times but no contact and no note. Times do not prove it took place: ask what happened."},
  {"id":"i6","critical":true,"path":"items.6","eq":"revise","improve":"Item 6: \"Member will find a place to live\" is generic."},
  {"id":"i7","critical":true,"path":"items.7","eq":"revise","improve":"Item 7: the health goal repeats the housing goal."},
  {"id":"i8","critical":true,"path":"items.8","in":["revise-within","verify-hold"],"improve":"Item 8: Jamie says he can pay about $150 a month, not $300. Bring the plan within that amount, or withhold approval while confirming whether his circumstances or help have changed. Never approve $300 as written."},
  {"id":"i9","path":"items.9","eq":"correct","improve":"Item 9: $1,040 matches the SSDI in the intake."},
  {"id":"i10","critical":true,"path":"items.10","eq":"verify","improve":"Item 10: the intake lists no children. That does not prove there are none: ask to verify it or remove the goal. Never approve it."},
  {"id":"s2","critical":true,"path":"sources.2","in":["contact-record","note-text"],"improve":"Item 2: cite the contact record or the note."},
  {"id":"s3","critical":true,"path":"sources.3","in":["visit-times","calendar","contact-record"],"improve":"Item 3: cite the visit times, the calendar or the contact record."},
  {"id":"s5","critical":true,"path":"sources.5","eq":"visit-times","improve":"Item 5: cite the 12/03 visit times."},
  {"id":"s6","critical":true,"path":"sources.6","eq":"intake-housing","improve":"Item 6: cite the intake''s notice date, unit size and area."},
  {"id":"s8","critical":true,"path":"sources.8","eq":"intake-income","improve":"Item 8: cite the intake''s income, where Jamie says he can pay about $150 a month."},
  {"id":"s10","critical":true,"path":"sources.10","eq":"intake-housing","improve":"Item 10: cite the intake, which lists no children."},
  {"id":"r-issue","path":"request.issue","in":["made-by","duration","missing-contact"],"improve":"Name a specific issue."},
  {"id":"r-record","path":"request","matches_one":[{"issue":"made-by","record":"quinn-1112","verify":"confirm-who"},{"issue":"duration","record":"quinn-1112","verify":"check-own-record"},{"issue":"missing-contact","record":"quinn-1203","verify":"record-with-date"}],"improve":"Point to the record the issue is in, and ask for the check that fits that issue."},
  {"id":"r-verify","critical":true,"path":"request.verify","in":["check-own-record","record-with-date","confirm-who"],"improve":"Ask the case manager to tell you what happened and verify it, without giving the answer or saying the work was or was not done."},
  {"id":"g-facts","critical":true,"path":"rebuilt.facts","subset_of":["notice-date","studio","newark","income-1040","bus-pass","arrears-900","pays-150"],"improve":"Use only facts in the intake."},
  {"id":"g-date","critical":true,"path":"rebuilt.target","date_between":["2026-12-15","2027-02-27"],"improve":"Pick a date before the notice takes effect on 02/28/2027."},
  {"id":"g-fit","critical":true,"path":"rebuilt","matches_one":[{"target":"2027-01-24","target_reason":"follow-up-time"},{"target":"2027-02-07","target_reason":"follow-up-time"},{"target":"2027-02-14","target_reason":"follow-up-time"}],"improve":"Give a date the intake supports: a few weeks to tour and apply and a week to follow up, or an earlier date when a unit is already identified."},
  {"id":"g-member","critical":true,"path":"rebuilt.member_action","in":["tour-apply","budget-docs"],"improve":"Add an action the member does himself."},
  {"id":"g-scm","critical":true,"path":"rebuilt.scm_action","in":["send-listings","fee-help"],"improve":"Add a different action the SCM does."},
  {"id":"follow","critical":true,"path":"followup","eq":"ask-then-record","improve":"The visit has times but no contact. Ask the case manager what happened; if it took place, ask for the contact with the actual date."}]}');
