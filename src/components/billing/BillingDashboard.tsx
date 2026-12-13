// The Billing page: three buttons and one list.
//
//   Bill now             billing periods that have ended and are not billed,
//                        closest last day to bill first
//   Waiting for payment  billed, not paid yet
//   Paid this month      paid in the current month
//
// A member's name opens their Billing tab, where the same periods are listed
// with the member's billing details. Bill opens the claim sheet. Periods past
// their last day to bill are left out: nothing can be done about them.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { BillingClient } from '@/hooks/useBilling';
import { daysToFinalDeadline, todayAgency, type BillingCycle } from '@/lib/billing';
import { usDate } from '@/lib/availity';
import { claimStatus, deniedPatch, lastDayToBill, paidPatch, unpaidPatch } from '@/lib/claims';
import { ClaimSheet, type ClaimRequest } from '@/components/billing/ClaimSheet';

type View = 'bill' | 'waiting' | 'paid';

const PAGE = 10;
const money = (n: number) => `$${n.toLocaleString('en-US')}`;

interface Row {
  cycle: BillingCycle;
  client: BillingClient;
}

/** Paid asks for the day the payment came in; today unless changed. */
export const PaidButton: React.FC<{ disabled?: boolean; onSave: (date: string) => void }> = ({ disabled, onSave }) => {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayAgency());
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDate(todayAgency());
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" disabled={disabled} className="bg-green-700 text-white hover:bg-green-800">
          Paid
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 space-y-2">
        <label htmlFor="paid-date" className="block text-sm font-medium">
          Payment date
        </label>
        <Input id="paid-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Button
          size="sm"
          className="w-full"
          disabled={!date}
          onClick={() => {
            setOpen(false);
            onSave(date);
          }}
        >
          Save
        </Button>
      </PopoverContent>
    </Popover>
  );
};

