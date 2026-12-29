// Payments: review a payer's remittance against the billing periods.
//
// This version is a read-only preview. The PDF is read in the browser and kept
// in memory; nothing is uploaded, stored or written to a billing period. Billing
// confirms each line by hand, and confirming stops while the paid lines do not
// add up to the payment. Saving reviews waits on the tables in
// docs/proposals/NOT-APPLIED-payment-remittances.sql.
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileDropZone } from '@/components/FileDropZone';
import { AvailityPayments } from '@/components/billing/AvailityPayments';
import { AvailityMailboxFiles } from '@/components/billing/AvailityMailboxFiles';
import type { BillingClient } from '@/hooks/useBilling';
import type { BillingCycle } from '@/lib/billing';
import { allLines, reconcile, type Cents, type RemitClaim, type RemitLine, type Remittance } from '@/lib/remittance/read';
import {
  FOLLOW_UPS, FOLLOW_UP_LABEL, OUTCOMES, OUTCOME_LABEL, confirmBlockers, isAdjusted, matchRemittance, suggestOutcome,
  type FollowUp, type LineMatch, type MatchCycle, type Outcome,
} from '@/lib/remittance/match';

const money = (c: Cents) =>
  c === null ? '--' : (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const day = (iso: string | null) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '--');
const period = (c: MatchCycle) => `Period ${c.cycle_number}, ${day(c.cycle_start)} to ${day(c.cycle_end)}`;

const OUTCOME_TONE: Record<Outcome, string> = {
  paid: 'bg-green-100 text-green-800',
  partial: 'bg-amber-100 text-amber-900',
  no_payment: 'bg-red-100 text-red-800',
  unmatched: 'bg-slate-100 text-slate-700',
};

interface Decision {
  outcome?: Outcome;
  cycleId: string | null;
  reason: string;
  followUp: FollowUp | null;
  followUpNote: string;
  confirmed: boolean;
}

