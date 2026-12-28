# Claims found in documents

Billing, step 1 (Claims), under the dashboard. Admins only, like the rest of Billing.

Staff filed claims on Availity by hand and saved the "Claim Submitted" page as a
PDF in the client's folder (`LASTNAME_FIRSTNAME - BILLING n - DATE.pdf` in
ALL MCO). The August bulk import brought 103 of them in as Claim Confirmation
documents and read their dates of service, submission date and total charges,
but no billing period was marked billed. This list closes that gap.

- `src/lib/claimConfirmations.ts` matches each confirmation to a billing period
  by member ID and dates of service, never by name. A period's start and end
  must each be within 3 days of the dates of service.
- **Ready to record**: one period fits and it is not billed yet. Record marks it
  Submitted with the submission date, the charges, `billed_source =
  'claim_confirmation'`, the patient account number as `claim_number` (same
  form as the Availity page and the Availity API thread use: initials then
  member ID), and "Availity transaction ID …" in the notes. Record exact
  matches records every exact one at once.
- **Needs a look**: the member ID differs from the client's, the page has no
  dates, or no period lines up. These point at periods or authorizations whose
  dates need correcting.
- Already recorded periods and resubmissions of the same period (the later
  submission) are left out.

Nothing is recorded without an admin pressing Record. No database change is
needed. When `billing_cycles.availity_transaction_id` exists (Availity thread,
`docs/proposals/NOT-APPLIED-availity.sql`), write the transaction ID there
instead of the notes.

Live data on 12/28/2026: 103 confirmations, 90 with a member ID matching the
client, 38 whose start date matches a period start exactly.

Tests: `tests/claim-confirmations.test.mjs`. Made-up sample data for the Help
screenshots: `scripts/help-screenshots/mock/seed.ts` (`confirmations`).

## Billing dates follow filed claims (Misky, 12/28/2026)

When a filed claim (member ID matches, 30 days long) starts 1 to 15 days off a
billing period, that period and the unbilled periods after it, up to the next
billed one, move by the same number of days. This happens on its own when an
admin opens Billing (not in practice mode), and the moves are listed under
**Dates moved**, one row per client, with Undo for all of that client's moved
periods. A move never overlaps the period before or a billed period after.

A moved period is set `is_auto_generated = false`, so rebuilding periods from
the authorization (sync_client_billing_cycles only rewrites auto-generated
rows) does not move it back. Its note keeps "Dates moved from MM/DD/YYYY to
MM/DD/YYYY to match a filed claim.", which Undo reads to restore the dates;
Undo then sets it auto-generated again and notes "Date move undone." so it is
never moved again. No database change.

## Duplicate uploads

`src/lib/duplicateDocuments.ts`. Upload a form and Add documents check the
file's SHA-256 against `client_forms.file_hash` before storing anything, and
stop with "This file is already saved on {this client | name} as {title},
added {date}." Staff only see their own clients' documents, so a copy on a
client they cannot open is not found.

## Automatic call reminders

`docs/proposals/NOT-APPLIED-automatic-call-reminders.sql`: an hourly job
sends the case manager a call reminder after 2 days with no call logged.
Not applied; needs Misky's approval.
