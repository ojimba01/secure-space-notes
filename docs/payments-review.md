# Payments review (handoff)

Status on 12/21/2026: built on branch `claude/project-thread-effse8` as a
read-only preview. Not merged, not published, SQL not run.

## What it does

Billing, step 2 "Payments" (admins and superadmins only):

1. Upload a payer's remittance PDF. It is read in the browser and kept in
   memory. Nothing is uploaded or saved.
2. The reader (`src/lib/remittance/read.ts`) lists the payment (payer, date,
   number, amount) and, under each claim, one line per service period with
   charged, adjustments, allowed, paid, reason and remark codes, the payer's
   code descriptions, the page it is on and a reading confidence.
3. Matching (`src/lib/remittance/match.ts`) uses member ID plus service start
   date. The claim number is only a check. The printed name is never used.
   Shared member IDs, dates that cover more than one billing period and IDs no
   client has are flagged for a person to choose.
4. The paid lines must add up to the payment amount and the printed total.
   Otherwise every Confirm button is disabled.
5. Billing confirms each line as Paid, Partially paid, No payment, needs
   review, or Unmatched. Anything other than a suggested Paid needs a reason.
   A zero or blank paid line is never called Denied.
6. Adjusted lines get a follow-up (Investigate, Correct and resubmit, Appeal,
   Write off) and a note. The payer's codes never choose it.

## Waiting on the owner

- `docs/proposals/NOT-APPLIED-payment-remittances.sql`: tables for payment
  documents, review lines and an audit trail, plus a private
  `payment-documents` bucket, admins only. Not tested on the database yet.
- Writing confirmed outcomes back to billing periods (payment status, paid
  amount, paid date). Not built.
- Help guide entry and What's new announcement. Not drafted.

## Testing

- `tests/remittance.test.mjs` runs on a made-up remittance drawn by
  `scripts/remittance-sample/make.mjs` (repeated members, partial and zero
  paid lines, a 60-day line, an unknown member ID, an end date on the next
  page, and a total that does not balance).
- The reader was also checked by hand against one real United remittance
  (16 claims, 36 lines, $2,400.00, balanced). That PDF is not in the repo.