export function PaymentsTab({ clients, cycles }: { clients: BillingClient[]; cycles: BillingCycle[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfRemit, setRemit] = useState<Remittance | null>(null);
  // A payment loaded from Availity's remittance API instead of a PDF.
  const [apiRemit, setApiRemit] = useState<Remittance | null>(null);
  const remit = apiRemit ?? pdfRemit;
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});

  useEffect(() => {
    if (!file) { setRemit(null); setFileUrl(null); setDecisions({}); setError(null); return; }
    setApiRemit(null);
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    let stale = false;
    setReading(true); setError(null);
    (async () => {
      try {
        const { readRemittancePdf } = await import('@/lib/remittance/pdf');
        const r = await readRemittancePdf(await file.arrayBuffer());
        if (!stale) setRemit(r);
      } catch {
        if (!stale) setError('This PDF could not be read.');
      } finally {
        if (!stale) setReading(false);
      }
    })();
    return () => { stale = true; URL.revokeObjectURL(url); };
  }, [file]);

  const matches = useMemo(
    () => (remit ? matchRemittance(remit, clients, cycles as MatchCycle[]) : new Map<string, LineMatch>()),
    [remit, clients, cycles],
  );
  const totals = useMemo(() => (remit ? reconcile(remit) : null), [remit]);
  const lines = useMemo(() => (remit ? allLines(remit) : []), [remit]);

  // Start each line from what the remittance suggests. Nothing is confirmed until a person presses Confirm.
  useEffect(() => {
    if (!remit) return;
    const next: Record<string, Decision> = {};
    for (const l of allLines(remit)) {
      const m = matches.get(l.id)!;
      next[l.id] = { outcome: suggestOutcome(l, m), cycleId: m.cycle?.id ?? null, reason: '', followUp: null, followUpNote: '', confirmed: false };
    }
    setDecisions(next);
  }, [remit, matches]);

  const set = (id: string, patch: Partial<Decision>) => setDecisions((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const counts = useMemo(() => {
    const ms = [...matches.values()];
    return {
      lines: lines.length,
      matched: ms.filter((m) => m.state === 'matched').length,
      choice: ms.filter((m) => m.state === 'needs_choice').length,
      unmatched: ms.filter((m) => m.state === 'unmatched').length,
      confirmed: Object.values(decisions).filter((d) => d.confirmed).length,
      followUps: lines.filter(isAdjusted).length,
    };
  }, [matches, lines, decisions]);

  return <div className="space-y-4">
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Payment review</h2>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">Preview only. Nothing is saved.</span>
      </div>
      <FileDropZone id="remittance-file" file={file} onChange={setFile} accept="application/pdf,.pdf" label="Upload remittance PDF" />
      <AvailityPayments onLoad={(r) => { setFile(null); setApiRemit(r); }} />
      <AvailityMailboxFiles onLoad={(r) => { setFile(null); setApiRemit(r); }} />
      {reading && <p className="text-sm text-muted-foreground">Reading the remittance…</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </Card>

    {remit && totals && <>
      <Card className="p-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-6">
          <Field label="Payer" value={remit.payer ?? '--'} />
          <Field label="Payment date" value={day(remit.paymentDate)} />
          <Field label="Payment number" value={remit.paymentNumber ?? '--'} />
          <Field label="Payment amount" value={money(remit.paymentAmount)} />
          <Field label="Paid lines" value={money(totals.linesPaid)} />
          <Field label="Difference" value={totals.difference === null ? '--' : money(totals.difference)} tone={totals.balanced ? 'text-green-700' : 'text-red-700'} />
        </dl>
        {!totals.balanced && <div role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>The paid lines total {money(totals.linesPaid)} and the payment is {money(remit.paymentAmount)}
            {totals.totalPaid !== null && totals.totalPaid !== remit.paymentAmount ? `, with ${money(totals.totalPaid)} as the total paid` : ''}.
            Resolve the difference before confirming lines.</span>
        </div>}
        {remit.problems.map((p) => <p key={p} className="mt-2 text-sm text-red-700">{p}</p>)}
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <Count label="Claims" n={remit.claims.length} />
          <Count label="Service lines" n={counts.lines} />
          <Count label="Matched" n={counts.matched} />
          <Count label="Needs a choice" n={counts.choice} tone="bg-amber-100 text-amber-900" />
          <Count label="Unmatched" n={counts.unmatched} tone="bg-slate-200 text-slate-800" />
          <Count label="Adjusted" n={counts.followUps} />
          <Count label="Confirmed" n={counts.confirmed} tone="bg-green-100 text-green-800" />
        </div>
      </Card>

      {remit.claims.map((c) => <ClaimCard key={c.index} claim={c} remit={remit} matches={matches} decisions={decisions}
        set={set} balanced={totals.balanced} fileUrl={fileUrl} />)}
    </>}
  </div>;
}

const Field = ({ label, value, tone }: { label: string; value: string; tone?: string }) => <div>
  <dt className="text-xs text-muted-foreground">{label}</dt>
  <dd className={`font-medium ${tone ?? ''}`}>{value}</dd>
</div>;

const Count = ({ label, n, tone }: { label: string; n: number; tone?: string }) =>
  <span className={`rounded-full px-2.5 py-0.5 font-medium ${tone ?? 'bg-muted text-muted-foreground'}`}>{label} {n}</span>;

function ClaimCard({ claim, remit, matches, decisions, set, balanced, fileUrl }: {
  claim: RemitClaim; remit: Remittance; matches: Map<string, LineMatch>; decisions: Record<string, Decision>;
  set: (id: string, p: Partial<Decision>) => void; balanced: boolean; fileUrl: string | null;
}) {
  const first = claim.lines[0] ? matches.get(claim.lines[0].id) : undefined;
  const client = first?.client;
  return <Card className="overflow-hidden">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b bg-muted/40 px-4 py-2.5 text-sm">
      <span><span className="text-muted-foreground">Claim </span><span className="font-medium">{claim.claimNumber ?? '--'}</span>{claim.claimType && <span className="text-muted-foreground"> / {claim.claimType}</span>}</span>
      <span><span className="text-muted-foreground">Member ID </span><span className="font-medium">{claim.memberId ?? '--'}</span></span>
      <span><span className="text-muted-foreground">Client </span><span className="font-medium">{client ? `${client.first_name} ${client.last_name}` : 'No match'}</span></span>
      <span><span className="text-muted-foreground">Name on remittance </span>{claim.printedName ?? '--'}</span>
      <span className="ml-auto"><span className="text-muted-foreground">Subtotal paid </span><span className="font-medium">{money(claim.subtotalPaid)}</span></span>
      {fileUrl && <a className="inline-flex items-center gap-1 text-primary hover:underline" href={`${fileUrl}#page=${claim.page}`} target="_blank" rel="noreferrer">
        Page {claim.page}<ExternalLink className="h-3.5 w-3.5" /></a>}
    </div>
    {claim.problems.map((p) => <p key={p} className="px-4 pt-2 text-sm text-red-700">{p}</p>)}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1040px] table-fixed text-sm">
        <colgroup>
          <col className="w-[200px]" /><col className="w-[90px]" /><col className="w-[95px]" /><col className="w-[90px]" />
          <col className="w-[100px]" /><col /><col className="w-[240px]" /><col className="w-[130px]" />
        </colgroup>
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">Service period</th>
            <th className="px-2 py-2 text-right font-medium">Charged</th>
            <th className="px-2 py-2 text-right font-medium">Adjusted</th>
            <th className="px-2 py-2 text-right font-medium">Paid</th>
            <th className="px-2 py-2 font-medium">Codes</th>
            <th className="px-2 py-2 font-medium">Billing period</th>
            <th className="px-2 py-2 font-medium">Outcome</th>
            <th className="px-4 py-2 font-medium"><span className="sr-only">Confirm</span></th>
          </tr>
        </thead>
        <tbody>
          {claim.lines.map((l) => <LineRows key={l.id} line={l} remit={remit} match={matches.get(l.id)!} d={decisions[l.id]}
            set={(p) => set(l.id, p)} balanced={balanced} fileUrl={fileUrl} />)}
        </tbody>
      </table>
    </div>
  </Card>;
}

function LineRows({ line, remit, match, d, set, balanced, fileUrl }: {
  line: RemitLine; remit: Remittance; match: LineMatch; d: Decision | undefined;
  set: (p: Partial<Decision>) => void; balanced: boolean; fileUrl: string | null;
}) {
  if (!d) return null;
  const suggested = suggestOutcome(line, match);
  const blockers = confirmBlockers(d, suggested, balanced);
  const adjusted = (line.claimAdjustment ?? 0) + (line.providerAdjustment ?? 0);
  const codes = [...line.reasonCodes, ...line.remarkCodes];
  const choices = match.cycle ? [match.cycle] : match.candidates;
  const locked = d.confirmed;
  const flags = [...line.problems, ...match.flags];
  return <>
    <tr className="border-t align-top">
      <td className="whitespace-nowrap px-4 py-2.5">
        {day(line.serviceStart)} to {day(line.serviceEnd)}
        {line.confidence === 'low' && <span className="ml-2 rounded bg-orange-100 px-1.5 py-0.5 text-xs font-medium text-orange-900">Check reading</span>}
        {fileUrl && line.page !== remit.claims[line.claimIndex].page && <a className="ml-2 text-xs text-primary hover:underline" href={`${fileUrl}#page=${line.page}`} target="_blank" rel="noreferrer">Page {line.page}</a>}
      </td>
      <td className="px-2 py-2.5 text-right tabular-nums">{money(line.charged)}</td>
      <td className="px-2 py-2.5 text-right tabular-nums">{adjusted ? money(adjusted) : '--'}</td>
      <td className="px-2 py-2.5 text-right font-medium tabular-nums">{money(line.paid)}</td>
      <td className="px-2 py-2.5">
        {codes.length ? <span className="whitespace-nowrap font-medium">{codes.join(', ')}</span> : '--'}
      </td>
      <td className="px-2 py-2.5">
        {match.state === 'matched' || locked
          ? <span>{choices.find((c) => c.id === d.cycleId) ? period(choices.find((c) => c.id === d.cycleId)!) : 'None'}</span>
          : choices.length
            ? <Select value={d.cycleId ?? undefined} onValueChange={(v) => set({ cycleId: v })}>
                <SelectTrigger className="h-8 w-full max-w-[300px]" aria-label="Billing period"><SelectValue placeholder="Choose billing period" /></SelectTrigger>
                <SelectContent>{choices.map((c) => <SelectItem key={c.id} value={c.id}>{period(c)}</SelectItem>)}</SelectContent>
              </Select>
            : <span className="text-muted-foreground">None</span>}
      </td>
      <td className="px-2 py-2.5">
        {locked
          ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${OUTCOME_TONE[d.outcome!]}`}>{OUTCOME_LABEL[d.outcome!]}</span>
          : <Select value={d.outcome} onValueChange={(v) => set({ outcome: v as Outcome })}>
              <SelectTrigger className="h-8 w-[220px] max-w-full" aria-label="Outcome"><SelectValue placeholder="Choose outcome" /></SelectTrigger>
              <SelectContent>{OUTCOMES.map((o) => <SelectItem key={o} value={o}>{OUTCOME_LABEL[o]}</SelectItem>)}</SelectContent>
            </Select>}
      </td>
      <td className="px-4 py-2.5 text-right">
        {locked
          ? <Button size="sm" variant="ghost" onClick={() => set({ confirmed: false })}><Undo2 className="mr-1.5 h-4 w-4" />Undo</Button>
          : <Button size="sm" disabled={blockers.length > 0} title={blockers.join(' ') || undefined} onClick={() => set({ confirmed: true })}>
              <Check className="mr-1.5 h-4 w-4" />Confirm</Button>}
      </td>
    </tr>
    {(flags.length > 0 || codes.length > 0 || !locked && (d.outcome !== 'paid' || d.outcome !== suggested) || isAdjusted(line)) && <tr className="align-top">
      <td colSpan={8} className="px-4 pb-3">
        <div className="flex flex-wrap items-start gap-3">
          {codes.length > 0 && <ul className="min-w-[260px] flex-1 space-y-0.5 text-xs text-muted-foreground">
            {codes.map((c) => <li key={c}><span className="font-semibold text-foreground">{c}</span>{remit.codes[c] ? ` ${remit.codes[c]}` : ''}</li>)}
          </ul>}
          {flags.length > 0 && <ul className="min-w-[220px] flex-1 space-y-0.5 text-xs text-amber-900">
            {flags.map((f) => <li key={f} className="flex items-start gap-1"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{f}</li>)}
          </ul>}
          {(d.outcome !== 'paid' || d.outcome !== suggested || d.reason) && <Input className="h-8 w-[280px]" aria-label="Reason" placeholder="Reason"
            value={d.reason} disabled={locked} onChange={(e) => set({ reason: e.target.value })} />}
          {isAdjusted(line) && <>
            <Select value={d.followUp ?? undefined} onValueChange={(v) => set({ followUp: v as FollowUp })} disabled={locked}>
              <SelectTrigger className="h-8 w-[200px]" aria-label="Follow-up"><SelectValue placeholder="Follow-up" /></SelectTrigger>
              <SelectContent>{FOLLOW_UPS.map((f) => <SelectItem key={f} value={f}>{FOLLOW_UP_LABEL[f]}</SelectItem>)}</SelectContent>
            </Select>
            <Input className="h-8 w-[280px]" aria-label="Follow-up note" placeholder="Follow-up note" value={d.followUpNote}
              disabled={locked} onChange={(e) => set({ followUpNote: e.target.value })} />
          </>}
        </div>
      </td>
    </tr>}
  </>;
}
