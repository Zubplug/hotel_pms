'use client';

import React from 'react';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLogout } from '@/hooks/useLogout';
import { useOfflineLicenseGuard } from '@/lib/auth/useOfflineLicenseGuard';
import { usePropertySuspensionGuard } from '@/lib/auth/usePropertySuspensionGuard';
import { WorkspaceAccessBlockedScreen } from '@/components/shared/WorkspaceAccessBlockedScreen';

export function WorkspaceAccessGate({
  workspaceLabel,
  propertyId,
  children,
}: {
  workspaceLabel: string;
  propertyId?: string | null;
  children: React.ReactNode;
}) {
  const { data: session } = useLodgeCoreSession();
  const { isDesktopMode } = useLodgeCoreProvider();
  const logout = useLogout();
  const user = session?.user as any;
  const isHqAdmin = Boolean(user?.isLodgeCoreAdmin);
  const resolvedPropertyId =
    propertyId ?? user?.propertyId ?? (Array.isArray(user?.propertyIds) ? user.propertyIds[0] : null) ?? null;

  const licenseGuard = useOfflineLicenseGuard(resolvedPropertyId);
  const suspensionGuard = usePropertySuspensionGuard(resolvedPropertyId);

  if (!isHqAdmin && suspensionGuard.suspended) {
    return (
      <WorkspaceAccessBlockedScreen
        kind="property_suspended"
        workspaceLabel={workspaceLabel}
        propertyName={suspensionGuard.propertyName}
        reason={suspensionGuard.suspensionReason}
        suspendedAt={suspensionGuard.suspendedAt}
        isOffline={isDesktopMode}
        onRetry={() => void suspensionGuard.checkNow()}
        onSignOut={() => void logout()}
      />
    );
  }

  if (!isHqAdmin && licenseGuard.restrictedMode) {
    return (
      <WorkspaceAccessBlockedScreen
        kind={licenseGuard.isRevoked ? 'license_revoked' : 'license_expired'}
        workspaceLabel={workspaceLabel}
        expiresAt={licenseGuard.expiresAt}
        isOffline={isDesktopMode}
        onSignOut={() => void logout()}
      />
    );
  }

  return <>{children}</>;
}
