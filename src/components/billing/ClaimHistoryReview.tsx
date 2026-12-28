// Claims filed on Availity before the app tracked them (src/lib/claimConfirmations.ts).
// An admin records each one onto its billing period; nothing is recorded on its own.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { fetchAll } from '@/lib/fetchAll';
import { practiceReasons } from '@/lib/practiceMode';
import type { BillingCycle } from '@/lib/billing';
import { usDate } from '@/lib/availity';
import {
  CONFIRMATION_FORM_TYPE,
  OUTCOME_LABEL,
  matchConfirmations,
  movePatch,
  movedFrom,
  planDateMoves,
  recordedPatch,
  undoMovePatch,
  type ConfirmationDoc,
  type ConfirmationRow,
} from '@/lib/claimConfirmations';
import type { BillingClient } from '@/hooks/useBilling';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface Props {
  clients: BillingClient[];
  cycles: BillingCycle[];
  updateCycle: (id: string, patch: Partial<BillingCycle>) => Promise<void>;
  /** Reloads billing after periods are moved directly. */
  refresh: () => Promise<void> | void;
}

type View = 'ready' | 'check' | 'moved';
const PAGE_SIZE = 7;

const money = (v: number | string | null) => {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v;
  return n != null && Number.isFinite(n) ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
};

const TONE: Record<ConfirmationRow['outcome']['kind'], string> = {
  ready: 'bg-green-100 text-green-800',
  already_billed: 'bg-slate-100 text-slate-700',
  duplicate: 'bg-slate-100 text-slate-700',
  member_id_differs: 'bg-red-100 text-red-800',
  missing_dates: 'bg-orange-100 text-orange-900',
  no_period: 'bg-amber-100 text-amber-900',
};

