// Billing → client → Availity: send the eligibility check and the claim
// straight to Availity's API, and read the claim's status back.
//
// The request is built from the same boxes the copy panel shows
// (src/lib/availityApi.ts). Only a claim Availity received while the function
// is live marks the billing period as billed; test data and the sandbox never
// change a billing period.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { todayAgency, type BillingCycle } from '@/lib/billing';
import {
  patientControlNumber, usDate,
  type AvailityClient, type AvailityGender, type AvailityProviderSettings, type BillableCycle, type Relationship,
} from '@/lib/availity';
import {
  COVERAGE_LABEL, MODE_LABEL, SUBMISSION_LABEL, claimRequest, coverageRequest, statusForPeriod, statusSearchRequest,
  summarizeCoverage, summarizeStatus, summarizeSubmission,
  type AvailityMode, type ClaimStatusItem, type CoverageSummary, type SubmissionSummary,
} from '@/lib/availityApi';
import { TEST_SCENARIOS, availityMode, callAvaility, untilReady, type AvailityAction } from '@/lib/availityClient';

interface Props {
  page: 'eligibility' | 'claim';
  client: AvailityClient;
  settings: AvailityProviderSettings;
  gender: AvailityGender;
  relationship: Relationship;
  selected: BillableCycle | null;
  diagnosisCode: string;
  updateCycle: (id: string, patch: Partial<BillingCycle>) => Promise<void>;
  onBilled?: () => void;
}

