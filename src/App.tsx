/**
 * App routing with authenticated and guest-only route boundaries.
 */

import { lazy, Suspense, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

import { GuestOnlyRoute } from "@/components/auth/GuestOnlyRoute";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AuthLoadingScreen } from "@/components/auth/AuthLoadingScreen";
import { SessionAwareHomeRoute } from "@/components/auth/SessionAwareHomeRoute";
import { SubjectThemeProvider } from "@/components/providers/SubjectThemeProvider";
import { ThemeProvider } from "@/components/ui/ThemeProvider";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/features/auth/AuthProvider";
import AuthPage from "@/pages/Auth";
import NotFound from "@/pages/NotFound";
import { useAuth } from "@/features/auth/useAuth";
import PasswordReset from "@/pages/PasswordReset";

const queryClient = new QueryClient();
const Index = lazy(() => import("@/pages/Index"));
const Landing = lazy(() => import("@/pages/Landing"));

function DeferredPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<AuthLoadingScreen />}>{children}</Suspense>;
}

function AuthenticatedIndex() {
  const { user } = useAuth();
  return (
    <DeferredPage>
      <Index key={user?.id} />
    </DeferredPage>
  );
}

function ProtectedSubjectRoutes() {
  return (
    <SubjectThemeProvider>
      <Outlet />
    </SubjectThemeProvider>
  );
}

export function AppRoutes() {
  const { user, recovering } = useAuth();
  const location = useLocation();
  if (recovering && location.pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
  }
  return (
    <Routes>
      <Route path="/reset-password" element={<PasswordReset key={user?.id ?? "guest"} />} />
      <Route
        path="/"
        element={
          <SessionAwareHomeRoute
            guest={
              <DeferredPage>
                <Landing />
              </DeferredPage>
            }
            authenticated={
              <SubjectThemeProvider>
                <AuthenticatedIndex />
              </SubjectThemeProvider>
            }
          />
        }
      />

      <Route element={<GuestOnlyRoute />}>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<ProtectedSubjectRoutes />}>
          <Route path="/settings" element={<AuthenticatedIndex />} />
          <Route path="/subjects" element={<AuthenticatedIndex />} />
          <Route path="/analytics" element={<AuthenticatedIndex />} />
          <Route path="/:subjectId/notes" element={<AuthenticatedIndex />} />
          <Route path="/exams" element={<AuthenticatedIndex />} />

          <Route path="/:subjectId" element={<AuthenticatedIndex />} />
          <Route path="/:subjectId/syllabus" element={<AuthenticatedIndex />} />
          <Route path="/:subjectId/papers" element={<AuthenticatedIndex />} />

          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>

      <Route path="/auth" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

function ScrollToTop() {
  const { pathname, search, hash } = useLocation();
  const hasTarget = !!hash || new URLSearchParams(search).has('highlight');
  useEffect(() => {
    if (!hasTarget) window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname, hasTarget]);

  return null;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider defaultTheme="system">
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <ScrollToTop />
            <AppRoutes />
          </BrowserRouter>
        </TooltipProvider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