export const ClaimHistoryReview: React.FC<Props> = ({ clients, cycles, updateCycle, refresh }) => {
  const [docs, setDocs] = useState<ConfirmationDoc[] | null>(null);
  const [view, setView] = useState<View>('ready');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchAll<ConfirmationDoc>((from, to) =>
      supabase
        .from('client_forms')
        .select('id, client_id, field_member_id, field_service_start, field_service_end, field_submission_date, field_total_charges, extracted_text, file_path, source_filename')
        .eq('form_type', CONFIRMATION_FORM_TYPE)
        .order('id')
        .range(from, to) as never,
    )
      .then((rows) => { if (live) setDocs(rows); })
      .catch(() => { if (live) setDocs([]); });
    return () => { live = false; };
  }, []);

  const byClient = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  // Billing dates follow filed claims: periods a few days off a filed claim
  // move on their own once the confirmations are loaded, and are listed under
  // Dates moved with Undo.
  // Once per visit to the page, so a move that keeps failing is not retried in a loop.
  const tried = useRef(false);
  useEffect(() => {
    // Practice mode saves nothing, so the moves wait for a visit outside it.
    if (!docs || tried.current || practiceReasons().size > 0) return;
    const moves = planDateMoves(docs, clients, cycles);
    if (!moves.length) return;
    tried.current = true;
    const byId = new Map(cycles.map((c) => [c.id, c]));
    (async () => {
      let done = 0;
      try {
        for (const m of moves) {
          const { error } = await supabase.from('billing_cycles').update(movePatch(byId.get(m.cycleId)!, m) as never).eq('id', m.cycleId);
          if (error) throw error;
          done++;
        }
        toast.success(done === 1 ? '1 billing period moved to match a filed claim.' : `${done} billing periods moved to match filed claims.`);
      } catch (e) {
        toast.error(`${done} billing periods moved. The rest were not: ${(e as Error).message}`);
      } finally {
        await refresh();
      }
    })();
  }, [docs, clients, cycles, refresh]);
  const rows = useMemo(
    () => (docs ? matchConfirmations(docs, clients, cycles).filter((r) => byClient.has(r.doc.client_id)) : []),
    [docs, clients, cycles, byClient],
  );
  const ready = rows.filter((r) => r.outcome.kind === 'ready');
  const check = rows.filter((r) => ['member_id_differs', 'missing_dates', 'no_period'].includes(r.outcome.kind));
  // Moved periods, one row per client: they moved together and are undone together,
  // so no period is left overlapping its neighbour.
  const moved = useMemo(() => {
    const groups = new Map<string, BillingCycle[]>();
    for (const c of cycles) {
      if (c.is_active === false || !byClient.has(c.client_id) || !movedFrom(c)) continue;
      groups.set(c.client_id, [...(groups.get(c.client_id) ?? []), c]);
    }
    return [...groups.values()].map((list) => list.sort((a, b) => a.cycle_start.localeCompare(b.cycle_start)));
  }, [cycles, byClient]);
  const shown = view === 'ready' ? ready : check;
  const shownCount = view === 'moved' ? moved.length : shown.length;
  const pages = Math.max(1, Math.ceil(shownCount / PAGE_SIZE));
  useEffect(() => { if (page > pages - 1) setPage(pages - 1); }, [page, pages]);

  const record = useCallback(async (list: ConfirmationRow[]) => {
    const key = list.length === 1 ? list[0].doc.id : 'all';
    setBusy(key);
    let done = 0;
    try {
      for (const row of list) {
        if (row.outcome.kind !== 'ready') continue;
        await updateCycle(row.outcome.cycle.id, recordedPatch(row));
        done++;
      }
      toast.success(done === 1 ? 'Claim recorded.' : `${done} claims recorded.`);
    } catch (e) {
      toast.error(done ? `${done} claims recorded. The rest were not: ${(e as Error).message}` : (e as Error).message);
    } finally {
      setBusy(null);
    }
  }, [updateCycle]);

  const undo = async (list: BillingCycle[]) => {
    setBusy(list[0].client_id);
    try {
      for (const c of list) await updateCycle(c.id, undoMovePatch(c));
      toast.success(list.length === 1 ? 'Billing period moved back.' : `${list.length} billing periods moved back.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const open = async (doc: ConfirmationDoc) => {
    if (!doc.file_path) return;
    const { data } = await supabase.storage.from('client-files').createSignedUrl(doc.file_path, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
    else toast.error('The document could not be opened.');
  };

  if (!docs || (ready.length === 0 && check.length === 0 && moved.length === 0)) return null;
  const exact = ready.filter((r) => r.outcome.kind === 'ready' && r.outcome.daysOff === 0);

  return <Card className="overflow-hidden" data-help="claim-history">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 p-4">
      <h3 className="font-semibold">Claims found in documents</h3>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
          {([['ready', 'Ready to record', ready.length], ['check', 'Needs a look', check.length], ['moved', 'Dates moved', moved.length]] as const).map(([v, label, n]) =>
            <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setPage(0); }}
              className={`rounded-md px-3 py-1.5 text-sm ${view === v ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              {label} <span className="ml-1 rounded-full bg-muted px-1.5 text-xs font-semibold text-muted-foreground">{n}</span>
            </button>)}
        </div>
        {view === 'ready' && exact.length > 1 &&
          <Button size="sm" disabled={busy !== null} onClick={() => record(exact)} title="Records every claim whose dates of service match its period exactly">
            Record exact matches ({exact.length})
          </Button>}
      </div>
    </div>
    {view === 'moved' ? (moved.length === 0
      ? <p className="p-4 text-sm text-muted-foreground">No billing periods moved.</p>
      : <div className="divide-y">
        {moved.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((list) => {
          const first = list[0];
          const client = byClient.get(first.client_id)!;
          const from = movedFrom(first)!;
          const days = Math.round((Date.parse(first.cycle_start) - Date.parse(from.start)) / 86_400_000);
          const n = list.length;
          return <div key={first.client_id} className="flex items-center justify-between gap-3 p-3 text-sm">
            <div className="min-w-0">
              <b>{client.first_name} {client.last_name}</b>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {n} period{n === 1 ? '' : 's'} moved {Math.abs(days)} day{Math.abs(days) === 1 ? '' : 's'} {days > 0 ? 'later' : 'earlier'}
                {' · '}First period now {usDate(first.cycle_start)} to {usDate(first.cycle_end)}, was {usDate(from.start)} to {usDate(from.end)}
              </div>
            </div>
            <Button size="sm" variant="outline" className="shrink-0" disabled={busy !== null} onClick={() => undo(list)}>
              <Undo2 className="mr-2 h-4 w-4" />Undo
            </Button>
          </div>;
        })}
      </div>)
    : shown.length === 0
      ? <p className="p-4 text-sm text-muted-foreground">{view === 'ready' ? 'No claims to record.' : 'Nothing needs a look.'}</p>
      : <div className="divide-y">
        {shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => {
          const client = byClient.get(row.doc.client_id)!;
          const o = row.outcome;
          const label = o.kind === 'ready' && o.daysOff > 0 ? `Dates differ by ${o.daysOff} day${o.daysOff === 1 ? '' : 's'}` : OUTCOME_LABEL[o.kind];
          const tone = o.kind === 'ready' && o.daysOff > 0 ? 'bg-amber-100 text-amber-900' : TONE[o.kind];
          return <div key={row.doc.id} className="flex items-center justify-between gap-3 p-3 text-sm">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <b>{client.first_name} {client.last_name}</b>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Service {usDate(row.doc.field_service_start)} to {usDate(row.doc.field_service_end)}
                {' · '}Submitted {usDate(row.doc.field_submission_date)}
                {' · '}{money(row.doc.field_total_charges)}
                {row.reading.payer && <> · {row.reading.payer}</>}
                {o.kind === 'ready' && <> · Period {usDate(o.cycle.cycle_start)} to {usDate(o.cycle.cycle_end)}</>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button size="sm" variant="outline" disabled={!row.doc.file_path} onClick={() => open(row.doc)}>
                <ExternalLink className="mr-2 h-4 w-4" />Open
              </Button>
              {o.kind === 'ready' &&
                <Button size="sm" disabled={busy !== null} onClick={() => record([row])}>Record</Button>}
            </div>
          </div>;
        })}
      </div>}
    {shownCount > PAGE_SIZE && <div className="flex items-center justify-between gap-3 border-t px-3 py-2 text-sm text-muted-foreground">
      <span>Showing {page * PAGE_SIZE + 1}–{Math.min(shownCount, (page + 1) * PAGE_SIZE)} of {shownCount}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
        <span>Page {page + 1} of {pages}</span>
        <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>}
  </Card>;
};
