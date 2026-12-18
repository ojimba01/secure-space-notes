import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useViewAs } from '@/components/ViewAsProvider';
import { useEffectiveProfileId } from '@/hooks/useEffectiveProfileId';
import { ShieldCheck, Plus, RotateCcw, ChevronDown, ChevronRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { RestartAuthorizationDialog } from '@/components/RestartAuthorizationDialog';
import { UndoRestartButton } from '@/components/UndoRestartButton';
import { daysSinceLastEnded, pendingRestart, type PendingRestart } from '@/lib/restartAuthorization';
import { todayAgency } from '@/lib/billing';
import {
  AUTHORIZATION_STATUSES,
  AUTHORIZATION_STATUS_CLASS,
  AUTHORIZATION_STATUS_LABEL,
  AUTHORIZATION_TYPES,
  AUTHORIZATION_TYPE_LABEL,
  fetchClientAuthorizations,
  formatAuthDate,
  recordAuthorization,
  resyncDerivedSchedules,
  updateAuthorization,
  type AuthorizationType,
  type ClientAuthorization,
  cleanAuthorizationNumber,
} from '@/lib/authorizations';

interface Props {
  clientId: string;
  /** For the second-authorization window's title. */
  clientName?: string;
  onUpdate?: () => void;
  /** Open the Add authorization form straight away (from the Overview's button). */
  startAdding?: boolean;
  onStartedAdding?: () => void;
}

interface FormState {
  authorization_type: AuthorizationType;
  authorization_number: string;
  start_date: string;
  end_date: string;
  status: string;
  mco: string;
  service_type: string;
  level_of_need: string;
  billing_modifier: string;
}

const blank = (): FormState => ({
  authorization_type: 'reauthorization_180',
  authorization_number: '',
  start_date: '',
  end_date: '',
  status: 'active',
  mco: '',
  service_type: '',
  level_of_need: '',
  billing_modifier: '',
});

/**
 * The full authorization history for a case. Every period the MCO has granted
 * lives here — including repeat 180-day reauthorizations — so staff can see
 * what covers today and what has lapsed.
 */
export const AuthorizationsSection: React.FC<Props> = ({ clientId, clientName, onUpdate, startAdding = false, onStartedAdding }) => {
  const { toast } = useToast();
  const { isAdmin } = useIsAdmin();
  const { isViewingAs } = useViewAs();
  const profileId = useEffectiveProfileId();
  // Anyone can record and correct the authorizations of a client they can
  // see (the database limits staff to their own clients). Restarting, and
  // Restarting a returning client is open to anyone who can edit (the
  // database limits staff to their own open clients). Undoing a restart
  // deletes billing cycles, so it stays with administrators.
  const canEdit = !isViewingAs;
  const canRestart = canEdit;
  const canUndoRestart = isAdmin && !isViewingAs;

  const [rows, setRows] = useState<ClientAuthorization[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ClientAuthorization | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<FormState>(blank());
  const [saving, setSaving] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [round, setRound] = useState(1);
  const [pending, setPending] = useState<PendingRestart | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const [canUndo, setCanUndo] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, { data: client }] = await Promise.all([
        fetchClientAuthorizations(clientId),
        supabase.from('clients').select('billing_round, restart_pending_at, restart_pending_type, restart_undo').eq('id', clientId).maybeSingle(),
      ]);
      setRows(list);
      setRound(client?.billing_round ?? 1);
      setPending(pendingRestart(client));
      setCanUndo(!!client?.restart_undo);
    } catch (err: any) {
      toast({
        title: 'Could not load authorizations',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setForm(blank());
    setEditing(null);
    setAdding(true);
  };

  useEffect(() => {
    if (!startAdding || !canEdit) return;
    openAdd();
    onStartedAdding?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAdding]);

  const openEdit = (row: ClientAuthorization) => {
    setForm({
      authorization_type: row.authorization_type as AuthorizationType,
      authorization_number: row.authorization_number ?? '',
      start_date: row.start_date ?? '',
      end_date: row.end_date ?? '',
      status: row.status,
      mco: row.mco ?? '',
      service_type: row.service_type ?? '',
      level_of_need: row.level_of_need ?? '',
      billing_modifier: row.billing_modifier ?? '',
    });
    setAdding(false);
    setEditing(row);
  };

  const close = () => {
    setAdding(false);
    setEditing(null);
  };

  const save = async () => {
    if (!form.start_date) {
      toast({ title: 'Enter the authorization start date', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        const { mirrored } = await updateAuthorization({
          id: editing.id,
          clientId,
          type: form.authorization_type,
          startDate: form.start_date,
          endDate: form.end_date || null,
          authorizationNumber: form.authorization_number || null,
          status: form.status,
          mco: form.mco || null,
          serviceType: form.service_type || null,
          levelOfNeed: form.level_of_need || null,
          billingModifier: form.billing_modifier || null,
        });

        // Billing reads the legacy columns, so a correction that reached them
        // has to rebuild the cycles as well — otherwise the dates and the
        // cycles disagree with no sign that anything is wrong.
        if (mirrored) {
          try {
            await resyncDerivedSchedules(clientId);
          } catch (err: any) {
            toast({
              title: 'Billing and touchpoints were not rebuilt',
              description: `${err.message} — save the authorization again to retry.`,
              variant: 'destructive',
            });
          }
        }
        toast({
          title: 'Authorization updated',
          description: mirrored
            ? 'Billing cycles and touchpoint windows were updated to match.'
            : 'History corrected. The authorization currently in force was left unchanged.',
        });
      } else {
        await recordAuthorization({
          clientId,
          type: form.authorization_type,
          startDate: form.start_date,
          endDate: form.end_date || null,
          authorizationNumber: form.authorization_number || null,
          mco: form.mco || null,
          serviceType: form.service_type || null,
          levelOfNeed: form.level_of_need || null,
          createdBy: profileId ?? null,
        });
        try {
          await resyncDerivedSchedules(clientId);
        } catch (err: any) {
          toast({
            title: 'Billing and touchpoints were not rebuilt',
            description: `${err.message} — save the authorization again to retry.`,
            variant: 'destructive',
          });
        }
        toast({ title: 'Authorization recorded' });
      }
      close();
      await load();
      onUpdate?.();
    } catch (err: any) {
      toast({
        title: 'Could not save the authorization',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  // The current round up front; earlier rounds stay on record, folded away.
  const current = useMemo(() => rows.filter((r) => (r.round ?? 1) >= round), [rows, round]);
  const earlier = useMemo(() => rows.filter((r) => (r.round ?? 1) < round), [rows, round]);

  // Days since the latest authorization ended, when it has and no newer one exists.
  const endedSince = useMemo(() => daysSinceLastEnded(rows, pending, todayAgency()), [rows, pending]);

  const undone = async () => {
    await load();
    onUpdate?.();
  };

  const renderTable = (list: ClientAuthorization[]) => (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Authorization&nbsp;#</th>
                  <th className="px-3 py-2 font-medium">Period</th>
                  <th className="px-3 py-2 font-medium">MCO</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  {canEdit && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-3 py-2">
                      {AUTHORIZATION_TYPE_LABEL[r.authorization_type] ?? r.authorization_type}
                      {r.restarted_after_days != null && (
                        <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-xs font-medium text-sky-900">
                          Restart{r.restarted_after_days ? ` · after ${r.restarted_after_days} days` : ''}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{r.sequence_number}</td>
                    <td className="px-3 py-2">
                      {/* A period is recorded from its start date alone, so a
                          missing number is the ordinary state of a new one
                          rather than an error. It offers the way to fill it in
                          instead of printing a dash and leaving somebody to
                          find the Edit button at the end of the row. */}
                      {cleanAuthorizationNumber(r.authorization_number) ||
                        (canEdit ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 border-dashed border-red-300 px-2 text-[11px] font-normal text-red-600 hover:bg-red-50 hover:text-red-700"
                            onClick={() => openEdit(r)}
                          >
                            Update auth #
                          </Button>
                        ) : (
                          '—'
                        ))}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {formatAuthDate(r.start_date)} – {formatAuthDate(r.end_date)}
                    </td>
                    <td className="px-3 py-2">{r.mco || '—'}</td>
                    <td className="px-3 py-2">
                      <Badge variant="secondary" className={AUTHORIZATION_STATUS_CLASS[r.status] ?? ''}>
                        {AUTHORIZATION_STATUS_LABEL[r.status] ?? r.status}
                      </Badge>
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(r)}>
                          Edit
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
  );

  return (
    <Card>
      {restarting && (
        <RestartAuthorizationDialog
          open
          onOpenChange={setRestarting}
          clientId={clientId}
          clientName={clientName ?? 'this client'}
          onStarted={async () => {
            setRestarting(false);
            await load();
            onUpdate?.();
          }}
        />
      )}
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="h-5 w-5 text-muted-foreground" />
            Authorizations
          </CardTitle>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {canRestart && !pending && endedSince === null && (
                <Button size="sm" variant="outline" onClick={() => setRestarting(true)}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Restart authorization
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={openAdd}>
                <Plus className="mr-2 h-4 w-4" />
                Add authorization
              </Button>
            </div>
          )}
        </div>
        {pending && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <span>
              Restart pending since {formatAuthDate(pending.since.slice(0, 10))}
              {pending.type ? ` · ${AUTHORIZATION_TYPE_LABEL[pending.type] ?? pending.type}` : ''}. Billing and touchpoints wait for the start date.
            </span>
            {canRestart && (
              <div className="ml-auto flex gap-2">
                {canUndoRestart && canUndo && <UndoRestartButton clientId={clientId} clientName={clientName ?? 'This client'} onUndone={undone} />}
                <Button size="sm" onClick={() => setRestarting(true)}>
                  Complete restart
                </Button>
              </div>
            )}
          </div>
        )}
        {/* A client who went quiet and came back gets a new authorization, not
            an edit to the old one: the old one really happened and its dates
            are what was billed. See lib/restartAuthorization. */}
        {canRestart && endedSince !== null && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <span>
              The last authorization ended {endedSince} {endedSince === 1 ? 'day' : 'days'} ago.
            </span>
            <Button size="sm" className="ml-auto" onClick={() => setRestarting(true)}>
              Restart authorization
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading authorizations...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No authorizations recorded yet. They appear here as soon as the MCO responds.
          </p>
        ) : (
          <div className="space-y-3">
            {round > 1 && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground">Round {round}</p>
                {canUndoRestart && canUndo && !pending && (
                  <UndoRestartButton clientId={clientId} clientName={clientName ?? 'This client'} onUndone={undone} />
                )}
              </div>
            )}
            {current.length ? renderTable(current) : <p className="text-sm text-muted-foreground">No authorization in this round yet.</p>}
            {earlier.length > 0 && (
              <div>
                <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => setShowEarlier((v) => !v)}>
                  {showEarlier ? <ChevronDown className="mr-1 h-4 w-4" /> : <ChevronRight className="mr-1 h-4 w-4" />}
                  {showEarlier ? 'Hide earlier rounds' : `Show earlier rounds (${earlier.length})`}
                </Button>
                {showEarlier && <div className="mt-2 opacity-80">{renderTable(earlier)}</div>}
              </div>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={adding || !!editing} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit authorization' : 'Add authorization'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label>Type</Label>
              <Select
                value={form.authorization_type}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, authorization_type: v as AuthorizationType }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AUTHORIZATION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {AUTHORIZATION_TYPE_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-num">Authorization number</Label>
              <Input
                id="auth-num"
                value={form.authorization_number}
                inputMode="numeric"
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    authorization_number: cleanAuthorizationNumber(e.target.value),
                  }))
                }
                placeholder="Optional"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-mco">MCO</Label>
              <Input
                id="auth-mco"
                value={form.mco}
                onChange={(e) => setForm((f) => ({ ...f, mco: e.target.value }))}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-start">Start date</Label>
              <Input
                id="auth-start"
                type="date"
                value={form.start_date}
                onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-end">End date</Label>
              <Input
                id="auth-end"
                type="date"
                value={form.end_date}
                onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Left blank, this is calculated.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-service">Service type</Label>
              <Input
                id="auth-service"
                value={form.service_type}
                onChange={(e) => setForm((f) => ({ ...f, service_type: e.target.value }))}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-2">
              <Label>Level of need</Label>
              <Select
                value={form.level_of_need || 'unset'}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, level_of_need: v === 'unset' ? '' : v }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unset">Not set</SelectItem>
                  <SelectItem value="Low Level">Low Level</SelectItem>
                  <SelectItem value="High Level">High Level</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-modifier">Billing modifier</Label>
              <Input
                id="auth-modifier"
                value={form.billing_modifier}
                onChange={(e) => setForm((f) => ({ ...f, billing_modifier: e.target.value }))}
                placeholder="Optional"
              />
            </div>
            {editing && (
              <div className="space-y-2 sm:col-span-2">
                <Label>Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUTHORIZATION_STATUSES.filter((s) => s !== 'cancelled').map((s) => (
                      <SelectItem key={s} value={s}>
                        {AUTHORIZATION_STATUS_LABEL[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? 'Saving...' : 'Save authorization'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

export default AuthorizationsSection;
