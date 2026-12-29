import { TextScale } from "./components/TextScale";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "./components/AuthProvider";
import { PracticeBar } from "./components/PracticeBar";
import { VisitBar } from "./components/visits/VisitControls";
import { ViewAsProvider, useViewAs } from "./components/ViewAsProvider";
import { ViewAsBanner } from "./components/ViewAsBanner";
import { ErrorBoundary } from "./components/ErrorBoundary";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Admin from "./pages/Admin";
import Billing from "./pages/Billing";
import Workbook from "./pages/Workbook";
import ClinicalNotes from "./pages/ClinicalNotes";
import ResetPassword from "./pages/ResetPassword";
import HelpGuide from "./pages/HelpGuide";
import NotFound from "./pages/NotFound";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { lazy, Suspense } from "react";
import { PageShell } from "@/components/PageShell";
import { usePageActivity } from "@/hooks/useStaffActivity";
import { SupportButton } from "@/components/support/SupportButton";
import { BillingTour } from '@/components/help/BillingTour';
import { HelpCenter } from "@/components/help/HelpCenter";
import { AppUpdate } from "@/components/AppUpdate";
import { WhatsNew } from "@/components/WhatsNew";
import { FormsToReviewPopup } from "@/components/admin/FormsToReviewPopup";
import Training from "./pages/Training";
import { useTrainingLock } from "@/hooks/useTrainingStatus";

// The migration tooling pulls in ZIP/spreadsheet parsing, so it is only
// fetched when an admin actually opens Advanced Tools.
const AdvancedToolsPage = lazy(() => import("./pages/AdvancedToolsPage"));
const StaffActivity = lazy(() => import("./pages/StaffActivity"));
const VisitVerification = lazy(() => import("./pages/VisitVerification"));
const SupportTickets = lazy(() => import("./pages/SupportTickets"));

// These pages load on first use. Fetching them shortly after the app opens
// means the first click on one shows the page, not a blank screen.
if (typeof window !== "undefined") {
  window.setTimeout(() => {
    void import("./pages/StaffActivity");
    void import("./pages/SupportTickets");
    void import("./pages/AdvancedToolsPage");
  }, 4000);
}

/** Records which page each signed-in person has open, for Staff activity. */
const PageActivityTracker = () => {
  usePageActivity();
  return null;
};

const queryClient = new QueryClient();

/**
 * 2027 Required Learning: while someone's assigned training is unfinished and
 * the lock applies (useTrainingLock), every page but training, account and
 * support sends them to training. Sign-in pages stay open.
 */
const OPEN_WHILE_LOCKED = ['/training', '/auth', '/reset-password'];
const TrainingGate = ({ children }: { children: JSX.Element }) => {
  const lock = useTrainingLock();
  const { pathname } = useLocation();
  if (lock === 'open' || OPEN_WHILE_LOCKED.includes(pathname)) return children;
  if (lock === 'checking') return <PageShell>{null}</PageShell>;
  return <Navigate to="/training" replace />;
};

// Each of these pages checks access itself, and those checks follow a preview:
// previewing an admin opens Billing, previewing a case manager is sent home.
// Nothing is saved during a preview (src/lib/previewGuard.ts).
const SuperadminRoute = ({ children }: { children: JSX.Element }) => children;

// Migration utilities are Admin/Superadmin only, and are hidden during an
// employee preview for the same reason.
const AdminRoute = ({ children }: { children: JSX.Element }) => {
  const { isViewingAs } = useViewAs();
  const { isAdmin, loading } = useIsAdmin();
  if (loading) return <PageShell>{null}</PageShell>;
  return isAdmin && !isViewingAs ? children : <Navigate to="/" replace />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <ViewAsProvider>
            <ViewAsBanner />
            <PracticeBar />
            <VisitBar />
            <TextScale />
            <PageActivityTracker />
            <SupportButton />
            <HelpCenter />
            <BillingTour />
            <AppUpdate />
            <WhatsNew />
            <FormsToReviewPopup />
            <ErrorBoundary>
            <TrainingGate>
            <Routes>
              <Route path="/training" element={<Training />} />
              <Route path="/" element={<Index />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/admin" element={<SuperadminRoute><Admin /></SuperadminRoute>} />
              <Route path="/billing" element={<SuperadminRoute><Billing /></SuperadminRoute>} />
              <Route path="/workbook" element={<SuperadminRoute><Workbook /></SuperadminRoute>} />
              <Route path="/clinical-notes" element={<ClinicalNotes />} />
              <Route
                path="/advanced-tools"
                element={
                  <AdminRoute>
                    <Suspense
                      fallback={<PageShell>{null}</PageShell>}
                    >
                      <AdvancedToolsPage />
                    </Suspense>
                  </AdminRoute>
                }
              />
              <Route
                path="/visits"
                element={
                  <AdminRoute>
                    <Suspense fallback={<PageShell>{null}</PageShell>}>
                      <VisitVerification />
                    </Suspense>
                  </AdminRoute>
                }
              />
              <Route
                path="/staff-activity"
                element={
                  <SuperadminRoute>
                    <Suspense
                      fallback={<PageShell>{null}</PageShell>}
                    >
                      <StaffActivity />
                    </Suspense>
                  </SuperadminRoute>
                }
              />
              <Route
                path="/support-tickets"
                element={
                  <SuperadminRoute>
                    <Suspense
                      fallback={<PageShell>{null}</PageShell>}
                    >
                      <SupportTickets />
                    </Suspense>
                  </SuperadminRoute>
                }
              />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/onboarding" element={<HelpGuide />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </TrainingGate>
            </ErrorBoundary>
          </ViewAsProvider>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
