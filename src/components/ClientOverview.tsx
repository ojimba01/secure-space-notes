// The client record: the same rows to read and to edit.
//
// Editing used to swap this section for a differently-shaped form, so the page
// you were reading was replaced by a page you were typing in and every field
// moved. Now the row stays exactly where it is and its value becomes the
// control for that value — a box for a name, a date picker for a date, a list
// for a county. Nothing reflows, so nothing has to be found twice.
import { StatusPill, statusWord } from '@/components/StatusPill';
import React, { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useViewAs } from '@/components/ViewAsProvider';
import { VisitAvailabilitySection } from '@/components/VisitAvailability';
import { formatDay } from '@/lib/dates';
import { Check, Plus, X } from 'lucide-react';
import { ToastAction } from '@/components/ui/toast';
import { undoAccept, type FieldProposal } from '@/lib/documentProposals';
import type { AuthorizationProposal } from '@/lib/authorizationProposals';
import {
  acceptAuthorization,
  acceptField,
  authKey,
  dismissSuggestion,
  fieldKey,
  loadSuggestions,
  type Suggestions,
} from '@/lib/documentSuggestions';
import { MCO_OPTIONS, addDays, hspDueDateFor } from '@/lib/billing';
import { NJ_COUNTIES } from '@/lib/clientIntake';
import { PartialSaveError, saveClientEdit, type ClientEditValues } from '@/lib/saveClientEdit';
import { CloseCaseDialog } from '@/components/CloseCaseDialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { regenerateTouchpointsForClient, regenerateTouchpointsForStaff } from '@/lib/touchpoints';
import { supabase } from '@/integrations/supabase/client';
import { visibleProfiles } from '@/lib/testAccounts';
import { caseManagerName as nameOf, fetchActiveCaseManagers } from '@/lib/billingSync';
import {
  clearedAuthorizations,
  editAuthorizationDates,
  editAuthorizationNumbers,
  type ClearedPeriod,
} from '@/lib/clientAuthorizationDates';

const REASON_CLOSED_OPTIONS = [
  'Housed', 'Moved', 'Lost Contact', 'Deceased',
  'Transferred to Other Agency', 'Medicaid Expired', 'Other',
] as const;

export interface OverviewClient {
  id: string;
  first_name: string;
  last_name: string;
  email?: string;
  phone?: string;
  address?: string;
  member_id?: string;
  medicaid_id?: string | null;
  njhmis_id?: string | null;
  insurance?: string;
  mco_housing_manager?: string | null;
  level_of_need?: string;
  lon_score?: number | null;
  county?: string;
  status: string;
  intake_date: string;
  date_of_birth?: string;
  iat_date?: string | null;
  auth_30_start?: string | null;
  auth_30_end?: string | null;
  auth_150_start?: string | null;
  auth_150_end?: string | null;
  auth_180_start?: string | null;
  auth_180_end?: string | null;
  hsp_150_date?: string | null;
  hsp_180_date?: string | null;
  auth_30_number?: string | null;
  auth_150_number?: string | null;
  auth_180_number?: string | null;
  assigned_employee_id?: string | null;
  closed_date?: string | null;
  reason_closed?: string | null;
  notes?: string;
}

/**
 * One field: its name directly above its value.
 *
 * This was a two-column table — label on the left, value somewhere off to the
 * right, a rule under each pair. Reading it meant tracking across a gap to
 * find which value belonged to which label, and eight of them stacked read as
 * a spreadsheet rather than a record. Sitting the label on top removes the
 * journey, and lets three fields share a row instead of one.
 */
const Row: React.FC<{
  label: string;
  children?: React.ReactNode;
  hint?: string;
  /** Addresses and notes need the room; a phone number does not. */
  wide?: boolean;
  /** What a document says instead, under the value. */
  suggestion?: React.ReactNode;
}> = ({ label, children, hint, wide, suggestion }) => (
  <div className={wide ? 'sm:col-span-2 lg:col-span-3' : ''}>
    <dt className="text-xs text-muted-foreground">
      {label}
    </dt>
    <dd className="mt-1 min-w-0 text-[15px] text-foreground [overflow-wrap:anywhere]">
      {children || <span className="font-normal text-muted-foreground/40">—</span>}
      {hint && <p className="mt-0.5 text-xs font-normal text-muted-foreground">{hint}</p>}
      {suggestion}
    </dd>
  </div>
);

