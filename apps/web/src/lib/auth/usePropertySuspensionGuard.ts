'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

export type PropertySuspensionState = {
  suspended: boolean;
  propertyId: string | null;
  propertyName: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  checkNow: () => Promise<void>;
};

const STORAGE_KEY_PREFIX = 'lodgecore_property_status_';

function readCached(propertyId?: string | null) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${propertyId || 'active'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCached(propertyId: string | null | undefined, value: any) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${propertyId || 'active'}`, JSON.stringify(value));
    if (value?.propertyId && value.propertyId !== propertyId) {
      window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${value.propertyId}`, JSON.stringify(value));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function usePropertySuspensionGuard(propertyId?: string | null): PropertySuspensionState {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [state, setState] = useState<{
    suspended: boolean;
    propertyId: string | null;
    propertyName: string | null;
    suspendedAt: string | null;
    suspensionReason: string | null;
  }>(() => {
    const cached = readCached(propertyId);
    if (cached) {
      return {
        suspended: Boolean(cached.suspended),
        propertyId: cached.propertyId ?? propertyId ?? null,
        propertyName: cached.propertyName ?? null,
        suspendedAt: cached.suspendedAt ?? null,
        suspensionReason: cached.suspensionReason ?? null,
      };
    }
    return {
      suspended: false,
      propertyId: propertyId ?? null,
      propertyName: null,
      suspendedAt: null,
      suspensionReason: null,
    };
  });

  const checkNow = useCallback(async () => {
    try {
      const fn = provider.system?.getPropertyAccessStatus;
      if (!fn) return;
      const res = await fn(propertyId);
      if (!res || res.error || !res.data) return;
      const next = {
        suspended: Boolean(res.data.suspended),
        propertyId: res.data.propertyId ?? propertyId ?? null,
        propertyName: res.data.propertyName ?? null,
        suspendedAt: res.data.suspendedAt ?? null,
        suspensionReason: res.data.suspensionReason ?? null,
      };
      setState(next);
      writeCached(propertyId, next);
    } catch {
      // Retain cached state when offline or unreachable
    }
  }, [provider, propertyId]);

  useEffect(() => {
    const cached = readCached(propertyId);
    if (cached) {
      setState({
        suspended: Boolean(cached.suspended),
        propertyId: cached.propertyId ?? propertyId ?? null,
        propertyName: cached.propertyName ?? null,
        suspendedAt: cached.suspendedAt ?? null,
        suspensionReason: cached.suspensionReason ?? null,
      });
    }
    void checkNow();
    const interval = setInterval(() => void checkNow(), isDesktopMode ? 30_000 : 120_000);
    return () => clearInterval(interval);
  }, [checkNow, propertyId, isDesktopMode]);

  return { ...state, checkNow };
}
