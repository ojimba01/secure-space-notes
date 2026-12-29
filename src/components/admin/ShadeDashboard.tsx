import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { FormsToReview } from '@/components/admin/FormsToReview';
import { IntakeCallsPage } from '@/components/intakeCalls/IntakeCallsPage';
import { ReferralTracker } from '@/components/admin/ReferralTracker';
import { useSuperadminCompliance } from '@/hooks/useSuperadminCompliance';
import { todayAgency } from '@/lib/compliance';
import {
  loadClaimQueues,
  loadHspPicture,
  loadStaffTouchpointRows,
  setStaffGoLive,
  type ClaimQueues,
  type HspPicture,
  type StaffTouchpointRow,
} from '@/lib/adminDashboard';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { DEADLINE_WARNING_DAYS } from '@/lib/billing';
import { usDate } from '@/lib/availity';
import { followUpBreakdown, type FollowUpSummary } from '@/lib/intakeCalls';

interface Props {
  onOpenClient: (clientId: string) => void;
  /** Opens the client's Billing tab on one billing period. */
  onOpenClaim: (clientId: string, cycleId: string) => void;
}

/** One count at the top of the overview. Pressing it goes to its section. */
const Tile: React.FC<{ id: string; label: string; count: number | null; detail: string; target: string }> = ({
  id,
  label,
  count,
  detail,
  target,
}) => (
  <button
    type="button"
    data-tile={id}
    onClick={() => document.querySelector(`[data-dashboard="${target}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
    className="rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-sm"
  >
    <span className="block text-sm font-medium">{label}</span>
    <span className="mt-1 block text-3xl font-semibold tabular-nums">{count ?? '–'}</span>
    <span className="block text-sm text-muted-foreground">{detail}</span>
  </button>
);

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
export const ShadeDashboard: React.FC<Props> = ({ onOpenClient, onOpenClaim }) => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const compliance = useSuperadminCompliance();
  const [queues, setQueues] = useState<ClaimQueues | null>(null);
  const [followUp, setFollowUp] = useState<FollowUpSummary | null>(null);
  const [formCount, setFormCount] = useState<{ total: number; intake: number; hsp: number } | null>(null);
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
        loadClaimQueues(),
        loadHspPicture(),
        loadStaffTouchpointRows(overdueByStaff),
      ]);
      setQueues(claimRows);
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
  const claims = queues?.toSubmit ?? [];
  const claimsValue = claims.reduce((sum, c) => sum + c.amount, 0);
  const openBillingList = (billingView: 'missed' | 'dates') => navigate('/billing', { state: { billingView } });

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
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-dashboard="tiles">
        <Tile
          id="calls"
          label="Calls needing follow-up"
          count={followUp?.needing ?? null}
          detail={followUp ? followUpBreakdown(followUp) : 'Loading'}
          target="intake"
        />
        <Tile
          id="forms"
          label="Forms awaiting review"
          count={formCount?.total ?? null}
          detail={formCount ? `Intake ${formCount.intake} · HSP ${formCount.hsp}` : 'Loading'}
          target="forms"
        />
        <Tile
          id="hsps"
          label="HSPs overdue or due soon"
          count={hsp ? hsp.overdue.length + hsp.dueSoon.length : null}
          detail={hsp ? `${hsp.overdue.length} overdue · ${hsp.dueSoon.length} due soon` : 'Loading'}
          target="hsps"
        />
        <Tile
          id="claims"
          label="Claims to submit"
          count={queues ? claims.length : null}
          detail={queues ? `Within ${DEADLINE_WARNING_DAYS} days · ${money(claimsValue)}` : 'Loading'}
          target="claims"
        />
      </div>

      {queues && (queues.dateErrors.claims > 0 || queues.missed.claims > 0) && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm" data-dashboard="billing-exceptions">
          {queues.dateErrors.claims > 0 && (
            <span className="inline-flex items-center gap-2">
              <span className="font-medium text-orange-900">
                Dates to correct: {queues.dateErrors.clients} client{queues.dateErrors.clients === 1 ? '' : 's'},{' '}
                {queues.dateErrors.claims} claim{queues.dateErrors.claims === 1 ? '' : 's'}
              </span>
              <Button size="sm" variant="outline" onClick={() => openBillingList('dates')}>Review</Button>
            </span>
          )}
          {queues.missed.claims > 0 && (
            <span className="inline-flex items-center gap-2">
              <span className="font-medium text-red-800">
                Missed billing deadlines: {queues.missed.claims} claim{queues.missed.claims === 1 ? '' : 's'},{' '}
                {money(queues.missed.amount)}
              </span>
              <Button size="sm" variant="outline" onClick={() => openBillingList('missed')}>Review</Button>
            </span>
          )}
        </div>
      )}

      <ReferralTracker onOpenReferrals={() => navigate('/?view=referrals')} />

      {/* Intake calls across the top: from referral to reviewed package. */}
      <div data-dashboard="intake">
        <IntakeCallsPage embedded onOpenClient={onOpenClient} onFollowUpSummary={setFollowUp} />
      </div>
      {/* The three short lists side by side, so every part of the dashboard
          shows without a long scroll; the Touchpoints table below them. */}
      <div className="grid items-stretch gap-4 lg:grid-cols-2 [&>*]:h-full">
        <div data-dashboard="forms"><FormsToReview onOpenClient={onOpenClient} onCount={setFormCount} /></div>

      {/* ---------------------------------------------------- HSP --------- */}
      <Card data-dashboard="hsps">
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

      {/* ------------------------------------------------ claims ---------- */}
      <Card data-dashboard="claims">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle data-tutorial="urgent-claims" className="text-lg">
            Claims to submit before deadline{queues ? ` (${claims.length})` : ''}
          </CardTitle>
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => navigate('/billing')}>
            See all in Billing
            <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading && !queues ? (
            <p className="text-sm text-muted-foreground">Loading.</p>
          ) : claims.length === 0 ? (
            <p className="text-sm text-muted-foreground">No claims are due in the next {DEADLINE_WARNING_DAYS} days.</p>
          ) : (
            <div className="divide-y rounded-md border">
              {claims.slice(page * PAGE, page * PAGE + PAGE).map((c) => (
                <div key={c.id} data-claim-row={c.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{c.clientName}</span>
                    <span className="text-muted-foreground">
                      {' '}· cycle {c.cycleNumber ?? '–'} · {money(c.amount)} · deadline {usDate(c.deadline)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge variant="secondary" className={c.daysLeft <= 7 ? 'bg-destructive/15 text-destructive' : 'bg-amber-100 text-amber-900'}>
                      {c.daysLeft === 0 ? 'Due today' : `${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'} left`}
                    </Badge>
                    <Button size="sm" onClick={() => onOpenClaim(c.clientId, c.id)}>Open claim</Button>
                  </span>
                </div>
              ))}
            </div>
          )}

          {claims.length > PAGE && (
            <div className="flex items-center gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                Back
              </Button>
              <Button variant="outline" size="sm" disabled={(page + 1) * PAGE >= claims.length} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
              <span className="text-muted-foreground">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, claims.length)} of {claims.length}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* -------------------------------------------- touchpoints --------- */}
      <Card data-dashboard="touchpoints">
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

    </div>
  );
};
