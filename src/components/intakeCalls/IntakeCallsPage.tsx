// Intake calls: every new member from the first call to a reviewed package.
//
//   New -> Pending -> In progress -> Completed (then each package form is reviewed)
//
// Staff see their own clients: they report each call (No answer) or start the
// intake once reached, then complete the package (Client Intake, IAT, LON,
// HSP). Admins see everyone, assign each call to a staff member, add any
// client who has no intake, and review each package: open a form, comment on
// a wrong answer (the staff member is notified), and mark it reviewed.
// Built on the intake call tracking (src/lib/intakeCalls.ts): the same call
// log and statuses the Clients page and the client record use.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { CloseCaseDialog } from '@/components/CloseCaseDialog';
import { Archive, Check, ChevronDown, FileText, FileUp, MoreHorizontal, MessageSquare, PhoneCall, PhoneMissed, Plus, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useEffectiveProfileId } from '@/hooks/useEffectiveProfileId';
import { useCaseManagers } from '@/hooks/useCaseManagers';
import { PDF_TEMPLATES, TemplateFillDialog } from '@/components/forms/TemplateFillDialog';
import { Label } from '@/components/ui/label';
import { MCO_OPTIONS } from '@/lib/billing';
import { readReferral } from '@/lib/referralReading';
import type { FormRow } from '@/components/forms/FormsHub';
import {
  addIntakeClient,
  assignIntakeCall,
  clientsWithoutIntake,
  fileReferral,
  daysSince,
  INTAKE_STATUS_LABEL,
  INTAKE_STATUS_SHORT,
  loadIntakeList,
  markFormsReviewed,
  markIntakeCallReached,
  OUTCOME_LABEL,
  sendIntakeToStaff,
  type IntakeListRow,
  type IntakeStatus,
  type PackageForm,
} from '@/lib/intakeCalls';
import { ReportCallDialog, type ReportCallFor } from './ReportCallDialog';
import { IntakeDetails } from './IntakeDetails';

export const STATUS_CLASS: Record<IntakeStatus, string> = {
  new: 'border-transparent bg-danger/10 text-danger hover:bg-danger/10',
  pending: 'border-transparent bg-attention-soft text-attention hover:bg-attention-soft',
  in_progress: 'border-transparent bg-accent text-primary hover:bg-accent',
  completed: 'border-transparent bg-success-soft text-success hover:bg-success-soft',
};

/** The four columns every row shares: client, status, case manager, actions. */
const ROW_COLUMNS = 'md:grid-cols-[minmax(0,1fr)_180px_200px_312px]';

type Filter = IntakeStatus;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'new', label: INTAKE_STATUS_SHORT.new },
  { id: 'pending', label: INTAKE_STATUS_SHORT.pending },
  { id: 'in_progress', label: INTAKE_STATUS_SHORT.in_progress },
  { id: 'completed', label: INTAKE_STATUS_SHORT.completed },
];
const inFilter = (r: IntakeListRow, f: Filter) => r.status === f;

