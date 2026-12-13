// The billing tour (BILLING_TOUR in src/lib/help/walkthroughs.ts).
//
// It starts by itself, on whatever page an admin is on, until they finish it
// once. It waits while they have unsaved work or a window open. The How to
// bill button on the Billing page starts it again. It has no way out before
// the end, and only Got it on the last step counts it as done, so a tour left
// unfinished comes back on the next visit.
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { usePreview } from '@/components/ViewAsProvider';
import { Walkthrough } from '@/components/help/Walkthrough';
import { BILLING_TOUR } from '@/lib/help/walkthroughs';
import { loadViews, markNotified } from '@/lib/whatsNew';
import { isBusy } from '@/lib/appUpdate';

export const START_BILLING_TOUR = 'start-billing-tour';

export const BillingTour: React.FC = () => {
  const { user } = useAuth();
  const { isAdmin } = useIsAdmin();
  const { previewing } = usePreview();
  const [running, setRunning] = useState(false);
  const asked = useRef(false);
  const finished = useRef(false);

  useEffect(() => {
    const start = () => setRunning(true);
    window.addEventListener(START_BILLING_TOUR, start);
    return () => window.removeEventListener(START_BILLING_TOUR, start);
  }, []);

  // Not finished yet: start it as soon as nothing is in progress.
  useEffect(() => {
    if (!user || !isAdmin || previewing || running || asked.current || finished.current) return;
    asked.current = true;
    let timer = 0;
    let stopped = false;
    void loadViews(user.id).then((views) => {
      if (stopped || views.get(BILLING_TOUR.id)?.notified_at) return;
      const tryStart = () => {
        if (stopped) return;
        if (isBusy()) timer = window.setTimeout(tryStart, 2000);
        else setRunning(true);
      };
      timer = window.setTimeout(tryStart, 1500);
    });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      asked.current = false;
    };
  }, [user, isAdmin, previewing, running]);

  if (!running) return null;
  return (
    <Walkthrough
      walk={BILLING_TOUR}
      onEnd={() => {
        finished.current = true;
        setRunning(false);
        if (user) void markNotified(user.id, BILLING_TOUR.id);
      }}
    />
  );
};
