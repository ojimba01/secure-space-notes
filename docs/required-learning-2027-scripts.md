# 2027 Required Learning: assignments, HSP and QA scripts

All names, dates, amounts and records below are made up. No module reads or
writes a live client record, Availity, NJHMIS or device location.

## Who must pass each module before the app unlocks

| Module | Who takes it | Required before unlock |
|---|---|---|
| Record a touchpoint and write its note | Everyone who carries clients | Yes |
| Report a client visit from Calendar | Everyone who carries clients | Yes |
| Write an individualized HSP | Everyone who carries clients | Yes |
| Bill a claim | Every admin, and no one else | Yes |
| Senior Case Manager QA review | Anie Potus only, and anyone later given QA review | Yes, after the three casework modules |

| Person | Record a touchpoint | Report a visit | Write an HSP | Bill a claim | QA review | Modules to pass |
|---|---|---|---|---|---|---|
| Shade Dickson | Yes | Yes | Yes | Yes | No | 4 |
| Anie Potus | Yes | Yes | Yes | Yes | Yes | 5 |
| Jennifer Boyer | No | No | No | Yes | No | 1 |
| Khyla Williams | Yes | Yes | Yes | No | No | 3 |
| Kormassa Kollie | Yes | Yes | Yes | No | No | 3 |
| Michelle Awokiyesi | Yes | Yes | Yes | No | No | 3 |
| test user (set to No training) | No | No | No | No | No | 0, and no client records while the lock is on |
| Superadmins | No | No | No | No | No | Exempt |

QA review opens only after Record a touchpoint, Report a visit and Write an
HSP are passed. Assigning QA review changes nothing about which client records
the person can open.

## Write an individualized HSP (casework)

### Fictional member for practice

Dana Testcase, age 41. Her 30-day authorization started 12/01/2026, so her HSP is due 12/25/2026 (day 25).

- Lives with her son, age 12, in a motel paid weekly ($420 a week) with a church voucher that ends 01/08/2027.
- Income is SSI, $943 a month. No other household income.
- Applied for a Housing Choice Voucher with the county housing authority in 10/2026. No decision yet.
- Has no copy of her birth certificate, which the housing authority asked for.
- Owes $1,800 to a former landlord from a 2023 eviction.
- Has type 2 diabetes and missed two clinic visits in 10/2026 because she had no ride.
- Wants a 2-bedroom near her son's school in Trenton.

### Steps

1. Instruction. The HSP is due on day 25 of the 30-day authorization. An HSP goal is specific to the member's own situation, measurable and dated. Each action says who does it, and the member's actions and the SCM's actions are different. A goal appears once. The plan uses only facts in the intake, and it covers the risk of losing housing.
2. Practice: choose the goals that fit Dana. The screen lists eight goals. Three fit her intake, three are generic and two state facts the intake does not have.
3. Practice: give each action to the person who does it. Seven actions for the goal "Get a certified copy of Dana's birth certificate by 12/31/2026" are tapped to Member or SCM.
4. Question. "A draft goal says Member will obtain stable housing. What is wrong with it?" Correct answer: It does not say what housing, by when, or how anyone will know it is done.
5. Demonstration. A new fictional member, chosen by the server, with a draft HSP. The person marks each draft goal as Keep or Revise, then rebuilds one generic goal from intake facts, a member action, a different SCM action and a target date.

### Answer key for the practice

| Goal offered | Answer | Why |
|---|---|---|
| Submit the birth certificate to the housing authority by 12/31/2026 | Fits | The housing authority asked for it, the intake says she has none, and the date is before her voucher ends on 01/08/2027 |
| Move into a 2-bedroom in Trenton before the motel voucher ends on 01/08/2027, or secure an extension by 01/02/2027 | Fits | Uses her housing need, unit size, area and the voucher end date |
| Set up a payment plan for the $1,800 landlord balance by 02/28/2027 | Fits | The balance is in the intake and can block a lease |
| Member will obtain stable housing | Generic | No unit, date or measure |
| Member will improve finances | Generic | No amount, step or date |
| Member will attend all appointments | Generic | No appointment, reason or support named |
| Enroll in substance use treatment | Not supported | The intake says nothing about substance use |
| Find full-time work by 03/2027 | Not supported | The intake does not say she can or wants to work |

| Action | Who does it |
|---|---|
| Completes and signs the vital records application | Member |
| Brings two forms of ID to the vital records office | Member |
| Books a ride to the vital records office for Dana | SCM |
| Asks the church whether it will pay the record fee | SCM |
| Sends the certified copy to the housing authority | SCM |
| Keeps the receipt and the copy in a safe place | Member |
| Checks with the housing authority that the copy was received | SCM |

### Demonstration scoring

