// Billing → Availity.
//
// Copies of the two Availity pages the agency works in — Eligibility and
// Benefits, and Claims and Encounters — laid out the same way, already filled
// in for one client, with a copy button beside every box. Sit one beside the
// real page and copy across. Nothing here is submitted anywhere.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Check, Copy, Search } from 'lucide-react';
import { digitsOnly } from '@/lib/ids';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { BillingClient } from '@/hooks/useBilling';
import { todayAgency, type BillingCycle } from '@/lib/billing';
import { isPracticing, PRACTICE_MESSAGE } from '@/lib/practiceMode';
import { isSandboxActive, TRAINING_MARK } from '@/lib/practice/sandbox';
import { fetchClientAuthorizations, type ClientAuthorization } from '@/lib/authorizations';
import { AvailitySend } from '@/components/billing/AvailitySend';
import {
  AGENCY_DIAGNOSIS_CODES,
  DEFAULT_DIAGNOSIS_CODE,
  OTHER_DIAGNOSIS_CODES,
  GENDER_OPTIONS,
  RELATIONSHIP_OPTIONS,
  REQUIRED_PROVIDER_FIELDS,
  billableCycles,
  claimSections,
  defaultCycle,
  eligibilitySections,
  findDiagnosisCode,
  loadAvailitySettings,
  patientControlNumber,
  usDate,
  type AvailityField,
  type AvailityGender,
  type AvailityProviderSettings,
  type BillableCycle,
  type Relationship,
} from '@/lib/availity';

interface Props {
  clients: BillingClient[];
  cycles: BillingCycle[];
  /** Writes a cycle back — the same writer the billing grid uses. */
  updateCycle: (id: string, patch: Partial<BillingCycle>) => Promise<void>;
  /** The client the billing list sent here. Its own picker is used when absent. */
  initialClientId?: string | null;
  /** Fired once a cycle has been marked billed, so the flow can ask about touchpoints. */
  onBilled?: (clientId: string, cycleId: string) => void;
  /** The clients whose filing window closes this month, shown as one-press buttons. */
  shortlist?: { id: string; label: string; note: string; urgent: boolean }[];
  /**
   * Open a client on a particular cycle, from the To bill list. A new object
   * each time, so pressing the same row twice opens it twice.
   */
  openRequest?: { clientId: string; cycleId?: string | null } | null;
  /**
   * The claim sheet: only the window, on the one billing period it was opened
   * for, eligibility then the claim on one page. No client search, no tabs.
   */
  sheet?: boolean;
  /** Fired when the window closes. */
  onClose?: () => void;
}

interface ClientExtras {
  date_of_birth: string | null;
  medicaid_id: string | null;
  address: string | null;
  gender: AvailityGender | null;
  /** The principal diagnosis already agreed for this client, when there is one. */
  diagnosis_code: string | null;
  subscriber_relationship: string | null;
}

const NO_EXTRAS: ClientExtras = {
  date_of_birth: null,
  medicaid_id: null,
  address: null,
  gender: null,
  diagnosis_code: null,
  subscriber_relationship: null,
};

/** The value the code dropdown uses for "something not in the list". */
const OTHER_CODE = '__other__';

/** One Availity box: its label, its value, and a button that copies it. */
/**
 * Orange marks a box worth looking at before it is pasted: one the app filled
 * from the client record, or one only a person can answer. Either way the
 * instruction is the same, so it is one colour rather than two.
 *
 * Everything else is a fixed answer or a box Availity fills in itself. Those
 * stay plain, or the marking means nothing.
 */
const CHECK_THIS = 'border-orange-400 bg-orange-50 text-orange-900';

/** The dropdown's stand-in for an empty value, which it cannot carry itself. */
const NOT_RECORDED = 'not-recorded';

