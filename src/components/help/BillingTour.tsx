// The admin tours (DASHBOARD_TOUR, BILLING_TOUR and REVENUE_TOUR in
// src/lib/help/walkthroughs.ts).
//
// How to use the dashboard, then How to bill, start by themselves on whatever
// page an admin is on, until they finish each once. How to read revenue starts the first time someone opens
// Revenue. Both wait while there is unsaved work or a window open, and the
// buttons on the Billing page start them again. Neither has a way out before
// the end, and only Got it on the last step counts one as done, so a tour left
// unfinished comes back.
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { usePreview } from '@/components/ViewAsProvider';
import { Walkthrough } from '@/components/help/Walkthrough';
import { BILLING_TOUR, DASHBOARD_TOUR, REVENUE_TOUR, type Walkthrough as Walk } from '@/lib/help/walkthroughs';
import { loadViews, markNotified } from '@/lib/whatsNew';
import { isBusy } from '@/lib/appUpdate';

export const START_BILLING_TOUR = 'start-billing-tour';
export const START_REVENUE_TOUR = 'start-revenue-tour';
export const START_DASHBOARD_TOUR = 'start-dashboard-tour';
/** Started by themselves, in this order, until each is finished once. */
const AUTO_TOURS = [DASHBOARD_TOUR, BILLING_TOUR];
/** Sent by the Billing page when Revenue opens. */
export const REVENUE_OPENED = 'revenue-opened';

/** Starts a tour once nothing is in progress; returns a cancel. */
function whenFree(start: () => void): () => void {
  let timer = 0;
  let stopped = false;
  const attempt = () => {
    if (stopped) return;
    if (isBusy()) timer = window.setTimeout(attempt, 2000);
    else start();
  };
  timer = window.setTimeout(attempt, 1500);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}

export const BillingTour: React.FC = () => {
  const { user } = useAuth();
  const { isAdmin } = useIsAdmin();
  const { previewing } = usePreview();
  const [running, setRunning] = useState<Walk | null>(null);
  const asked = useRef(false);
  const finished = useRef(new Set<string>());

  useEffect(() => {
    const billing = () => setRunning(BILLING_TOUR);
    const revenue = () => setRunning(REVENUE_TOUR);
    const dashboard = () => setRunning(DASHBOARD_TOUR);
    window.addEventListener(START_BILLING_TOUR, billing);
    window.addEventListener(START_REVENUE_TOUR, revenue);
    window.addEventListener(START_DASHBOARD_TOUR, dashboard);
    return () => {
      window.removeEventListener(START_BILLING_TOUR, billing);
      window.removeEventListener(START_REVENUE_TOUR, revenue);
      window.removeEventListener(START_DASHBOARD_TOUR, dashboard);
    };
  }, []);

  // The first tour not finished yet: start it as soon as nothing is in progress.
  useEffect(() => {
    if (!user || !isAdmin || previewing || running || asked.current) return;
    if (AUTO_TOURS.every((t) => finished.current.has(t.id))) return;
    asked.current = true;
    let cancel = () => {};
    let stopped = false;
    void loadViews(user.id).then((views) => {
      const next = AUTO_TOURS.find((t) => !finished.current.has(t.id) && !views.get(t.id)?.notified_at);
      if (stopped || !next) return;
      cancel = whenFree(() => setRunning(next));
    });
    return () => {
      stopped = true;
      cancel();
      asked.current = false;
    };
  }, [user, isAdmin, previewing, running]);

  // How to read revenue: the first time Revenue opens.
  useEffect(() => {
    if (!user || previewing) return;
    let cancel = () => {};
    const opened = () => {
      if (running || finished.current.has(REVENUE_TOUR.id)) return;
      void loadViews(user.id).then((views) => {
        if (views.get(REVENUE_TOUR.id)?.notified_at) return;
        cancel();
        cancel = whenFree(() => setRunning((r) => r ?? REVENUE_TOUR));
      });
    };
    window.addEventListener(REVENUE_OPENED, opened);
    return () => {
      window.removeEventListener(REVENUE_OPENED, opened);
      cancel();
    };
  }, [user, previewing, running]);

  if (!running) return null;
  return (
    <Walkthrough
      key={running.id}
      walk={running}
      onEnd={() => {
        finished.current.add(running.id);
        setRunning(null);
        if (user) void markNotified(user.id, running.id);
      }}
    />
  );
};
