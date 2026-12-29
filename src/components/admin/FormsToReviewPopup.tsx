// Tells an admin how many forms are waiting for review, once a day, the first
// time they open the site. Review now opens the list on the Admin dashboard.
// Superadmins and previews do not get it. It waits for any other popup (such
// as a What's new notice) to close first, and does not show on the Admin
// dashboard itself, where the list already is; opening that dashboard counts
// as seeing it for the day.
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/AuthProvider';
import { usePreview } from '@/components/ViewAsProvider';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useIsSuperadmin } from '@/hooks/useIsSuperadmin';
import { todayAgency } from '@/lib/billing';
import { countFormsToReview, type ReviewCount } from '@/lib/formsToReview';

const seenKey = (userId: string) => `forms-review-popup:${userId}`;
/** Pages where the popup never shows. */
const SKIP = ['/admin', '/auth', '/training'];

export const FormsToReviewPopup: React.FC = () => {
  const { user } = useAuth();
  const { previewing } = usePreview();
  const { isAdmin, loading: adminLoading } = useIsAdmin();
  const { isSuperadmin, loading: superLoading } = useIsSuperadmin();
  const location = useLocation();
  const navigate = useNavigate();
  const [count, setCount] = useState<ReviewCount | null>(null);
  const [open, setOpen] = useState(false);

  const eligible = !!user && !previewing && !adminLoading && !superLoading && isAdmin && !isSuperadmin;
  const skipped = SKIP.some((p) => location.pathname.startsWith(p));

  // Opening the Admin dashboard counts as seeing the list for today.
  useEffect(() => {
    if (eligible && user && location.pathname.startsWith('/admin')) localStorage.setItem(seenKey(user.id), todayAgency());
  }, [eligible, user, location.pathname]);

  useEffect(() => {
    if (!eligible || skipped || open || !user) return;
    if (localStorage.getItem(seenKey(user.id)) === todayAgency()) return;
    let cancelled = false;
    let timer: number | undefined;
    void countFormsToReview()
      .then((c) => {
        if (cancelled || c.total === 0) return;
        setCount(c);
        // Wait until no other popup is open, checking every few seconds.
        const tryOpen = () => {
          if (cancelled) return;
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
            timer = window.setTimeout(tryOpen, 3000);
            return;
          }
          localStorage.setItem(seenKey(user.id), todayAgency());
          setOpen(true);
        };
        timer = window.setTimeout(tryOpen, 1500);
      })
      .catch(() => {
        // Tried again on the next visit.
      });
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, skipped, user?.id]);

  if (!count) return null;
  const forms = count.total === 1 ? 'form' : 'forms';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm" data-popup="forms-to-review">
        <DialogHeader className="items-center space-y-3 text-center sm:text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ClipboardCheck className="h-6 w-6" />
          </span>
          <DialogTitle className="text-xl">
            {count.total} {forms} to review
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            Intake {count.intake} · HSP {count.hsp}
          </p>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-center sm:gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Later
          </Button>
          <Button
            onClick={() => {
              setOpen(false);
              navigate('/admin', { state: { section: 'forms' } });
            }}
          >
            Review now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