/** Writes a claim change and says what happened. */
export function useClaimWriter(updateCycle: (id: string, patch: Partial<BillingCycle>) => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const write = async (cycle: BillingCycle, patch: Partial<BillingCycle>, done: string) => {
    setBusy(cycle.id);
    try {
      await updateCycle(cycle.id, patch);
      toast.success(done);
    } catch (err) {
      toast.error('Could not save', { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };
  return {
    busy,
    paid: (c: BillingCycle, date: string) => write(c, paidPatch(c, date), 'Marked as paid'),
    denied: (c: BillingCycle) => write(c, deniedPatch, 'Marked as denied. It is back in Bill now.'),
    undoPaid: (c: BillingCycle) => write(c, unpaidPatch, 'Moved back to Waiting for payment'),
  };
}

export const BillingDashboard: React.FC<{
  clients: BillingClient[];
  cycles: BillingCycle[];
  updateCycle: (id: string, patch: Partial<BillingCycle>) => Promise<void>;
}> = ({ clients, cycles, updateCycle }) => {
  const navigate = useNavigate();
  const [view, setView] = useState<View>('bill');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [sheet, setSheet] = useState<ClaimRequest | null>(null);
  const claims = useClaimWriter(updateCycle);
  const today = todayAgency();
  const month = today.slice(0, 7);

  const lists = useMemo(() => {
    const byId = new Map(clients.map((c) => [c.id, c]));
    const out: Record<View, Row[]> = { bill: [], waiting: [], paid: [] };
    for (const cycle of cycles) {
      const client = byId.get(cycle.client_id);
      if (!client || client.deleted_at) continue;
      const status = claimStatus(cycle, today);
      if (status === 'not_billed' && client.status === 'active') out.bill.push({ cycle, client });
      else if (status === 'billed') out.waiting.push({ cycle, client });
      else if (status === 'paid' && (cycle.paid_date ?? '').startsWith(month)) out.paid.push({ cycle, client });
    }
    out.bill.sort((a, b) => lastDayToBill(a.cycle).localeCompare(lastDayToBill(b.cycle)));
    out.waiting.sort((a, b) => (a.cycle.submitted_date ?? '').localeCompare(b.cycle.submitted_date ?? ''));
    out.paid.sort((a, b) => (b.cycle.paid_date ?? '').localeCompare(a.cycle.paid_date ?? ''));
    return out;
  }, [clients, cycles, today, month]);

  useEffect(() => setPage(0), [view, query]);

  const q = query.trim().toLowerCase();
  const rows = lists[view].filter(
    (r) => !q || `${r.client.first_name} ${r.client.last_name} ${r.client.member_id ?? ''}`.toLowerCase().includes(q),
  );
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const total = (list: Row[]) => list.reduce((s, r) => s + (r.cycle.billed_amount ?? 0), 0);

  const tiles: { key: View; label: string; tone: string }[] = [
    { key: 'bill', label: 'Bill now', tone: 'bg-amber-500' },
    { key: 'waiting', label: 'Waiting for payment', tone: 'bg-blue-600' },
    { key: 'paid', label: 'Paid this month', tone: 'bg-green-600' },
  ];

  const openMember = (id: string) => navigate('/', { state: { view: 'clients', clientId: id, tab: 'billing' } });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={view === t.key}
            onClick={() => setView(t.key)}
            className={`rounded-xl border p-4 text-left transition-all ${
              view === t.key ? 'border-primary bg-card shadow-md ring-2 ring-primary/30' : 'bg-card hover:border-primary/40'
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className={`h-2 w-2 rounded-full ${t.tone}`} />
              {t.label}
            </span>
            <span className="mt-1 block text-3xl font-semibold tabular-nums">{lists[t.key].length}</span>
            <span className="text-sm text-muted-foreground">{money(total(lists[t.key]))}</span>
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="text-lg font-semibold">{tiles.find((t) => t.key === view)?.label}</h2>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search name or member ID" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {view === 'bill' ? 'Nothing to bill.' : view === 'waiting' ? 'No claims are waiting for payment.' : 'No payments this month.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-2">Member</th>
                  <th className="px-4 py-2">MCO</th>
                  <th className="px-4 py-2">Billing period</th>
                  <th className="px-4 py-2">
                    {view === 'bill' ? 'Last day to bill' : view === 'waiting' ? 'Date billed' : 'Payment date'}
                  </th>
                  <th className="px-4 py-2">Amount</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map(({ cycle, client }) => {
                  const days = daysToFinalDeadline(cycle, today);
                  return (
                    <tr key={cycle.id} className="border-t">
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          data-claim-member
                          className="font-semibold text-primary underline-offset-2 hover:underline"
                          onClick={() => openMember(client.id)}
                        >
                          {client.first_name} {client.last_name}
                        </button>
                        <span className="block text-xs text-muted-foreground">{client.member_id ?? 'No member ID'}</span>
                      </td>
                      <td className="px-4 py-2.5">{client.insurance ?? '—'}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                        {usDate(cycle.cycle_start)} – {usDate(cycle.cycle_end)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                        {view === 'bill' ? (
                          <>
                            {usDate(lastDayToBill(cycle))}
                            <span
                              className={`ml-2 rounded px-1.5 py-0.5 text-xs font-medium ${
                                days <= 30 ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {days === 0 ? 'Today' : `${days} days left`}
                            </span>
                          </>
                        ) : view === 'waiting' ? (
                          usDate(cycle.submitted_date ?? '')
                        ) : (
                          usDate(cycle.paid_date ?? '')
                        )}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{money(cycle.billed_amount ?? 0)}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {view === 'bill' && (
                          <Button size="sm" data-claim-bill onClick={() => setSheet({ clientId: client.id, cycleId: cycle.id })}>
                            Bill
                          </Button>
                        )}
                        {view === 'waiting' && (
                          <span className="inline-flex gap-2">
                            <PaidButton disabled={claims.busy === cycle.id} onSave={(d) => claims.paid(cycle, d)} />
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-red-300 text-red-700 hover:bg-red-50"
                              disabled={claims.busy === cycle.id}
                              onClick={() => claims.denied(cycle)}
                            >
                              Denied
                            </Button>
                          </span>
                        )}
                        {view === 'paid' && (
                          <Button size="sm" variant="ghost" disabled={claims.busy === cycle.id} onClick={() => claims.undoPaid(cycle)}>
                            Undo
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > PAGE && (
          <div className="flex items-center justify-between gap-3 border-t px-4 py-2 text-sm text-muted-foreground">
            <span>
              {page * PAGE + 1}–{Math.min(rows.length, (page + 1) * PAGE)} of {rows.length}
            </span>
            <span className="flex items-center gap-2">
              <Button size="sm" variant="outline" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="outline" aria-label="Next page" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </span>
          </div>
        )}
      </Card>

      <ClaimSheet clients={clients} cycles={cycles} updateCycle={updateCycle} request={sheet} onClose={() => setSheet(null)} />
    </div>
  );
};
