// The claim sheet: every box Availity asks for, for one billing period, on one
// page. Opened by a Bill button, from the Billing page or a client's Billing
// tab. Marking it billed then asks whether the touchpoints are in NJHMIS, the
// other half of the same month's work.
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AddTouchpointDialog, type TouchpointContext } from '@/components/AddTouchpointDialog';
import { AvailityPanel } from '@/components/billing/AvailityPanel';
import type { BillingClient } from '@/hooks/useBilling';
import { normalizeLevel, type BillingCycle } from '@/lib/billing';

export interface ClaimRequest {
  clientId: string;
  cycleId: string;
}

export const ClaimSheet: React.FC<{
  clients: BillingClient[];
  cycles: BillingCycle[];
  updateCycle: (id: string, patch: Partial<BillingCycle>) => Promise<void>;
  request: ClaimRequest | null;
  onClose: () => void;
}> = ({ clients, cycles, updateCycle, request, onClose }) => {
  const [asked, setAsked] = useState<TouchpointContext | null>(null);
  const [touchpointFor, setTouchpointFor] = useState<TouchpointContext | null>(null);

  const billed = (clientId: string) => {
    const c = clients.find((x) => x.id === clientId);
    if (!c) return;
    setAsked({
      clientId,
      clientName: `${c.first_name} ${c.last_name}`,
      levelOfNeed: normalizeLevel(c.level_of_need) || null,
      locked: true,
    });
  };

  return (
    <>
      {request && (
        <AvailityPanel
          key={`${request.clientId}-${request.cycleId}`}
          sheet
          clients={clients}
          cycles={cycles}
          updateCycle={updateCycle}
          openRequest={request}
          onBilled={billed}
          onClose={onClose}
        />
      )}

      <Dialog open={!!asked} onOpenChange={(o) => !o && setAsked(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Touchpoints for {asked?.clientName}</DialogTitle>
          </DialogHeader>
          <p className="text-sm">Have this member's touchpoints been entered in NJHMIS for this billing period?</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsked(null)}>
              Yes, already entered
            </Button>
            <Button
              onClick={() => {
                setTouchpointFor(asked);
                setAsked(null);
              }}
            >
              No, add a touchpoint now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AddTouchpointDialog
        open={!!touchpointFor}
        onOpenChange={(o) => !o && setTouchpointFor(null)}
        context={touchpointFor}
        onSaved={() => setTouchpointFor(null)}
      />
    </>
  );
};
