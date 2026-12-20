import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/features/auth/useAuth";
import { privateDestination } from "@/features/auth/authNavigation";

import { AuthLoadingScreen } from "./AuthLoadingScreen";

type LocationState = {
  from?: string;
};

export function GuestOnlyRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const state = location.state as LocationState | null;

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (user) {
    return <Navigate to={privateDestination(state)} replace />;
  }

  return <Outlet />;
}
