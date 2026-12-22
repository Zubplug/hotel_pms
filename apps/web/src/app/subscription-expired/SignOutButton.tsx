'use client';

import { LogOut } from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';

export default function SignOutButton() {
  const handleLogout = useLogout();
  return (
    <button
      type="button"
      onClick={handleLogout}
      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_12px_32px_-8px_rgba(99,102,241,0.6)] transition hover:brightness-110"
    >
      <LogOut className="h-4 w-4" />
      Sign out
    </button>
  );
}
