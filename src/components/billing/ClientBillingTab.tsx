// A client's Billing tab: the member's billing details, then each billing
// period with its status and the one button for its next step. The Billing
// page lists the same periods across every member (BillingDashboard).
import React, { useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useBilling } from '@/hooks/useBilling';
import { fetchClientAuthorizations, type ClientAuthorization } from '@/lib/authorizations';
import { authorizationFor, loadAvailitySettings, PROCEDURE_CODE, usDate, type AvailityProviderSettings } from '@/lib/availity';
import { rateForLevel, todayAgency } from '@/lib/billing';
import { CLAIM_STATUS_LABEL, CLAIM_STATUS_TONE, claimStatus, lastDayToBill } from '@/lib/claims';
import { ClaimSheet, type ClaimRequest } from '@/components/billing/ClaimSheet';
import { PaidButton, useClaimWriter } from '@/components/billing/BillingDashboard';
import { takeFocusCycle } from '@/lib/focusCycle';

interface Details {
  date_of_birth: string | null;
  diagnosis_code: string | null;
}

const money = (n: number | null) => (n === null ? '—' : `$${n.toLocaleString('en-US')}`);

export const ClientBillingTab: React.FC<{ clientId: string }> = ({ clientId }) => {
  const { loading, clients, cycles, updateCycle } = useBilling();
  const [details, setDetails] = useState<Details | null>(null);
  const [auths, setAuths] = useState<ClientAuthorization[]>([]);
  const [settings, setSettings] = useState<AvailityProviderSettings | null>(null);
  const [sheet, setSheet] = useState<ClaimRequest | null>(null);
  const claims = useClaimWriter(updateCycle);
  const today = todayAgency();

  useEffect(() => {
    let gone = false;
    void Promise.all([
      supabase.from('clients').select('date_of_birth,diagnosis_code').eq('id', clientId).maybeSingle(),
      fetchClientAuthorizations(clientId).catch(() => [] as ClientAuthorization[]),
      loadAvailitySettings(),
    ]).then(([row, a, s]) => {
      if (gone) return;
      setDetails((row.data as Details | null) ?? { date_of_birth: null, diagnosis_code: null });
      setAuths(a);
      setSettings(s);
    });
    return () => {
      gone = true;
    };
  }, [clientId]);

  const client = clients.find((c) => c.id === clientId) ?? null;
  const auth = authorizationFor(auths, today) ?? [...auths].reverse().find((a) => a.authorization_number) ?? null;

  // Periods that have started, newest first. Periods past their last day to
  // bill without a claim are left out: nothing can be done about them.
  const rows = useMemo(
    () =>
      cycles
        .filter((c) => c.client_id === clientId && c.cycle_start <= today)
        .map((cycle) => ({ cycle, status: claimStatus(cycle, today) }))
        .filter((r) => r.status !== 'missed' && r.status !== 'settled')
        .sort((a, b) => b.cycle.cycle_start.localeCompare(a.cycle.cycle_start)),
    [cycles, clientId, today],
  );

  // Opened from the admin overview's Open claim: go to that period.
  const [focused, setFocused] = useState<string | null>(() => takeFocusCycle());
  useEffect(() => {
    if (!focused || loading || !details) return;
    const row = document.querySelector(`[data-cycle-id="${focused}"]`);
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const t = window.setTimeout(() => setFocused(null), 6000);
    return () => window.clearTimeout(t);
  }, [focused, loading, details]);

  if (loading || !details) return <Card className="p-6 text-sm text-muted-foreground">Loading billing…</Card>;

  const facts: [string, string][] = [
    ['Member ID', client?.member_id || '—'],
    ['Date of birth', details.date_of_birth ? usDate(details.date_of_birth) : '—'],
    ['MCO', client?.insurance || '—'],
    ['AUTH #', auth?.authorization_number || '—'],
    ['Diagnosis code', details.diagnosis_code || '—'],
    ['HCPCS code', PROCEDURE_CODE],
    ['Modifier', auth?.billing_modifier?.trim() || settings?.defaultModifier || '—'],
    ['Unit fee', money(rateForLevel(client?.level_of_need))],
  ];

  return (
    <div className="space-y-4">
      <Card className="p-5" data-billing-details>
        <h3 className="mb-3 text-lg font-semibold">Billing details</h3>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="overflow-hidden" data-billing-periods>
        <h3 className="border-b p-4 text-lg font-semibold">Billing periods</h3>
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No billing periods.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-2">Billing period</th>
                  <th className="px-4 py-2">Last day to bill</th>
                  <th className="px-4 py-2" data-col="status">Status</th>
                  <th className="px-4 py-2">Date billed</th>
                  <th className="px-4 py-2">Payment date</th>
                  <th className="px-4 py-2">Amount</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ cycle, status }) => (
                  <tr
                    key={cycle.id}
                    data-cycle-id={cycle.id}
                    data-focused={focused === cycle.id || undefined}
                    className={`border-t transition-colors ${focused === cycle.id ? 'bg-amber-50 ring-2 ring-inset ring-primary' : ''}`}
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                      {usDate(cycle.cycle_start)} – {usDate(cycle.cycle_end)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{usDate(lastDayToBill(cycle))}</td>
                    <td className="px-4 py-2.5" data-col="status">
                      <span className={`rounded px-2 py-0.5 text-xs font-medium ${CLAIM_STATUS_TONE[status]}`}>
                        {CLAIM_STATUS_LABEL[status]}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{cycle.submitted_date ? usDate(cycle.submitted_date) : '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{cycle.paid_date ? usDate(cycle.paid_date) : '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{money(cycle.billed_amount ?? 0)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {status === 'not_billed' && (
                        <Button size="sm" data-claim-bill onClick={() => setSheet({ clientId, cycleId: cycle.id })}>
                          Bill
                        </Button>
                      )}
                      {status === 'billed' && (
                        <span className="inline-flex gap-2">
                          <PaidButton disabled={claims.busy === cycle.id} onSave={(d) => claims.paid(cycle, d)} />
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-red-300 text-red-700 hover:bg-red-50"
                            disabled={claims.busy === cycle.id}
                            onClick={() => claims.denied(cycle)}
                          >
                            Denied
                          </Button>
                        </span>
                      )}
                      {status === 'paid' && (
                        <Button size="sm" variant="ghost" disabled={claims.busy === cycle.id} onClick={() => claims.undoPaid(cycle)}>
                          Undo
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ClaimSheet clients={clients} cycles={cycles} updateCycle={updateCycle} request={sheet} onClose={() => setSheet(null)} />
    </div>
  );
};
