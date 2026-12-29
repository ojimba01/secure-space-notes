// How the referrals are going, by case manager, on the Admin Dashboard.
import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCaseManagers } from '@/hooks/useCaseManagers';
import { loadReferralTracker } from '@/lib/referralTracker';
import type { TrackerRow, TrackerSummary } from '@/lib/referrals';

const COLUMNS: { key: keyof Omit<TrackerRow, 'managerId'>; label: string; title?: string }[] = [
  { key: 'referrals', label: 'Referrals' },
  { key: 'needsFirstCall', label: 'Needs first call' },
  { key: 'noAnswer', label: 'No answer' },
  { key: 'attempts', label: 'Calls logged', title: 'Unanswered calls logged on open referrals' },
  { key: 'movedToClients', label: 'Moved to Clients', title: 'Last 30 days' },
  { key: 'closed', label: 'Closed', title: 'Last 30 days' },
];

export const ReferralTracker: React.FC<{ onOpenReferrals: () => void }> = ({ onOpenReferrals }) => {
  const { rows: staff } = useCaseManagers();
  const [summary, setSummary] = useState<TrackerSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void loadReferralTracker()
      .then(setSummary)
      .catch(() => setFailed(true));
  }, []);
  const name = useMemo(() => new Map(staff.map((s) => [s.id, s.name])), [staff]);

  return (
    <Card data-dashboard="referrals">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-lg">
          <button type="button" onClick={onOpenReferrals} className="hover:underline">
            Referrals
          </button>
        </CardTitle>
        {summary && summary.oldestDays !== null && (
          <span className="text-sm text-muted-foreground" data-oldest-referral>
            Oldest waiting {summary.oldestDays} {summary.oldestDays === 1 ? 'day' : 'days'}
          </span>
        )}
      </CardHeader>
      <CardContent>
        {failed ? (
          <p className="text-sm text-destructive">Could not load the referrals.</p>
        ) : !summary ? (
          <p className="text-sm text-muted-foreground">Loading.</p>
        ) : summary.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No referrals in the last 30 days.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm" data-referral-tracker>
              <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Case manager</th>
                  {COLUMNS.map((c) => (
                    <th key={c.key} className="px-3 py-2 text-right" title={c.title}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.managerId ?? 'none'} className="border-t">
                    <td className="px-3 py-2">{r.managerId ? name.get(r.managerId) ?? 'Staff member' : 'Unassigned'}</td>
                    {COLUMNS.map((c) => (
                      <td key={c.key} className={`px-3 py-2 text-right tabular-nums ${r[c.key] === 0 ? 'text-muted-foreground' : ''}`}>
                        {r[c.key]}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t bg-muted/30 font-semibold">
                  <td className="px-3 py-2">Total</td>
                  {COLUMNS.map((c) => (
                    <td key={c.key} className="px-3 py-2 text-right tabular-nums">
                      {summary.total[c.key]}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
