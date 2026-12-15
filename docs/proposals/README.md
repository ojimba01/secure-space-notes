# Proposals

SQL here has **not** been applied to the live database and must not be run
until Misky approves it. Nothing in this folder is picked up by a merge, a
deployment or Lovable. An approved proposal is copied into
`supabase/migrations/` with a new timestamp when it is run.

- `NOT-APPLIED-support-ticket-diagnostics.sql`: the Error references column
  on Support tickets (error message rewrite).
