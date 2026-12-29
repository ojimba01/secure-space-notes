// Intake calls: every new member from the first call to a reviewed package.
//
//   Not called yet -> Waiting on client -> Ready for review -> Reviewed
//
// Staff see their own clients: they report each call (No answer) or start the
// intake once reached, then complete the package (Client Intake, IAT, LON,
// HSP). Admins see everyone, assign each call to a staff member, add any
// client who has no intake, and review each package: open a form, comment on
// a wrong answer (the staff member is notified), and mark it reviewed.
// Built on the intake call tracking (src/lib/intakeCalls.ts): the same call
// log and statuses the Clients page and the client record use.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { CloseCaseDialog } from '@/components/CloseCaseDialog';
import { Archive, BellRing, Check, Pencil, RotateCcw, ChevronLeft, ChevronRight, FileText, FileUp, History, MoreHorizontal, MessageSquare, PhoneCall, PhoneMissed, Plus, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useEffectiveProfileId } from '@/hooks/useEffectiveProfileId';
import { useCaseManagers } from '@/hooks/useCaseManagers';
import { PDF_TEMPLATES, TemplateFillDialog } from '@/components/forms/TemplateFillDialog';
import { Label } from '@/components/ui/label';
import { MCO_OPTIONS, todayAgency } from '@/lib/billing';
import { readReferral } from '@/lib/referralReading';
import type { FormRow } from '@/components/forms/FormsHub';
import {
  addIntakeClient,
  assignIntakeCall,
  clientsWithoutIntake,
  fileReferral,
  daysSince,
  FOLLOW_UP_ORDER,
  followUpLabel,
  followUpState,
  followUpSummary,
  type FollowUpState,
  type FollowUpSummary,
  type IntakeCall,
  INTAKE_STATUS_LABEL,
  INTAKE_STATUS_SHORT,
  loadIntakeList,
  markFormsReviewed,
  markIntakeCallReached,
  MemberIdTakenError,
  type MemberIdMatch,
  METHOD_LABEL,
  OUTCOME_LABEL,
  sendIntakeToStaff,
  type IntakeListRow,
  type IntakeStatus,
  type PackageForm,
} from '@/lib/intakeCalls';
import { ReportCallDialog, type ReportCallFor } from './ReportCallDialog';
import { loadCallReminders, remindState, sendCallReminder, type CallReminder } from '@/lib/callReminders';
import { MemberIdTakenNotice } from '@/components/MemberIdTakenNotice';
import { loadClosedReferrals, reopenReferral, type ClosedReferral } from '@/lib/referralActions';

export const STATUS_CLASS: Record<IntakeStatus, string> = {
  not_called: 'border-transparent bg-danger/10 text-danger hover:bg-danger/10',
  waiting: 'border-transparent bg-attention-soft text-attention hover:bg-attention-soft',
  review: 'border-transparent bg-accent text-primary hover:bg-accent',
  reviewed: 'border-transparent bg-success-soft text-success hover:bg-success-soft',
};

/** The four columns every row shares: client, status, case manager, actions. */
const ROW_COLUMNS = 'md:grid-cols-[minmax(0,1fr)_180px_200px_312px]';
/** Admins' rows have room for Remind beside No answer and Start intake. */
const ADMIN_ROW_COLUMNS = 'md:grid-cols-[minmax(0,1fr)_180px_200px_412px]';

type Filter = IntakeStatus | 'calls' | 'no_answer' | 'started' | 'closed';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'calls', label: 'Calls to make' },
  { id: 'not_called', label: INTAKE_STATUS_SHORT.not_called },
  { id: 'waiting', label: INTAKE_STATUS_SHORT.waiting },
  { id: 'review', label: INTAKE_STATUS_SHORT.review },
  { id: 'reviewed', label: INTAKE_STATUS_SHORT.reviewed },
];
/**
 * Admins follow the calls only: who still needs a first call, who did not
 * answer, and whose intake has started. Reviewing the finished forms happens
 * in Forms to review, not here.
 */
const ADMIN_FILTERS: { id: Filter; label: string }[] = [
  { id: 'not_called', label: 'Needs first call' },
  { id: 'no_answer', label: 'No answer' },
  { id: 'started', label: 'Intake in progress' },
];
/**
 * The Referrals page: people waiting for their first answered call. Starting
 * the intake moves them to Clients, so the intake and review stages are not
 * here.
 */
const REFERRAL_FILTERS: { id: Filter; label: string }[] = [
  { id: 'not_called', label: 'Needs first call' },
  { id: 'no_answer', label: 'No answer' },
];
/** Admins also see the referrals closed without becoming clients, to reopen one. */
const CLOSED_FILTER: { id: Filter; label: string } = { id: 'closed', label: 'Closed' };
/** Still a referral: not moved to Clients yet, whatever its forms say. */
const isReferralRow = (r: IntakeListRow) => r.referral;
/** A referral whose Client Intake is completed but who was kept in Referrals. */
const INTAKE_DONE_FILTER: { id: Filter; label: string } = { id: 'review', label: 'Intake completed' };
/** Rows a page inside the admin dashboard. */
const EMBEDDED_PAGE = 5;
const inFilter = (r: IntakeListRow, f: Filter) =>
  f === 'calls'
    ? r.status === 'not_called' || r.status === 'waiting'
    : f === 'no_answer'
      ? r.status === 'waiting' && !r.intakeStarted
      : f === 'started'
        ? r.status === 'waiting' && r.intakeStarted
        : r.status === f;

