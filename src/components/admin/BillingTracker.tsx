import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { todayAgency } from '@/lib/compliance';
import { hasCycleEnded, rateForLevel, type BillingCycle } from '@/lib/billing';
import { authorizationFor, loadAvailitySettings, PROCEDURE_CODE, usDate } from '@/lib/availity';
import type { ClientAuthorization } from '@/lib/authorizations';

interface TrackerClient {
  id: string;
  first_name: string;
  last_name: string;
  member_id: string | null;
  date_of_birth: string | null;
  diagnosis_code: string | null;
  level_of_need: string | null;
}

type Status = 'not_billed' | 'pending' | 'paid';

interface Row {
  cycle: BillingCycle;
  client: TrackerClient;
  authNumber: string | null;
  modifier: string;
  fee: number | null;
  status: Status;
}

const STATUS_LABEL: Record<Status, string> = {
  not_billed: 'Not billed',
  pending: 'Pending payment',
  paid: 'Paid',
};

const STATUS_TONE: Record<Status, string> = {
  not_billed: 'bg-slate-100 text-slate-700',
  pending: 'bg-amber-100 text-amber-900',
  paid: 'bg-green-100 text-green-800',
};

const PAGE = 10;

const money = (n: number | null) => (n === null ? '—' : `$${n.toLocaleString()}`);

function statusOf(c: BillingCycle): Status {
  if (c.payment_status === 'Paid') return 'paid';
  if (c.billing_status === 'Submitted') return 'pending';
  return 'not_billed';
}

/** A button that asks for a date before it records the claim as billed or paid. */
const DateAction: React.FC<{
  label: string;
  field: string;
  disabled: boolean;
  variant?: 'default' | 'outline';
  onSave: (date: string) => void;
}> = ({ label, field, disabled, variant = 'default', onSave }) => {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayAgency());
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setDate(todayAgency()); }}>
      <PopoverTrigger asChild>
        <Button size="sm" variant={variant} disabled={disabled} className="h-7 px-3">
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 space-y-2">
        <label className="block text-xs font-medium">{field}</label>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Button
          size="sm"
          className="w-full"
          disabled={!date}
          onClick={() => { setOpen(false); onSave(date); }}
        >
          Save
        </Button>
      </PopoverContent>
    </Popover>
  );
};

/**
 * One row per finished billing period: what was billed, when, and whether it
 * has been paid. Shares billing_cycles with the Billing page, so marking a
 * claim billed or paid here shows there too.
 */
