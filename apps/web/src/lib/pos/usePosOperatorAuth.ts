'use client';

import { useState, useEffect } from 'react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import type { StaffProfile } from './useGlobalTerminalAuth';

export type PosOperatorStep =
  | 'select'       // staff grid
  | 'pin'          // PIN entry
  | 'shift'        // opening float for SERVER_BANKING, STATION_BANKING, or first CENTRAL cashier
  | 'shift_blocked' // prior shift is awaiting approval
  | 'audit_blocked' // Night Audit or business-date rollover blocks opening
  | 'sync_blocked' // trusted cloud business date is required
  | 'error_central'; // central cashier model — till not open for this operator

export interface UsePosOperatorAuthResult {
  // Data
  staff: StaffProfile[];
  staffLoading: boolean;
  selectedStaff: StaffProfile | null;
  pin: string;
  step: PosOperatorStep;
  error: string | null;
  isLoading: boolean;
  openingFloat: string;
  shiftBlockStatus: string;
  verifiedOperator: StaffProfile | null;

  // Actions
  selectStaff: (s: StaffProfile) => void;
  pressKey: (key: string) => void;
  pressBackspace: () => void;
  goBack: () => void;
  setOpeningFloat: (value: string) => void;
  confirmStartShift: () => Promise<void>;
  reloadStaff: () => Promise<void>;
}

/**
 * Manages POS OPERATOR authentication.
 *
 * This calls provider.pos.authenticateOperator() to authenticate a specific
 * operator within an *already-established* terminal session. It manages POS
 * sessions, operator tokens, and shift banking — completely independently of
 * the global terminal session.
 *
 * The global session (established at /desktop) is NEVER touched here.
 * operator token and POS session ID are stored in localStorage only.
 */
