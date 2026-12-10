import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { FormsToReview } from '@/components/admin/FormsToReview';
import { BillingTracker } from '@/components/admin/BillingTracker';
import { IntakeCallsPage } from '@/components/intakeCalls/IntakeCallsPage';
import { useSuperadminCompliance } from '@/hooks/useSuperadminCompliance';
import { todayAgency } from '@/lib/compliance';
import {
  loadExpiringClaims,
  loadHspPicture,
  loadStaffTouchpointRows,
  setStaffGoLive,
  type ExpiringClaim,
  type HspPicture,
  type StaffTouchpointRow,
} from '@/lib/adminDashboard';

interface Props {
  onOpenClient: (clientId: string) => void;
}

/** Five claims at a time. The whole list is in Billing. */
const PAGE = 5;

const money = (n: number | null) =>
  n === null || n === undefined ? '—' : `$${Number(n).toLocaleString()}`;

/**
 * The three things Shade manages, in the order they can go wrong permanently.
 *
 * A billing deadline that passes cannot be recovered, so it is first. A
 * touchpoint missed this week can be made up. A plan submitted late is already
 * late, but the next one need not be.
 */
export const ShadeDashboard: React.FC<Props> = ({ onOpenClient }) => {
  const { toast } = useToast();
  const compliance = useSuperadminCompliance();
  const [claims, setClaims] = useState<ExpiringClaim[]>([]);
  const [hsp, setHsp] = useState<HspPicture | null>(null);
  const [staff, setStaff] = useState<StaffTouchpointRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [hspPage, setHspPage] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const overdueByStaff = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of compliance.overdueRows) {
      map.set(row.staff_id, (map.get(row.staff_id) ?? 0) + 1);
    }
    return map;
  }, [compliance.overdueRows]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [claimRows, hspPicture, staffRows] = await Promise.all([
        loadExpiringClaims(60),
        loadHspPicture(),
        loadStaffTouchpointRows(overdueByStaff),
      ]);
      setClaims(claimRows);
      setHsp(hspPicture);
      setStaff(staffRows);
    } catch (err: any) {
      toast({ title: 'Could not load the dashboard', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overdueByStaff]);

  useEffect(() => {
    if (!compliance.loading) load();
  }, [compliance.loading, load]);

  const start = async (row: StaffTouchpointRow, date: string | null) => {
    try {
      await setStaffGoLive(row.profileId, date);
      setStaff((rows) =>
        rows.map((r) => (r.profileId === row.profileId ? { ...r, goLive: date } : r)),
      );
      toast({
        title: date ? `${row.name} starts on ${date}` : `${row.name} is not started`,
      });
    } catch (err: any) {
      toast({ title: 'Could not save that', description: err.message, variant: 'destructive' });
    }
  };

  const today = todayAgency();
  const past = claims.filter((c) => c.daysLeft < 0);
  const within30 = claims.filter((c) => c.daysLeft >= 0 && c.daysLeft <= 30);
  const valueWithin30 = within30.reduce((sum, c) => sum + Number(c.amount ?? 0), 0);

  // Who has been through the walkthrough since Shade last looked. A banner
  // rather than a dialog: it is news, not a decision, and a dialog on every
  // load for something already recorded in the table below is a nuisance.
  const justShown = staff.filter(
    (r) =>
      r.acknowledgedAt &&
      Date.now() - new Date(r.acknowledgedAt).getTime() < 7 * 24 * 60 * 60 * 1000,
  );

  const hspRows = [...(hsp?.overdue ?? []), ...(hsp?.dueSoon ?? [])];

  return (
    <div className="space-y-4">
      {justShown.length > 0 && !dismissed && (
        <div className="flex items-start justify-between gap-3 rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-900">
          <p>
            {justShown.map((r) => r.name).join(', ')} went through the walkthrough this week.
            Set a start date below to begin counting their touchpoints.
          </p>
          <Button variant="ghost" size="sm" onClick={() => setDismissed(true)}>
            Dismiss
          </Button>
        </div>
      )}
      {/* Intake calls across the top: from referral to reviewed package. */}
      <IntakeCallsPage embedded onOpenClient={onOpenClient} />
      {/* Forms to review beside the two short lists; the wide Touchpoints table below. */}
      {/* Both columns stretch to the same height, so neither leaves a gap. */}
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
      <div className="flex flex-col lg:col-span-2 [&>*]:flex-1">
        <FormsToReview onOpenClient={onOpenClient} />
      </div>
      <div className="flex flex-col gap-4 [&>*:last-child]:flex-1">

      {/* ------------------------------------------------ claims ---------- */}
      <Card>
        <CardHeader>
          <CardTitle data-tutorial="urgent-claims" className="text-lg">Urgent claims</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">
            {past.length} past the deadline. {within30.length} within 30 days,{' '}
            {money(valueWithin30)}.
          </p>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading.</p>
          ) : claims.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing is due to expire in the next 60 days.
            </p>
          ) : (
            <div className="divide-y rounded-md border">
              {claims.slice(page * PAGE, page * PAGE + PAGE).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenClient(c.clientId)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 p-2.5 text-left text-sm hover:bg-muted/50"
                >
                  <span className="min-w-0 truncate">
                    {c.clientName}
                    <span className="text-muted-foreground">
                      {' '}· cycle {c.cycleNumber ?? '—'} · {money(c.amount)}
                    </span>
                  </span>
                  <Badge
                    variant="secondary"
                    className={
                      c.daysLeft < 0
                        ? 'bg-destructive/15 text-destructive'
                        : c.daysLeft <= 30
                          ? 'bg-amber-100 text-amber-900'
                          : ''
                    }
                  >
                    {c.daysLeft < 0
                      ? `${Math.abs(c.daysLeft)} days past`
                      : `${c.daysLeft} days left`}
                  </Badge>
                </button>
              ))}
            </div>
          )}

          {claims.length > PAGE && (
            <div className="flex items-center gap-2 text-sm">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Back
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={(page + 1) * PAGE >= claims.length}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
              <span className="text-muted-foreground">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, claims.length)} of {claims.length}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ---------------------------------------------------- HSP --------- */}
      <Card>
        <CardHeader>
          <CardTitle data-tutorial="hsp-panel" className="text-lg">HSPs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">
            {hsp?.overdue.length ?? 0} overdue. {hsp?.dueSoon.length ?? 0} due within 5 days.{' '}
            {hsp?.submittedLate.length ?? 0} submitted late. Due on day 25.
          </p>

          {(hsp?.unknownDate ?? 0) > 0 && (
            <p className="text-xs text-muted-foreground">
              {hsp?.unknownDate} submitted before dates were recorded.
            </p>
          )}

          {hspRows.length > 0 && (
            <div className="divide-y divide-border/70 overflow-hidden rounded-lg border border-border">
              {hspRows.slice(hspPage * PAGE, hspPage * PAGE + PAGE).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onOpenClient(r.id)}
                  className="group flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/50"
                >
                  <span className="truncate">{r.clientName}</span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      r.daysLate > 0 ? 'bg-danger/10 text-danger' : 'bg-attention-soft text-attention'
                    }`}
                  >
                    {r.daysLate > 0
                      ? `${r.daysLate} day${r.daysLate === 1 ? '' : 's'} over`
                      : `Due ${new Date(`${r.dueDate}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}`}
                  </span>
                </button>
              ))}
            </div>
          )}
          {hspRows.length > PAGE && (
            <div className="flex items-center gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={hspPage === 0} onClick={() => setHspPage((p) => Math.max(0, p - 1))}>
                Back
              </Button>
              <Button variant="outline" size="sm" disabled={(hspPage + 1) * PAGE >= hspRows.length} onClick={() => setHspPage((p) => p + 1)}>
                Next
              </Button>
              <span className="text-muted-foreground">
                {hspPage * PAGE + 1}–{Math.min((hspPage + 1) * PAGE, hspRows.length)} of {hspRows.length}
              </span>
            </div>
          )}
        </CardContent>
      </Card>
      </div>
      </div>

      {/* -------------------------------------------- touchpoints --------- */}
      <Card>
        <CardHeader>
          <CardTitle data-tutorial="staff-touchpoints" className="text-lg">Touchpoints</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">

          {staff.length === 0 ? (
            <p className="text-sm text-muted-foreground">No case manager has clients.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-3 py-2 font-medium">Case manager</th>
                    <th className="px-3 py-2 font-medium">Clients</th>
                    <th className="px-3 py-2 font-medium">Behind</th>
                    <th className="px-3 py-2 font-medium">Shown how</th>
                    <th className="px-3 py-2 font-medium">Counting from</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((row) => {
                    const live = !!row.goLive && row.goLive <= today;
                    return (
                      <tr key={row.profileId} className="border-t">
                        <td className="px-3 py-2">{row.name}</td>
                        <td className="px-3 py-2">{row.clients}</td>
                        <td className="px-3 py-2">
                          {!live ? (
                            <span className="text-muted-foreground">Not yet expected</span>
                          ) : row.overdueClients > 0 ? (
                            <Badge variant="secondary" className="bg-destructive/15 text-destructive">
                              {row.overdueClients}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {row.acknowledgedAt ? (
                            new Date(row.acknowledgedAt).toLocaleDateString()
                          ) : (
                            <span className="text-muted-foreground">Not yet</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Input
                              type="date"
                              value={row.goLive ?? ''}
                              onChange={(e) => start(row, e.target.value || null)}
                              className="h-8 w-[150px]"
                            />
                            {row.goLive && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => start(row, null)}
                                title="Stop counting this person's touchpoints"
                              >
                                Clear
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <BillingTracker />
    </div>
  );
};