const CopyField: React.FC<AvailityField & { control?: React.ReactNode }> = ({
  label,
  value,
  required,
  note,
  missing,
  source,
  tick,
  control,
}) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not reach the clipboard', {
        description: 'Select the text in the box and copy it by hand.',
      });
    }
  };

  return (
    <div className="space-y-1">
      <Label className="text-sm font-normal text-slate-700">
        {required && <span className="mr-1 text-red-600">*</span>}
        {label}
      </Label>
      {tick ? (
        <div className="flex min-h-10 items-center">
          <Checkbox checked disabled aria-label={label} />
        </div>
      ) : (
      <div className="flex gap-2">
        {control ? (
          // A dropdown or box answered here is marked the same as a copied
          // one. It was left white, so the fields most in need of a look —
          // gender and the diagnosis — were the ones that looked settled.
          <div
            className={`flex-1 ${
              source
                ? '[&_[role=combobox]]:border-orange-400 [&_[role=combobox]]:bg-orange-50 [&_[role=combobox]]:text-orange-900 [&_input]:border-orange-400 [&_input]:bg-orange-50 [&_input]:text-orange-900'
                : ''
            }`}
          >
            {control}
          </div>
        ) : (
          <div
            className={`flex min-h-10 flex-1 items-center rounded-md border px-3 py-2 text-sm ${
              missing
                ? 'border-red-300 bg-red-50 text-red-700'
                : source ? CHECK_THIS : 'border-slate-300 bg-white'
            }`}
          >
            {missing ? missing : value || <span className="text-muted-foreground">(leave blank)</span>}
          </div>
        )}
        <Button type="button" variant="outline" size="icon" onClick={copy} aria-label={`Copy ${label}`}>
          {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
};

export const AvailityPanel: React.FC<Props> = ({ clients, cycles, updateCycle, initialClientId, onBilled, shortlist, openRequest, sheet = false, onClose }) => {
  const [query, setQuery] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [extras, setExtras] = useState<ClientExtras>(NO_EXTRAS);
  const [authorizations, setAuthorizations] = useState<ClientAuthorization[]>([]);
  const [gender, setGender] = useState<AvailityGender>('');
  const [relationship, setRelationship] = useState<Relationship>('Self');
  const [diagnosisCode, setDiagnosisCode] = useState<string>(DEFAULT_DIAGNOSIS_CODE);
  const [customCode, setCustomCode] = useState('');
  const [cycleId, setCycleId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AvailityProviderSettings | null>(null);
  const [markingSubmitted, setMarkingSubmitted] = useState(false);
  const [page, setPage] = useState<'eligibility' | 'claim'>('eligibility');
  const [savingClient, setSavingClient] = useState(false);

  useEffect(() => {
    loadAvailitySettings().then(setSettings);
  }, []);

  // The billing list drives which client is shown; the internal picker is only
  // a fallback for opening this panel on its own.
  useEffect(() => {
    if (initialClientId) setClientId(initialClientId);
  }, [initialClientId]);

  useEffect(() => {
    if (!openRequest) return;
    setClientId(openRequest.clientId);
    setCycleId(openRequest.cycleId ?? null);
    setPage('claim');
  }, [openRequest]);

  const client = useMemo(() => clients.find((c) => c.id === clientId) ?? null, [clients, clientId]);

  const loadExtras = useCallback(async (id: string) => {
    const [clientRow, intakeRow, auths] = await Promise.all([
      supabase
        .from('clients')
        .select('date_of_birth, medicaid_id, address, diagnosis_code, subscriber_relationship')
        .eq('id', id)
        .maybeSingle(),
      supabase.from('client_intakes').select('gender').eq('client_id', id).maybeSingle(),
      fetchClientAuthorizations(id).catch(() => [] as ClientAuthorization[]),
    ]);
    const intakeGender = intakeRow.data?.gender;
    const known: AvailityGender | null =
      intakeGender === 'Male' ? 'Male' : intakeGender === 'Female' ? 'Female' : null;
    const stored = clientRow.data?.diagnosis_code?.trim() || null;
    const storedRelationship = clientRow.data?.subscriber_relationship?.trim() || null;
    setExtras({
      date_of_birth: clientRow.data?.date_of_birth ?? null,
      medicaid_id: clientRow.data?.medicaid_id ?? null,
      address: clientRow.data?.address ?? null,
      gender: known,
      diagnosis_code: stored,
      subscriber_relationship: storedRelationship,
    });
    // Reopen on whatever was agreed for this client last time.
    setDiagnosisCode(stored ?? DEFAULT_DIAGNOSIS_CODE);
    setCustomCode(stored && !findDiagnosisCode(stored) ? stored : '');
    // Blank unless the intake recorded it. A name is not evidence, and a
    // guessed gender on a claim is worse than a box somebody has to fill.
    setGender(known ?? '');
    setRelationship((storedRelationship as Relationship) ?? 'Self');
    setAuthorizations(auths);
  }, []);

  useEffect(() => {
    if (clientId) loadExtras(clientId);
  }, [clientId, loadExtras]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = clients.filter((c) => c.status === 'active' && !c.deleted_at);
    if (!q) return active.slice(0, 8);
    return active
      .filter((c) => `${c.first_name} ${c.last_name} ${c.member_id ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [clients, query]);

  /** Every ended cycle for this client, oldest first, with its filing deadline. */
  const cycleRows = useMemo<BillableCycle[]>(() => {
    if (!clientId) return [];
    return billableCycles(
      cycles.filter((c) => c.client_id === clientId),
      authorizations,
    );
  }, [cycles, clientId, authorizations]);

  // Open on the oldest cycle that can still be filed — the one closest to
  // falling outside the six-month window. A choice already made is kept:
  // marking a cycle submitted refreshes this list, and that must not drag the
  // selection back to the top of the backlog.
  useEffect(() => {
    setCycleId((current) =>
      current && cycleRows.some((r) => r.cycle.id === current)
        ? current
        : (defaultCycle(cycleRows)?.cycle.id ?? null),
    );
  }, [cycleRows]);

  const selected = useMemo(
    () => cycleRows.find((r) => r.cycle.id === cycleId) ?? null,
    [cycleRows, cycleId],
  );

  const availityClient = useMemo(() => {
    if (!client) return null;
    return {
      first_name: client.first_name,
      last_name: client.last_name,
      member_id: client.member_id,
      date_of_birth: extras.date_of_birth,
      address: extras.address,
      insurance: client.insurance,
      level_of_need: client.level_of_need,
    };
  }, [client, extras]);

  // Both Availity pages are worked in order for one client, so both are built.
  const eligibilityFields = useMemo(() => {
    if (!availityClient || !settings) return [];
    return eligibilitySections({ client: availityClient, settings, gender, relationship });
  }, [availityClient, settings, gender, relationship]);

  const claimFields = useMemo(() => {
    if (!availityClient || !settings || !selected) return [];
    return claimSections({
      client: availityClient,
      settings,
      gender,
      relationship,
      selected,
      diagnosisCode,
    });
  }, [availityClient, settings, gender, relationship, selected, diagnosisCode]);


  /**
   * Filing the claim on Availity is the real event; this records that it
   * happened, so the cycle stops appearing as work. The control number goes in
   * as the claim number when there is not one already, and the picker moves on
   * to the next cycle so a backlog can be worked straight through.
   */
  // The answers that describe the client rather than the claim are written back
  // as they are changed, so the next cycle opens on them and nobody retypes.
  // Debounced because the custom diagnosis box is typed into character by
  // character.
  useEffect(() => {
    if (!clientId) return;
    const code = diagnosisCode.trim().toUpperCase();
    const changed =
      (code || null) !== extras.diagnosis_code ||
      relationship !== (extras.subscriber_relationship ?? 'Self');
    if (!changed) return;
    const timer = setTimeout(async () => {
      const patch: { diagnosis_code?: string; subscriber_relationship?: string } = {};
      if (code && code !== extras.diagnosis_code) patch.diagnosis_code = code;
      if (relationship !== (extras.subscriber_relationship ?? 'Self')) {
        patch.subscriber_relationship = relationship;
      }
      if (!Object.keys(patch).length) return;
      const { error } = await supabase.from('clients').update(patch).eq('id', clientId);
      if (error) {
        toast.error('Could not remember that for this client', { description: error.message });
        return;
      }
      setExtras((e) => ({
        ...e,
        diagnosis_code: patch.diagnosis_code ?? e.diagnosis_code,
        subscriber_relationship: patch.subscriber_relationship ?? e.subscriber_relationship,
      }));
    }, 800);
    return () => clearTimeout(timer);
  }, [clientId, diagnosisCode, relationship, extras.diagnosis_code, extras.subscriber_relationship]);

  // The answers are written back as they change, but a person filling a form in
  // wants a Save they can press. This writes the same three answers now and
  // says so, rather than leaving them wondering whether it took.
  const saveToClient = async () => {
    if (!clientId) return;
    setSavingClient(true);
    try {
      const code = diagnosisCode.trim().toUpperCase();
      const { error } = await supabase
        .from('clients')
        .update({
          diagnosis_code: code || null,
          subscriber_relationship: relationship,
        })
        .eq('id', clientId);
      if (error) throw error;
      setExtras((e) => ({ ...e, diagnosis_code: code || null, subscriber_relationship: relationship }));
      toast.success('Saved to the client record', {
        description: 'The next cycle for this client opens on these answers.',
      });
    } catch (err) {
      toast.error('Could not save to the client record', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingClient(false);
    }
  };

  const patchClient = async (patch: Record<string, string | null>, label: string) => {
    if (!clientId) return;
    const { error } = await supabase.from('clients').update(patch).eq('id', clientId);
    if (error) {
      toast.error(`Could not save the ${label}`, { description: error.message });
      return;
    }
    await loadExtras(clientId);
    toast.success(`${label} saved to the client record`);
  };

  const controlFor = (edit: AvailityField['edit']): React.ReactNode => {
    if (edit === 'gender') {
      return (
        <Select
          value={gender || NOT_RECORDED}
          onValueChange={(v) => setGender((v === NOT_RECORDED ? '' : v) as AvailityGender)}
        >
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NOT_RECORDED}>Not recorded</SelectItem>
            {GENDER_OPTIONS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    }
    if (edit === 'relationship') {
      return (
        <Select value={relationship} onValueChange={(v) => setRelationship(v as Relationship)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {RELATIONSHIP_OPTIONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    }
    if (edit === 'diagnosis') {
      return (
        <div className="space-y-2">
          <Select
            value={findDiagnosisCode(diagnosisCode) ? diagnosisCode : OTHER_CODE}
            onValueChange={(v) => setDiagnosisCode(v === OTHER_CODE ? customCode : v)}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>The codes we use</SelectLabel>
                {AGENCY_DIAGNOSIS_CODES.map((d) => (
                  <SelectItem key={d.code} value={d.code}>{d.code} — {d.description}</SelectItem>
                ))}
              </SelectGroup>
              <SelectGroup>
                <SelectLabel>Other Z59 codes</SelectLabel>
                {OTHER_DIAGNOSIS_CODES.map((d) => (
                  <SelectItem key={d.code} value={d.code}>
                    {d.code} — {d.description}{d.billable === false ? ' (category only)' : ''}
                  </SelectItem>
                ))}
              </SelectGroup>
              <SelectGroup>
                <SelectLabel>Something else</SelectLabel>
                <SelectItem value={OTHER_CODE}>Another code…</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          {!findDiagnosisCode(diagnosisCode) && (
            <Input
              placeholder="Type the code without the decimal point, e.g. Z59819"
              value={customCode}
              onChange={(e) => { setCustomCode(e.target.value); setDiagnosisCode(e.target.value.trim().toUpperCase()); }}
            />
          )}
        </div>
      );
    }
    // The remaining three live on the client record. A blank box here is the
    // only place a person notices it is missing, so it is typed in here too.
    if (edit === 'dob') {
      return (
        <Input
          type="date"
          defaultValue={extras.date_of_birth ?? ''}
          onBlur={(e) => {
            const v = e.target.value;
            if (v && v !== extras.date_of_birth) patchClient({ date_of_birth: v }, 'date of birth');
          }}
        />
      );
    }
    if (edit === 'memberId') {
      return (
        <Input
          defaultValue={client?.member_id ?? ''}
          placeholder="Member ID"
          onBlur={(e) => {
            const v = digitsOnly(e.target.value);
            if (v && v !== (client?.member_id ?? '')) patchClient({ member_id: v }, 'member ID');
          }}
        />
      );
    }
    if (edit === 'address') {
      return (
        <Input
          defaultValue={extras.address ?? ''}
          placeholder="12 Main St, Newark, NJ 07102"
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== (extras.address ?? '')) patchClient({ address: v }, 'address');
          }}
        />
      );
    }
    return null;
  };

  const renderSections = (list: { title: string; fields: AvailityField[] }[]) => (
    <>
      {list.map((section) => (
      <Card key={section.title} className="overflow-hidden">
        <div className="border-b bg-slate-50 px-4 py-3">
          <h3 className="text-base font-semibold text-slate-900">{section.title}</h3>
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {section.fields.map((f) => (
            <CopyField
              key={f.label}
              {...f}
              note={
                f.edit === 'gender' && !extras.gender
                  ? gender
                    ? 'Not recorded on the intake — chosen here. Check it before you submit.'
                    : 'Not recorded on the intake. Choose one before you submit.'
                  : f.note
              }
              control={f.edit ? controlFor(f.edit) : undefined}
            />
          ))}
        </div>
      </Card>
      ))}
    </>
  );

  const markSubmitted = async () => {
    if (!selected || !availityClient) return;
    setMarkingSubmitted(true);
    try {
      const patch: Partial<BillingCycle> = {
        billing_status: 'Submitted',
        submitted_date: todayAgency(),
      };
      if (!selected.cycle.claim_number) {
        patch.claim_number = patientControlNumber(availityClient) || null;
      }
      await updateCycle(selected.cycle.id, patch);
      if (clientId) onBilled?.(clientId, selected.cycle.id);
      if (sheet) {
        toast.success('Marked as billed');
        closeWindow();
        return;
      }
      toast.success(`Cycle ${selected.cycle.cycle_number} marked as billed`, {
        description: 'It moves to Revenue and leaves the list of clients to bill.',
      });
      const next = cycleRows.find(
        (r) =>
          r.billable &&
          r.cycle.id !== selected.cycle.id &&
          r.cycle.billing_status !== 'Submitted' &&
          r.cycle.cycle_start > selected.cycle.cycle_start,
      );
      if (next) setCycleId(next.cycle.id);
    } catch (err: any) {
      // A walkthrough presses the real button with saving switched off; the
      // sheet closes so the walkthrough can go on to the next screen.
      if (sheet && isPracticing()) {
        toast.message(PRACTICE_MESSAGE);
        closeWindow();
        return;
      }
      toast.error('Could not update the cycle', { description: err.message });
    } finally {
      setMarkingSubmitted(false);
    }
  };

  const closeWindow = () => {
    setClientId(null);
    onClose?.();
  };

  const missingProvider = settings
    ? REQUIRED_PROVIDER_FIELDS.filter((f) => !(settings[f] as string)?.trim())
    : [];

  return (
    <div className="space-y-4">
      {!sheet && (
      <Card className="p-4">
        <div className="space-y-3">
          {!!missingProvider.length && (
            <div className="flex animate-rise items-center gap-3 rounded-lg border border-attention-border bg-attention-soft px-4 py-3 text-sm font-medium text-attention">
              {missingProvider.length} of the agency's own details have not been entered, so those
              boxes will be blank. Press <b>Edit agency details</b> to complete them.
            </div>
          )}

          {!!shortlist?.length && (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                The following {shortlist.length} claims must be submitted this month
              </p>
              <div className="flex flex-wrap gap-2">
                {shortlist.map((c) => (
                  <Button
                    key={c.id}
                    size="sm"
                    variant={c.id === clientId ? 'default' : 'outline'}
                    className={c.id === clientId ? '' : c.urgent ? 'border-red-300 text-red-800 hover:bg-red-50' : ''}
                    onClick={() => setClientId(c.id)}
                  >
                    {c.label}
                    <span className="ml-1.5 opacity-70">· {c.note}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search for another client by name or member ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {/* Results only while searching. There are far too many clients to
              list them all as buttons. */}
          {!!query.trim() && (
            <div className="divide-y rounded-md border">
              {matches.slice(0, 8).map((c) => (
                <button
                  key={c.id}
                  className={`flex w-full items-center justify-between gap-3 p-3 text-left text-sm hover:bg-slate-50 ${c.id === clientId ? 'bg-slate-100' : ''}`}
                  onClick={() => {
                    setClientId(c.id);
                    setQuery('');
                  }}
                >
                  <span>
                    <b>
                      {c.last_name}, {c.first_name}
                    </b>
                    <span className="text-muted-foreground">
                      {' '}
                      · {c.member_id ?? 'No member ID'} · {c.insurance ?? 'No MCO'}
                    </span>
                  </span>
                </button>
              ))}
              {!matches.length && (
                <p className="p-3 text-sm text-muted-foreground">No active client matches that.</p>
              )}
            </div>
          )}

          {client && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-slate-50 px-3 py-2 text-sm">
              <span>
                <b>
                  {client.first_name} {client.last_name}
                </b>
                <span className="text-muted-foreground">
                  {' '}
                  · {client.member_id ?? 'No member ID'} · {client.insurance ?? 'No MCO'}
                </span>
              </span>
            </div>
          )}
        </div>
      </Card>
      )}

      <Dialog open={!!client} onOpenChange={(open) => !open && closeWindow()}>
        <DialogContent className="flex max-h-[94vh] max-w-6xl flex-col gap-0 p-0">
          <DialogHeader className="border-b px-6 py-4">
            <DialogTitle>
              {client ? `${client.first_name} ${client.last_name}` : ''}
              {sheet ? ' · Claim sheet' : ' — Availity'}
            </DialogTitle>
            {!sheet && (
              <p className="text-sm text-muted-foreground">
                Use the steps below, or put this beside the Availity page and copy each box across.
              </p>
            )}
          </DialogHeader>

          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {client && sheet && (
          <>
            <h3 className="text-lg font-semibold">1. Check eligibility</h3>
            {renderSections(eligibilityFields)}
            {availityClient && settings && (
              <AvailitySend page="eligibility" client={availityClient} settings={settings} gender={gender} relationship={relationship}
                selected={selected} diagnosisCode={diagnosisCode} updateCycle={updateCycle}
                onBilled={() => clientId && selected && onBilled?.(clientId, selected.cycle.id)} />
            )}
            <h3 className="pt-2 text-lg font-semibold">2. File the claim</h3>
            {selected ? (
              <>
                <p className="text-sm">
                  Billing period {usDate(selected.cycle.cycle_start)} – {usDate(selected.cycle.cycle_end)} · Last day to bill{' '}
                  {usDate(selected.deadline)}
                </p>
                {renderSections(claimFields)}
                {availityClient && settings && (
              <AvailitySend page="claim" client={availityClient} settings={settings} gender={gender} relationship={relationship}
                selected={selected} diagnosisCode={diagnosisCode} updateCycle={updateCycle}
                onBilled={() => clientId && selected && onBilled?.(clientId, selected.cycle.id)} />
            )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">This billing period cannot be billed.</p>
            )}
          </>
        )}
        {client && !sheet && (
          <>
          {/* One Availity page at a time, chosen by tab, in the order they are
              worked: check the client is covered, then file the claim. */}
          <div className="flex w-fit rounded-lg border bg-white p-1">
            <Button
              variant={page === 'eligibility' ? 'default' : 'ghost'}
              onClick={() => setPage('eligibility')}
            >
              Eligibility and Benefits
            </Button>
            <Button variant={page === 'claim' ? 'default' : 'ghost'} onClick={() => setPage('claim')}>
              Claims and Encounters
            </Button>
          </div>

          {page === 'eligibility' && (
            <>
              {renderSections(eligibilityFields)}
              {availityClient && settings && (
                <AvailitySend page="eligibility" client={availityClient} settings={settings} gender={gender} relationship={relationship}
                  selected={selected} diagnosisCode={diagnosisCode} updateCycle={updateCycle}
                  onBilled={() => clientId && selected && onBilled?.(clientId, selected.cycle.id)} />
              )}
              <Card className="border-slate-300 bg-slate-50 p-4">
                <p className="text-sm">
                  Then press <span className="font-semibold">Submit</span> at the bottom of the
                  Availity page.
                </p>
              </Card>
            </>
          )}

          {page === 'claim' && (
            <>
            <Card className="p-4">
              <div className="mb-2">
                <p className="text-sm font-medium">Eligible billing cycles</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {cycleRows.map((row) => {
                  const isSelected = row.cycle.id === cycleId;
                  return (
                    <Button
                      key={row.cycle.id}
                      size="sm"
                      variant={isSelected ? 'default' : 'outline'}
                      disabled={!row.billable}
                      className={!row.billable ? 'opacity-50' : ''}
                      onClick={() => setCycleId(row.cycle.id)}
                    >
                      {usDate(row.cycle.cycle_start)} – {usDate(row.cycle.cycle_end)}
                      {!row.billable
                        ? ' · past the six-month window'
                        : row.cycle.billing_status === 'Submitted'
                          ? ' · submitted'
                          : ` · ${row.daysLeft} days left`}
                    </Button>
                  );
                })}
                {!cycleRows.length && (
                  <p className="text-sm text-muted-foreground">
                    No cycle has finished yet, so there is nothing to bill for this client.
                  </p>
                )}
              </div>
              {selected && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant="secondary">Cycle {selected.cycle.cycle_number}</Badge>
                  <span className="text-muted-foreground">
                    Must be filed by {usDate(selected.deadline)}.
                  </span>
                  {selected.cycle.billing_status === 'Submitted' && (
                    <Badge variant="secondary" className="bg-amber-100 text-amber-900">
                      Already billed
                    </Badge>
                  )}
                </div>
              )}
            </Card>

          {selected && (
            <>
              {renderSections(claimFields)}
              {availityClient && settings && (
                <AvailitySend page="claim" client={availityClient} settings={settings} gender={gender} relationship={relationship}
                  selected={selected} diagnosisCode={diagnosisCode} updateCycle={updateCycle}
                  onBilled={() => clientId && selected && onBilled?.(clientId, selected.cycle.id)} />
              )}

              <Card className="border-slate-300 bg-slate-50 p-4">
                <div className="space-y-3">
                  <p className="text-sm">
                    Then press <span className="font-semibold">Continue</span> at the bottom of the
                    Availity page — the claim is reviewed on the next screen before it is sent.{' '}
                    <span className="font-semibold">Save as Draft</span> keeps it if you need to stop.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                    {selected.cycle.billing_status === 'Submitted' ? (
                      <Badge variant="secondary" className="bg-green-100 text-green-800">
                        Cycle {selected.cycle.cycle_number} is already billed
                      </Badge>
                    ) : (
                      <>
                        <Button onClick={markSubmitted} disabled={markingSubmitted}>
                          {markingSubmitted
                            ? 'Saving…'
                            : `Mark cycle ${selected.cycle.cycle_number} as billed`}
                        </Button>
                        <p className="text-xs text-muted-foreground">
                          Saves today as the date billed and stores the control number as the claim
                          number. The cycle then moves to Revenue. Press this after Availity accepts
                          the claim, not before.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            </>
          )}
            </>
          )}
              </>
            )}
          </div>

          <DialogFooter className="flex-wrap gap-2 border-t px-6 py-4">
            <Button variant="ghost" onClick={closeWindow}>
              Close
            </Button>
            <Button variant="outline" onClick={saveToClient} disabled={savingClient}>
              {savingClient ? 'Saving…' : 'Save to client details'}
            </Button>
            {selected && selected.cycle.billing_status !== 'Submitted' && (
              <p className="basis-full text-sm font-medium text-foreground sm:order-first sm:mr-auto sm:basis-auto">
                Mark as billed does not submit the claim. Submit it in Availity first.
              </p>
            )}
            {/* Training never opens Availity: this stands in for submitting there. */}
            {isSandboxActive() && selected && selected.cycle.billing_status !== 'Submitted' && (
              <Button
                variant="outline"
                className="border-2 border-dashed border-violet-500 bg-violet-50 text-violet-900 hover:bg-violet-100"
                onClick={() => window.dispatchEvent(new CustomEvent(TRAINING_MARK, { detail: 'availity' }))}
              >
                <span className="mr-2 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                  Training only
                </span>
                Pretend I submitted it in Availity
              </Button>
            )}
            {sheet && selected && selected.cycle.billing_status !== 'Submitted' && (
              <Button onClick={markSubmitted} disabled={markingSubmitted}>
                {markingSubmitted ? 'Saving…' : 'Mark as billed'}
              </Button>
            )}
            {!sheet && page === 'claim' && selected && selected.cycle.billing_status !== 'Submitted' && (
              <Button onClick={markSubmitted} disabled={markingSubmitted}>
                {markingSubmitted ? 'Saving…' : `Save and mark cycle ${selected.cycle.cycle_number} as billed`}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AvailityPanel;