export function usePosOperatorAuth({
  isOpen,
  outletId,
  onAuthenticated,
  allowedRoles = [
    'WAITER', 'WAITRESS', 'CASHIER', 'POS', 'POS_OPERATOR', 'POS_CASHIER',
    'FNB_MANAGER', 'MANAGER', 'HOTEL_MANAGER',
    'POOL_OPERATOR', 'POOL_MANAGER', 'SWIMMING_POOL_OPERATOR', 'SWIMMING_POOL_MANAGER',
  ],
}: {
  isOpen: boolean;
  outletId?: string;
  onAuthenticated: (operator: StaffProfile, token: string, authData?: any) => void;
  allowedRoles?: string[];
}): UsePosOperatorAuthResult {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const [terminalPropertyId, setTerminalPropertyId] = useState('');
  const sessionPropertyId = (session?.user as any)?.propertyId || '';
  const propertyId = isDesktopMode ? (terminalPropertyId || sessionPropertyId) : sessionPropertyId;

  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffProfile | null>(null);
  const [pin, setPin] = useState('');
  const [step, setStep] = useState<PosOperatorStep>('select');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [verifiedOperator, setVerifiedOperator] = useState<StaffProfile | null>(null);
  const [pendingToken, setPendingToken] = useState<string>('');
  const [pendingBankingModel, setPendingBankingModel] = useState('CENTRAL_CASHIER');
  const [shiftBlockStatus, setShiftBlockStatus] = useState<string>('');

  const showShiftStartBlocker = (message: string) => {
    const normalized = message.toUpperCase();
    const isAuditBlock = normalized.includes('NIGHT_AUDIT')
      || normalized.includes('NIGHT AUDIT')
      || normalized.includes('BUSINESS DATE');

    setShiftBlockStatus(message);
    setStep(isAuditBlock ? 'audit_blocked' : 'shift_blocked');
  };

  const showCloudSyncBlocker = (message: string) => {
    setShiftBlockStatus(message);
    setStep('sync_blocked');
  };

  const loadStaff = async () => {
    setStaffLoading(true);
    try {
      let res: any;
      // Always use pos.getActiveStaff with outletId so both web and desktop
      // only show staff assigned to the active outlet
      if (propertyId) {
        res = await provider.pos.getActiveStaff(propertyId, outletId);
      }
      if (res?.data) {
        const roles = new Set(allowedRoles.map(role => role.toUpperCase().replace(/[^A-Z]/g, '')));
        setStaff(res.data.filter((member: StaffProfile) => {
          const memberRole = String(member.role || member.position || '').toUpperCase().replace(/[^A-Z]/g, '');
          return roles.has(memberRole);
        }));
      }
    } catch (e) {
      console.error('[PosOperatorAuth] Failed to load staff', e);
    } finally {
      setStaffLoading(false);
    }
  };

  useEffect(() => {
    if (!isDesktopMode || terminalPropertyId) return;
    let cancelled = false;
    void (async () => {
      try {
        const status = await provider.system?.getTerminalStatus?.();
        if (!cancelled && (status as any)?.propertyId) setTerminalPropertyId((status as any).propertyId);
      } catch {
        // Keep the selector available while the terminal bridge is starting.
      }
    })();
    return () => { cancelled = true; };
  }, [isDesktopMode, provider, terminalPropertyId]);

  useEffect(() => {
    if (!isOpen || !propertyId) return;
    // Reset state every time the auth screen opens (lock or switch)
    setSelectedStaff(null);
    setPin('');
    setStep('select');
    setError(null);
    setOpeningFloat('0');
    setVerifiedOperator(null);
    setPendingToken('');
    setPendingBankingModel('CENTRAL_CASHIER');
    setShiftBlockStatus('');
    loadStaff();
  }, [isOpen, propertyId, outletId]);

  const selectStaff = (s: StaffProfile) => {
    setSelectedStaff(s);
    setPin('');
    setError(null);
    setStep('pin');
  };

  const goBack = () => {
    setError(null);
    setPin('');
    if (step === 'pin') {
      setStep('select');
    } else if (step === 'shift' || step === 'shift_blocked' || step === 'audit_blocked' || step === 'sync_blocked' || step === 'error_central') {
      setStep('pin');
    }
  };

  const resolveOutletId = () =>
    outletId ||
    (session as any)?.outletId ||
    localStorage.getItem('lodgecore_pos_outlet_id') ||
    '';

  const resolveDeviceId = () =>
    (session as any)?.deviceId ||
    localStorage.getItem('lodgecore_pos_device_id') ||
    '';

  const submitPin = async (pinValue: string) => {
    if (!selectedStaff) return;
    setIsLoading(true);
    setError(null);

    try {
      // The shift guard is evaluated against the desktop's local SQLite
      // property snapshot. When the terminal has connectivity, refresh that
      // snapshot before authenticating so a completed cloud Night Audit (and
      // the new business date) is available before the operator can open a
      // shift. If the terminal is genuinely offline, the native bridge returns
      // false and the existing offline safety checks remain authoritative.
      if (isDesktopMode && provider.system?.refreshControlState) {
        try {
          await provider.system.refreshControlState();
        } catch {
          // Do not turn a temporary network failure into a login failure. The
          // local repository will still enforce its cached audit/shift rules.
        }
      }

      // First-run setup has already completed the authoritative bootstrap;
      // this pre-auth refresh is only the lightweight operational safeguard
      // that keeps the local audit/business-date gate current.
      const existingSessionId =
        localStorage.getItem('lodgecore_pos_session_id') ||
        (session as any)?.sessionId ||
        '';
      const finalOutletId = resolveOutletId();
      const deviceId = resolveDeviceId();

      const res = await provider.pos.authenticateOperator(
        selectedStaff.id,
        pinValue,
        propertyId,
        existingSessionId,
        finalOutletId,
        deviceId,
      );

      if (res.error || !res.data) {
        setError(res.error || 'Incorrect PIN. Please try again.');
        setPin('');
        return;
      }

      const auth = res.data;
      setPendingBankingModel(String(auth.bankingModel || 'CENTRAL_CASHIER').toUpperCase());
      const token: string = auth.operatorToken || '';
      const operator: StaffProfile = auth.staff || selectedStaff;

      // Central cashier model — the central till hasn't been opened yet
      if (auth.requiresBank) {
        localStorage.removeItem('lodgecore_pos_session_id');
        if (token) localStorage.setItem('lodgecore_pos_operator_token', token);
        const operatorRole = String(operator.role || operator.position || '').toUpperCase().replace(/[^A-Z]/g, '');
        const canOpenCentralBank = operatorRole === 'CASHIER' || operatorRole === 'POSCASHIER';

        // Waiters/servers may use an existing central shift, but must not
        // create the bank. A POS cashier gets the opening-float screen.
        if (['CENTRAL_CASHIER', 'STATION_BANKING'].includes(auth.bankingModel) && !canOpenCentralBank) {
          setStep('error_central');
          return;
        }

        setVerifiedOperator(operator);
        setPendingToken(token);
        setStep('shift');
        return;
      }

      // Existing POS session — go straight in, no float needed
      if (auth.posSessionId || auth.sessionId) {
        const sessionId = auth.posSessionId || auth.sessionId;
        localStorage.setItem('lodgecore_pos_session_id', sessionId);
        if (token) localStorage.setItem('lodgecore_pos_operator_token', token);
        onAuthenticated(operator, token, auth);
        return;
      }

      if (auth.shiftBlocked) {
        setVerifiedOperator(operator);
        setPendingToken(token);
        setShiftBlockStatus(String(auth.shiftBlockStatus || 'PENDING_APPROVAL'));
        setStep('shift_blocked');
        return;
      }

      // Server banking model with no active session — must open shift
      if (auth.bankingModel === 'SERVER_BANKING') {
        localStorage.removeItem('lodgecore_pos_session_id');
        setVerifiedOperator(operator);
        setPendingToken(token);
        setStep('shift');
        return;
      }

      // Never enter POS without an open session. This keeps the lifecycle
      // deterministic for both central-cashier and server-banking terminals.
      localStorage.removeItem('lodgecore_pos_session_id');
      if (token) localStorage.setItem('lodgecore_pos_operator_token', token);
      setVerifiedOperator(operator);
      setPendingToken(token);
      setStep('shift');
    } catch (e: any) {
      setError(e.message || 'Authentication failed. Check your connection.');
      setPin('');
    } finally {
      setIsLoading(false);
    }
  };

  const pressKey = (key: string) => {
    if (isLoading || step !== 'pin') return;
    const next = pin + key;
    if (next.length > 4) return;
    setPin(next);
    setError(null);
    if (next.length === 4) submitPin(next);
  };

  const pressBackspace = () => {
    setPin((p) => p.slice(0, -1));
    setError(null);
  };

  const confirmStartShift = async () => {
    if (!verifiedOperator || !pendingToken) return;
    setIsLoading(true);
    setError(null);

    try {
      const finalOutletId = resolveOutletId();
      const deviceId = resolveDeviceId();
      // POS shifts use a zero opening float by policy. Cash received during
      // the shift is recorded through the POS payment and cash-movement flow.
      const openingCash = 0;

      if (isDesktopMode) {
        const res = await provider.pos.startSession({
          userId: verifiedOperator.id,
          propertyId,
          deviceId,
          outletId: finalOutletId,
          openingCash,
        });

        const returnedSessionId = res?.data?.sessionId || res?.data?.id;
        if (returnedSessionId) {
          localStorage.setItem('lodgecore_pos_session_id', returnedSessionId);
          localStorage.setItem('lodgecore_pos_operator_token', pendingToken);
          onAuthenticated(verifiedOperator, pendingToken, { bankingModel: pendingBankingModel, sessionId: returnedSessionId });
        } else {
          const message = res?.error || 'Failed to open shift. Try again.';
          const normalized = String(message).toUpperCase();
          if (normalized.includes('CLOUD_SYNC_REQUIRED')) {
            showCloudSyncBlocker(String(message));
          } else if (normalized.includes('PENDING_APPROVAL')
            || normalized.includes('AWAITING APPROVAL')
            || normalized.includes('PREVIOUS SHIFT')
            || normalized.includes('MUST BE APPROVED')
            || normalized.includes('NIGHT_AUDIT')
            || normalized.includes('NIGHT AUDIT')
            || normalized.includes('BUSINESS DATE')) {
            showShiftStartBlocker(String(message));
          } else {
            setError(String(message));
          }
        }
      } else {
        const res = await fetch('/api/v1/pos/sessions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pendingToken}`,
          },
          body: JSON.stringify({
            propertyId,
            deviceId,
            outletId: finalOutletId,
            openingCash,
          }),
        });
        const data = await res.json();

        if (res.ok && data.data?.sessionId) {
          localStorage.setItem('lodgecore_pos_session_id', data.data.sessionId);
          localStorage.setItem('lodgecore_pos_operator_token', pendingToken);
          onAuthenticated(verifiedOperator, pendingToken, { bankingModel: pendingBankingModel, sessionId: data.data.sessionId });
        } else {
          const message = data.error || 'Failed to open shift. Try again.';
          const normalized = String(message).toUpperCase();
          if (normalized.includes('CLOUD_SYNC_REQUIRED')) {
            showCloudSyncBlocker(String(message));
          } else if (normalized.includes('PENDING_APPROVAL')
            || normalized.includes('AWAITING APPROVAL')
            || normalized.includes('PREVIOUS SHIFT')
            || normalized.includes('MUST BE APPROVED')
            || normalized.includes('NIGHT_AUDIT')
            || normalized.includes('NIGHT AUDIT')
            || normalized.includes('BUSINESS DATE')) {
            showShiftStartBlocker(String(message));
          } else {
            setError(String(message));
          }
        }
      }
    } catch (e: any) {
      const message = e.message || 'Failed to open shift.';
      const normalized = message.toUpperCase();
      if (normalized.includes('CLOUD_SYNC_REQUIRED')) {
        showCloudSyncBlocker(message);
      } else if (normalized.includes('PENDING_APPROVAL')
        || normalized.includes('AWAITING APPROVAL')
        || normalized.includes('PREVIOUS SHIFT')
        || normalized.includes('MUST BE APPROVED')) {
        showShiftStartBlocker(message);
      } else if (normalized.includes('NIGHT_AUDIT')
        || normalized.includes('NIGHT AUDIT')
        || normalized.includes('BUSINESS DATE')) {
        showShiftStartBlocker(message);
      } else {
        setError(message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  return {
    staff,
    staffLoading,
    selectedStaff,
    pin,
    step,
    error,
    isLoading,
    openingFloat,
    shiftBlockStatus,
    verifiedOperator,
    selectStaff,
    pressKey,
    pressBackspace,
    goBack,
    setOpeningFloat,
    confirmStartShift,
    reloadStaff: loadStaff,
  };
}
