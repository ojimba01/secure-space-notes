-- 2027 Required Learning: "Report a client visit from Calendar", version 2.
-- DRAFT, NOT RUN. Needs Misky's approval before it is applied to the live database.
-- Run after required-learning-2027-seed.sql.
--
-- Adds a guided practice for a visit that already happened (step 3, Robin
-- Mockup, two days ago) before the scored demonstration (now step 5, Sam
-- Fictional, last Tuesday). Every name and record is made up.
--
-- Version 2 starts without a recorded scoring approval, so the training lock
-- cannot be switched on until approve_training_scoring('calendar-visit', 2, ...)
-- is run. Version 1 is kept but made inactive; nobody has passed it.

insert into public.training_modules (module_id, version, title, responsibility, prerequisites, graded_steps, active) values
  ('calendar-visit', 2, 'Report a client visit from Calendar', 'casework', '{}', '{2,3,4,5}', true)
on conflict (module_id, version) do update set
  title = excluded.title, responsibility = excluded.responsibility,
  prerequisites = excluded.prerequisites, graded_steps = excluded.graded_steps, active = true;

update public.training_modules set active = false where module_id = 'calendar-visit' and version = 1;

delete from public.training_scenarios where module_id = 'calendar-visit' and version = 2;

insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('calendar-visit', 2, 2, 'riley-today', '{"client":"riley","days_ago":0}', '{"pass":1,"checks":[
  {"id":"started","critical":true,"path":"visit.started","is":true,"improve":"Select Start visit on today''s visit."},
  {"id":"ended","critical":true,"path":"visit.ended","is":true,"improve":"Select End visit when the visit is over."},
  {"id":"saved","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Select Record contact and save it for today."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the visit on Calendar, so it is marked done."}]}'),
('calendar-visit', 2, 3, 'robin-30', '{"client":"robin","days_ago":2,"duration":30}', '{"pass":1,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Do not use Start visit for a visit that is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Robin Mockup."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: two days ago."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build a note before you save."},
  {"id":"f2f","path":"contact.face_to_face","is":true,"improve":"Face-to-Face is Yes for an in-person visit."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the visit on Calendar, so it is marked done."}]}'),
('calendar-visit', 2, 3, 'robin-40', '{"client":"robin","days_ago":2,"duration":40}', '{"pass":1,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Do not use Start visit for a visit that is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Robin Mockup."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: two days ago."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build a note before you save."},
  {"id":"f2f","path":"contact.face_to_face","is":true,"improve":"Face-to-Face is Yes for an in-person visit."},
  {"id":"done","path":"schedule_done","is":true,"improve":"Record it from the visit on Calendar, so it is marked done."}]}'),
('calendar-visit', 2, 4, 'q', '{}', '{"pass":1,"checks":[
  {"id":"answer","path":"choice","eq":1,"improve":"Start visit records the moment you press it. Record contact with the date the visit happened."}]}'),
('calendar-visit', 2, 5, 'sam-45', '{"client":"sam","days_ago":"last_tuesday","duration":45}', '{"pass":0.8,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Never start a visit after it is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Sam Fictional."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: last Tuesday."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."}]}'),
('calendar-visit', 2, 5, 'sam-60', '{"client":"sam","days_ago":"last_tuesday","duration":60}', '{"pass":0.8,"checks":[
  {"id":"no-late-start","critical":true,"path":"visit.started","is":false,"improve":"Never start a visit after it is over. Use Record contact."},
  {"id":"saved","critical":true,"path":"contact.saved","is":true,"improve":"Save a contact for Sam Fictional."},
  {"id":"date","critical":true,"path":"contact.date","date_is":{"scenario":"days_ago"},"improve":"Use the date the visit happened: last Tuesday."},
  {"id":"method","path":"contact.method","eq":"in_person","improve":"A visit is In person."},
  {"id":"duration","path":"contact.duration","eq":{"scenario":"duration"},"improve":"Use the length of the visit."},
  {"id":"note","path":"contact.has_note","is":true,"improve":"Build or write a note before you save."}]}');
