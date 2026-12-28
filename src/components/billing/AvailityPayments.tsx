// Payments → Get from Availity: find a payer's payment (835) through
// Availity's remittance API and load it into the same review as an uploaded
// remittance PDF. Nothing is written to a billing period here.
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MCO_OPTIONS, todayAgency } from '@/lib/billing';
import { loadAvailitySettings, type AvailityProviderSettings } from '@/lib/availity';
import {
  MODE_LABEL, checkSearchRequest, errorMessages, payerIdFor, remittanceFromCheck, summarizeCheckSearch,
  type AvailityMode, type CheckListItem,
} from '@/lib/availityApi';
import { TEST_SCENARIOS, availityMode, callAvaility } from '@/lib/availityClient';
import type { Remittance } from '@/lib/remittance/read';

const ALL = '__all__';
const usd = (n: number | null) => (n === null ? '--' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
const us = (iso: string | null) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '--');

/** Ninety days back: one quarter of payments. */
function quarterAgo(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 90);
  return d.toISOString().slice(0, 10);
}

export function AvailityPayments({ onLoad }: { onLoad: (r: Remittance) => void }) {
  const today = todayAgency();
  const [settings, setSettings] = useState<AvailityProviderSettings | null>(null);
  const [mode, setMode] = useState<AvailityMode | null>(null);
  const [from, setFrom] = useState(quarterAgo(today));
  const [to, setTo] = useState(today);
  const [mco, setMco] = useState<string>(ALL);
  const [checkNumber, setCheckNumber] = useState('');
  const [scenario, setScenario] = useState(TEST_SCENARIOS.checkSearch![0].id);
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<CheckListItem[] | null>(null);
  const [messages, setMessages] = useState<string[]>([]);

  useEffect(() => {
    loadAvailitySettings().then(setSettings);
    availityMode().then(setMode);
  }, []);

  if (!settings) return null;

  const search = async () => {
    const payerIdentifier = mco === ALL ? undefined : payerIdFor(settings, mco);
    const built = checkSearchRequest({ settings, from, to, payerIdentifier, checkNumber });
    if (mco !== ALL && !payerIdentifier) built.missing.push(`Availity payer ID for ${mco}`);
    if (built.missing.length) { setMessages(built.missing.map((m) => `Missing: ${m}`)); setChecks(null); return; }
    setBusy(true); setMessages([]);
    try {
      const reply = await callAvaility('checkSearch', { body: built.body, scenario: mode === 'demo' ? scenario : undefined });
      const s = summarizeCheckSearch(reply.status, reply.body);
      setChecks(s.checks);
      setMessages(s.messages);
    } catch (err) {
      setMessages([err instanceof Error ? err.message : String(err)]);
    } finally {
      setBusy(false);
    }
  };

  const load = async (c: CheckListItem) => {
    const payerIdentifier = mco === ALL ? undefined : payerIdFor(settings, mco);
    const built = checkSearchRequest({ settings, from, to, payerIdentifier, checkNumber: c.checkNumber });
    if (!built.body) return;
    setBusy(true); setMessages([]);
    try {
      const reply = await callAvaility('checkDetails', { body: built.body, scenario: mode === 'demo' ? '200_success' : undefined });
      if (reply.status !== 200) { setMessages(errorMessages(reply.body)); return; }
      onLoad(remittanceFromCheck(reply.body));
    } catch (err) {
      setMessages([err instanceof Error ? err.message : String(err)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Get from Availity</h3>
        {mode && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">{MODE_LABEL[mode]}</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-5">
        <div className="space-y-1">
          <Label htmlFor="remit-from" className="text-xs">Paid from</Label>
          <Input id="remit-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="remit-to" className="text-xs">Paid to</Label>
          <Input id="remit-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">MCO</Label>
          <Select value={mco} onValueChange={setMco}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All MCOs</SelectItem>
              {MCO_OPTIONS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="remit-number" className="text-xs">Payment number</Label>
          <Input id="remit-number" value={checkNumber} placeholder="Optional" onChange={(e) => setCheckNumber(e.target.value)} />
        </div>
        <div className="flex items-end">
          <Button className="w-full" onClick={search} disabled={busy}>{busy ? 'Searching…' : 'Find payments'}</Button>
        </div>
      </div>
      {mode === 'demo' && (
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium">Test answer</span>
          <Select value={scenario} onValueChange={setScenario}>
            <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TEST_SCENARIOS.checkSearch!.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {messages.map((m) => <p key={m} className="text-sm text-red-700">{m}</p>)}
      {checks && !checks.length && !messages.length && <p className="text-sm text-muted-foreground">No payments in these dates.</p>}
      {!!checks?.length && (
        <div className="divide-y rounded-md border">
          {checks.map((c) => (
            <div key={`${c.checkNumber}-${c.checkDate}`} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
              <span>
                <b>{c.payerName ?? 'Payer'}</b> · {us(c.checkDate)} · {c.checkNumber} · {usd(c.amount)}
                {c.claimCount !== null && <span className="text-muted-foreground"> · {c.claimCount} claims</span>}
              </span>
              <Button size="sm" variant="outline" onClick={() => load(c)} disabled={busy}>Review</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
