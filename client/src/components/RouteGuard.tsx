import { type ReactNode, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { isSuperAdmin, useAuthStore } from '@/stores/authStore';

interface Props {
  children: ReactNode;
  /** Required role. Undefined = any authenticated user. */
  role?: 'admin' | 'super_admin';
  /** Where to send unauthenticated users. */
  redirect?: string;
}

export function RouteGuard({ children, role, redirect = '/login' }: Props) {
  const { user, isHydrated, hydrate } = useAuthStore();
  const location = useLocation();

  useEffect(() => {
    if (!isHydrated) void hydrate();
  }, [isHydrated, hydrate]);

  if (!isHydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!user) {
    return <Navigate to={redirect} state={{ from: location }} replace />;
  }

  if (role === 'super_admin' && !isSuperAdmin(user)) {
    return <Navigate to="/login" replace />;
  }
  if (role === 'admin' && isSuperAdmin(user)) {
    return <Navigate to="/destinofy-control" replace />;
  }

  // Force-rotate flow: a freshly-onboarded user (or a seeded super-admin)
  // can't access anything until they pick a real password. The route
  // itself is allowed so we don't bounce in circles.
  const forceRoute = isSuperAdmin(user)
    ? '/destinofy-control/force-change-password'
    : '/admin/force-change-password';
  if (user.forcePasswordChange && location.pathname !== forceRoute) {
    return <Navigate to={forceRoute} replace />;
  }

  return <>{children}</>;
}
