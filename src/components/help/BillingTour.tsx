// The billing tour (BILLING_TOUR in src/lib/help/walkthroughs.ts).
//
// It starts by itself the first time an admin opens Billing, and the How to
// bill button on the Billing page starts it again. It has no way out before
// the end, and only Got it on the last step counts it as done, so a tour left
// unfinished comes back on the next visit to Billing.
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { usePreview } from '@/components/ViewAsProvider';
import { Walkthrough } from '@/components/help/Walkthrough';
import { BILLING_TOUR } from '@/lib/help/walkthroughs';
import { loadViews, markNotified } from '@/lib/whatsNew';

export const START_BILLING_TOUR = 'start-billing-tour';

export const BillingTour: React.FC = () => {
  const { user } = useAuth();
  const { isAdmin } = useIsAdmin();
  const { previewing } = usePreview();
  const location = useLocation();
  const [running, setRunning] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    const start = () => setRunning(true);
    window.addEventListener(START_BILLING_TOUR, start);
    return () => window.removeEventListener(START_BILLING_TOUR, start);
  }, []);

  // First visit to Billing: start it unless this person has finished it.
  useEffect(() => {
    if (!user || !isAdmin || previewing || running || asked.current || location.pathname !== '/billing') return;
    asked.current = true;
    void loadViews(user.id).then((views) => {
      if (!views.get(BILLING_TOUR.id)?.notified_at) setRunning(true);
    });
  }, [user, isAdmin, previewing, running, location.pathname]);

  if (!running) return null;
  return (
    <Walkthrough
      walk={BILLING_TOUR}
      onEnd={() => {
        setRunning(false);
        if (user) void markNotified(user.id, BILLING_TOUR.id);
      }}
    />
  );
};
