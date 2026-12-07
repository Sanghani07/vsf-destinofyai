import { Link, useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/stores/authStore';

export function SuperAdminHeader() {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();

  const handleLogout = async () => {
    await logout();
    navigate('/destinofy-control/login', { replace: true });
  };

  return (
    <header className="border-b border-white/10 bg-black text-white">
      <div className="container flex h-14 items-center justify-between">
        <Link to="/destinofy-control" className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="leading-tight">
            <p className="text-sm font-semibold">Operator console</p>
            <p className="text-[10px] uppercase tracking-wider text-white/60">
              DestinofyAI · restricted
            </p>
          </div>
        </Link>
        <div className="flex items-center gap-3 text-sm">
          {user?.email && <span className="text-white/70">{user.email}</span>}
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
