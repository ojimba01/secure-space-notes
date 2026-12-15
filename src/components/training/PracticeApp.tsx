// A practice exercise inside the app as staff know it: the real menu on the
// left and the real screens, over the exercise's made-up records. The
// exercise starts on the screen the person sees after signing in (My
// touchpoints for staff, Clients for admins), so they find their own way to
// Calendar, Billing or wherever the task is.
import React, { useEffect, useState } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { StaffTouchpoints } from '@/components/StaffTouchpoints';
import { TouchpointViews } from '@/components/TouchpointViews';
import { CaseManagerCalendar } from '@/components/CaseManagerCalendar';
import { ClientManagement } from '@/components/ClientManagement';
import { BillingWorkspace } from '@/components/billing/BillingWorkspace';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import type { Screen } from '@/lib/training/modules';

type View = 'compliance' | 'clients' | 'calendar' | 'forms' | 'intakes' | 'inbox';
type Place = { view: View; path: '/' } | { view: null; path: string };

/** The menu item each exercise screen is under. */
export const NAV_FOR: Record<Screen, string> = {
  touchpoints: 'touchpoints-nav',
  calendar: 'calendar-nav',
  billing: 'billing-nav',
};

const reached = (place: Place, screen: Screen) =>
  (screen === 'touchpoints' && place.view === 'compliance') ||
  (screen === 'calendar' && place.view === 'calendar') ||
  (screen === 'billing' && place.path === '/billing');

const NAMES: Record<string, string> = {
  forms: 'Blank forms', intakes: 'Intake calls', inbox: 'Inbox', '/admin': 'Admin Dashboard',
  '/clinical-notes': 'Generate Notes', '/workbook': 'Workbook', '/visits': 'Visit verification',
  '/staff-activity': 'Staff activity', '/support-tickets': 'Support', '/onboarding': 'Help',
};

const NotInExercise: React.FC<{ name: string }> = ({ name }) => (
  <div className="mx-auto max-w-xl p-8">
    <h1 className="text-2xl font-semibold">{name}</h1>
    <p className="mt-3 text-[15px] text-slate-700">This screen is not part of this exercise. Use the menu to go where the task is.</p>
  </div>
);

export const PracticeApp: React.FC<{ screen: Screen; coach: boolean }> = ({ screen, coach }) => {
  const { isAdmin, loading } = useIsAdmin();
  const [place, setPlace] = useState<Place | null>(null);
  // Start where the person lands after signing in.
  useEffect(() => {
    if (!loading && !place) setPlace({ view: isAdmin ? 'clients' : 'compliance', path: '/' });
  }, [loading, isAdmin, place]);

  // Practice only: a ring on the menu item until the person gets there.
  const there = !!place && reached(place, screen);
  useEffect(() => {
    if (!coach || there) return;
    const el = document.querySelector<HTMLElement>(`[aria-label="Practice app"] [data-tutorial="${NAV_FOR[screen]}"]`);
    el?.classList.add('ring-2', 'ring-amber-500', 'bg-amber-50');
    return () => el?.classList.remove('ring-2', 'ring-amber-500', 'bg-amber-50');
  }, [coach, there, screen, place]);

  if (!place) return null;
  const noClient = () => {};
  const body = place.path === '/billing' ? <BillingWorkspace />
    : place.view === 'compliance' ? (isAdmin ? <TouchpointViews onOpenClient={noClient} /> : <StaffTouchpoints onOpenClient={noClient} />)
    : place.view === 'calendar' ? <CaseManagerCalendar onOpenClient={noClient} />
    : place.view === 'clients' ? <ClientManagement onOpenClientChange={noClient} />
    : <NotInExercise name={NAMES[place.view ?? place.path] ?? 'This screen'} />;

  return (
    <div aria-label="Practice app" className="flex min-h-[70vh] w-full md:h-[calc(100vh-61px)]">
      <Sidebar
        activeView={place.view ?? undefined}
        onViewChange={(view) => setPlace({ view, path: '/' })}
        practice={{ path: place.path, onNavigate: (path) => setPlace({ view: null, path }) }}
      />
      <div className="min-w-0 flex-1 overflow-y-auto">{body}</div>
    </div>
  );
};
