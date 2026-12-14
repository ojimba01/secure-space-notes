import { FeatureWalkthrough } from '@/components/FeatureWalkthrough';
import { ShadeDashboard } from '@/components/admin/ShadeDashboard';
import { TutorialProvider } from '@/components/TutorialProvider';
import { Sidebar } from '@/components/Sidebar';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { ArrowRight, PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useIsSuperadmin } from '@/hooks/useIsSuperadmin';
import { PageShell } from '@/components/PageShell';
import { START_DASHBOARD_TOUR } from '@/components/help/BillingTour';

const Admin = () => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  // The remembered access checks the menu uses, so the page draws at once
  // instead of blanking while it asks the database again. Both follow a
  // preview; superadmins are never previewed.
  const { isAdmin, loading: adminLoading } = useIsAdmin();
  const { loading: superLoading } = useIsSuperadmin();
  const checkingAdmin = adminLoading || superLoading;
  if (loading || checkingAdmin) {
    return <PageShell>{null}</PageShell>;
  }

  if (!user || !isAdmin) {
    return <Navigate to="/" replace />;
  }

  return (
    <TutorialProvider>
    <FeatureWalkthrough />
    <div className="flex min-h-screen w-full bg-background">
      <Sidebar onViewChange={(view) => navigate('/', { state: { view } })} />
      <div className="mx-auto w-full min-w-0 max-w-[1280px] flex-1 space-y-5 p-4 pt-16 md:px-9 md:py-8">

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="animate-rise text-2xl md:text-[32px] font-semibold tracking-tight text-foreground">Admin dashboard</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => window.dispatchEvent(new Event(START_DASHBOARD_TOUR))}>
              <PlayCircle className="mr-2 h-4 w-4" />
              How to use the dashboard
            </Button>
            <Button className="group" onClick={() => navigate('/', { state: { view: 'clients' } })}>
              View clients
              <ArrowRight className="nudge h-4 w-4" />
            </Button>
          </div>
        </div>

        <ShadeDashboard
          onOpenClient={(id) => navigate('/', { state: { view: 'clients', clientId: id } })}
          onOpenClaim={(id, cycleId) => navigate('/', { state: { view: 'clients', clientId: id, tab: 'billing', cycleId } })}
        />
      </div>
    </div>
    </TutorialProvider>
  );
};

export default Admin;