const usd = (n: number | null) => (n === null ? '--' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' }));

const TONE: Record<string, string> = {
  active: 'border-green-300 bg-green-50 text-green-900',
  received: 'border-green-300 bg-green-50 text-green-900',
  inactive: 'border-red-300 bg-red-50 text-red-900',
  duplicate: 'border-red-300 bg-red-50 text-red-900',
  rejected: 'border-red-300 bg-red-50 text-red-900',
  not_found: 'border-red-300 bg-red-50 text-red-900',
};
const tone = (state: string) => TONE[state] ?? 'border-amber-300 bg-amber-50 text-amber-900';

/** In test-data mode, a picker for which of Availity's test answers to ask for. */
function TestAnswer({ action, label, value, onChange }: { action: AvailityAction; label: string; value: string; onChange: (v: string) => void }) {
  const list = TEST_SCENARIOS[action] ?? [];
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="font-medium">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 w-52"><SelectValue /></SelectTrigger>
        <SelectContent>{list.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

export function AvailitySend(props: Props) {
  const { page, client, settings, gender, relationship, selected, diagnosisCode } = props;
  const [mode, setMode] = useState<AvailityMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [coverage, setCoverage] = useState<CoverageSummary | null>(null);
  const [submission, setSubmission] = useState<SubmissionSummary | null>(null);
  const [status, setStatus] = useState<{ items: ClaimStatusItem[]; messages: string[]; pending: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [scenario, setScenario] = useState<Record<string, string>>({
    coverageSubmit: '200_success', claimSubmit: '200_professional_claim', statusResult: '200_success',
  });

  useEffect(() => { availityMode().then(setMode); }, []);
  useEffect(() => { setCoverage(null); setSubmission(null); setStatus(null); setMissing([]); }, [client.member_id, selected?.cycle.id, page]);

  const test = mode === 'demo';
  const pick = (a: string) => (test ? scenario[a] : undefined);
  const fail = (err: unknown) => toast.error('Availity did not answer', { description: err instanceof Error ? err.message : String(err) });

  const checkEligibility = async () => {
    const built = coverageRequest({ client, settings, gender, relationship });
    setMissing(built.missing);
    if (!built.body) return;
    setBusy(true); setCoverage(null);
    try {
      let reply = await callAvaility('coverageSubmit', { body: built.body, scenario: pick('coverageSubmit') });
      let summary = summarizeCoverage(reply.status, reply.body, client.member_id);
      if (summary.state === 'pending' && summary.identifier) {
        const id = summary.identifier;
        reply = await untilReady(() => callAvaility('coverageGet', { params: { identifier: id }, scenario: test ? '200_success' : undefined }));
        summary = summarizeCoverage(reply.status, reply.body, client.member_id);
      }
      setCoverage(summary);
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const built = selected ? claimRequest({ client, settings, gender, relationship, selected, diagnosisCode }) : null;

  const sendClaim = async () => {
    setConfirming(false);
    if (!selected || !built?.body) return;
    setBusy(true); setSubmission(null);
    try {
      const reply = await callAvaility('claimSubmit', { body: built.body, scenario: pick('claimSubmit') });
      const result = summarizeSubmission(reply.status, reply.body);
      setSubmission(result);
      if (result.state !== 'received') return;
      if (reply.mode !== 'standard') {
        toast.message(`${MODE_LABEL[reply.mode]}: the billing period was not changed.`);
        return;
      }
      await props.updateCycle(selected.cycle.id, {
        billing_status: 'Submitted',
        submitted_date: todayAgency(),
        claim_number: selected.cycle.claim_number || patientControlNumber(client) || null,
      });
      // Kept once the availity_transaction_id column exists (supabase/migrations/20261228200707_availity.sql).
      if (result.transactionId) {
        await supabase.from('billing_cycles').update({ availity_transaction_id: result.transactionId } as never).eq('id', selected.cycle.id)
          .then(() => undefined, () => undefined);
      }
      toast.success('Claim sent to Availity');
      props.onBilled?.();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const checkStatus = async () => {
    if (!selected) return;
    const req = statusSearchRequest({ client, settings, fromDate: selected.cycle.cycle_start, toDate: selected.cycle.cycle_end });
    setMissing(req.missing);
    if (!req.body) return;
    setBusy(true); setStatus(null);
    try {
      const first = await callAvaility('statusSearch', { body: req.body, scenario: test ? '202_accepted' : undefined });
      let s = summarizeStatus(first.status, first.body);
      if (s.pending && s.identifier) {
        const id = s.identifier;
        const reply = await untilReady(() => callAvaility('statusResult', { params: { identifier: id }, scenario: pick('statusResult') }));
        s = summarizeStatus(reply.status, reply.body);
      }
      // Test data answers for its own dates, so every item is shown there.
      const items = test ? s.items : statusForPeriod(s.items, selected.cycle.cycle_start, selected.cycle.cycle_end);
      setStatus({ items, messages: s.expired ? ['The search expired. Check again.'] : s.messages, pending: s.pending });
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  return (
    <Card className="space-y-3 border-blue-200 bg-blue-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Send to Availity</h3>
        {mode && <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">{MODE_LABEL[mode]}</span>}
      </div>

      {page === 'eligibility' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={checkEligibility} disabled={busy}>{busy ? 'Checking…' : 'Check eligibility'}</Button>
          {test && <TestAnswer action="coverageSubmit" label="Test answer" value={scenario.coverageSubmit} onChange={(v) => setScenario({ ...scenario, coverageSubmit: v })} />}
        </div>
      )}

      {page === 'claim' && selected && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => { setMissing(built?.missing ?? []); if (built?.body) setConfirming(true); }}
            disabled={busy || selected.cycle.billing_status === 'Submitted'}>
            Send claim
          </Button>
          <Button variant="outline" onClick={checkStatus} disabled={busy}>Check claim status</Button>
          {test && <TestAnswer action="claimSubmit" label="Claim test answer" value={scenario.claimSubmit} onChange={(v) => setScenario({ ...scenario, claimSubmit: v })} />}
          {test && <TestAnswer action="statusResult" label="Status test answer" value={scenario.statusResult} onChange={(v) => setScenario({ ...scenario, statusResult: v })} />}
        </div>
      )}

      {!!missing.length && (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Missing before this can be sent</p>
          <ul className="mt-1 list-disc pl-5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      {coverage && (
        <div className={`rounded-md border p-3 text-sm ${tone(coverage.state)}`}>
          <p className="font-semibold">{COVERAGE_LABEL[coverage.state]}{coverage.payerName ? ` · ${coverage.payerName}` : ''}</p>
          {coverage.plans.map((p, i) => (
            <p key={i}>{p.status}{p.description ? ` · ${p.description}` : ''}{p.start ? ` · from ${usDate(p.start)}` : ''}{p.end ? ` to ${usDate(p.end)}` : ''}</p>
          ))}
          {coverage.memberIdChanged && <p>The payer lists member ID {coverage.memberIdChanged}.</p>}
          {coverage.messages.map((m) => <p key={m}>{m}</p>)}
        </div>
      )}

      {submission && (
        <div className={`rounded-md border p-3 text-sm ${tone(submission.state)}`}>
          <p className="font-semibold">{SUBMISSION_LABEL[submission.state]}</p>
          {submission.transactionId && <p>Transaction ID {submission.transactionId}</p>}
          {submission.messages.map((m) => <p key={m}>{m}</p>)}
        </div>
      )}

      {status && (
        <div className="rounded-md border bg-white p-3 text-sm">
          {status.pending && <p>The payer has not answered yet. Check again later.</p>}
          {!status.pending && !status.items.length && !status.messages.length && <p>The payer has no claim for these dates.</p>}
          {status.messages.map((m) => <p key={m} className="text-red-700">{m}</p>)}
          {status.items.map((i, n) => (
            <p key={n}>
              <b>{i.status}</b>
              {i.claimNumber ? ` · Claim ${i.claimNumber}` : ''}
              {i.fromDate ? ` · ${usDate(i.fromDate)}${i.toDate && i.toDate !== i.fromDate ? ` to ${usDate(i.toDate)}` : ''}` : ''}
              {` · Billed ${usd(i.billed)} · Paid ${usd(i.paid)}`}
            </p>
          ))}
        </div>
      )}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader><DialogTitle>Send this claim to Availity?</DialogTitle></DialogHeader>
          {selected && built?.body && (
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Client</dt><dd>{client.first_name} {client.last_name}</dd>
              <dt className="text-muted-foreground">Payer ID</dt><dd>{built.body.payerIdentifier}</dd>
              <dt className="text-muted-foreground">Service dates</dt><dd>{usDate(selected.cycle.cycle_start)} to {usDate(selected.cycle.cycle_end)}</dd>
              <dt className="text-muted-foreground">Charge</dt><dd>{usd(Number(built.body.claim.claimInformation.serviceLines[0].amount))}</dd>
              <dt className="text-muted-foreground">Control number</dt><dd>{built.body.claim.claimInformation.controlNumber}</dd>
              <dt className="text-muted-foreground">Mode</dt><dd>{mode ? MODE_LABEL[mode] : '--'}</dd>
            </dl>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button onClick={sendClaim}>Send claim</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
