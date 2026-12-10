// EVV on screen: the Start visit and End visit buttons, and the bar that shows
// a visit in progress on every page until it is ended.
import React, { useCallback, useEffect, useState } from 'react';
import { MapPin, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMyProfileId } from '@/hooks/useMyProfileId';
import { useViewAs } from '@/components/ViewAsProvider';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { durationLabel, endVisit, loadOpenVisit, startVisit, VISIT_EVENT, type Visit } from '@/lib/visits';

type OpenVisit = (Visit & { client_name: string }) | null;

/** The signed-in person's visit in progress, kept current across screens. */
export function useOpenVisit(): { visit: OpenVisit; loading: boolean } {
  const profileId = useMyProfileId();
  const [visit, setVisit] = useState<OpenVisit>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!profileId) return;
    let live = true;
    const load = () => void loadOpenVisit(profileId).then((v) => live && (setVisit(v), setLoading(false))).catch(() => live && setLoading(false));
    load();
    window.addEventListener(VISIT_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(VISIT_EVENT, load);
    };
  }, [profileId]);
  return { visit, loading };
}

function useVisitActions() {
  const { toast } = useToast();
  const { guardWrite } = useViewAs();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (action: () => Promise<{ located: boolean }>, done: string) => {
      if (guardWrite()) return;
      setBusy(true);
      try {
        const { located } = await action();
        toast({
          title: done,
          description: located ? undefined : 'Location was not shared, so only the time was recorded.',
        });
      } catch (err) {
        toast({ title: 'Could not record the visit', description: (err as Error).message, variant: 'destructive' });
      } finally {
        setBusy(false);
      }
    },
    [guardWrite, toast],
  );
  return { busy, run };
}

/** Start visit for one client, or End visit while that client's visit is open. */
export const VisitButton: React.FC<{ clientId: string; eventId?: string | null; className?: string }> = ({ clientId, eventId = null, className }) => {
  const { visit } = useOpenVisit();
  const { busy, run } = useVisitActions();
  const here = visit?.client_id === clientId;
  const elsewhere = !!visit && !here;

  return (
    <Button
      size="sm"
      variant={here ? 'destructive' : 'outline'}
      disabled={busy || elsewhere}
      title={elsewhere ? `End your visit with ${visit!.client_name} first` : 'Records the time and your location'}
      className={cn('gap-1.5', className)}
      onClick={(e) => {
        e.stopPropagation();
        void (here
          ? run(() => endVisit(visit!.id), 'Visit ended')
          : run(() => startVisit(clientId, eventId), 'Visit started'));
      }}
    >
      {here ? <Square className="h-3.5 w-3.5 fill-current" /> : <MapPin className="h-3.5 w-3.5" />}
      {busy ? (here ? 'Ending…' : 'Starting…') : here ? 'End visit' : 'Start visit'}
    </Button>
  );
};

/** The visit in progress, on every page, with End visit. */
export const VisitBar: React.FC = () => {
  const { visit } = useOpenVisit();
  const { isViewingAs } = useViewAs();
  const { busy, run } = useVisitActions();
  const [, tick] = useState(0);

  useEffect(() => {
    if (!visit) return;
    const t = window.setInterval(() => tick((n) => n + 1), 30000);
    return () => window.clearInterval(t);
  }, [visit]);

  if (!visit || isViewingAs) return null;
  return (
    <div
      role="status"
      className="fixed bottom-20 left-1/2 z-[90] flex -translate-x-1/2 animate-rise items-center gap-3 rounded-full border border-success/30 bg-card py-1.5 pl-4 pr-1.5 shadow-[0_10px_30px_-8px_hsl(202_43%_19%/0.35)]"
    >
      <span aria-hidden className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success/60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" />
      </span>
      <span className="text-sm text-foreground">
        <span className="font-semibold">Visit in progress</span>
        <span className="text-muted-foreground"> · {visit.client_name} · {durationLabel(visit.started_at, null)}</span>
      </span>
      <Button size="sm" variant="destructive" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => void run(() => endVisit(visit.id), 'Visit ended')}>
        <Square className="h-3 w-3 fill-current" />
        {busy ? 'Ending…' : 'End visit'}
      </Button>
    </div>
  );
};
