// The Help guide: step-by-step instructions for each task in the app.
//
// Each step's screenshot is public/help/<guide id>-<step number>.jpg, taken
// from the real app over made-up data by scripts/help-screenshots (run it
// again whenever a screen changes). Keep the ids and step counts here in step
// with the shots listed there.

/** Case managers see everyone guides; admins also admins; superadmins all three. */
export type Audience = 'everyone' | 'admins' | 'superadmins';

export interface GuideStep {
  title: string;
  text: string;
}

export interface Guide {
  id: string;
  section: string;
  title: string;
  audience: Audience;
  minutes: number;
  steps: GuideStep[];
}

// Getting started comes last: it is the section people need least once they are
// using the app every day.
export const SECTIONS = [
  'Clients',
  'Forms and documents',
  'Touchpoints',
  'Calendar',
  'Managing the team',
  'Billing',
  'Getting started',
] as const;

const s = (title: string, text: string): GuideStep => ({ title, text });

export const GUIDES: Guide[] = [
  // ---- Clients
  {
    id: 'find-client', section: 'Clients', title: 'Find a client', audience: 'everyone', minutes: 1,
    steps: [
      s('Open Clients', 'Select Clients in the left panel.'),
      s('Search', 'Type a name or member ID in the search box.'),
      s('Open the record', 'Select the client’s row in the list.'),
    ],
  },
  {
    id: 'edit-client', section: 'Clients', title: 'Update client details', audience: 'everyone', minutes: 2,
    steps: [
      s('Open the client', 'Find the client and select their row.'),
      s('Select Edit client', 'Edit client is at the top right of the record.'),
      s('Save', 'Change the details and select Update client. The change is recorded in History.'),
    ],
  },
  {
    id: 'add-authorization', section: 'Clients', title: 'Add or correct an authorization', audience: 'everyone', minutes: 1,
    steps: [
      s('Open Authorizations', 'Open the client and select the Authorizations tab.'),
      s('Add or edit', 'Select Add authorization, or Edit on an existing one. Enter the type, dates and authorization number, then save. Billing and touchpoints update from it.'),
    ],
  },
  {
    id: 'remove-authorization-date', section: 'Clients', title: 'Remove an authorization date entered by mistake', audience: 'admins', minutes: 1,
    steps: [
      s('Clear the date', 'Open the client, select Edit client, and clear the 30, 150 or 180-day date.'),
      s('Select Update client', 'A message asks whether to remove that authorization. A date with a filed claim cannot be removed.'),
      s('Remove authorization', 'Select Remove authorization. The date and authorization number are removed, with its billing cycles and touchpoints. It no longer shows on the client, and History keeps a record of it.'),
    ],
  },
  {
    id: 'document-edits', section: 'Clients', title: 'Accept details from documents', audience: 'everyone', minutes: 1,
    steps: [
      s('Check the Overview', 'When an uploaded document gives a different Member ID, Medicaid ID, NJ HMIS ID, date of birth or authorization, the client’s Overview asks “Update to …?” under that field, with the document it was found in.'),
      s('Update or keep', 'Select the check to update the record, or the X to keep it as it is. After an update, select Undo in the message to reverse it.'),
      s('See them all at once', 'Select the Suggested updates tab. Tick each value to add and select Accept selected.'),
    ],
  },
  {
    id: 'authorization-ended', section: 'Clients', title: 'See which authorizations have ended', audience: 'everyone', minutes: 1,
    steps: [
      s('Look for the red edge', 'On Clients, a row with a red edge on the left is a client whose latest authorization has ended. The Authorization column shows the date it ended.'),
      s('Select Acknowledge', 'Select Acknowledge under the date to remove the red edge for you. It comes back if a later authorization ends.'),
    ],
  },
  {
    id: 'history', section: 'Clients', title: 'See a client’s history', audience: 'admins', minutes: 1,
    steps: [
      s('Open History', 'Open the client and select the History tab.'),
      s('Read the timeline', 'Every change is listed with who made it and when: edits, documents, touchpoints and reassignments.'),
    ],
  },
  {
    id: 'close-case', section: 'Clients', title: 'Close a case', audience: 'everyone', minutes: 1,
    steps: [
      s('Select Close case', 'Open the client, select the … button at the top right, then Close case. On Clients, the … button on the client’s row also has Close case.'),
      s('Enter the details', 'Select a reason and the date closed.'),
      s('Confirm', 'Select Close case. Select Undo in the message that appears if you closed it by mistake.'),
    ],
  },
  {
    id: 'reopen-case', section: 'Clients', title: 'Reopen a case', audience: 'admins', minutes: 1,
    steps: [
      s('Show closed cases', 'On Clients, set the case stage filter to Closed.'),
      s('Select Reopen', 'Open the client and select Reopen case.'),
      s('Choose the reason', 'Select Closed in error to restore the case as it was, or New referral to start a new 30-day authorization. Then select Reopen case.'),
    ],
  },
  {
    id: 'reassign', section: 'Clients', title: 'Reassign a client', audience: 'admins', minutes: 1,
    steps: [
      s('Select Reassign', 'Open the client and select Reassign.'),
      s('Choose the case manager', 'Select the new case manager, add a reason and select Reassign.'),
    ],
  },
  {
    id: 'add-client', section: 'Clients', title: 'Add a client', audience: 'everyone', minutes: 3,
    steps: [
      s('Select Add new client', 'On Clients, select Add new client.'),
      s('Answer the call question', 'Select Yes if the client answered your call. Select No to record an unanswered call instead; the client then waits under Awaiting intake call.'),
      s('Add the details', 'Choose the client’s intake file to fill in their details, or select Enter manually.'),
      s('Select Add Client', 'A client you add is assigned to you. Admins choose the case manager under Assigned Staff, and can reassign a client later.'),
    ],
  },

  {
    id: 'intake-calls', section: 'Clients', title: 'Make an intake call', audience: 'everyone', minutes: 2,
    steps: [
      s('Find who to call', 'On Clients, Awaiting intake call lists your new clients who have not had their intake yet, with their phone number and past calls.'),
      s('No answer', 'If the client does not answer, select No answer and choose what happened. The call is added to their list of calls.'),
      s('Start intake', 'When you reach the client, select Start intake. Their Client Intake opens, ready to fill in.'),
      s('Close it out', 'If the client will not be called, select … on their row, then Close case. Choose a reason and the date. The client leaves Intake calls.'),
    ],
  },
  {
    id: 'inbox', section: 'Clients', title: 'Read your Inbox', audience: 'everyone', minutes: 1,
    steps: [
      s('Open Inbox', 'Select Inbox in the left panel. The red number is how many messages you have not read.'),
      s('Read the changes', 'Select a message. When an admin changed your form, each changed answer shows its question, the answer before (crossed out) and the answer after.'),
      s('Fix a comment', 'For a comment, select Open and the form name. Fix the answer, then select Done on the comment.'),
    ],
  },
  {
    id: 'review-intakes', section: 'Managing the team', title: 'Follow intake calls', audience: 'admins', minutes: 2,
    steps: [
      s('Open Intake calls', 'Intake calls is at the top of the Admin dashboard.'),
      s('Choose a list', 'Select New, Pending, In progress or Completed. In New, choose a case manager and select Send to staff. Select Details to see the referral, every outreach attempt and the intake checklist.'),
      s('Mark reviewed', 'In Completed, open each form to check it and comment on any wrong answer. Then select Mark reviewed.'),
    ],
  },

  // ---- Forms and documents
  {
    id: 'upload', section: 'Forms and documents', title: 'Upload a document', audience: 'everyone', minutes: 2,
    steps: [
      s('Open the client’s forms', 'Open the client. On the Overview tab, scroll down to Forms.'),
      s('Select Upload documents', 'It is beside Forms and documents. To file a completed copy of one form, select the upload icon on that form’s row.'),
      s('Choose the files', 'Drag PDFs into the box or select Choose files. Each file is read and filed on this client.'),
    ],
  },
  {
    id: 'fill-form', section: 'Forms and documents', title: 'Fill out a form', audience: 'everyone', minutes: 5,
    steps: [
      s('Open the client’s forms', 'Open the client. On the Overview tab, scroll down to Forms.'),
      s('Select Begin', 'Select Begin on the form’s row: Client Intake, IAT, LON or HSP. For another copy of a form already filed, select Create additional form.'),
      s('Complete the form', 'The client’s details are already filled in. Type in the boxes, add your signature (see Sign a form), tick the confirmation and select Complete form.'),
    ],
  },
  {
    id: 'save-signature', section: 'Forms and documents', title: 'Save your signature', audience: 'everyone', minutes: 2,
    steps: [
      s('Open your account', 'Select Your account at the bottom of the left panel.'),
      s('Select Add a signature', 'Under Signature, select Add a signature. If you already have one, select Add or change.'),
      s('Type your signature', 'Type your full name for a signature, or your initials for initials, then select Add.'),
      s('Or draw or upload it', 'Select Upload or draw signature instead. Draw in the box and select Save, or select Upload a photo of the one you sign on paper.'),
      s('Choose your default', 'Your saved signatures are listed under Saved. Select Make default next to the one to offer first on forms.'),
    ],
  },
  {
    id: 'sign-form', section: 'Forms and documents', title: 'Sign a form', audience: 'everyone', minutes: 2,
    steps: [
      s('Select Add signature', 'With the form open, select Add signature below it.'),
      s('Choose a signature', 'Select one of your saved signatures or initials. To make a new one, select New signature.'),
      s('Move it into place', 'On a web form, select PDF to see the signature. Drag it onto the signature line. Pull a corner to resize it, or select the X to remove it.'),
      s('Sign again if needed', 'Select Add another signature for each line that needs a signature or initials, then select Complete form.'),
    ],
  },
  {
    id: 'drafts', section: 'Forms and documents', title: 'Save a draft', audience: 'everyone', minutes: 1,
    steps: [
      s('Save draft', 'While filling out a form, select Save draft.'),
      s('Finish it later', 'Under Forms on the client’s Overview, the form shows Draft started. Select Continue on its row, tick the confirmation and select Complete form. Until then it stays a draft.'),
    ],
  },
  {
    id: 'view-document', section: 'Forms and documents', title: 'View or download a document', audience: 'everyone', minutes: 1,
    steps: [
      s('Show the documents', 'Under Forms on the client’s Overview, select the document count on a form’s row, such as 1 document.'),
      s('View or download', 'Select the name to view it, or select Download to save it. To remove one, select ⋯ and then Remove.'),
    ],
  },
  {
    id: 'blank-form', section: 'Forms and documents', title: 'Start a blank form', audience: 'everyone', minutes: 3,
    steps: [
      s('Open Blank forms', 'Select Blank forms in the left panel.'),
      s('Choose the form', 'Select the form you need, such as UnitedHealthcare under Move-in Supports Requests. To file one you completed elsewhere, select Upload completed form.'),
    ],
  },
  {
    id: 'move-in-request', section: 'Forms and documents', title: 'Fill out a Move-in Supports Request', audience: 'everyone', minutes: 10,
    steps: [
      s('Open the client’s forms', 'Open the client. On the Overview tab, scroll down to Forms.'),
      s('Start the request', 'On the Move-in Supports Request row, select Begin. The row names the client’s MCO: UHC, Horizon or Wellpoint. Horizon and Wellpoint open as PDFs, filled in like any other form.'),
      s('Check the member details', 'The UHC request opens on Member, filled in from the client record and the client’s other documents. Anything you change here is saved to the client record too.'),
      s('Go through the items with the member', 'Open each tab (Services, Food, Pantry, Hygiene, Clothing, Household). Select an item to add it, set the quantity with + and −, and fill in a flavor or type where asked. Search finds an item; Selected only shows what you picked.'),
      s('Add the costs', 'Enter the estimated cost for each line, now or later. Totals add up by themselves. A furniture cost over UHC’s limit is flagged; UHC reviews it individually.'),
      s('Review and complete', 'Review lists everything picked with its cost, and the paperwork to send for fees, deposits and moving costs. Select Save draft to finish later, or Complete to save UHC’s spreadsheet to the client’s forms.'),
    ],
  },
  {
    id: 'case-log', section: 'Forms and documents', title: 'Complete your weekly case log', audience: 'everyone', minutes: 3,
    steps: [
      s('Open My touchpoints', 'The HMIS case log is at the bottom of My touchpoints. Each log covers Monday to Sunday.'),
      s('Check the rows', 'Rows fill in from the touchpoints you logged. Select Add row for anything missing.'),
      s('Save or view', 'Select Save draft to finish later, or View form to see the completed log.'),
    ],
  },

  // ---- Touchpoints
  {
    id: 'whats-due', section: 'Touchpoints', title: 'See what’s due', audience: 'everyone', minutes: 1,
    steps: [
      s('Open My touchpoints', 'Select My touchpoints in the left panel.'),
      s('Read the list', 'Plans due come first, then this month’s visits with their status.'),
    ],
  },
  {
    id: 'log-touchpoint', section: 'Touchpoints', title: 'Log a touchpoint', audience: 'everyone', minutes: 2,
    steps: [
      s('Select Add touchpoint', 'On My touchpoints, select Add touchpoint, or select it next to a scheduled visit.'),
      s('Enter the details', 'Select the client, date, contact method and touchpoint type. Select Build note to write the progress note from a few selections.'),
      s('Save', 'Select Save. A matching NJHMIS progress note is prepared for you.'),
    ],
  },
  {
    id: 'clinical-note', section: 'Touchpoints', title: 'Write a clinical note', audience: 'everyone', minutes: 3,
    steps: [
      s('Select Clinical note', 'Open the client, select the Touchpoints tab, then select Clinical note.'),
      s('Choose what it covered', 'Select what the contact covered, such as Housing assistance. You can select more than one. Each opens its own questions.'),
      s('Answer what happened', 'Under each topic, select what specifically happened. A selected answer shows a check; select it again to remove it. A question you have finished shows a green check, and the next question opens.'),
      s('Add the rest', 'Answer the housing goal, what prompted the contact, the member’s housing status, what CM did, the result, how the member responded, any barriers and what happens next. With more than one topic, choose Applies to all, or Different for each. Select Skip for anything that does not apply.'),
      s('Generate the note', 'Select Generate note in the Note draft panel. It uses only your selections. The note appears under the questions. Select Regenerate wording for different phrasing, or Edit note to change it.'),
      s('Review and save', 'Tick the confirmation, select Use this note, then select Save touchpoint.'),
    ],
  },
  {
    id: 'draft-note', section: 'Touchpoints', title: 'Write notes with manual entry', audience: 'everyone', minutes: 2,
    steps: [
      s('Open Manual entry', 'Select Generate Notes in the left panel, then select Manual entry.'),
      s('Choose Recent visit', 'Select Recent visit. Type the client name if you like; it groups your notes and is not written into the note. Enter the contact date.'),
      s('Build the note', 'Choose how the contact happened, select the activities that took place, answer the questions and select Generate note.'),
      s('Copy or save', 'Tick the confirmation, then select Copy note or Save note.'),
      s('Find it later', 'Select the Generated notes tab and open the name. Select Assign to client to make a note that client’s touchpoint. The contact date becomes the touchpoint date.'),
    ],
  },
  {
    id: 'backlog-notes', section: 'Touchpoints', title: 'Write backlog notes', audience: 'everyone', minutes: 3,
    steps: [
      s('Choose Old visit', 'Select Generate Notes in the left panel, select Manual entry, then select Old visit.'),
      s('Enter the dates', 'Type the client name and enter the 150-day start date. Tick Include 180-day extension if it applies.'),
      s('Choose the cycle', 'A popup lists one row per 30-day cycle: five for 150 days, six with the extension. Select Add note beside a cycle. The note is dated the first day of the cycle.'),
      s('Save and go on', 'Build the note and select Save note. Then select Go to cycle 2 for the next cycle, or Different client.'),
    ],
  },
  {
    id: 'reminders', section: 'Touchpoints', title: 'Respond to a reminder', audience: 'everyone', minutes: 1,
    steps: [
      s('Open Clients', 'Reminders from your manager appear when you open Clients.'),
      s('Choose an action', 'Select Complete now to log the touchpoint, This has been completed to close the reminder, or Remind me later to hide it for 4 hours. Use the arrows to move between reminders.'),
    ],
  },
  {
    id: 'reschedule', section: 'Touchpoints', title: 'Reschedule a visit', audience: 'everyone', minutes: 1,
    steps: [
      s('Find the visit', 'On My touchpoints, find the visit under This month.'),
      s('Reschedule', 'Select the calendar icon next to it and choose the new date.'),
    ],
  },

  // ---- Calendar
  {
    id: 'add-event', section: 'Calendar', title: 'Add an event', audience: 'everyone', minutes: 1,
    steps: [
      s('Select Add event', 'Open Calendar and select Add event.'),
      s('Enter the details', 'Add a title, type, client and time, then select Add event.'),
    ],
  },
  {
    id: 'calendar-touchpoint', section: 'Calendar', title: 'Record a touchpoint from the calendar', audience: 'everyone', minutes: 1,
    steps: [
      s('Select the touchpoint', 'On Calendar, select a client’s touchpoint. The touchpoint form opens with the client, the day and the suggested contact method filled in.'),
      s('Save it', 'Complete the form and save. The touchpoint is marked done. To move it instead, drag it to another day, or open the day and select Edit.'),
    ],
  },
  {
    id: 'calendar-scope', section: 'Calendar', title: 'See your caseload or all staff', audience: 'admins', minutes: 1,
    steps: [
      s('Choose whose calendar', 'At the top of Calendar, select My caseload for your own clients or All staff for everyone’s. Case managers always see only their own clients.'),
    ],
  },
  {
    id: 'calendar-link', section: 'Calendar', title: 'See your calendar on your phone', audience: 'everyone', minutes: 2,
    steps: [
      s('Open your account', 'Select Your account at the bottom of the left panel.'),
      s('Create your link', 'Select Create my calendar link and copy it into Google, Outlook or Apple Calendar.'),
    ],
  },

  // ---- Managing the team
  {
    id: 'team', section: 'Managing the team', title: 'Review team touchpoints', audience: 'admins', minutes: 2,
    steps: [
      s('Open Team touchpoints', 'Select Team touchpoints in the left panel.'),
      s('Choose whose cases', 'Switch between All cases and My cases at the top.'),
      s('Read the week', 'Logged this week lists every touchpoint recorded. Overdue is grouped by case manager.'),
    ],
  },
  {
    id: 'send-reminder', section: 'Managing the team', title: 'Send a touchpoint reminder', audience: 'admins', minutes: 1,
    steps: [
      s('Select Send a reminder', 'On Team touchpoints, select Send a reminder, or Remind next to an overdue client.'),
      s('Choose the case manager and clients', 'Select the case manager, tick the clients and add an optional note. Then select Send reminder.'),
    ],
  },
  {
    id: 'case-logs', section: 'Managing the team', title: 'Read weekly case logs', audience: 'admins', minutes: 1,
    steps: [
      s('Open a case manager', 'On Team touchpoints, select a name under Case managers to open this week’s log.'),
      s('Find past logs', 'Under Past case logs, choose the weeks and case managers, then select Find logs.'),
    ],
  },
  {
    id: 'staff-activity', section: 'Managing the team', title: 'Review staff activity', audience: 'admins', minutes: 2,
    steps: [
      s('Open Staff activity', 'Select Staff activity in the left panel.'),
      s('Choose a period', 'Choose a period up to Last 60 days. To pick exact dates, select Custom dates and set From and To within the last 60 days.'),
      s('Select a staff member', 'See their time by section and client, and a timeline of their activity.'),
      s('Filter the timeline', 'Choose Tasks, Changes, Pages viewed or All activity. Each task shows its start time, client, time spent and result.'),
    ],
  },
  {
    id: 'deactivate-staff', section: 'Managing the team', title: 'Deactivate or reactivate a staff account', audience: 'admins', minutes: 2,
    steps: [
      s('Open the staff member', 'In Staff activity, select the staff member.'),
      s('Select Deactivate account', 'Select Deactivate account, then confirm. They can no longer sign in and are hidden from staff lists. Their open clients become unassigned, so reassign them. Nothing is deleted.'),
      s('Reactivate an account', 'Open Advanced tools at the bottom of the left panel. Under Deactivated staff, select Reactivate next to their name.'),
    ],
  },
  {
    id: 'support-tickets', section: 'Managing the team', title: 'Answer support tickets', audience: 'admins', minutes: 2,
    steps: [
      s('Open Support tickets', 'Select Support tickets in the left panel. The number shows open tickets.'),
      s('Reply and update', 'Select a ticket. Select a screenshot to view it large, and use the arrows to see the others. Close it, write a reply and set the status to In progress, Resolved or Closed. To ask the staff member something, write the question and select Ask follow-up; the status becomes Action required until they answer.'),
      s('Format and add images', 'Use the buttons above the reply for bold, italics, bullet points and text colour. To add a picture, select Attach image, or paste or drag a screenshot into the reply. Point to it and select Draw to mark it up, then select Attach.'),
    ],
  },
  {
    id: 'text-size', section: 'Managing the team', title: 'Make the text larger for an account', audience: 'admins', minutes: 1,
    steps: [
      s('Open Advanced tools', 'Select Advanced tools at the bottom of the left panel.'),
      s('Choose the account and size', 'Under Text size, choose the account, then Large, Larger or Largest. Everything in the app gets bigger for that person, in the same layout. Standard sets it back.'),
    ],
  },

  // ---- Billing
  {
    id: 'to-bill', section: 'Billing', title: 'Find the claims to file', audience: 'admins', minutes: 2,
    steps: [
      s('Open To bill', 'Select Billing in the left panel. To bill is the first tab.'),
      s('Read the four lists', 'File before the deadline: the last day to bill is within 30 days. Ready to bill: the cycle has ended, with more than 30 days left. Coming up: the cycle is still running. Missed deadlines: the six-month window has closed, shown for reference.'),
      s('Find a client', 'Type a name, member ID or MCO in the filter box. Each list shows 7 rows at a time; use the arrows to see more.'),
      s('See a client’s cycles', 'Select a row to see every cycle for that client, with its service dates, last day to bill and status. Select Open billing details to file the cycle you need.'),
    ],
  },
  {
    id: 'file-claim', section: 'Billing', title: 'File a claim', audience: 'admins', minutes: 5,
    steps: [
      s('Choose the client', 'In To bill, select a client under “The following claims must be submitted this month”, or search for another client by name or member ID. You can also select Open billing details on a client’s row.'),
      s('Check eligibility', 'The Availity window opens on Eligibility and Benefits. Copy each box into Availity with the copy button beside it, then press Submit on the Availity page.'),
      s('Choose the cycle', 'Select Claims and Encounters, then select the cycle under Eligible billing cycles. Each shows its days left; a cycle past the six-month window cannot be chosen.'),
      s('Copy the claim', 'Copy each box into Availity. Check orange boxes first: a blank date of birth, member ID or address can be typed in here and is saved to the client. Choose the diagnosis code from the list, or Another code to type one. In Availity, press Continue, then submit the claim.'),
      s('Mark it billed', 'After Availity accepts the claim, select Mark cycle as billed. It saves today as the date billed and the control number as the claim number, and the claim moves to Filed claims. Select Save to client details to keep any changes without marking it billed.'),
      s('Answer the touchpoint question', 'Billing then asks whether the client’s touchpoints are entered. Select Yes, already entered, or No, add a touchpoint now to log one.'),
    ],
  },
  {
    id: 'record-payment', section: 'Billing', title: 'Record a payment or denial', audience: 'admins', minutes: 1,
    steps: [
      s('Open Filed claims', 'In Billing, select Filed claims. Choose All, Pending or Paid, or search by name or member ID.'),
      s('Record the outcome', 'Select Mark paid when the MCO pays. Select Denied to send the cycle back to To bill to file again.'),
      s('Correct a payment', 'If a claim was marked paid by mistake, select Not paid after all. It goes back to Pending.'),
    ],
  },
  {
    id: 'revenue', section: 'Billing', title: 'Check revenue', audience: 'superadmins', minutes: 2,
    steps: [
      s('Open Revenue', 'In Billing, select Revenue.'),
      s('Read the months', 'The cards show what was collected this month (claims marked paid) and what is waiting on the MCO (filed, not paid yet). By month covers two months back and three ahead, with billed against expected.'),
      s('Find lost and pending income', 'Select Analyze lost and pending income. Lost income is ended cycles never billed and now past the six-month deadline. Pending income is ended cycles not billed yet that can still be filed.'),
      s('See the cycles behind a total', 'Select a month to list its clients, then select Open cycle breakdown beside a client. Select Back to current revenue to return.'),
    ],
  },
  {
    id: 'client-billing', section: 'Billing', title: 'See one client’s billing', audience: 'superadmins', minutes: 1,
    steps: [
      s('Open the Billing tab', 'Open the client and select Billing.'),
      s('Read the cycles', 'Each cycle shows what is expected, submitted, collected, outstanding and past due, with the client’s phase, level of need and next due date.'),
    ],
  },
  {
    id: 'add-level-of-need', section: 'Billing', title: 'Add a level of need', audience: 'admins', minutes: 1,
    steps: [
      s('Find the client', 'Near the bottom of To bill, Add a level of need lists clients with an HSP approval start date but no level of need. Their billing cycles cannot be made until it is added.'),
      s('Choose and save', 'Choose Low or High and select Save. The client joins the lists above right away.'),
    ],
  },
  {
    id: 'confirm-extension', section: 'Billing', title: 'Confirm a 180-day extension', audience: 'admins', minutes: 1,
    steps: [
      s('Find the client', 'At the bottom of To bill, Confirm a 180-day extension lists clients whose 150-day authorization ends within 30 days.'),
      s('Record the answer', 'Enter the 180-day authorization number, then select the green ✓ if it was approved. Select the red ✗ if it was not approved.'),
    ],
  },
  {
    id: 'billing-profile', section: 'Billing', title: 'Check a client’s billing details', audience: 'admins', minutes: 2,
    steps: [
      s('Open the profile', 'In Add a level of need or Confirm a 180-day extension, select the person icon beside the client’s name.'),
      s('Edit the details', 'The profile shows the client’s contact details, authorizations and billing setup. Select Edit authorization details to change the authorization dates and numbers.'),
      s('Save', 'Select Save changes. If the details match another client, a message asks whether this client already exists: select Go to that client to check it, or No, keep the new client.'),
    ],
  },
  {
    id: 'agency-details', section: 'Billing', title: 'Enter the agency’s Availity details', audience: 'admins', minutes: 3,
    steps: [
      s('Open the agency details', 'In To bill, select Edit agency details at the top right. A message in the Availity window says when some are missing.'),
      s('Fill in and save', 'Enter the organization, provider name, NPI, EIN, specialty code, billing address, contact and payer names. Select Save Availity details. They fill the agency’s boxes on every claim.'),
    ],
  },
  {
    id: 'workbook', section: 'Billing', title: 'Use the Workbook', audience: 'admins', minutes: 3,
    steps: [
      s('Open the Workbook', 'Select Workbook in the left panel. Select Full screen for more room.'),
      s('Edit a cell', 'Select a cell and type. Grey cells are calculated.'),
      s('Add a row', 'Select Add row, beside the search box, to add a client.'),
      s('Arrange columns and rows', 'Drag a column heading by its dotted handle, or a row number, to move it. Drag an edge to resize. The layout is shared with your team.'),
      s('Sort and filter', 'Select Filter. Sort client names A–Z or Z–A, and choose a value under columns with only a few options, such as MCO.'),
      s('Use the tabs', 'Master lists every client. Pending approval, Approved and Closed show those clients. Billing tracker lists each client’s next claim, soonest deadline first. 2nd authorization lists lapsed authorizations (see Follow up a lapsed authorization).'),
      s('Add and rename tabs', 'Select + beside the tabs to add one. Right-click a tab to rename it, or to delete one you added. An added tab keeps its own search, MCO, filters and sort.'),
      s('Show and hide columns', 'Select Columns to bring back a removed column, or Reset column and row layout to start over. To remove a column, select Edit and then the X on its heading. Select Undo in the message to bring it back.'),
      s('Delete a client', 'Select Edit, then the trash icon on the client’s row, then Delete client. They are removed from the workbook, billing and the client list, and can be recovered for 30 days. Select Done editing when finished.'),
      s('Export', 'Select Download as Excel to save every tab.'),
    ],
  },
  {
    id: 'recover-client', section: 'Billing', title: 'Recover a deleted client', audience: 'admins', minutes: 1,
    steps: [
      s('Find the client', 'At the bottom of To bill, Recently deleted lists clients deleted in the last 30 days.'),
      s('Select Recover', 'Select Recover beside the client. They return to the client list, billing and the workbook.'),
    ],
  },
  {
    id: 'lapsed', section: 'Billing', title: 'Follow up a lapsed authorization', audience: 'admins', minutes: 2,
    steps: [
      s('Open 2nd authorization', 'Select Workbook in the left panel, then the 2nd authorization tab.'),
      s('Follow up', 'These authorizations ended over 14 days ago with no contact. Select Open client to check on them, or Close case.'),
      s('Restart the authorization', 'If the MCO approved a new authorization, select Restart authorization. See Restart an authorization after a gap.'),
    ],
  },
  {
    id: 'restart-authorization', section: 'Billing', title: 'Restart an authorization after a gap', audience: 'admins', minutes: 2,
    steps: [
      s('Select Restart authorization', 'On Clients, select the … button on the client’s row, then Restart authorization. It works for closed cases too and reopens them. It is also on the client’s Authorizations tab and the Workbook’s 2nd authorization tab.'),
      s('Choose what the MCO approved', 'Select 30-day, 150-day or 180-day. If you do not know yet, select Not decided.'),
      s('Do you have the start date?', 'Select Yes and enter the start date. The end date fills in from the type; change it if the approval says otherwise. Add the authorization number if you have it. Select Not yet if the approval has not arrived.'),
      s('Check and submit', 'Read what will happen, then select Submit. Earlier authorizations and billing stay on record. Billing and touchpoints start over from the new date, and touchpoints from the gap are cleared. Without a date, the client shows Restart pending until you add one. To leave without changing anything, select Cancel.'),
      s('File the forms', 'Under Forms on the client’s Overview, a list shows the forms this restart needs (a new IAT, LON and HSP for 30 days; an HSP for 150 days; a LON and HSP for 180 days) until each is filed.'),
    ],
  },
  {
    id: 'complete-restart', section: 'Billing', title: 'Add the start date to a pending restart', audience: 'admins', minutes: 1,
    steps: [
      s('Find the pending restart', 'A client waiting for a start date shows Restart pending. Select the … button on the client’s row, then Add start date, or Complete restart on the Authorizations tab.'),
      s('Enter the dates', 'Choose the type if it was not set, then enter the start date and the authorization number.'),
      s('Submit', 'Select Submit. Billing and touchpoints start from the new date.'),
    ],
  },
  {
    id: 'undo-restart', section: 'Billing', title: 'Undo a restart', audience: 'admins', minutes: 1,
    steps: [
      s('Open the client’s Authorizations', 'Open the client and select Authorizations. Select Undo restart beside the round, or in the Restart pending bar.'),
      s('Confirm', 'Read what will happen, then select Undo restart. The client goes back to the authorizations and dates from before the restart, and a case that was closed is closed again. Documents filed since are kept. Once a claim from the restart has been filed, it can no longer be undone.'),
    ],
  },
  {
    id: 'earlier-rounds', section: 'Clients', title: 'See authorizations from before a restart', audience: 'everyone', minutes: 1,
    steps: [
      s('Each restart is a new round', 'A client who was restarted shows Round 2 (or higher). Their screens show the current round; earlier rounds are hidden.'),
      s('Show earlier rounds', 'On Authorizations, select Show earlier rounds. On Forms, open Earlier rounds. On Billing, select Show earlier rounds.'),
      s('See it all in History', 'Select History. Case history lists every authorization, restart and round.'),
    ],
  },

  // ---- Getting started
  {
    id: 'sign-in', section: 'Getting started', title: 'Sign in', audience: 'everyone', minutes: 1,
    steps: [
      s('Enter your details', 'Enter your work email and password, then select Sign in.'),
      s('Forgot your password?', 'Select Forgot password? on the sign-in page.'),
      s('Reset it', 'Enter your email and select Send reset instructions. Open the link in the email to choose a new password.'),
    ],
  },
  {
    id: 'find-your-way', section: 'Getting started', title: 'Find your way around', audience: 'everyone', minutes: 1,
    steps: [
      s('Use the left panel', 'Clients, Blank forms, My touchpoints and Calendar hold your day-to-day work. Help guide is always here.'),
      s('Open your account', 'Select Your account at the bottom of the left panel to change your password, add a signature or link your calendar.'),
      s('Find help', 'Select Help in the bottom-right corner, or Help guide in the left panel. Ask how to do something, or pick a task, and select Show me. To contact support, select Contact support in Help.'),
    ],
  },
  {
    id: 'account', section: 'Getting started', title: 'Change your password', audience: 'everyone', minutes: 1,
    steps: [
      s('Open your account', 'Select Your account at the bottom of the left panel.'),
      s('Change your password', 'Enter a new password and select Change password.'),
    ],
  },
  {
    id: 'your-phone', section: 'Getting started', title: 'Add your phone number', audience: 'everyone', minutes: 1,
    steps: [
      s('Open your account', 'Select Your account at the bottom of the left panel.'),
      s('Enter your phone', 'Under Phone, enter your work number and select Save. Forms that ask for the case manager’s phone fill it in.'),
    ],
  },
  {
    id: 'support', section: 'Getting started', title: 'Get help from support', audience: 'everyone', minutes: 2,
    steps: [
      s('Open Help', 'Select Help in the bottom-right corner of any page, then Contact support.'),
      s('Describe the problem', 'Enter a short title, then describe what you were trying to do and what happened.'),
      s('Show the problem', 'Select Screenshot to circle the problem on the page, Record screen to record up to 3 minutes, or Attach file.'),
      s('Send it', 'Select Send to support. Your requests are listed by title under My requests, where replies also appear.'),
      s('Add an attachment or send as is', 'If nothing is attached, you are asked first. Select Yes, add an attachment to go back to your request, or No, send as is.'),
    ],
  },  {
    id: 'support-reply', section: 'Getting started', title: 'Read a reply from support', audience: 'everyone', minutes: 1,
    steps: [
      s('Read the message', 'When support replies, the message appears in the middle of the screen. Select the X when you have read it. To reply, select Help, then Contact support, then My requests.'),
      s('Answer a follow-up question', 'If support needs more information, the request shows Action required. Select Respond to follow-up, type your answer and select Send reply.'),
      s('Refresh when resolved', 'When your request is resolved, a green banner appears at the top. Select Refresh so the page shows the latest version.'),
    ],
  },

];

export const shotFor = (guide: Guide, step: number) => `/help/${guide.id}-${step + 1}.jpg`;
