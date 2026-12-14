// The Billing page: three buttons and one list.
//
//   Bill now             billing periods that have ended and are not billed,
//                        closest last day to bill first
//   Waiting for payment  billed, not paid yet
//   Paid this month      paid in the current month
//
// A member's name opens their Billing tab, where the same periods are listed
// with the member's billing details. Bill opens the claim sheet.
//
// Two smaller lists sit under the tiles:
//   Missed deadlines   ended, never billed, and the last day to bill has
//                      passed. Only for finding a submission that was made
//                      but never recorded: these claims cannot be filed now.
//   Dates to correct   a period with an impossible date (src/lib/dateSanity.ts),
//                      kept visible until its authorization is fixed.
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { BillingClient } from '@/hooks/useBilling';
import { daysToFinalDeadline, todayAgency, type BillingCycle } from '@/lib/billing';
import { usDate } from '@/lib/availity';
import { claimStatus, cycleDateProblem, deniedPatch, lastDayToBill, paidPatch, unpaidPatch } from '@/lib/claims';
import { DATE_FIELD_LABEL, enteredDateProblem } from '@/lib/dateSanity';
import { ClaimSheet, type ClaimRequest } from '@/components/billing/ClaimSheet';

type View = 'bill' | 'waiting' | 'paid' | 'missed' | 'dates';
export type BillingListView = View;

const PAGE = 10;
const money = (n: number) => `$${n.toLocaleString('en-US')}`;

interface Row {
  cycle: BillingCycle;
  client: BillingClient;
}

/** Paid records today as the payment date. */
export const PaidButton: React.FC<{ disabled?: boolean; onSave: (date: string) => void }> = ({ disabled, onSave }) => (
  <Button size="sm" disabled={disabled} className="bg-green-700 text-white hover:bg-green-800" onClick={() => onSave(todayAgency())}>
    Paid
  </Button>
);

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
  const location = useLocation();
  const askedView = (location.state as { billingView?: View } | null)?.billingView;
  const [view, setView] = useState<View>(askedView ?? 'bill');
  useEffect(() => {
    if (askedView) setView(askedView);
  }, [askedView]);
  const [recording, setRecording] = useState<{ id: string; date: string } | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [sheet, setSheet] = useState<ClaimRequest | null>(null);
  const claims = useClaimWriter(updateCycle);
  const today = todayAgency();
  const month = today.slice(0, 7);

  const lists = useMemo(() => {
    const byId = new Map(clients.map((c) => [c.id, c]));
    const out: Record<View, Row[]> = { bill: [], waiting: [], paid: [], missed: [], dates: [] };
    for (const cycle of cycles) {
      const client = byId.get(cycle.client_id);
      if (!client || client.deleted_at) continue;
      const status = claimStatus(cycle, today);
      if (status === 'not_billed' && client.status === 'active') out.bill.push({ cycle, client });
      else if (status === 'billed') out.waiting.push({ cycle, client });
      else if (status === 'paid' && (cycle.paid_date ?? '').startsWith(month)) out.paid.push({ cycle, client });
      else if (status === 'missed' && client.status === 'active') out.missed.push({ cycle, client });
      else if (status === 'date_error' && client.status === 'active') out.dates.push({ cycle, client });
    }
    // The most recent misses first: those are the likeliest to be found.
    out.missed.sort((a, b) => lastDayToBill(b.cycle).localeCompare(lastDayToBill(a.cycle)));
    out.dates.sort((a, b) => a.client.last_name.localeCompare(b.client.last_name) || (a.cycle.cycle_number ?? 0) - (b.cycle.cycle_number ?? 0));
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
  const openAuthorizations = (id: string) => navigate('/', { state: { view: 'clients', clientId: id, tab: 'authorizations' } });

  /** A claim that was submitted but never recorded: record it as billed. */
  const recordSubmission = async (cycle: BillingCycle, date: string) => {
    const problem =
      !date ? 'Enter the date the claim was submitted.'
      : enteredDateProblem({ submitted_date: date })
      ?? (date > today ? 'The submission date cannot be in the future.'
      : date < cycle.cycle_start ? 'The submission date is before the billing period started.'
      : null);
    if (problem) {
      toast.error(problem);
      return;
    }
    try {
      await updateCycle(cycle.id, { billing_status: 'Submitted', submitted_date: date });
      setRecording(null);
      toast.success('Submission recorded. The claim is in Waiting for payment.');
    } catch (err) {
      toast.error('Could not save', { description: (err as { message?: string } | null)?.message ?? String(err) });
    }
  };

  const extraLists: { key: View; label: string }[] = [
    { key: 'missed', label: 'Missed deadlines' },
    { key: 'dates', label: 'Dates to correct' },
  ];
  const listTitle = view === 'missed' ? 'Missed deadlines' : view === 'dates' ? 'Dates to correct' : tiles.find((t) => t.key === view)?.label;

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

      <div className="flex flex-wrap gap-2">
        {extraLists.map((l) => (
          <Button
            key={l.key}
            size="sm"
            variant={view === l.key ? 'default' : 'outline'}
            aria-pressed={view === l.key}
            data-billing-list={l.key}
            onClick={() => setView(l.key)}
          >
            {l.label} ({lists[l.key].length})
          </Button>
        ))}
      </div>

      <Card className="overflow-hidden" data-claim-list={view}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="text-lg font-semibold">{listTitle}</h2>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search name or member ID" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {view === 'bill' ? 'Nothing to bill.'
              : view === 'waiting' ? 'No claims are waiting for payment.'
              : view === 'missed' ? 'No missed deadlines.'
              : view === 'dates' ? 'No dates to correct.'
              : 'No payments this month.'}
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
                    {view === 'bill' || view === 'missed' ? 'Last day to bill'
                      : view === 'dates' ? 'Date to correct'
                      : view === 'waiting' ? 'Date billed' : 'Payment date'}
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
                        ) : view === 'missed' ? (
                          <>
                            {usDate(lastDayToBill(cycle))}
                            <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">
                              {Math.abs(days)} days past
                            </span>
                          </>
                        ) : view === 'dates' ? (
                          (() => {
                            const problem = cycleDateProblem(cycle, today);
                            return problem ? (
                              <span className="rounded bg-orange-100 px-1.5 py-0.5 text-xs font-medium text-orange-900">
                                {DATE_FIELD_LABEL[problem.field]} {usDate(problem.value)}
                              </span>
                            ) : null;
                          })()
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
                        {view === 'missed' && (
                          recording?.id === cycle.id ? (
                            <span className="inline-flex items-center gap-2">
                              <Input
                                type="date"
                                aria-label="Date submitted"
                                className="h-8 w-[150px]"
                                max={today}
                                value={recording.date}
                                onChange={(e) => setRecording({ id: cycle.id, date: e.target.value })}
                              />
                              <Button size="sm" onClick={() => void recordSubmission(cycle, recording.date)}>Save</Button>
                              <Button size="sm" variant="ghost" onClick={() => setRecording(null)}>Cancel</Button>
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              title="Use only if the claim was submitted and the submission was not recorded"
                              onClick={() => setRecording({ id: cycle.id, date: '' })}
                            >
                              Record submission
                            </Button>
                          )
                        )}
                        {view === 'dates' && (
                          <Button size="sm" variant="outline" onClick={() => openAuthorizations(client.id)}>
                            Open authorizations
                          </Button>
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
