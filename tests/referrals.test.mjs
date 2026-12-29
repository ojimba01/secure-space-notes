// Referrals stay out of the client area until their intake starts.
//
// A referral is a client waiting for their intake call
// (intake_call_status = 'awaiting'). Shade asked for them to live only on the
// Referrals page, because many never answer and would crowd every staff
// member's Clients list, calendar, touchpoints and billing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `export * from './src/lib/referrals';`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('only a client waiting for the intake call is a referral', () => {
  assert.equal(mod.isReferral({ intake_call_status: 'awaiting' }), true);
  assert.equal(mod.isReferral({ intake_call_status: 'reached' }), false);
  assert.equal(mod.isReferral({ intake_call_status: null }), false);
  assert.equal(mod.isReferral({}), false);
});

test('the filter keeps clients with no intake call status', () => {
  // neq alone drops nulls in PostgREST, and most clients have no status.
  assert.match(mod.NOT_REFERRAL_FILTER, /intake_call_status\.is\.null/);
  assert.match(mod.NOT_REFERRAL_FILTER, /intake_call_status\.neq\.awaiting/);
});

const LISTS = [
  'src/lib/touchpoints.ts',
  'src/hooks/useBilling.ts',
  'src/components/billing/workbook/BillingWorkbook.tsx',
  'src/lib/adminDashboard.ts',
  'src/hooks/useMyCompliance.ts',
  'src/hooks/useSuperadminCompliance.ts',
  'src/hooks/useAdminSetupQueues.ts',
  'src/hooks/useCaseManagers.ts',
  'src/hooks/useTrainingStatus.ts',
  'src/components/CaseManagerCalendar.tsx',
  'src/components/AddTouchpointDialog.tsx',
  'src/components/AddCalendarEventDialog.tsx',
  'src/components/EditCalendarEventDialog.tsx',
  'src/components/forms/ChooseClientDialog.tsx',
  'src/components/forms/TemplateFillDialog.tsx',
  'src/components/forms/UploadFormDialog.tsx',
  'src/pages/ClinicalNotes.tsx',
];

for (const file of LISTS) {
  test(`${file} leaves referrals out`, () => {
    assert.match(readFileSync(file, 'utf8'), /\.or\(NOT_REFERRAL_FILTER\)/);
  });
}

test('the Clients page no longer lists referrals', () => {
  const src = readFileSync('src/components/ClientManagement.tsx', 'utf8');
  assert.doesNotMatch(src, /AwaitingIntakeCalls/);
  assert.match(src, /intake_call_status !== 'awaiting'/);
});

test('Referrals sits right after Clients in the sidebar', () => {
  const src = readFileSync('src/components/Sidebar.tsx', 'utf8');
  const lines = src.split('\n');
  const clients = lines.findIndex((l) => l.includes('<NavItem icon={Users} label="Clients"'));
  assert.match(lines[clients + 1], /label="Referrals"/);
});

test('a referral moves to Clients only once the case manager says the member answered', () => {
  const src = readFileSync('src/components/intakeCalls/IntakeCallsPage.tsx', 'utf8');
  // Start intake on a referral does not mark the member reached.
  const start = src.slice(src.indexOf('const start = async'), src.indexOf('const intakeClosed'));
  assert.match(start, /answerCheck\.current = r/);
  assert.doesNotMatch(start, /markIntakeCallReached/);
  assert.match(src, /Answered, move to Clients/);
  assert.match(src, /No answer, keep in Referrals/);
});

test('the tracker counts referrals by case manager', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const s = mod.summarizeReferrals(
    [
      { managerId: 'a', since: '2026-12-28T12:00:00Z', attempts: 0 },
      { managerId: 'a', since: '2026-12-20T12:00:00Z', attempts: 3 },
      { managerId: null, since: '2026-12-25T12:00:00Z', attempts: 1 },
    ],
    ['a', 'b'],
    ['b'],
    now,
  );
  const a = s.rows.find((r) => r.managerId === 'a');
  assert.deepEqual(
    { referrals: a.referrals, needsFirstCall: a.needsFirstCall, noAnswer: a.noAnswer, attempts: a.attempts, movedToClients: a.movedToClients },
    { referrals: 2, needsFirstCall: 1, noAnswer: 1, attempts: 3, movedToClients: 1 },
  );
  assert.equal(s.rows.at(-1).managerId, null, 'Unassigned comes last');
  assert.equal(s.total.referrals, 3);
  assert.equal(s.total.closed, 1);
  assert.equal(s.oldestDays, 9);
});

test('a completed intake asks to confirm the move, and stays in Referrals on No', () => {
  const src = readFileSync('src/components/intakeCalls/IntakeCallsPage.tsx', 'utf8');
  assert.match(src, /saved === 'completed' && answerCheck\.current\) \{\s*\/\/[^\n]*\n\s*setConfirmMove/);
  assert.match(src, /No, keep in Referrals/);
  assert.match(src, /Yes, move to Clients/);
  // Referrals are every awaiting row, completed intakes included.
  assert.match(src, /const isReferralRow = \(r: IntakeListRow\) => r\.referral;/);
});

test('admins can reopen a closed referral, and a client can go back to Referrals', () => {
  assert.match(readFileSync('src/components/intakeCalls/IntakeCallsPage.tsx', 'utf8'), /reopenReferral\(c\.id\)/);
  assert.match(readFileSync('src/components/ClientDetails.tsx', 'utf8'), /Move to Referrals/);
});