export const BillingTracker: React.FC = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState<'all' | Status>('not_billed');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [clientsRes, cyclesRes, authsRes, settings] = await Promise.all([
      supabase
        .from('clients')
        .select('id,first_name,last_name,member_id,date_of_birth,diagnosis_code,level_of_need,deleted_at'),
      supabase.from('billing_cycles').select('*').eq('is_active', true),
      supabase.from('client_authorizations').select('*').neq('status', 'cancelled'),
      loadAvailitySettings(),
    ]);
    if (clientsRes.error) throw clientsRes.error;
    if (cyclesRes.error) throw cyclesRes.error;
    if (authsRes.error) throw authsRes.error;

    const clients = new Map(
      ((clientsRes.data ?? []) as (TrackerClient & { deleted_at: string | null })[])
        .filter((c) => !c.deleted_at)
        .map((c) => [c.id, c]),
    );
    const authsByClient = new Map<string, ClientAuthorization[]>();
    for (const a of (authsRes.data ?? []) as unknown as ClientAuthorization[]) {
      const list = authsByClient.get(a.client_id) ?? [];
      list.push(a);
      authsByClient.set(a.client_id, list);
    }
    const today = todayAgency();
    const next: Row[] = [];
    for (const cycle of (cyclesRes.data ?? []) as unknown as BillingCycle[]) {
      const client = clients.get(cycle.client_id);
      if (!client || !hasCycleEnded(cycle, today)) continue;
      const auth = authorizationFor(authsByClient.get(cycle.client_id) ?? [], cycle.cycle_start);
      next.push({
        cycle,
        client,
        authNumber: auth?.authorization_number ?? null,
        modifier: auth?.billing_modifier?.trim() || settings.defaultModifier || '',
        fee: cycle.billed_amount ?? rateForLevel(client.level_of_need),
        status: statusOf(cycle),
      });
    }
    // Newest billing period first; within a period, by last name.
    next.sort(
      (a, b) =>
        b.cycle.cycle_start.localeCompare(a.cycle.cycle_start) ||
        a.client.last_name.localeCompare(b.client.last_name),
    );
    setRows(next);
  }, []);

  useEffect(() => {
    load()
      .catch((err) =>
        toast({ title: 'Could not load billing', description: err.message, variant: 'destructive' }),
      )
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const save = async (row: Row, patch: Partial<BillingCycle>, done: string) => {
    setBusy(row.cycle.id);
    try {
      const { error } = await supabase
        .from('billing_cycles')
        .update(patch as never)
        .eq('id', row.cycle.id);
      if (error) throw error;
      await load();
      toast({ title: done });
    } catch (err: any) {
      toast({ title: 'Could not save', description: err.message, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const bill = (row: Row, date: string) =>
    save(
      row,
      {
        billing_status: 'Submitted',
        submitted_date: date,
        billed_amount: row.cycle.billed_amount ?? row.fee,
      },
      'Marked billed',
    );

  const paid = (row: Row, date: string) =>
    save(
      row,
      {
        payment_status: 'Paid',
        paid_date: date,
        paid_amount: row.cycle.billed_amount ?? row.fee ?? 0,
      },
      'Marked paid',
    );

  const undo = (row: Row) =>
    row.status === 'paid'
      ? save(row, { payment_status: 'Unpaid', paid_date: null, paid_amount: 0 }, 'Payment removed')
      : save(row, { billing_status: 'Not Billed', submitted_date: null }, 'Billing removed');

  const counts = useMemo(() => {
    const c = { all: rows.length, not_billed: 0, pending: 0, paid: 0 };
    for (const r of rows) c[r.status] += 1;
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (show === 'all' || r.status === show) &&
        (!q ||
          `${r.client.first_name} ${r.client.last_name}`.toLowerCase().includes(q) ||
          (r.client.member_id ?? '').toLowerCase().includes(q) ||
          (r.authNumber ?? '').toLowerCase().includes(q)),
    );
  }, [rows, show, query]);

  useEffect(() => setPage(0), [show, query]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const pageRows = shown.slice(page * PAGE, page * PAGE + PAGE);

  const tabs: { key: 'all' | Status; label: string }[] = [
    { key: 'not_billed', label: 'Not billed' },
    { key: 'pending', label: 'Pending payment' },
    { key: 'paid', label: 'Paid' },
    { key: 'all', label: 'All' },
  ];

  return (
    <Card data-tutorial="billing-tracker">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-lg">Billing</CardTitle>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, member ID or auth #"
          className="h-8 w-64"
        />
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <Button
              key={t.key}
              size="sm"
              variant={show === t.key ? 'default' : 'outline'}
              className="h-7"
              onClick={() => setShow(t.key)}
            >
              {t.label} ({counts[t.key]})
            </Button>
          ))}
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No claims.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-2 py-2">Auth #</th>
                  <th className="whitespace-nowrap px-2 py-2">Member ID</th>
                  <th className="whitespace-nowrap px-2 py-2">Member name</th>
                  <th className="whitespace-nowrap px-2 py-2">DOB</th>
                  <th className="whitespace-nowrap px-2 py-2">Diagnosis code</th>
                  <th className="whitespace-nowrap px-2 py-2">Unit fee</th>
                  <th className="whitespace-nowrap px-2 py-2">HCPCS code</th>
                  <th className="whitespace-nowrap px-2 py-2">Modifier</th>
                  <th className="whitespace-nowrap px-2 py-2">Billing period</th>
                  <th className="whitespace-nowrap px-2 py-2">Date billed</th>
                  <th className="whitespace-nowrap px-2 py-2">Payment status</th>
                  <th className="whitespace-nowrap px-2 py-2">Payment date</th>
                  <th className="sticky right-0 bg-muted px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {pageRows.map((r) => (
                  <tr key={r.cycle.id}>
                    <td className="whitespace-nowrap px-2 py-2">{r.authNumber || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2">{r.client.member_id || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2 font-medium">
                      {r.client.first_name} {r.client.last_name}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                      {usDate(r.client.date_of_birth) || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">{r.client.diagnosis_code || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">{money(r.fee)}</td>
                    <td className="whitespace-nowrap px-2 py-2">{PROCEDURE_CODE}</td>
                    <td className="whitespace-nowrap px-2 py-2">{r.modifier || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                      {usDate(r.cycle.cycle_start)}<br />{usDate(r.cycle.cycle_end)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                      {usDate(r.cycle.submitted_date) || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_TONE[r.status]}`}>
                        {STATUS_LABEL[r.status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                      {r.status === 'paid' ? usDate(r.cycle.paid_date) || '—' : '—'}
                    </td>
                    <td className="sticky right-0 whitespace-nowrap bg-background px-2 py-2 text-right">
                      <span className="inline-flex items-center gap-1">
                        {r.status === 'not_billed' && (
                          <DateAction
                            label="Bill"
                            field="Date billed"
                            disabled={busy === r.cycle.id}
                            onSave={(d) => bill(r, d)}
                          />
                        )}
                        {r.status === 'pending' && (
                          <DateAction
                            label="Paid"
                            field="Payment date"
                            disabled={busy === r.cycle.id}
                            onSave={(d) => paid(r, d)}
                          />
                        )}
                        {r.status !== 'not_billed' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-muted-foreground"
                            disabled={busy === r.cycle.id}
                            title={r.status === 'paid' ? 'Remove the payment' : 'Remove the billing'}
                            onClick={() => undo(r)}
                          >
                            Undo
                          </Button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm">
            <span className="text-muted-foreground">
              {page + 1} of {pages}
            </span>
            <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
