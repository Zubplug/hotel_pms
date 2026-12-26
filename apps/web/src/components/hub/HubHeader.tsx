'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  LayoutGrid,
  Lock,
  LogOut,
  Settings,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { LodgeCoreMark } from '@/components/auth/LodgeCoreMark';
import { useLock } from '@/components/auth/LockProvider';
import { useLogout } from '@/hooks/useLogout';
import { getInitials } from '@/lib/hub/hub-workspaces';

export interface HubHeaderProps {
  userName: string;
  userEmail?: string | null;
  roleLabel: string;
  staffId?: string | null;
  propertyName?: string | null;
  profileHref?: string | null;
  settingsHref?: string | null;
  settingsLabel?: string;
  workspaceCount: number;
  isOnline: boolean;
}

export function HubHeader({
  userName,
  userEmail,
  roleLabel,
  staffId,
  propertyName,
  profileHref,
  settingsHref,
  settingsLabel = 'Account Settings',
  workspaceCount,
  isOnline,
}: HubHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { lock } = useLock();
  const logout = useLogout();
  const initials = getInitials(userName, userEmail);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    setIsSigningOut(true);
    try {
      await logout();
    } catch {
      setIsSigningOut(false);
    }
  };

  const handleLock = () => {
    setMenuOpen(false);
    lock();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Brand & Property */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <LodgeCoreMark className="h-5 w-5" />
          </div>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="text-[15px] font-semibold tracking-tight text-slate-900">
              LodgeCore
            </span>
            {propertyName ? (
              <>
                <span className="hidden h-4 w-px bg-slate-200 sm:block" aria-hidden="true" />
                <span
                  title={propertyName}
                  className="hidden max-w-[220px] truncate text-sm text-slate-500 sm:inline md:max-w-[320px]"
                >
                  {propertyName}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Right: Connectivity + Profile Menu */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              isOnline
                ? 'border-emerald-200/80 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {isOnline ? (
              <>
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Online</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Offline</span>
              </>
            )}
          </div>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label="Open account menu"
              className="flex min-h-[40px] items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white pl-1.5 pr-2.5 py-1 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white">
                {initials}
              </span>
              <span className="hidden max-w-[140px] truncate text-sm font-medium text-slate-800 sm:inline">
                {userName}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                  menuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Account menu"
                className="absolute right-0 mt-2 w-64 origin-top-right overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_40px_rgba(15,23,42,0.12)]"
              >
                <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3.5">
                  <p className="truncate text-sm font-semibold text-slate-900">{userName}</p>
                  {userEmail ? (
                    <p className="mt-0.5 truncate text-xs text-slate-500">{userEmail}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {roleLabel}
                    </span>
                    {staffId ? (
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-500">
                        {staffId.slice(0, 8).toUpperCase()}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="p-1.5">
                  {profileHref ? (
                    <Link
                      role="menuitem"
                      href={profileHref}
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                      <User className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span>My Profile</span>
                    </Link>
                  ) : null}

                  {settingsHref ? (
                    <Link
                      role="menuitem"
                      href={settingsHref}
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Settings className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span>{settingsLabel}</span>
                    </Link>
                  ) : null}

                  {workspaceCount > 1 ? (
                    <Link
                      role="menuitem"
                      href="/hub?pick=1"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                      <LayoutGrid className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span>Switch Workspace</span>
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLock}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
                  >
                    <Lock className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>Lock Terminal</span>
                  </button>
                </div>

                <div className="border-t border-slate-100 p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSigningOut}
                    onClick={handleSignOut}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-60"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{isSigningOut ? 'Signing out…' : 'Sign Out'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
