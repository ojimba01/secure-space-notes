-- 2027 Required Learning: assignments that differ from the default.
-- Run after docs/required-learning-2027.sql. Confirmed by Misky 12/14/2026.
-- Everyone else follows the default: casework for staff and admins with
-- clients, billing for admins. Superadmins get nothing and are exempt.
--   Anie Potus: casework, billing and QA review
--   Jennifer Boyer: billing only
--   test user: no training (not cleared once the lock is on)
insert into public.training_responsibilities (profile_id, responsibility) values
  ('0f1190a9-ac76-4faa-8ccd-7dd4b881c338', 'casework'),
  ('0f1190a9-ac76-4faa-8ccd-7dd4b881c338', 'billing'),
  ('0f1190a9-ac76-4faa-8ccd-7dd4b881c338', 'qa_review'),
  ('ba94f4db-7294-4ee9-8585-4715d73b8df0', 'billing'),
  ('3e6dd2b2-5d2e-4b32-a619-009b40c5d004', 'none')
on conflict do nothing;
