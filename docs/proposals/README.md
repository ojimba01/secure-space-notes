# Proposals

SQL here has **not** been applied to the live database and must not be run
until Misky approves it. Nothing in this folder is picked up by a merge, a
deployment or Lovable. An approved proposal is copied into
`supabase/migrations/` with a new timestamp when it is run.

- `NOT-APPLIED-support-ticket-diagnostics.sql`: the Error references column
  on Support tickets (error message rewrite).
- `support-ticket-diagnostics-rollback-test.sql`: the test run on the live
  database on 2026-12-15 inside a block that rolled back. 21 malformed or
  sensitive inputs were refused, a valid record was accepted, and only the
  sender and superadmins could read the ticket.
