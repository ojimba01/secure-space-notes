# Availity integration (handoff)

Status on 12/28/2026: built on branch `claude/project-thread-vamhjl` and tested
on Availity's demo data. Not merged, not published, the edge function is not
deployed and the SQL is not run.

## What it does

Billing talks to Availity's own API (Availity Extend) instead of having staff
type each claim into Availity's website. The copy panel stays as it was, so
staff can still copy by hand.

| Where | Button | Availity call |
|---|---|---|
| Bill → claim sheet, step 1 | Check eligibility | `POST /api/v1/coverages`, then `GET /api/v1/coverages/{id}` while the payer is answering |
| Bill → claim sheet, step 2 | Send claim (with a confirmation) | `POST /api/v1/claims` (837P) |
| Bill → claim sheet, step 2 | Check claim status | `POST` then `GET /api/v1/claim-status/summarySearch` (276/277) |
| Payments → Get from Availity | Find payments, Review | `POST /api/v1/remittance/checks/search`, then `checks/details` (835) |
| Edit agency details | Availity customer ID, Payer ID per MCO | Saved with the other agency details |

- Requests are built in `src/lib/availityApi.ts` from the same records the copy
  panel uses: H0044 with the agency modifier, place of service 12, Medicaid
  (MC), the client's diagnosis code, the authorization number for the dates,
  and the patient control number (initials then member ID).
- A request with a gap is not sent. The app lists what is missing (for example
  Gender, or the payer ID for an MCO) and never guesses a value.
- A payment from Availity becomes the same review as an uploaded remittance
  PDF (`remittanceFromCheck`), so matching on member ID and service dates,
  the balance check and Confirm work the same way. The claim number checked is
  the patient control number, which is what the app stores on a billing period.
- Only a claim Availity receives in live mode marks the billing period as
  billed (Submitted, today, the control number, and the transaction ID once the
  column exists). Test data and the sandbox never change a billing period.
- In practice mode the app does not call Availity.

## The edge function

`supabase/functions/availity` holds the credentials and forwards a fixed list of
calls. Admins and superadmins only, checked in `user_roles`.

| Secret | Value |
|---|---|
| `AVAILITY_MODE` | `demo` (default, Availity's mock server, no credentials), `sandbox`, or `standard` (live) |
| `AVAILITY_CLIENT_ID`, `AVAILITY_CLIENT_SECRET` | From build.availity.com. Never in chat or in the repository. |

Tokens come from `https://avlogin.availity.com/oauth/v1/token` (client
credentials, scope `auth_extend_m2m`) and last 15 minutes. The function reuses
a token until a minute before it expires. Calls go to
`https://build.api.availity.com` (`/demo`, `/sandbox` or no prefix for live).

## Waiting on the owner

1. Deploy the `availity` edge function (ask Lovable, then check its logs).
2. Add the sandbox Client ID and Client Secret as function secrets and set
   `AVAILITY_MODE` to `sandbox`, then run the sandbox scenarios.
3. Run `supabase/migrations/20261228200707_availity.sql` (transaction ID column and
   the audit table).
4. Fill in the Availity customer ID and each MCO's payer ID under Edit agency
   details, from Availity's Payer List.
5. For live use: sign Availity's agreement, confirm each MCO offers 270, 276,
   835 and 837P by API on the Payer List, enroll for ERAs, confirm the HIPAA
   BAA covers the database and functions, then set `AVAILITY_MODE` to
   `standard`.
6. Merge and publish. Help guide and What's new text are not drafted.

## Open points

- Availity's examples write diagnosis codes with the decimal point (Z59.00).
  The app sends that form. Check it in the sandbox.
- Availity says production may need IP allowlisting. Supabase functions have
  no fixed IP address. Ask Availity before going live.
- Pricing (Availity's Pricing and Usage page, 11/14/2026): eligibility, claim
  submission, claim status and remittance are $0.12 per transaction for the
  first 2,500 a month, falling to $0.07 past 20,000.

## Testing

- `tests/availity-api.test.mjs` checks the requests and replays Availity's own
  demo answers, saved in `tests/fixtures/availity` (Availity's made-up data).
- The four requests the app builds were also sent to Availity's demo server
  and accepted.
- The screens were run over the help-screenshot mock app, whose `availity`
  stand-in answers from Availity's demo server.