/**
 * A value an uploaded document gives that the record does not hold: the
 * document's value and the file, with a check to update the record and an X
 * to keep it as it is.
 */
const SuggestionLine: React.FC<{
  value: string;
  source: string;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}> = ({ value, source, busy, onAccept, onDecline }) => (
  <div className="mt-1.5 flex flex-wrap items-center justify-end gap-x-1 rounded-md border border-amber-300 bg-amber-50 py-0.5 pl-2 pr-0.5 text-xs font-normal text-amber-950">
    {/* In a narrow field the check and X wrap under the text instead of squeezing it. */}
    <div className="min-w-0 shrink grow basis-28 py-0.5">
      <span className="font-medium">Update to {value}?</span>
      <span className="block break-words text-amber-900/70">Found in {source}</span>
    </div>
    <div className="flex shrink-0">
    <button
      type="button"
      disabled={busy}
      onClick={onAccept}
      title="Update the record"
      aria-label={`Update the record to ${value}`}
      className="grid size-8 shrink-0 place-items-center rounded text-green-700 hover:bg-green-100 disabled:opacity-50"
    >
      <Check className="h-4 w-4" />
    </button>
    <button
      type="button"
      disabled={busy}
      onClick={onDecline}
      title="Keep the record as it is"
      aria-label={`Keep the record instead of ${value}`}
      className="grid size-8 shrink-0 place-items-center rounded text-destructive hover:bg-red-100 disabled:opacity-50"
    >
      <X className="h-4 w-4" />
    </button>
    </div>
  </div>
);

const Block: React.FC<{ title: string; children: React.ReactNode; wide?: boolean; threeColumns?: boolean; action?: React.ReactNode; notice?: React.ReactNode }> = ({
  title, children, wide = false, threeColumns = false, action, notice,
}) => (
  <Card className={wide ? 'lg:col-span-2' : ''}>
    <CardContent className="p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[17px] font-semibold text-foreground">{title}</h3>
        {action}
      </div>
      {notice}
      <dl
        className={`grid gap-x-6 gap-y-5 ${threeColumns ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} ${wide ? 'lg:grid-cols-3' : ''}`}
      >
        {children}
      </dl>
    </CardContent>
  </Card>
);

/**
 * An end date, worked out from its start and never typed.
 *
 * With no start there is nothing to work out, and a blank looks like a field
 * somebody forgot to fill in rather than one that cannot be filled in.
 */
const Derived: React.FC<{ start?: string | null; days: number }> = ({ start, days }) =>
  start ? (
    <span>{formatDay(addDays(start, days - 1))}</span>
  ) : (
    <span className="font-normal text-muted-foreground">N/A</span>
  );

type Values = ClientEditValues;

/** "150-day", "30-day and 150-day". */
const list = (items: string[]) => items.join(', ').replace(/, ([^,]*)$/, ' and $1');

const initialValues = (c: OverviewClient): Values => ({
  first_name: c.first_name ?? '',
  last_name: c.last_name ?? '',
  email: c.email ?? '',
  phone: c.phone ?? '',
  address: c.address ?? '',
  member_id: c.member_id ?? '',
  medicaid_id: c.medicaid_id ?? '',
  njhmis_id: c.njhmis_id ?? '',
  insurance: c.insurance ?? '',
  level_of_need: c.level_of_need ?? '',
  lon_score: c.lon_score == null ? '' : String(c.lon_score),
  county: c.county ?? '',
  mco_housing_manager: c.mco_housing_manager ?? '',
  date_of_birth: c.date_of_birth ?? '',
  intake_date: c.intake_date ?? '',
  ...editAuthorizationDates(c),
  ...editAuthorizationNumbers(c),
  closed_date: c.closed_date ?? '',
  reason_closed: c.reason_closed ?? '',
  status: c.status,
  notes: c.notes ?? '',
});

