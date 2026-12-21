-- 2027 Required Learning: "Guide to completing the HSP".
-- DRAFT, NOT RUN. Needs Misky's approval before it is applied to the live database.
-- Run after required-learning-2027-seed.sql.
--
-- Five short lessons built from Shade's "Guide to Completing HSP-Member Care
-- Plan" (src/lib/training/hspGuide.ts). Each lesson is text on screen with a
-- recording of the same words (public/training/hsp-guide/); staff may read,
-- listen, or both, and the lesson itself is not graded. Each lesson is
-- followed by one question about a fictional member, Kai Example, and the
-- questions are what is graded (Misky, 12/21/2026).
--
-- The module goes to everyone with casework, like the other casework modules,
-- and must be passed before "Write an individualized HSP". It starts without a
-- recorded scoring approval, so the training lock cannot be switched on until
-- approve_training_scoring('hsp-guide', 1, ...) is run.

insert into public.training_modules (module_id, version, title, responsibility, prerequisites, graded_steps, active) values
  ('hsp-guide', 1, 'Guide to completing the HSP', 'casework', '{}', '{1,3,5,7,9}', true)
on conflict (module_id, version) do update set
  title = excluded.title, responsibility = excluded.responsibility,
  prerequisites = excluded.prerequisites, graded_steps = excluded.graded_steps, active = true;

-- "Write an individualized HSP" opens once the guide is passed (Misky, 12/16/2026).
update public.training_modules set prerequisites = '{hsp-guide}' where module_id = 'hsp' and version = 1;

delete from public.training_scenarios where module_id = 'hsp-guide' and version = 1;

-- The questions (odd steps). The right answer is the second option.
insert into public.training_scenarios (module_id, version, step, scenario_id, scenario, answer_key) values
('hsp-guide', 1, 1, 'q', '{}', '{"pass": 1, "checks": [{"id": "answer", "path": "choice", "eq": 1, "improve": "Kai must leave when the cousin''s lease ends, 02/28/2027. That is the deadline."}]}'),
('hsp-guide', 1, 3, 'q', '{}', '{"pass": 1, "checks": [{"id": "answer", "path": "choice", "eq": 1, "improve": "Write the balance as Kai reported it. Confirm the amount and what Kai can pay before a monthly payment goes in the plan."}]}'),
('hsp-guide', 1, 5, 'q', '{}', '{"pass": 1, "checks": [{"id": "answer", "path": "choice", "eq": 1, "improve": "A fact the intake does not show is unverified, not false. Verify it with Kai or remove it."}]}'),
('hsp-guide', 1, 7, 'q', '{}', '{"pass": 1, "checks": [{"id": "answer", "path": "choice", "eq": 1, "improve": "Each action has one owner and one step the facts support. Working together is not an action."}]}'),
('hsp-guide', 1, 9, 'q', '{}', '{"pass": 1, "checks": [{"id": "answer", "path": "choice", "eq": 1, "improve": "Review each goal''s purpose. Replace the repeated action with a step Kai''s reported needs support, or verify or remove a goal with no supported need."}]}');