/** The detail under a client's status. */
export function statusDetail(r: IntakeListRow): string {
  // Ready for review and Reviewed: the form chips under the row say it.
  if (r.status === 'reviewed' || r.status === 'review') return '';
  if (r.intakeStarted) return 'Intake started';
  if (!r.calls.length) {
    const d = daysSince(r.since);
    return `Listed ${d === 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`}`;
  }
  const last = r.calls[0];
  const by = last.method && last.method !== 'phone' ? ` by ${METHOD_LABEL[last.method].toLowerCase()}` : '';
  // The follow-up date shows in the badge beside this line.
  return `${r.calls.length} ${r.calls.length === 1 ? 'attempt' : 'attempts'} · last ${format(new Date(last.called_at), 'MMM d')}${by} (${OUTCOME_LABEL[last.outcome]})`;
}

export const FOLLOW_UP_CLASS: Record<FollowUpState, string> = {
  overdue: 'border-transparent bg-danger/10 text-danger hover:bg-danger/10',
  due_today: 'border-transparent bg-attention-soft text-attention hover:bg-attention-soft',
  not_scheduled: 'border-transparent bg-orange-100 text-orange-900 hover:bg-orange-100',
  scheduled: 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
};

/** Waiting for another call: an unanswered attempt and no intake yet. */
const awaitingAnother = (r: IntakeListRow) => r.status === 'waiting' && !r.intakeStarted && r.calls.length > 0;

const FORM_CHIP: Record<PackageForm['state'], { cls: string; label: string }> = {
  not_started: { cls: 'border-dashed text-muted-foreground', label: 'Not started' },
  draft: { cls: 'border-amber-300 bg-amber-50 text-amber-900', label: 'Draft' },
  completed: { cls: 'border-blue-300 bg-blue-50 text-blue-900', label: 'To review' },
  reviewed: { cls: 'border-green-300 bg-green-50 text-green-800', label: 'Reviewed' },
};

export const IntakeCallsPage: React.FC<{
  onOpenClient: (clientId: string) => void;
  /** Inside the admin dashboard: a section, not a page. */
  embedded?: boolean;
  /** Reports the follow-up counts for the overview's tile whenever the list changes. */
  onFollowUpSummary?: (summary: FollowUpSummary) => void;
  /** 'referrals': the Referrals page (src/lib/referrals.ts). */
  mode?: 'intakes' | 'referrals';
}> = ({ onOpenClient, embedded = false, onFollowUpSummary, mode = 'intakes' }) => {
  const referrals = mode === 'referrals';
  const { toast } = useToast();
  const { isAdmin, loading: adminLoading } = useIsAdmin();
  const profileId = useEffectiveProfileId();
  const { rows: staff } = useCaseManagers();
  const [rows, setRows] = useState<IntakeListRow[] | null>(null);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [reportFor, setReportFor] = useState<ReportCallFor | null>(null);
  const [adding, setAdding] = useState(false);
  /** A client nobody will call: closed out of Intake calls with a reason. */
  const [closing, setClosing] = useState<{ clientId: string; name: string } | null>(null);
  const [opening, setOpening] = useState<PackageForm | null>(null);
  /** A Client Intake started from a row: the client it is for. */
  const [intakeFor, setIntakeFor] = useState<IntakeListRow | null>(null);
  /**
   * Referrals: the intake form was opened for this person. When it closes the
   * case manager says whether the member answered, before anything moves.
   */
  // A ref: the form calls onSubmitted and then onClose in the same moment.
  const answerCheck = useRef<IntakeListRow | null>(null);
  const [askAnswered, setAskAnswered] = useState<IntakeListRow | null>(null);
  /** The Client Intake was completed: confirm the move to Clients. */
  const [confirmMove, setConfirmMove] = useState<IntakeListRow | null>(null);
  /** Referrals closed without becoming clients (admins, Referrals page). */
  const [closedRows, setClosedRows] = useState<ClosedReferral[] | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  /** A staff member picked in a row's dropdown, not sent yet. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [signerName, setSignerName] = useState('');
  const [page, setPage] = useState(0);
  /** The client whose call history is open. */
  const [history, setHistory] = useState<IntakeListRow | null>(null);
  /** Reminders that still count, by client; off until the database has the reminder functions. */
  const [reminders, setReminders] = useState<{ enabled: boolean; byClient: Map<string, CallReminder> }>({ enabled: false, byClient: new Map() });
  const [reminding, setReminding] = useState<string | null>(null);
  const today = todayAgency();

  // Admins land on the packages to review, staff on their calls to make.
  const active: Filter = filter ?? (isAdmin || referrals ? 'not_called' : 'calls');

  const load = useCallback(() => {
    if (referrals && adminLoading) return;
    void loadIntakeList()
      // Referrals: case managers see only the referrals assigned to them.
      .then((list) =>
        setRows(
          referrals
            ? list
                .filter((r) => isReferralRow(r) && (isAdmin || r.managerId === profileId))
                // One list for completed intakes still in Referrals, reviewed or not.
                .map((r) => (r.status === 'reviewed' ? { ...r, status: 'review' as const } : r))
            : list,
        ),
      )
      .catch((e) => {
        setRows([]);
        toast({ title: referrals ? 'Could not load referrals' : 'Could not load intake calls', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
      });
  }, [toast, referrals, adminLoading, isAdmin, profileId]);
  useEffect(load, [load]);
  const loadClosed = useCallback(() => {
    if (!referrals || !isAdmin) return;
    void loadClosedReferrals()
      .then(setClosedRows)
      .catch(() => setClosedRows([]));
  }, [referrals, isAdmin]);
  useEffect(loadClosed, [loadClosed]);
  useEffect(() => {
    if (!isAdmin || !rows) return;
    const ids = rows.filter(awaitingAnother).map((r) => r.clientId);
    void loadCallReminders(ids).then(setReminders);
  }, [isAdmin, rows]);
  useEffect(() => {
    if (rows) onFollowUpSummary?.(followUpSummary(rows, today));
  }, [rows, today, onFollowUpSummary]);

  useEffect(() => {
    if (!profileId) return;
    void supabase
      .from('profiles')
      .select('first_name, last_name')
      .eq('id', profileId)
      .maybeSingle()
      .then(({ data }) => setSignerName(`${data?.first_name ?? ''} ${data?.last_name ?? ''}`.trim()));
  }, [profileId]);

  const staffName = useMemo(() => new Map(staff.map((s) => [s.id, s.name])), [staff]);
  const count = (f: Filter) => (f === 'closed' ? closedRows?.length ?? 0 : (rows ?? []).filter((r) => inFilter(r, f)).length);
  // Waiting for another call: overdue first, then due today, not scheduled,
  // and scheduled by date. Other lists keep their order.
  const followUpRank = (r: IntakeListRow) =>
    awaitingAnother(r) ? FOLLOW_UP_ORDER.indexOf(followUpState(r.calls[0], today)) : FOLLOW_UP_ORDER.length;
  const matching = (rows ?? [])
    .filter((r) => inFilter(r, active))
    .map((r, i) => ({ r, i }))
    .sort((a, b) =>
      active === 'no_answer' || active === 'waiting' || active === 'calls'
        ? followUpRank(a.r) - followUpRank(b.r) ||
          (a.r.calls[0]?.next_follow_up ?? '').localeCompare(b.r.calls[0]?.next_follow_up ?? '') ||
          a.i - b.i
        : a.i - b.i,
    )
    .map((x) => x.r);
  const pageSize = embedded ? EMBEDDED_PAGE : matching.length || 1;
  const pages = Math.max(1, Math.ceil(matching.length / pageSize));
  const pageNow = Math.min(page, pages - 1);
  const shown = matching.slice(pageNow * pageSize, (pageNow + 1) * pageSize);
  const filters = referrals
    ? [
        ...REFERRAL_FILTERS,
        // Shown only while someone is in it.
        ...((rows ?? []).some((r) => r.status === 'review') ? [INTAKE_DONE_FILTER] : []),
        ...(isAdmin ? [CLOSED_FILTER] : []),
      ]
    : isAdmin
      ? ADMIN_FILTERS
      : FILTERS;
  const noAnswerByStaff = useMemo(() => {
    const by = new Map<string, { id: string; name: string; clients: number; calls: number }>();
    for (const r of rows ?? []) {
      if (!inFilter(r, 'no_answer')) continue;
      const id = r.managerId ?? 'none';
      const x = by.get(id) ?? { id, name: (r.managerId && staffName.get(r.managerId)) || 'Unassigned', clients: 0, calls: 0 };
      x.clients += 1;
      x.calls += r.calls.length;
      by.set(id, x);
    }
    return [...by.values()].sort((a, b) => b.calls - a.calls);
  }, [rows, staffName]);
  /** Forms shown on a row: an admin sees the ones they review, staff all four. */
  const chipsFor = (r: IntakeListRow) => (isAdmin ? r.forms.filter((f) => f.review) : r.forms);

  /** The Client Intake for this person: their draft, if one was started, or a new one. */
  const openIntake = (r: IntakeListRow) => {
    const draft = r.forms.find((f) => f.type === 'Client Intake' && f.state === 'draft' && f.row);
    if (draft) setOpening(draft);
    else setIntakeFor(r);
  };

  const start = async (r: IntakeListRow) => {
    if (!profileId) return;
    try {
      // A referral stays a referral until the case manager says the member
      // answered, which is asked when the intake form closes. The same on the
      // Referrals page and in the Admin Dashboard's list.
      answerCheck.current = r;
      openIntake(r);
    } catch (e) {
      toast({ title: 'Could not start the intake', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  /** The intake form closed: ask about a referral, otherwise just refresh. */
  const intakeClosed = () => {
    if (answerCheck.current) {
      setAskAnswered(answerCheck.current);
      answerCheck.current = null;
    }
    load();
  };

  const reopen = async (c: ClosedReferral) => {
    setReopening(c.id);
    try {
      await reopenReferral(c.id);
      toast({ title: `${c.name} reopened` });
      loadClosed();
      load();
    } catch (e) {
      toast({ title: 'Could not reopen the referral', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setReopening(null);
    }
  };

  /** The intake form was saved: a completed Client Intake means the member answered. */
  const intakeSaved = (saved?: 'draft' | 'completed') => {
    if (saved === 'completed' && answerCheck.current) {
      // Completed: confirm the move instead of asking whether they answered.
      setConfirmMove(answerCheck.current);
      answerCheck.current = null;
    }
    load();
  };

  const answered = async (r: IntakeListRow) => {
    if (!profileId) return;
    try {
      await markIntakeCallReached(r.clientId, profileId);
      toast({ title: `${r.name} moved to Clients` });
      setAskAnswered(null);
      setConfirmMove(null);
      // The Intake completed tab goes once it is empty.
      if (referrals && active === 'review') setFilter(null);
      load();
    } catch (e) {
      toast({ title: 'Could not move the referral', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  const send = async (r: IntakeListRow, managerId: string) => {
    if (!profileId) return;
    try {
      await sendIntakeToStaff({ id: r.clientId, name: r.name }, managerId, profileId, signerName);
      toast({ title: `Sent to ${staffName.get(managerId) ?? 'staff member'}` });
      setPicked((p) => {
        const next = { ...p };
        delete next[r.clientId];
        return next;
      });
      load();
    } catch (e) {
      toast({ title: 'Could not send it', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  const remind = async (r: IntakeListRow) => {
    setReminding(r.clientId);
    try {
      const sentAt = await sendCallReminder(r.clientId);
      setReminders((prev) => {
        const byClient = new Map(prev.byClient);
        byClient.set(r.clientId, { sentAt, sentBy: signerName });
        return { ...prev, byClient };
      });
      toast({ title: `Reminder sent to ${(r.managerId && staffName.get(r.managerId)) || 'the case manager'}` });
    } catch (e) {
      toast({ title: 'Could not send the reminder', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setReminding(null);
    }
  };

  const review = async (forms: PackageForm[]) => {
    if (!profileId) return;
    const ids = forms.filter((f) => f.review && f.state === 'completed' && f.row).map((f) => String(f.row!.id));
    try {
      await markFormsReviewed(ids, profileId);
      load();
    } catch (e) {
      toast({ title: 'Could not mark it reviewed', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  if (adminLoading) return null;

  return (
    <div className={embedded ? 'space-y-4 rounded-xl border bg-card p-4 md:p-6' : 'mx-auto max-w-[1280px] space-y-6 p-4 md:px-9 md:py-8'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {embedded ? (
          <h2 className="text-[17px] font-semibold text-foreground">{isAdmin ? 'New referrals' : 'Intake calls'}</h2>
        ) : (
          <h1 className="animate-rise text-2xl md:text-[32px] font-semibold tracking-tight text-foreground">{referrals ? 'Referrals' : 'Intake calls'}</h1>
        )}
        {isAdmin && (
          <Button onClick={() => setAdding(true)} data-add-referral={referrals || undefined}>
            <Plus className="mr-2 h-4 w-4" />
            {referrals ? 'Add referral' : 'Add client'}
          </Button>
        )}
      </div>

      {/* The stages and the list are one box: the stages are steps of the same list. */}
      <div className="overflow-hidden rounded-xl border border-border bg-card" data-tutorial="intake-stages">
      <div className="flex flex-wrap items-stretch border-b border-border bg-muted/40" role="tablist" aria-label="Status">
        {filters.map((f, i) => (
          <React.Fragment key={f.id}>
            {i > 0 && <ChevronRight className="my-auto h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />}
            <button
              type="button"
              role="tab"
              aria-selected={active === f.id}
              data-intake-tab={f.id}
              onClick={() => {
                setFilter(f.id);
                setPage(0);
              }}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] transition-colors ${
                active === f.id ? 'border-primary bg-card font-semibold text-primary' : 'border-transparent font-medium text-muted-foreground hover:text-foreground'
              }`}
            >
              {f.label}
              <span className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${active === f.id ? 'bg-accent text-primary' : 'bg-muted text-muted-foreground'}`}>{count(f.id)}</span>
            </button>
          </React.Fragment>
        ))}
      </div>

      {active === 'closed' ? (
        !closedRows ? (
          <p className="p-6 text-sm text-muted-foreground">Loading.</p>
        ) : closedRows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No closed referrals.</p>
        ) : (
          <div data-intake-list="closed">
            <div className={`hidden border-b border-border bg-muted/50 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid md:gap-4 ${ADMIN_ROW_COLUMNS}`}>
              <span>Referral</span>
              <span>Closed</span>
              <span>Case manager</span>
              <span className="text-right">Actions</span>
            </div>
            <div className="divide-y divide-border/70">
              {closedRows.map((c) => (
                <div key={c.id} className={`grid gap-3 px-5 py-3.5 md:items-center md:gap-4 ${ADMIN_ROW_COLUMNS}`}>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-foreground" title={c.name}>{c.name}</p>
                    {c.phone && <p className="text-sm text-muted-foreground">{c.phone}</p>}
                  </div>
                  <div className="min-w-0 text-sm">
                    <p>{c.closedDate ? format(new Date(`${c.closedDate.slice(0, 10)}T12:00:00`), 'MM/dd/yyyy') : 'Closed'}</p>
                    {c.reason && <p className="truncate text-xs text-muted-foreground" title={c.reason}>{c.reason}</p>}
                  </div>
                  <span className="text-sm text-muted-foreground">{(c.managerId && staffName.get(c.managerId)) || 'Unassigned'}</span>
                  <div className="flex md:justify-end">
                    <Button size="sm" variant="outline" disabled={reopening === c.id} onClick={() => void reopen(c)}>
                      <RotateCcw className="mr-1.5 h-4 w-4" />
                      Reopen
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : rows === null ? (
        <p className="text-sm text-muted-foreground">Loading.</p>
      ) : shown.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {active === 'review'
            ? 'No packages to review.'
            : active === 'reviewed'
              ? 'No packages reviewed in the last two weeks.'
              : active === 'no_answer'
                ? referrals
                  ? 'No referrals with an unanswered call.'
                  : 'No staff member has reported an unanswered call.'
                : active === 'started'
                  ? 'No intakes in progress.'
                  : referrals
                    ? 'No referrals waiting for a first call.'
                    : 'No intake calls to make.'}
        </p>
      ) : (
        <div data-intake-list={active}>
          {/* Unanswered calls by staff member: who is calling, and how often. */}
          {isAdmin && active === 'no_answer' && (
            <div className="flex flex-wrap gap-2 border-b border-border px-5 py-2.5 text-sm" data-call-report>
              {noAnswerByStaff.map((x) => (
                <span key={x.id} className="rounded-md bg-attention-soft px-2.5 py-1 text-attention">
                  <span className="font-semibold">{x.name}</span> · {x.clients} {x.clients === 1 ? 'client' : 'clients'} · {x.calls}{' '}
                  {x.calls === 1 ? 'call' : 'calls'}
                </span>
              ))}
            </div>
          )}
          {/* Every row shares these four columns, so status, case manager and
              buttons line up whatever the name or the buttons are. */}
          <div className={`hidden border-b border-border bg-muted/50 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid md:gap-4 ${isAdmin ? ADMIN_ROW_COLUMNS : ROW_COLUMNS}`}>
            <span>{referrals ? 'Referral' : 'Client'}</span>
            <span>{active === 'review' || active === 'reviewed' ? 'Forms' : active === 'no_answer' ? 'Calls' : 'Status'}</span>
            <span>Case manager</span>
            <span className="text-right">Actions</span>
          </div>
          <div className="stagger divide-y divide-border/70">
          {shown.map((r) => {
            const inReview = r.status === 'review' || r.status === 'reviewed';
            const toReview = chipsFor(r).filter((f) => f.state === 'completed');
            return (
              <div key={r.clientId} className="space-y-3 px-5 py-3.5 transition-colors hover:bg-muted/30">
                <div className={`grid gap-3 md:items-center md:gap-4 ${isAdmin ? ADMIN_ROW_COLUMNS : ROW_COLUMNS}`}>
                  <div className="min-w-0">
                    <button type="button" onClick={() => onOpenClient(r.clientId)} title={r.name} className="block max-w-full truncate text-left text-[15px] font-semibold text-foreground hover:underline">
                      {r.name}
                    </button>
                    {r.phone && (
                      <a href={`tel:${r.phone}`} className="block text-sm text-muted-foreground hover:underline">
                        {r.phone}
                      </a>
                    )}
                  </div>
                  <div className="min-w-0">
                    {active === 'calls' && (
                      <Badge variant="secondary" className={STATUS_CLASS[r.status]} title={INTAKE_STATUS_LABEL[r.status]}>
                        {INTAKE_STATUS_SHORT[r.status]}
                      </Badge>
                    )}
                    {inReview && (
                      <div className="flex flex-wrap gap-1.5">
                    {chipsFor(r).map((f) => {
                      const chip = FORM_CHIP[f.state];
                      return (
                        <button
                          key={f.type}
                          type="button"
                          data-form-chip={f.short}
                          disabled={!f.row || !!f.row.form_data}
                          onClick={() => setOpening(f)}
                          title={f.row ? `Open the ${f.type}` : `${f.type}: not started`}
                          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm transition-colors enabled:hover:shadow-sm disabled:cursor-default ${chip.cls}`}
                        >
                          {f.state === 'reviewed' && <Check className="h-3.5 w-3.5" />}
                          <span className="font-medium">{f.short}</span>
                          <span className="text-xs opacity-80">{chip.label}</span>
                          {f.openComments > 0 && (
                            <span className="flex items-center gap-0.5 rounded-full bg-red-600 px-1.5 text-xs text-white" title="Comments to fix">
                              <MessageSquare className="h-3 w-3" />
                              {f.openComments}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                    )}
                    {awaitingAnother(r) && (() => {
                      const state = followUpState(r.calls[0], today);
                      return (
                        <Badge variant="secondary" data-follow-up={state} className={FOLLOW_UP_CLASS[state]}>
                          {followUpLabel(state, r.calls[0].next_follow_up)}
                        </Badge>
                      );
                    })()}
                    {(() => {
                      const reminder = reminders.byClient.get(r.clientId);
                      return (
                        isAdmin &&
                        remindState({ managerId: r.managerId, awaitingAnother: awaitingAnother(r) }, reminder, reminders.enabled) === 'sent' &&
                        reminder && (
                          <p className="mt-1 text-xs text-muted-foreground" data-reminder-sent title={reminder.sentBy ? `Sent by ${reminder.sentBy}` : undefined}>
                            Reminder sent {format(new Date(reminder.sentAt), 'MMM d, h:mm a')}
                          </p>
                        )
                      );
                    })()}
                    {statusDetail(r) && (
                      <p className="mt-1 truncate text-xs text-muted-foreground" title={[statusDetail(r), r.calls[0]?.notes].filter(Boolean).join('\n')}>
                        {statusDetail(r)}
                      </p>
                    )}
                    {r.calls[0]?.notes && <p className="mt-0.5 line-clamp-2 text-xs">{r.calls[0].notes}</p>}
                    {r.calls.length > 0 && (
                      <button
                        type="button"
                        data-call-history
                        onClick={() => setHistory(r)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <History className="h-3.5 w-3.5" />
                        Call history
                      </button>
                    )}
                  </div>
                  <div className="min-w-0 text-sm">
                    {isAdmin && !inReview ? (
                      <Select
                        value={picked[r.clientId] ?? r.managerId ?? undefined}
                        onValueChange={(v) => setPicked((p) => ({ ...p, [r.clientId]: v }))}
                      >
                        <SelectTrigger className="h-9 w-full bg-card" aria-label={`Assign the call for ${r.name}`}>
                          <SelectValue placeholder="Assign" />
                        </SelectTrigger>
                        <SelectContent>
                          {staff.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-muted-foreground">{(r.managerId && staffName.get(r.managerId)) || 'Unassigned'}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 md:flex-nowrap md:justify-end [&>button]:shrink-0">
                    {isAdmin && !inReview && picked[r.clientId] && picked[r.clientId] !== r.managerId ? (
                      <Button size="sm" className="animate-pop" onClick={() => void send(r, picked[r.clientId])}>
                        <Send className="mr-1.5 h-4 w-4" />
                        Send to staff
                      </Button>
                    ) : (
                    !inReview && !r.intakeStarted && (
                      <>
                        {isAdmin &&
                          remindState({ managerId: r.managerId, awaitingAnother: awaitingAnother(r) }, reminders.byClient.get(r.clientId), reminders.enabled) !==
                            'hidden' && (
                            <Button
                              variant="outline"
                              size="sm"
                              data-remind
                              disabled={reminding === r.clientId || reminders.byClient.has(r.clientId)}
                              title={
                                reminders.byClient.has(r.clientId)
                                  ? 'Available again after the next attempt'
                                  : `Ask ${(r.managerId && staffName.get(r.managerId)) || 'the case manager'} to call again`
                              }
                              onClick={() => void remind(r)}
                            >
                              <BellRing className="mr-1.5 h-4 w-4" />
                              Remind
                            </Button>
                          )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="group"
                          onClick={() => setReportFor({ kind: 'existing', clientId: r.clientId, clientName: r.name })}
                        >
                          <PhoneMissed className="ring-on-hover mr-1.5 h-4 w-4 text-attention" />
                          No answer
                        </Button>
                        <Button size="sm" className="group" onClick={() => void start(r)}>
                          <PhoneCall className="ring-on-hover mr-1.5 h-4 w-4" />
                          Start intake
                        </Button>
                      </>
                    ))}
                    {!inReview && (!referrals || isAdmin) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="ghost" className="h-9 w-9 p-0 text-muted-foreground" aria-label={`More for ${r.name}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onSelect={() => setClosing({ clientId: r.clientId, name: r.name })}
                          >
                            <Archive className="mr-2 h-4 w-4" />
                            {referrals ? 'Close referral' : 'Close case'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    {r.intakeStarted && (
                      <Button size="sm" variant="outline" onClick={() => openIntake(r)}>
                        <FileText className="mr-1.5 h-4 w-4" />
                        Open intake
                      </Button>
                    )}
                    {referrals && r.referral && inReview && (
                      <Button size="sm" onClick={() => setConfirmMove(r)}>
                        <Check className="mr-1.5 h-4 w-4" />
                        Move to Clients
                      </Button>
                    )}
                    {isAdmin && r.status === 'review' && toReview.length > 0 && (
                      <Button size="sm" onClick={() => void review(toReview)}>
                        <Check className="mr-1.5 h-4 w-4" />
                        Mark reviewed
                      </Button>
                    )}
                  </div>
                </div>

              </div>
            );
          })}
          </div>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-2 text-sm text-muted-foreground">
          <span>
            {pageNow * pageSize + 1}–{Math.min(matching.length, (pageNow + 1) * pageSize)} of {matching.length}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={pageNow === 0} onClick={() => setPage(pageNow - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="outline" disabled={pageNow >= pages - 1} onClick={() => setPage(pageNow + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
      </div>

      <ReportCallDialog target={reportFor} onClose={() => setReportFor(null)} onSaved={load} />
      <Dialog open={!!confirmMove} onOpenChange={(o) => !o && setConfirmMove(null)}>
        <DialogContent className="max-w-xl" data-confirm-move>
          <DialogHeader>
            <DialogTitle>Did {confirmMove?.name} answer?</DialogTitle>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="outline" onClick={() => setConfirmMove(null)}>
              No, keep in Referrals
            </Button>
            <Button onClick={() => confirmMove && void answered(confirmMove)}>
              <Check className="mr-1.5 h-4 w-4" />
              Yes, move to Clients
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!askAnswered} onOpenChange={(o) => !o && setAskAnswered(null)}>
        <DialogContent className="max-w-xl" data-answer-check>
          <DialogHeader>
            <DialogTitle>Did {askAnswered?.name} answer?</DialogTitle>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="outline"
              className="group"
              onClick={() => {
                const r = askAnswered;
                setAskAnswered(null);
                if (r) setReportFor({ kind: 'existing', clientId: r.clientId, clientName: r.name });
              }}
            >
              <PhoneMissed className="ring-on-hover mr-1.5 h-4 w-4 text-attention" />
              No answer, keep in Referrals
            </Button>
            <Button onClick={() => askAnswered && void answered(askAnswered)}>
              <Check className="mr-1.5 h-4 w-4" />
              Answered, move to Clients
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CallHistoryDialog row={history} staffName={staffName} onClose={() => setHistory(null)} />
      <CloseCaseDialog
        open={!!closing}
        onOpenChange={(o) => !o && setClosing(null)}
        clientId={closing?.clientId ?? ''}
        clientName={closing?.name ?? ''}
        onClosed={() => {
          setClosing(null);
          void load();
          loadClosed();
        }}
      />
      {adding && (
        <AddClientDialog
          referral={referrals}
          staff={staff}
          signerName={signerName}
          onClose={() => setAdding(false)}
          onAdded={load}
        />
      )}
      {intakeFor && profileId && (
        <TemplateFillDialog
          template={PDF_TEMPLATES.find((t) => t.formType === 'Client Intake' && !t.mco) ?? null}
          profileId={profileId}
          signerName={signerName || 'Staff'}
          lockedClientId={intakeFor.clientId}
          lockedClientName={intakeFor.name}
          onClose={() => {
            setIntakeFor(null);
            intakeClosed();
          }}
          onSubmitted={intakeSaved}
        />
      )}
      {opening?.row && profileId && (
        <TemplateFillDialog
          existing={opening.row as unknown as FormRow}
          profileId={profileId}
          signerName={signerName || 'Admin'}
          onClose={() => {
            setOpening(null);
            intakeClosed();
          }}
          onSubmitted={(saved) => {
            // An admin who saves a form after reading it through has reviewed it.
            if (isAdmin && opening.state === 'completed') void review([opening]);
            else intakeSaved(saved);
          }}
        />
      )}
    </div>
  );
};

const BLANK = {
  first_name: '',
  last_name: '',
  phone: '',
  insurance: '',
  member_id: '',
  medicaid_id: '',
  date_of_birth: '',
  address: '',
};

/**
 * An admin adds a client to intake calls: a new client (from a referral, which
 * can be uploaded and read), or an existing client who has no intake.
 */
const AddClientDialog: React.FC<{
  /** From the Referrals page: a new referral only. */
  referral?: boolean;
  staff: { id: string; name: string }[];
  signerName: string;
  onClose: () => void;
  onAdded: () => void;
}> = ({ referral: isReferral = false, staff, signerName, onClose, onAdded }) => {
  const { toast } = useToast();
  const profileId = useEffectiveProfileId();
  const [tab, setTab] = useState<'new' | 'existing'>('new');
  /** A referral starts with a choice: upload the referral, or type the details. */
  const [step, setStep] = useState<'choose' | 'details'>(isReferral ? 'choose' : 'details');
  const [values, setValues] = useState(BLANK);
  const [referral, setReferral] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [clients, setClients] = useState<{ id: string; name: string; managerId: string | null }[] | null>(null);
  const [search, setSearch] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [managerId, setManagerId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Another client already has the member ID typed in. */
  const [taken, setTaken] = useState<MemberIdMatch | null>(null);

  useEffect(() => {
    if (tab === 'existing' && clients === null) void clientsWithoutIntake().then(setClients).catch(() => setClients([]));
  }, [tab, clients]);

  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setReferral(file);
    setReading(true);
    try {
      const found = await readReferral(file);
      // What the referral says fills the empty boxes; anything typed stays.
      setValues((v) => {
        const next = { ...v };
        for (const k of Object.keys(BLANK) as (keyof typeof BLANK)[]) if (!next[k] && found[k]) next[k] = found[k];
        return next;
      });
      const filled = (Object.keys(found) as (keyof typeof found)[]).filter((k) => found[k]).length;
      toast({ title: filled ? 'Read from the referral' : 'Nothing could be read from this file', description: filled ? 'Check each answer.' : undefined });
    } catch {
      toast({ title: 'Could not read the referral', variant: 'destructive' });
    } finally {
      setReading(false);
      setStep('details');
    }
  };

  const ready =
    tab === 'new'
      ? !!(values.first_name.trim() && values.last_name.trim() && values.phone.trim() && values.insurance)
      : !!(clientId && managerId);

  const save = async () => {
    if (!ready || !profileId) return;
    setTaken(null);
    setSaving(true);
    try {
      if (tab === 'new') {
        const created = await addIntakeClient({ ...values, managerId: null });
        if (referral) await fileReferral(created.id, referral, profileId, signerName).catch(() => null);
        if (managerId) await sendIntakeToStaff(created, managerId, profileId, signerName);
      } else if (clientId && managerId) {
        await assignIntakeCall(clientId, managerId);
        const c = (clients ?? []).find((x) => x.id === clientId);
        if (c) await sendIntakeToStaff({ id: c.id, name: c.name }, managerId, profileId, signerName);
      }
      toast({
        title: managerId
          ? `Added and sent to ${staff.find((s) => s.id === managerId)?.name ?? 'staff'}`
          : isReferral
            ? 'Added to Referrals'
            : 'Added to intake calls',
      });
      onAdded();
      onClose();
    } catch (e) {
      if (e instanceof MemberIdTakenError) {
        setTaken(e.match);
        return;
      }
      toast({ title: 'Could not add the client', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const field = (k: keyof typeof BLANK, label: string, placeholder?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`ic-${k}`}>{label}</Label>
      <Input id={`ic-${k}`} value={values[k]} placeholder={placeholder} onChange={set(k)} />
    </div>
  );

  if (step === 'choose') {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-lg" data-referral-step="choose">
          <DialogHeader>
            <DialogTitle>Add referral</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-sm font-medium hover:bg-muted/50 ${reading ? 'pointer-events-none opacity-70' : ''}`}
            >
              <FileUp className="h-6 w-6 text-primary" />
              {reading ? 'Reading the referral…' : 'Upload referral'}
              <input
                type="file"
                accept=".pdf,.doc,.docx,application/pdf"
                className="sr-only"
                disabled={reading}
                onChange={(e) => void upload(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              disabled={reading}
              onClick={() => setStep('details')}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border p-6 text-sm font-medium hover:bg-muted/50"
            >
              <Pencil className="h-6 w-6 text-primary" />
              Enter details manually
            </button>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto" data-referral-step={isReferral ? 'details' : undefined}>
        <DialogHeader>
          <DialogTitle>{isReferral ? 'Add referral' : 'Add client to intake calls'}</DialogTitle>
        </DialogHeader>
        {!isReferral && (
        <div className="flex w-fit rounded-lg border bg-muted/40 p-0.5 text-sm">
          {(
            [
              ['new', 'New client'],
              ['existing', 'Existing client'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-md px-3 py-1 ${tab === key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
            >
              {label}
            </button>
          ))}
        </div>
        )}

        {tab === 'new' ? (
          <div className="space-y-3">
            {/* A referral typed in by hand has no document to show. */}
            {(!isReferral || referral) && (
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed p-3 text-sm hover:bg-muted/50">
              <FileUp className="h-4 w-4" />
              {reading ? 'Reading the referral…' : referral ? referral.name : 'Upload referral'}
              <input
                type="file"
                accept=".pdf,.doc,.docx,application/pdf"
                className="sr-only"
                onChange={(e) => void upload(e.target.files?.[0])}
              />
            </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {field('first_name', 'First name')}
              {field('last_name', 'Last name')}
              {field('phone', 'Phone', '(609) 555-0100')}
              <div className="space-y-1.5">
                <Label>Insurance</Label>
                <Select value={values.insurance || undefined} onValueChange={(v) => setValues((x) => ({ ...x, insurance: v }))}>
                  <SelectTrigger aria-label="Insurance">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {MCO_OPTIONS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {field('member_id', 'Member ID')}
              {field('medicaid_id', 'Medicaid ID')}
              {field('date_of_birth', 'Date of birth', 'MM/DD/YYYY')}
              {field('address', 'Address')}
            </div>
          </div>
        ) : (
          <>
            <Input placeholder="Search clients without an intake" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="max-h-64 overflow-y-auto rounded-md border">
              {clients === null ? (
                <p className="p-3 text-sm text-muted-foreground">Loading.</p>
              ) : (
                (() => {
                  const matches = clients.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 50);
                  return matches.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">No clients without an intake.</p>
                  ) : (
                    matches.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setClientId(c.id);
                          setManagerId((m) => m ?? c.managerId);
                        }}
                        className={`block w-full px-3 py-2 text-left text-sm hover:bg-muted ${clientId === c.id ? 'bg-primary/10 font-medium' : ''}`}
                      >
                        {c.name}
                      </button>
                    ))
                  );
                })()
              )}
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <Label>Send to staff</Label>
          <Select value={managerId ?? undefined} onValueChange={setManagerId}>
            <SelectTrigger aria-label="Staff member to call">
              <SelectValue placeholder="Staff member to call" />
            </SelectTrigger>
            <SelectContent>
              {staff.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {taken && tab === 'new' && (
          <MemberIdTakenNotice
            memberId={taken.memberId}
            match={taken}
            onDone={onClose}
            onChangeMemberId={() => {
              setTaken(null);
              document.getElementById('ic-member_id')?.focus();
            }}
            onSamePerson={
              referral && profileId
                ? async (clientId, clientName) => {
                    try {
                      await fileReferral(clientId, referral, profileId, signerName);
                      toast({ title: `Referral added to ${clientName}` });
                    } catch (e) {
                      toast({ title: 'Could not add the referral', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
                    }
                  }
                : undefined
            }
          />
        )}
        <DialogFooter>
          {isReferral ? (
            <Button variant="outline" onClick={() => setStep('choose')} disabled={saving}>
              Back
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button
            onClick={() => void save()}
            disabled={!ready || saving || reading}
            className={managerId ? 'bg-green-600 text-white hover:bg-green-700' : ''}
          >
            {managerId ? 'Add and send to staff' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};


/** Every unanswered attempt on one client, newest first. */
const CallHistoryDialog: React.FC<{
  row: IntakeListRow | null;
  staffName: Map<string, string>;
  onClose: () => void;
}> = ({ row, staffName, onClose }) => {
  // Admins make calls too, and they are not in the case manager list.
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const missing = [...new Set((row?.calls ?? []).map((c) => c.called_by).filter((id): id is string => !!id && !staffName.has(id)))];
    if (!missing.length) return;
    void supabase
      .from('profiles')
      .select('id, first_name, last_name')
      .in('id', missing)
      .then(({ data }) =>
        setNames(new Map((data ?? []).map((p) => [p.id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()]))),
      );
  }, [row, staffName]);
  const nameOf = (id: string | null) => (id && (staffName.get(id) || names.get(id))) || 'Staff member';
  return (
  <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>Call history: {row?.name}</DialogTitle>
      </DialogHeader>
      <div className="max-h-[60vh] overflow-auto rounded-md border" data-call-history-list>
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Staff member</th>
              <th className="px-3 py-2">Method</th>
              <th className="px-3 py-2">Outcome</th>
              <th className="px-3 py-2">Follow-up</th>
            </tr>
          </thead>
          <tbody>
            {(row?.calls ?? []).map((c: IntakeCall) => (
              <React.Fragment key={c.id}>
                <tr className="border-t align-top">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{format(new Date(c.called_at), 'MM/dd/yyyy h:mm a')}</td>
                  <td className="px-3 py-2">{nameOf(c.called_by)}</td>
                  <td className="px-3 py-2">{METHOD_LABEL[c.method] ?? 'Phone'}</td>
                  <td className="px-3 py-2">{OUTCOME_LABEL[c.outcome]}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                    {c.next_follow_up ? format(new Date(`${c.next_follow_up}T12:00:00`), 'MM/dd/yyyy') : 'Not scheduled'}
                  </td>
                </tr>
                {c.notes && (
                  <tr>
                    <td colSpan={5} className="px-3 pb-2 text-xs text-muted-foreground">{c.notes}</td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Close</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);
};