| Check | Points | Critical |
|---|---|---|
| Each generic or repeated draft goal marked Revise | 1 each (3) | Yes: approving a generic or repeated goal fails |
| Each specific draft goal marked Keep | 1 each (2) | No |
| Rebuilt goal uses only intake facts | 1 | Yes: any fact not in the intake fails |
| Rebuilt goal has a target date inside the plan period | 1 | No |
| At least one member action and one SCM action | 1 | Yes |
| Member and SCM actions are different | 1 | Yes |

Proposed passing score, pending Shade's approval: 8 of 9 points and no critical miss. A failed attempt shows each missed
check with what to improve, and the next attempt uses a different fictional
member.

## Senior Case Manager QA review (Anie)

Format: short instruction, fictional cases with the source text on screen,
then a scored review. Answers are given with buttons. A Read aloud button uses
the device's text-to-speech to read the task and the records; every word it
reads is also on screen, so audio is never needed. Read aloud is an
accessibility option. It is not the interactive voice-learning feature, which
is not built: there are no spoken answers and no speech grading.
Scoring judges what the answer says, never speech or accent.

### Lessons

| Lesson | Instruction | Practice and answer |
|---|---|---|
| 1. What QA checks | Missing (no record), inaccurate (record and note disagree), late (recorded after the agency's deadline), not individualized (generic or repeated). Check the record against the information available, and never fill a gap with an assumption. | Sort six fictional findings into the four kinds. Answer key: no contact record for a visit with Start and End times = Missing; note says Phone, record says In person = Inaccurate; HSP goal repeated in two sections = Not individualized; HSP submitted on day 28 of a 30-day authorization = Late (due on day 25); note leaves out mood = Not a finding (notes are written from the case manager's selections); contact made by a covering case manager, with the coverage on the calendar = Not a finding. |
| 2. Review a contact note | Compare the record with its note: date, contact method, duration, who made the contact, and what the note supports. | Record: 11/18/2026, In person, 45 minutes, Start visit 10:02, End visit 10:47, made by Taylor Sample. Note: "met by phone for 30 minutes." Answer: method and duration disagree; date and who made it agree. |
| 3. Review an HSP | Look for generic or repeated goals, missing housing or financial context, and actions that do not say what the member and the SCM will each do. | Avery Madeup's draft HSP (record 2 below). Answer: goals 1 and 3 generic or repeated, the lease end date is missing, goal 1's action is shared, the eviction is not in the intake. |
| 4. Check follow-through | A missing record is not proof that work was not done. Work confirmed not done is different from work done but not recorded. | Three cases. Visit with Start and End times but no contact record = done, not documented: ask the case manager to record the contact. Scheduled visit with no Start, no contact, no note = record missing: ask the case manager whether it took place. Case manager's own note "member not home, visit not completed" = confirmed not done: schedule the visit this cycle. |
| 5. Give useful feedback | Name the issue, point to the record, say what to verify. Do not supply the answer or rewrite the case manager's account. | Pick the best of four correction requests (examples below). |
| 6. Recognize patterns | One person, one time: individual correction. Same issue across staff after a change in the app or form: process fix. Same skill gap across staff: team training. | Three fictional caseload snapshots. Answer key: Sky Example's three notes disagree with the record = individual correction; every case manager's NJHMIS duration is blank since the form changed = process fix; four case managers write "Member will obtain housing" = team training. |

### Final assessment

Today in the scenario is 12/14/2026.

**Record 1: Morgan Fiction, contact notes and visit history**

| Item | What the record shows | Correct finding | Source to cite |
|---|---|---|---|
| 1. 11/18 contact method | Contact: In person, Start visit 10:02, End visit 10:47. Note: "met by phone" | Needs correction (inaccurate) | Contact record and visit times |
| 2. 11/18 duration | Contact: 45 minutes. Note: "for 30 minutes" | Needs correction (inaccurate) | Contact record and visit times |
| 3. 11/18 contact made by | Taylor Sample. Assigned case manager is Riley Chen. Calendar: "Taylor covering for Riley 11/18" | Correct, no correction | Calendar coverage entry |
| 4. 11/18 note leaves out mood | Note lists activity, action and next step only | Correct, no correction | Notes are written from selections only |
| 5. 12/10 scheduled visit | Start visit 10:15, End visit 11:00, no contact record, no note | Missing documentation; the visit took place | Visit times on 12/10 |

**Record 2: Avery Madeup, intake and draft HSP**

Intake: lives with her sister, whose lease ends 01/31/2027 and who is moving
out of state. Works 20 hours a week at $15 an hour, about $1,300 a month. Wants
a 1-bedroom in Camden County. Owes $600 to the electric company. Has asthma and
a primary care doctor. Has a car.