export const ClientOverview: React.FC<{
  client: OverviewClient;
  editing?: boolean;
  onDone?: () => void;
  onSaved?: () => void | Promise<void>;
  caseManagerName?: string | null;
  showCaseManager?: boolean;
  /** Bumped when documents are added or removed, so suggestions are read again. */
  refreshKey?: number;
  /** Opens the Add authorization form (on the Authorizations tab). */
  onAddAuthorization?: () => void;
  /** Days since the last authorization ended, when a restart is due. */
  authorizationEndedDays?: number | null;
  /** Opens Restart authorization. */
  onRestartAuthorization?: () => void;
}> = ({ client, editing = false, onDone, onSaved, caseManagerName, showCaseManager, refreshKey = 0, onAddAuthorization, authorizationEndedDays = null, onRestartAuthorization }) => {
  const { toast } = useToast();
  const { isAdmin } = useIsAdmin();
  const { guardWrite } = useViewAs();
  const [v, setV] = useState<Values>(() => initialValues(client));
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [closing, setClosing] = useState(false);
  const [managers, setManagers] = useState<{ id: string; name: string }[]>([]);
  const [reassigning, setReassigning] = useState(false);
  /** Where the documents disagree with the record, shown under each field. */
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [suggestionBusy, setSuggestionBusy] = useState<string | null>(null);
  /** Authorizations whose date was cleared, waiting for "remove it" to be confirmed. */
  const [confirmRemove, setConfirmRemove] = useState<ClearedPeriod[] | null>(null);

  // Opening the editor starts from what is on the record now, not from
  // whatever was typed and abandoned last time.
  useEffect(() => {
    if (editing) setV(initialValues(client));
  }, [editing, client]);

  const readSuggestions = React.useCallback(() => {
    loadSuggestions(client.id)
      .then(setSuggestions)
      .catch(() => setSuggestions(null));
  }, [client.id]);
  useEffect(() => {
    if (!editing) readSuggestions();
  }, [editing, readSuggestions, refreshKey]);

  const acceptSuggestion = async (key: string, label: string, run: () => Promise<Parameters<typeof undoAccept>[0]>) => {
    if (guardWrite()) return;
    setSuggestionBusy(key);
    try {
      const snapshot = await run();
      await onSaved?.();
      readSuggestions();
      toast({
        title: `${label} updated`,
        action: (
          <ToastAction
            altText="Undo"
            onClick={async () => {
              await undoAccept(snapshot);
              await onSaved?.();
              readSuggestions();
            }}
          >
            Undo
          </ToastAction>
        ),
      });
    } catch (e) {
      toast({ title: 'Could not update the record', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setSuggestionBusy(null);
    }
  };

  const declineSuggestion = async (key: string) => {
    if (guardWrite()) return;
    setSuggestionBusy(key);
    try {
      await dismissSuggestion(client.id, key);
      readSuggestions();
    } catch (e) {
      toast({ title: 'Could not save', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setSuggestionBusy(null);
    }
  };

  /** The suggestions for one client column, under its field. Hidden while editing. */
  const fieldSuggestions = (column: string) => {
    if (editing || !suggestions) return undefined;
    const list = suggestions.fields.filter((f: FieldProposal) => f.column === column);
    if (!list.length) return undefined;
    return list.map((f) => {
      const key = fieldKey(f);
      const value = f.kind === 'date' ? formatDay(f.updated) : f.updated;
      return (
        <SuggestionLine
          key={key}
          value={value}
          source={f.documentName}
          busy={suggestionBusy === key}
          onAccept={() => void acceptSuggestion(key, f.label, () => acceptField(client.id, f))}
          onDecline={() => void declineSuggestion(key)}
        />
      );
    });
  };

  /** An authorization period a document gives differently, across the period's row. */
  const authSuggestion = (prefix: string) => {
    if (editing || !suggestions) return null;
    const p = suggestions.authorizations.find((a: AuthorizationProposal) => a.prefix === prefix);
    if (!p) return null;
    const key = authKey(p);
    const value = `${formatDay(p.start)} to ${formatDay(p.end)}${p.number ? ` · Auth # ${p.number}` : ''}`;
    return (
      <div className="-mt-2 sm:col-span-3">
        <SuggestionLine
          value={value}
          source={p.documentName}
          busy={suggestionBusy === key}
          onAccept={() => void acceptSuggestion(key, p.label, () => acceptAuthorization(client.id, p))}
          onDecline={() => void declineSuggestion(key)}
        />
      </div>
    );
  };

  const set = (k: keyof Values) => (value: string) => setV((p) => ({ ...p, [k]: value }));

  useEffect(() => {
    if (!editing || !isAdmin) return;
    let cancelled = false;
    (async () => {
      // Superadmins are never assignable.
      const data = await fetchActiveCaseManagers();
      if (cancelled) return;
      setManagers(visibleProfiles(data).map((p) => ({ id: p.id, name: nameOf(p) })));
    })();
    return () => { cancelled = true; };
  }, [editing, isAdmin]);

  /**
   * Handing the client to somebody else.
   *
   * Through reassign_client, the same call the Reassign button makes, because
   * that is what writes the assignment history and what the record's History
   * tab reads. Writing assigned_employee_id from here would move the client
   * and leave no trace of it having moved.
   */
  const reassign = async (profileId: string) => {
    if (guardWrite()) return;
    setReassigning(true);
    try {
      const previous = client.assigned_employee_id ?? null;
      const { error } = await supabase.rpc('reassign_client', {
        _client_id: client.id,
        _new_employee_id: profileId,
        _reason: null,
      });
      if (error) throw error;
      await regenerateTouchpointsForClient(client.id).catch(() => {});
      if (previous) await regenerateTouchpointsForStaff(previous).catch(() => {});
      await regenerateTouchpointsForStaff(profileId).catch(() => {});
      toast({ title: 'Client reassigned' });
      await onSaved?.();
    } catch (e) {
      toast({
        title: 'Could not reassign',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      });
    } finally {
      setReassigning(false);
    }
  };

  const isUnited = (v.insurance ?? '').toLowerCase().includes('united');
  const readUnited = (client.insurance ?? '').toLowerCase().includes('united');

  // The 180-day date cannot be set before the 150-day period is due, and the
  // 150-day before the initial 30 is. The same rule the old form enforced.
  const today = new Date().toISOString().slice(0, 10);
  const iatDue = v.iat_date ? hspDueDateFor(v.iat_date) : null;
  const hsp150Due = v.hsp_150_date ? addDays(v.hsp_150_date, 149) : null;
  const lock150 = !iatDue || today < iatDue;
  const lock180 = !hsp150Due || today < hsp150Due;

  const save = async (confirmed = false) => {
    if (guardWrite()) return onDone?.();
    const removing = clearedAuthorizations(client, v);
    // A cleared date removes the whole authorization, so ask first.
    if (removing.length && !confirmed) {
      setConfirmRemove(removing);
      return;
    }
    // The number goes with the date it belongs to.
    const values = { ...v };
    for (const r of removing) values[r.numberField] = '';
    setSaving(true);
    try {
      await saveClientEdit(client, values, retrying);
      setRetrying(false);
      toast({ title: 'Client updated' });
      await onSaved?.();
      onDone?.();
    } catch (e) {
      // Only a save that wrote the row and failed afterwards is worth retrying
      // as it is; anything else needs the form changed first.
      const partial = e instanceof PartialSaveError;
      setRetrying(partial);
      toast({
        title: 'Could not update the client',
        description: `${e instanceof Error ? e.message : String(e)}${partial ? ' Your changes were saved. Press Update again to finish.' : ''}`,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  /** A value, or the control that edits it, in the same place either way. */
  const text = (k: keyof Values, shown: React.ReactNode, disabled = false) =>
    editing ? (
      <Input
        value={(v[k] as string) ?? ''}
        onChange={(e) => set(k)(e.target.value)}
        // Almost every edit here replaces a value rather than appending to it —
        // a corrected member ID, a new phone number. Selecting on arrival means
        // typing replaces and Delete clears, without a drag across the box
        // first.
        onFocus={(e) => e.target.select()}
        disabled={disabled}
        className="h-8"
      />
    ) : (
      shown
    );

  const date = (k: keyof Values, disabled = false) =>
    editing ? (
      <Input
        type="date"
        value={(v[k] as string) ?? ''}
        onChange={(e) => set(k)(e.target.value)}
        disabled={disabled}
        className="h-8"
      />
    ) : (
      (v[k] as string) && formatDay(v[k] as string)
    );

  const choice = (k: keyof Values, options: readonly string[], shown: React.ReactNode) =>
    editing ? (
      <Select value={(v[k] as string) || ''} onValueChange={set(k)}>
        <SelectTrigger className="h-8">
          <SelectValue placeholder="Not set" />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>{o}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : (
      shown
    );

  return (
    <div className="space-y-4">
      {editing && (
        <div className="sticky top-0 z-10 flex flex-wrap justify-end gap-2 border-b bg-background pb-3">
          <Button variant="outline" onClick={onDone} disabled={saving}>Cancel</Button>
          <Button onClick={() => save()} disabled={saving}>
            {saving ? 'Updating…' : 'Update client'}
          </Button>
        </div>
      )}

      <div className="stagger grid items-start gap-5 lg:grid-cols-2">
        {/* Contact on the left; Case and Authorizations stacked beside it, so
            the space beside the tall Contact block is used. */}
        <Block title="Contact details">
          <Row label="First name" hint={editing && !isAdmin ? 'Only admins can edit names' : undefined}>
            {text('first_name', client.first_name, !isAdmin)}
          </Row>
          <Row label="Last name">{text('last_name', client.last_name, !isAdmin)}</Row>
          <Row label="Member ID" suggestion={fieldSuggestions('member_id')}>{text('member_id', client.member_id)}</Row>
          <Row label="Medicaid ID" suggestion={fieldSuggestions('medicaid_id')}>{text('medicaid_id', client.medicaid_id)}</Row>
          <Row label="NJ HMIS ID" suggestion={fieldSuggestions('njhmis_id')}>{text('njhmis_id', client.njhmis_id)}</Row>
          <Row label="Date of birth" suggestion={fieldSuggestions('date_of_birth')}>{date('date_of_birth')}</Row>
          {/* Phone before email on purpose. An email address runs long enough
              to crowd the field beside it; a phone number never does. */}
          <Row label="Phone">{text('phone', client.phone)}</Row>
          <Row label="Email">{text('email', client.email)}</Row>
          <Row label="Address" wide>{text('address', client.address)}</Row>
          <Row label="County">{choice('county', NJ_COUNTIES, client.county)}</Row>
        </Block>

        <div className="space-y-5">
        <Block title="Case">
          {/* Active or Closed — not "inactive", which was a third word for a
              state the rest of the app does not have. Choosing Closed opens
              the closing dialog rather than writing the status here: closing
              needs a reason and a date, warns about billing still claimable,
              and has to go through close_case() because a case manager is not
              allowed to write a row they would no longer be able to see. */}
          <Row label="Status">
            {editing && client.status !== 'closed' ? (
              <Select
                value={v.status}
                onValueChange={(next) => {
                  if (next === 'closed') setClosing(true);
                  else set('status')(next);
                }}
              >
                <SelectTrigger className="h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <StatusPill tone={client.status === 'active' ? 'active' : 'closed'}>
                {statusWord(client.status)}
              </StatusPill>
            )}
          </Row>
          <Row label="Intake date">{date('intake_date')}</Row>
          <Row label="Insurance">{choice('insurance', MCO_OPTIONS, client.insurance)}</Row>
          {(editing ? isUnited : readUnited) && (
            <Row label="MCO housing manager">
              {text('mco_housing_manager', client.mco_housing_manager)}
            </Row>
          )}
          <Row label="Level of need">
            {editing ? (
              <div className="flex gap-2">
                <div className="flex-1">{choice('level_of_need', ['Low Level', 'High Level'], null)}</div>
                <Input
                  type="number"
                  min={0}
                  max={60}
                  value={v.lon_score ?? ''}
                  onChange={(e) => set('lon_score')(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  placeholder="Score"
                  aria-label="LON score"
                  className="h-8 w-20"
                />
              </div>
            ) : (client.level_of_need || client.lon_score != null) && (
              <>
                {client.level_of_need}
                {client.lon_score != null && (
                  <span className="font-normal text-muted-foreground">
                    {client.level_of_need ? ' · ' : ''}Score {client.lon_score}
                  </span>
                )}
              </>
            )}
          </Row>
          {showCaseManager && (
            <Row
              label="Case manager"
              hint={editing ? 'Takes effect immediately, and is recorded in History' : undefined}
            >
              {editing ? (
                <Select
                  value={client.assigned_employee_id ?? ''}
                  onValueChange={reassign}
                  disabled={reassigning}
                >
                  <SelectTrigger className="h-8">
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    {managers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                caseManagerName || <span className="font-normal text-muted-foreground">Unassigned</span>
              )}
            </Row>
          )}
        </Block>

        <Block
          title="Authorizations"
          threeColumns
          action={
            !editing && onAddAuthorization ? (
              <Button size="sm" variant="outline" data-overview-add-authorization onClick={onAddAuthorization}>
                <Plus className="mr-2 h-4 w-4" />
                Add authorization
              </Button>
            ) : undefined
          }
          notice={
            !editing && onRestartAuthorization && authorizationEndedDays != null ? (
              <div
                data-overview-restart
                className="mb-5 flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
              >
                <span>
                  The last authorization ended {authorizationEndedDays} {authorizationEndedDays === 1 ? 'day' : 'days'} ago.
                </span>
                <Button size="sm" className="ml-auto" onClick={onRestartAuthorization}>
                  Restart authorization
                </Button>
              </div>
            ) : undefined
          }
        >
          <Row label="30-day start">{date('iat_date')}</Row>
          <Row label="30-day end"><Derived start={v.iat_date} days={30} /></Row>
          <Row label="30-day auth #">{text('auth_30_number', client.auth_30_number)}</Row>
          {authSuggestion('auth_30')}

          <Row label="150-day start" hint={editing && lock150 ? 'Unlocks once the 30-day period is due' : undefined}>
            {date('hsp_150_date', lock150)}
          </Row>
          <Row label="150-day end"><Derived start={v.hsp_150_date} days={150} /></Row>
          <Row label="150-day auth #">{text('auth_150_number', client.auth_150_number)}</Row>
          {authSuggestion('auth_150')}

          <Row label="180-day start" hint={editing && lock180 ? 'Unlocks once the 150-day period is due' : undefined}>
            {date('hsp_180_date', lock180)}
          </Row>
          <Row label="180-day end"><Derived start={v.hsp_180_date} days={180} /></Row>
          <Row label="180-day auth #">{text('auth_180_number', client.auth_180_number)}</Row>
          {authSuggestion('auth_180')}
        </Block>

        {(editing || client.closed_date || client.reason_closed) && (
          <Block title="Closure">
            <Row label="Closed date">{date('closed_date')}</Row>
            <Row label="Reason closed">
              {choice('reason_closed', REASON_CLOSED_OPTIONS, client.reason_closed)}
            </Row>
          </Block>
        )}
        </div>

        {/* Reachable only from inside the old edit dialog until now, so it
            went where the dialog went. It is a repeating list rather than a
            field, which is why it sits under the rows and not among them. */}
        {editing && (
          <Card className="lg:col-span-2">
            <CardContent className="pt-5">
              <h3 className="mb-3 border-b pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Visit availability
              </h3>
              <VisitAvailabilitySection clientId={client.id} />
            </CardContent>
          </Card>
        )}

        {(editing || client.notes) && (
          <Card className="lg:col-span-2">
            <CardContent className="pt-5">
              <h3 className="mb-3 border-b pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Notes
              </h3>
              {editing ? (
                <Textarea
                  rows={3}
                  value={v.notes ?? ''}
                  onChange={(e) => set('notes')(e.target.value)}
                />
              ) : (
                <p className="whitespace-pre-wrap text-sm">{client.notes}</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <AlertDialog open={!!confirmRemove} onOpenChange={(o) => !o && setConfirmRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove the {list((confirmRemove ?? []).map((r) => r.label))} authorization?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {(confirmRemove ?? [])
                  .filter((r) => v[r.numberField])
                  .map((r) => (
                    <p key={r.type}>
                      The {r.label} start date was cleared, but authorization number {v[r.numberField]} is still there.
                    </p>
                  ))}
                <p>
                  Removing it deletes the date and the authorization number, along with its billing cycles and
                  touchpoints. It stays in History.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmRemove(null);
                save(true);
              }}
            >
              Remove authorization
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CloseCaseDialog
        open={closing}
        onOpenChange={(o) => {
          setClosing(o);
          // Backing out of closing leaves the status where it was, rather than
          // showing Closed on a case that is still open.
          if (!o) set('status')(client.status === 'closed' ? 'closed' : 'active');
        }}
        clientId={client.id}
        clientName={`${client.first_name} ${client.last_name}`.trim()}
        onClosed={async () => {
          setClosing(false);
          await onSaved?.();
          onDone?.();
        }}
      />
    </div>
  );
};

export default ClientOverview;