/** The detail under a client's status. */
export function statusDetail(r: IntakeListRow): string {
  if (r.status === 'completed') {
    if (r.reviewed) return 'Package reviewed';
    const left = r.forms.filter((f) => f.state === 'not_started' || f.state === 'draft').map((f) => f.short);
    return left.length ? `Still to complete: ${left.join(', ')}` : 'All forms completed';
  }
  if (r.status === 'in_progress') return 'Intake started';
  if (!r.calls.length) {
    const d = daysSince(r.since);
    const when = d === 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`;
    return r.status === 'new' ? `Received ${when}` : `Sent ${when}, awaiting outreach`;
  }
  const last = r.calls[0];
  return `${r.calls.length} ${r.calls.length === 1 ? 'call' : 'calls'} · last ${format(new Date(last.called_at), 'MMM d')} (${OUTCOME_LABEL[last.outcome]})`;
}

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
}> = ({ onOpenClient, embedded = false }) => {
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
  /** A staff member picked in a row's dropdown, not sent yet. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [signerName, setSignerName] = useState('');
  /** Rows whose details are open. */
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const load = useCallback(() => {
    void loadIntakeList()
      .then(setRows)
      .catch((e) => {
        setRows([]);
        toast({ title: 'Could not load intake calls', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
      });
  }, [toast]);
  useEffect(load, [load]);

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
  const count = (f: Filter) => (rows ?? []).filter((r) => inFilter(r, f)).length;
  // Admins land on new referrals (or packages to review), staff on their pending calls.
  const active: Filter =
    filter ?? (isAdmin ? (count('new') ? 'new' : 'completed') : count('pending') ? 'pending' : 'in_progress');
  const shown = (rows ?? []).filter((r) => inFilter(r, active));
  const filters = isAdmin ? FILTERS : FILTERS.filter((f) => f.id !== 'new');

  /** The Client Intake for this person: their draft, if one was started, or a new one. */
  const openIntake = (r: IntakeListRow) => {
    const draft = r.forms.find((f) => f.type === 'Client Intake' && f.state === 'draft' && f.row);
    if (draft) setOpening(draft);
    else setIntakeFor(r);
  };

  const start = async (r: IntakeListRow) => {
    if (!profileId) return;
    try {
      await markIntakeCallReached(r.clientId, profileId);
      openIntake(r);
    } catch (e) {
      toast({ title: 'Could not start the intake', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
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

  const review = async (forms: PackageForm[]) => {
    if (!profileId) return;
    const ids = forms.filter((f) => f.state === 'completed' && f.row).map((f) => String(f.row!.id));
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
          <h2 className="text-[17px] font-semibold text-foreground">Intake calls</h2>
        ) : (
          <h1 className="animate-rise text-2xl md:text-[32px] font-semibold tracking-tight text-foreground">Intake calls</h1>
        )}
        {isAdmin && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Add client
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={active === f.id}
            onClick={() => setFilter(f.id)}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] transition-all active:scale-[0.97] ${
              active === f.id ? 'border-primary bg-accent font-semibold text-primary' : 'border-input bg-card font-medium text-foreground hover:border-primary/40'
            }`}
          >
            {f.label} <span className={`text-xs font-semibold tabular-nums ${active === f.id ? 'text-primary' : 'text-muted-foreground'}`}>{count(f.id)}</span>
          </button>
        ))}
      </div>

      {rows === null ? (
        <p className="text-sm text-muted-foreground">Loading.</p>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border bg-background p-6 text-center text-sm text-muted-foreground">
          {active === 'new'
            ? 'No new referrals.'
            : active === 'pending'
              ? 'No members awaiting outreach.'
              : active === 'in_progress'
                ? 'No intakes in progress.'
                : 'No completed intakes.'}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {/* Every row shares these four columns, so status, case manager and
              buttons line up whatever the name or the buttons are. */}
          <div className={`hidden border-b border-border bg-muted/50 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid md:gap-4 ${ROW_COLUMNS}`}>
            <span>Client</span>
            <span>Status</span>
            <span>Case manager</span>
            <span className="text-right">Actions</span>
          </div>
          <div className="stagger divide-y divide-border/70">
          {shown.map((r) => {
            const inReview = r.status === 'completed';
            const toReview = r.forms.filter((f) => f.state === 'completed');
            return (
              <div key={r.clientId} className="space-y-3 px-5 py-3.5 transition-colors hover:bg-muted/30">
                <div className={`grid gap-3 md:items-center md:gap-4 ${ROW_COLUMNS}`}>
                  <div className="min-w-0">
                    <button type="button" onClick={() => onOpenClient(r.clientId)} title={r.name} className="block max-w-full truncate text-left text-[15px] font-semibold text-foreground hover:underline">
                      {r.name}
                    </button>
                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                      {r.phone && (
                        <a href={`tel:${r.phone}`} className="hover:underline">
                          {r.phone}
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => toggle(r.clientId)}
                        aria-expanded={open.has(r.clientId)}
                        className="inline-flex items-center gap-0.5 text-primary hover:underline"
                      >
                        Details
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open.has(r.clientId) ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <Badge variant="secondary" className={STATUS_CLASS[r.status]} title={INTAKE_STATUS_LABEL[r.status]}>
                      {INTAKE_STATUS_SHORT[r.status]}
                    </Badge>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{statusDetail(r)}</p>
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
                    {!inReview && (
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
                            Close case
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
                    {isAdmin && r.status === 'completed' && toReview.length > 0 && (
                      <Button size="sm" onClick={() => void review(toReview)}>
                        <Check className="mr-1.5 h-4 w-4" />
                        Mark reviewed
                      </Button>
                    )}
                  </div>
                </div>

                {open.has(r.clientId) && <IntakeDetails row={r} staffName={staffName} onSaved={load} />}

                {inReview && (
                  <div className="flex flex-wrap gap-2">
                    {r.forms.map((f) => {
                      const chip = FORM_CHIP[f.state];
                      return (
                        <button
                          key={f.type}
                          type="button"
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
              </div>
            );
          })}
          </div>
        </div>
      )}

      <ReportCallDialog target={reportFor} onClose={() => setReportFor(null)} onSaved={load} />
      <CloseCaseDialog
        open={!!closing}
        onOpenChange={(o) => !o && setClosing(null)}
        clientId={closing?.clientId ?? ''}
        clientName={closing?.name ?? ''}
        onClosed={() => {
          setClosing(null);
          void load();
        }}
      />
      {adding && (
        <AddClientDialog staff={staff} signerName={signerName} onClose={() => setAdding(false)} onAdded={load} />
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
            load();
          }}
          onSubmitted={load}
        />
      )}
      {opening?.row && profileId && (
        <TemplateFillDialog
          existing={opening.row as unknown as FormRow}
          profileId={profileId}
          signerName={signerName || 'Admin'}
          onClose={() => {
            setOpening(null);
            load();
          }}
          onSubmitted={() => {
            // An admin who saves a form after reading it through has reviewed it.
            if (isAdmin && opening.state === 'completed') void review([opening]);
            else load();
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
  referral_notes: '',
};

/**
 * An admin adds a client to intake calls: a new client (from a referral, which
 * can be uploaded and read), or an existing client who has no intake.
 */
const AddClientDialog: React.FC<{
  staff: { id: string; name: string }[];
  signerName: string;
  onClose: () => void;
  onAdded: () => void;
}> = ({ staff, signerName, onClose, onAdded }) => {
  const { toast } = useToast();
  const profileId = useEffectiveProfileId();
  const [tab, setTab] = useState<'new' | 'existing'>('new');
  const [values, setValues] = useState(BLANK);
  const [referral, setReferral] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [clients, setClients] = useState<{ id: string; name: string; managerId: string | null }[] | null>(null);
  const [search, setSearch] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [managerId, setManagerId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
    }
  };

  const ready =
    tab === 'new'
      ? !!(values.first_name.trim() && values.last_name.trim() && values.phone.trim() && values.insurance)
      : !!(clientId && managerId);

  const save = async () => {
    if (!ready || !profileId) return;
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
      toast({ title: managerId ? `Added and sent to ${staff.find((s) => s.id === managerId)?.name ?? 'staff'}` : 'Added to intake calls' });
      onAdded();
      onClose();
    } catch (e) {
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add client to intake calls</DialogTitle>
        </DialogHeader>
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

        {tab === 'new' ? (
          <div className="space-y-3">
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
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="ic-notes">Notes</Label>
                <Textarea
                  id="ic-notes"
                  rows={2}
                  value={values.referral_notes}
                  onChange={(e) => setValues((v) => ({ ...v, referral_notes: e.target.value }))}
                />
              </div>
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
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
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
