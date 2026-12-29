// Billing → client → Availity, step by step for the client's MCO
// (src/lib/mcoRoutes.ts):
//
// 1. Eligibility, optional and never a block on the claim: Horizon and
//    Wellpoint are checked here through Availity's API; Aetna on the Availity
//    portal and UnitedHealthcare on its own portal, then marked as checked.
// 2. Claim: no MCO takes claims through the API, so the website makes the
//    837P file (src/lib/claimFile837.ts) for Availity's file mailbox. With
//    the mailbox connected (src/lib/availityMailbox.ts) Send claim puts it
//    there and sets the billing period to Submitted. Without it, or as a
//    fallback, the file is downloaded and uploaded in Availity by hand, then
//    Mark as billed (the panel's) sets the billing period to Submitted.
// 3. Claim status: Horizon, Wellpoint and Aetna here; UnitedHealthcare on its
//    own portal.
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { todayAgency, type BillingCycle } from '@/lib/billing';
import {
  patientControlNumber, usDate,
  type AvailityClient, type AvailityGender, type AvailityProviderSettings, type BillableCycle, type Relationship,
} from '@/lib/availity';
import {
  COVERAGE_LABEL, MODE_LABEL, claimRequest, coverageRequest, statusForPeriod, statusSearchRequest,
  summarizeCoverage, summarizeStatus,
  type AvailityMode, type ClaimStatusItem, type CoverageSummary,
} from '@/lib/availityApi';
import { claimFile837, parseAddress } from '@/lib/claimFile837';
import { PORTAL, routeFor } from '@/lib/mcoRoutes';
import { canSend, mailboxStatus, mailboxWarning, sendClaimFile, type MailboxStatus } from '@/lib/availityMailbox';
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
  /** The panel's Mark as billed: saves Submitted, today and the claim number. */
  markBilled?: () => Promise<void> | void;
  marking?: boolean;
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
  const [fileMade, setFileMade] = useState<{ fileName: string; control: string } | null>(null);
  const [checkedOutside, setCheckedOutside] = useState<string | null>(null);
  const [status, setStatus] = useState<{ items: ClaimStatusItem[]; messages: string[]; pending: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [mailbox, setMailbox] = useState<MailboxStatus | null>(null);
  const [scenario, setScenario] = useState<Record<string, string>>({
    coverageSubmit: '200_success', statusResult: '200_success',
  });

  useEffect(() => { availityMode().then(setMode); }, []);
  useEffect(() => { if (page === 'claim') mailboxStatus().then(setMailbox); }, [page]);
  const sendable = canSend(mailbox);
  useEffect(() => { setCoverage(null); setFileMade(null); setStatus(null); setMissing([]); setCheckedOutside(null); }, [client.member_id, selected?.cycle.id, page]);

  const route = routeFor(client.insurance);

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
  const address = parseAddress(client.address);

  /** Everything the claim file still needs, on top of the claim request's own list. */
  const fileMissing = (): string[] => {
    const out = [...(built?.missing ?? [])];
    if (!route) out.push(client.insurance ? `Claim route for ${client.insurance}` : 'MCO on the client record');
    if (!address) out.push('Client address as street, city, state and ZIP');
    if (relationship !== 'Self') out.push('A client who is not the subscriber needs a paper or portal claim');
    return out;
  };

  /** The claim file, or null with the missing list shown. */
  const buildFile = () => {
    if (!selected) return null;
    const need = fileMissing();
    setMissing(need);
    if (need.length || !built?.body || !route || !address) return null;
    const file = claimFile837({
      claim: built.body, payerName: route.payerName, subscriberAddress: address,
      usage: mailbox?.mode === 'test' ? 'T' : 'P',
    });
    return { file, control: built.body.claim.claimInformation.controlNumber };
  };

  const sendClaim = async () => {
    setConfirming(false);
    const made = buildFile();
    if (!made) return;
    setBusy(true);
    try {
      await sendClaimFile(made.file.fileName, made.file.text);
      setFileMade({ fileName: made.file.fileName, control: made.control });
      // In the test mailbox no payer gets the claim, so the period stays as it is.
      if (mailbox?.mode === 'live') {
        toast.success('Claim sent to Availity');
        await props.markBilled?.();
      } else {
        toast.success('Test claim sent to the Availity test mailbox');
      }
    } catch (err) {
      toast.error('The claim was not sent', { description: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  };

  const makeFile = () => {
    const made = buildFile();
    if (!made) return;
    const { file } = made;
    const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url; a.download = file.fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFileMade({ fileName: file.fileName, control: made.control });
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

  const portal = (r: 'availity' | 'uhc') => (
    <Button asChild variant="outline">
      <a href={PORTAL[r].url} target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />{PORTAL[r].label}</a>
    </Button>
  );
  const submitted = selected?.cycle.billing_status === 'Submitted';

  return (
    <Card className="space-y-3 border-blue-200 bg-blue-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{page === 'eligibility' ? 'Eligibility' : 'Claim'}</h3>
        {mode && route?.eligibility === 'api' && page === 'eligibility' && (
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">{MODE_LABEL[mode]}</span>
        )}
      </div>

      {page === 'eligibility' && !route && (
        <p className="text-sm">{client.insurance ? `No eligibility route for ${client.insurance}.` : 'No MCO on the client record.'}</p>
      )}

      {page === 'eligibility' && route?.eligibility === 'api' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={checkEligibility} disabled={busy}>{busy ? 'Checking…' : 'Check eligibility'}</Button>
          {test && <TestAnswer action="coverageSubmit" label="Test answer" value={scenario.coverageSubmit} onChange={(v) => setScenario({ ...scenario, coverageSubmit: v })} />}
        </div>
      )}

      {page === 'eligibility' && route && route.eligibility !== 'api' && (
        <div className="flex flex-wrap items-center gap-3">
          {portal(route.eligibility)}
          <Button variant="secondary" onClick={() => setCheckedOutside(todayAgency())} disabled={!!checkedOutside}>
            {checkedOutside ? `Checked ${usDate(checkedOutside)}` : 'Mark as checked'}
          </Button>
        </div>
      )}

      {page === 'claim' && selected && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {sendable && (
              <Button onClick={() => setConfirming(true)} disabled={busy || submitted}>
                {busy ? 'Sending…' : mailbox?.mode === 'test' ? 'Send test claim' : 'Send claim'}
              </Button>
            )}
            <Button
              variant={sendable ? 'outline' : 'default'}
              onClick={makeFile}
              disabled={busy || submitted}
              title="Upload it in Availity under Send and Receive EDI Files"
            >
              Download claim file
            </Button>
            {!submitted && !sendable && props.markBilled && (
              <Button variant="secondary" onClick={() => props.markBilled?.()} disabled={busy || props.marking}>
                {props.marking ? 'Saving…' : 'Mark as billed'}
              </Button>
            )}
            {submitted && <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">Submitted</span>}
          </div>
          {mailboxWarning(mailbox) && <p role="alert" className="text-sm text-amber-900">{mailboxWarning(mailbox)}</p>}
          {fileMade && <p className="text-sm">{sendable ? 'Sent' : 'Downloaded'} {fileMade.fileName}</p>}
          <div className="flex flex-wrap items-center gap-3 border-t pt-3">
            {route?.claimStatus === 'api' && <Button variant="outline" onClick={checkStatus} disabled={busy}>Check claim status</Button>}
            {route && route.claimStatus !== 'api' && portal(route.claimStatus)}
            {test && route?.claimStatus === 'api' && <TestAnswer action="statusResult" label="Status test answer" value={scenario.statusResult} onChange={(v) => setScenario({ ...scenario, statusResult: v })} />}
          </div>
        </div>
      )}

      {!!missing.length && (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Missing</p>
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
          <DialogHeader>
            <DialogTitle>{mailbox?.mode === 'test' ? 'Send this test claim?' : 'Send this claim to Availity?'}</DialogTitle>
          </DialogHeader>
          {selected && built?.body && (
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Client</dt><dd>{client.first_name} {client.last_name}</dd>
              <dt className="text-muted-foreground">MCO</dt><dd>{client.insurance}</dd>
              <dt className="text-muted-foreground">Service dates</dt><dd>{usDate(selected.cycle.cycle_start)} to {usDate(selected.cycle.cycle_end)}</dd>
              <dt className="text-muted-foreground">Claim number</dt><dd>{built.body.claim.claimInformation.controlNumber}</dd>
            </dl>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button onClick={sendClaim}>{mailbox?.mode === 'test' ? 'Send test claim' : 'Send claim'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
