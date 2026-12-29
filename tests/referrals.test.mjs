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

test('Referrals sits above Blank forms in the sidebar', () => {
  const src = readFileSync('src/components/Sidebar.tsx', 'utf8');
  const referrals = src.indexOf('label="Referrals"');
  assert.ok(referrals > 0 && referrals < src.indexOf('label="Blank forms"'));
});