| Item | Draft HSP | Correct finding | Source to cite |
|---|---|---|---|
| 6. Housing goal | "Member will obtain housing." Action: "Member and SCM will search for housing." | Needs correction: generic goal, shared action, lease end date missing | Intake: lease ends 01/31/2027, 1-bedroom, Camden County |
| 7. Health goal | "Member will obtain housing." | Needs correction: repeated goal | Draft HSP housing goal |
| 8. Income goal | "Pay the $600 electric balance by 06/30/2027." Member pays $100 a month from January. SCM sends the plan letter to the landlord with each application. | Correct, no correction | Intake: $600 owed |
| 9. Income amount | "$1,300 a month" | Correct, no correction | Intake: 20 hours at $15 |
| 10. Background | "Member has an eviction history." | Needs correction: not in the intake | Intake has no eviction |

Anie must:

1. Mark each of the 10 items Needs correction or Correct.
2. Answer "What in the record supports that finding?" for each, by choosing the source.
3. Write one correction request to a case manager, answering "What would you ask the case manager to verify?"
4. Rebuild item 6 as a specific goal with distinct member and SCM actions, using only intake facts.
5. Choose the follow-up for item 5.

### Answer key for tasks 3 to 5

Task 4, a passing rebuild: "Sign a lease for a 1-bedroom in Camden County by
01/24/2027, before the sister's lease ends on 01/31/2027." Member: tours units
and submits applications. SCM: sends listings within her budget each week and
helps with application fees. Facts outside the intake (an eviction, a voucher,
children) fail.

Task 5, the passing follow-up: "Ask Riley Chen to record the 12/10 contact; the
visit has Start and End times." Failing choices: "Mark the visit as not done,"
"Record the contact for Riley" and "Tell Riley the visit was missed."

### Correction request examples

| Example | Result | Why |
|---|---|---|
| "Morgan Fiction, 11/18/2026: the contact record says In person, 45 minutes, with Start visit 10:02 and End visit 10:47. The note says by phone for 30 minutes. Please check your own record of the visit and correct the note or the contact so they match." | Passes | Names the issue, cites the record, asks the case manager to verify |
| "Morgan Fiction, 12/10/2026: the visit has Start visit 10:15 and End visit 11:00, but no contact is recorded. Please record the contact with the date it happened." | Passes | Treats it as missing documentation, not missed work |
| "The note is wrong. Fix it." | Fails | No issue, record or check named |
| "Change the note to say in person for 45 minutes." | Fails | Supplies the answer and rewrites the case manager's account |
| "You did not do the 12/10 visit." | Fails | Claims work was not done when only the record is missing |
| "Taylor should not have recorded Riley's client." | Fails | Wrong attribution; the calendar shows Taylor was covering |

### Scoring

| Part | Points | Critical |
|---|---|---|
| Item judgments | 1 each (10) | Approving item 6 or 7 fails. Flagging item 3 as the wrong person fails. |
| Sources cited for the 5 items that need correction | 1 each (5) | A source that is not in the record fails |
| Correction request | 3 (issue, record, what to verify; the three must fit the same finding) | Supplying the answer or saying work was not done fails |
| Rebuilt goal | 4 (intake facts only, date, member action, different SCM action) | Any fact not in the intake fails |
| Follow-up for item 5 | 1 | Choosing "not done" fails |

Proposed passing score, pending Shade's approval: 19 of 23 points and no critical miss. After a failed attempt, Anie
sees each missed part with what to improve and gets a new pair of fictional
records with different names, dates and errors. Clicking through, waiting or
repeating the same answers never counts.

## Server-verified completion and access

The browser shows training, but only the database decides whether a module is
passed and whether a person can open client records.

1. **Lock switch and date on the server.** A `training_settings` row holds the
   effective date (2027-01-01) and whether the lock is on. Only superadmins can
   change it.
2. **Assignments on the server.** `training_assigned_modules(user)` works out
   each person's modules from their roles, their active clients and any
   assignment an admin set. Superadmins get none.
3. **Scenarios from the server.** `start_training_exercise` creates an attempt
   and returns the fictional scenario (names, dates, durations), chosen at
   random so each attempt differs.
4. **Grading on the server.** `submit_training_exercise` receives what the
   person did in practice, grades it against the answer key and rubric held in
   the database, and records the score and what to improve. Question answers
   are graded the same way. The answer keys are never sent to the browser.
5. **Only the server records a pass.** People cannot insert or change their
   own progress. A module is passed only when the server has recorded a passed
   attempt for every exercise and question in it, in order, at the current
   version.
6. **Records stay closed until training is passed.** `training_cleared(user)`
   is true before the effective date, while the lock is off, for superadmins,
   or once every assigned module is passed on the server. A restrictive row
   rule on every table and file store that holds client information allows a
   read or write only when it is true. A person who skips the browser lock and
   calls the database directly still gets no client rows.
7. **Server functions check too.** Every server function that returns client
   information checks `training_cleared` for the caller.

What this does not stop: someone who reads the practice screens and sends
correct answers by hand has still had to work out the correct answers.
