import { LodgeCoreDataProvider } from './DataProvider';
import { invokeDesktop } from './IpcBridge';

const syncOperations = new Map<string, any>();

/**
 * Refresh cloud state before a guest-credit read/write whenever the desktop
 * has connectivity. ForceSync waits for the pull/push cycle to complete, so a
 * credit consumed or settled on another terminal is reflected locally before
 * the front desk can apply it. When genuinely offline, the local snapshot is
 * intentionally used and the application remains in the outbox.
 */
const refreshGuestCreditSnapshot = async () => {
  if (typeof navigator === 'undefined' || !navigator.onLine) return;
  try {
    await invokeDesktop('system.forceSync');
  } catch (error) {
    // Connectivity can be intermittent even when the browser reports online.
    // Never block the offline workflow: the local snapshot and outbox remain
    // authoritative until the next successful sync.
    console.warn('[Guest Credits] Sync unavailable; using local snapshot.', error);
  }
};

const normalizeRoomLookupReservation = (raw: any) => {
  if (!raw) return null;
  const rooms = raw.reservationRooms || raw.rooms || [];
  return {
    ...raw,
    id: raw.id || raw.reservationId,
    primaryGuest: raw.primaryGuest || raw.guest || null,
    reservationRooms: rooms,
    folios: raw.folios || (raw.folio ? [raw.folio] : []),
    balance: raw.balance ?? raw.folioBalance ?? raw.folio?.outstandingBalance ?? 0,
  };
};

export const DesktopDataProvider: LodgeCoreDataProvider = {
  auth: {
    getSession: async () => {
      return invokeDesktop('auth.getSession');
    },
    provisionDevice: async (deviceToken: string) => {
      return invokeDesktop('auth.provisionDevice', { deviceToken });
    },
    getActiveStaff: async (roleScope?: string, _propertyId?: string) => {
      return invokeDesktop('auth.getActiveStaff', { roleScope });
    },
    login: async (staffId: string, pin: string, bankingModel?: string) => {
      return invokeDesktop('auth.login', { staffId, pin, bankingModel });
    },
    logout: async () => {
      return invokeDesktop('auth.logout');
    },
    lock: async () => {
      return invokeDesktop('auth.lock');
    },
    clearSession: async () => {
      return invokeDesktop('auth.clearSession');
    }
  },
  system: {
    getAppVersion: async () => invokeDesktop('system.getAppVersion'),
    getDesktopUpdateStatus: async () => invokeDesktop('system.getDesktopUpdateStatus'),
    openDesktopUpdate: async () => invokeDesktop('system.openDesktopUpdate'),
    prepareDesktopUpdate: async () => invokeDesktop('system.prepareDesktopUpdate'),
    restartDesktopForUpdate: async () => invokeDesktop('system.restartDesktopForUpdate'),
    getTerminalStatus: async () => {
      return invokeDesktop('system.getTerminalStatus');
    },
    getPropertyAccessStatus: async (propertyId) => {
      const snapRes = await invokeDesktop('spa.getSnapshot', { propertyId: propertyId ?? null }).catch(() => null);
      const status = snapRes?.data?.propertyStatus;
      if (status && typeof status === 'object') {
        return { data: status, error: null };
      }
      return { data: null, error: null };
    },
    getTerminalActivationOptions: async (data: { enrollmentKey: string }) => {
      return invokeDesktop('system.getTerminalActivationOptions', data);
    },
  activateTerminal: async (data: any) => {
    return invokeDesktop('system.activateTerminal', data);
    },
    forceSync: async () => {
      return invokeDesktop('system.forceSync');
    },
    refreshControlState: async () => {
      return invokeDesktop('system.refreshControlState');
    },
    getSyncHealth: async () => {
      return invokeDesktop('system.getSyncHealth');
    },
    getOutboxEvents: async () => {
      return invokeDesktop('sync.outbox');
    },
    getSyncEvents: async () => {
      return invokeDesktop('sync.events');
    },
    getOfflineBookingNotifications: async (propertyId: string) => {
      return invokeDesktop('sync.offlineBookingNotifications', { propertyId });
    },
    getPendingRoomServiceOrderSummary: async (propertyId: string) => {
      return invokeDesktop('pos.pendingRoomServiceSummary', { propertyId });
    },
    acknowledgeOfflineBookingNotification: async (propertyId: string, notificationId: string) => {
      return invokeDesktop('sync.acknowledgeOfflineBookingNotification', { propertyId, notificationId });
    },
    recoverPosShiftLocked: async (propertyId: string, orderId: string, sessionId: string) => {
      return invokeDesktop('sync.recoverPosShiftLocked', { propertyId, orderId, sessionId });
    },
    retryDeadLetters: async () => {
      return invokeDesktop('sync.retryDeadLetters');
    },
    customerDisplayStatus: async () => invokeDesktop('customerDisplay.status'),
    setCustomerDisplayEnabled: async (enabled: boolean) => invokeDesktop('customerDisplay.setEnabled', { enabled }),
  },
  frontdesk: {
    listCashAccounts: async (propertyId: string) => invokeDesktop('frontdesk.cashAccounts.list', { propertyId }),
    getSession: async (propertyId: string) => invokeDesktop('frontdesk.session.get', { propertyId }),
    getSessionSummary: async (sessionId: string) => invokeDesktop('frontdesk.session.summary', { sessionId }),
    getReport: async (propertyId: string, startDate: string, endDate: string) => invokeDesktop('frontdesk.report.get', { propertyId, startDate, endDate }),
    openSession: async (data: any) => invokeDesktop('frontdesk.session.open', data),
    closeSession: async (sessionId: string, declaredCash: number) => invokeDesktop('frontdesk.session.close', { sessionId, declaredCash }),
    initiateHandover: async () => ({ success: false, error: 'Cash handover requires an online connection and is not available offline.' }),
    reconcileSession: async (sessionId: string, decision: string, notes?: string) => invokeDesktop('frontdesk.session.reconcile', { sessionId, decision, notes }),
  },
  properties: {
    list: () => invokeDesktop('properties.list')
  },
  hardware: {
    getLockProvider: async () => invokeDesktop('hardware.getLockProvider'),
    setLockProvider: async (provider: string) => invokeDesktop('hardware.setLockProvider', { provider }),
    poll: async (operationId) => {
      const status = operationId.includes('FAILED') ? 'FAILED' : 'SUCCESS';
      const responseData = syncOperations.get(operationId);
      return { success: true, data: { operation: { status, command: { responseData } } } };
    },
    printShiftReport: async (data: any) => invokeDesktop('hardware.printShiftReport', { data }),
    printLaundryTicket: async (ticket: any) => invokeDesktop('hardware.printLaundryTicket', { ticket }),
    printLaundryDocuments: async (ticket: any) => invokeDesktop('hardware.printLaundryDocuments', { ticket })
  },
  pool: {
    getSnapshot: async (propertyId: string, facilityId?: string | null) => {
      const response = await invokeDesktop('pool.getSnapshot', { propertyId, facilityId });
      const data = response?.data ?? response;
      if (facilityId && data?.facilities) {
        data.facility = data.facilities.find((facility: any) => facility.id === facilityId) ?? data.facility;
      }
      if (data && !data.facility && data.facilities?.length) data.facility = data.facilities[0];
      if (data && !data.passTypes) data.passTypes = data.facility?.passTypes ?? [];
      if (data && !data.todayEntries) data.todayEntries = data.entries ?? [];
      if (data && !data.activeEntries) data.activeEntries = (data.entries ?? []).filter((entry: any) => entry.status === 'ACTIVE');
      if (data && !data.latestSafety) data.latestSafety = (data.safetyChecks ?? [])[0] ?? null;
      if (data && !data.metrics) {
        const activeEntries = data.activeEntries ?? [];
        data.metrics = {
          occupancy: activeEntries.reduce((sum: number, entry: any) => sum + Number(entry.guestCount || 0), 0),
          capacity: Number(data.facility?.capacity || 0),
          available: Math.max(0, Number(data.facility?.capacity || 0) - activeEntries.reduce((sum: number, entry: any) => sum + Number(entry.guestCount || 0), 0)),
          admissions: (data.todayEntries ?? []).length,
          revenue: 0,
        };
      }
      return { success: true, data };
    },
    searchGuests: async (query: string) => invokeDesktop('pool.searchGuests', { query }),
    createSale: async (data: any) => invokeDesktop('pool.createSale', { data: JSON.stringify(data) }),
    createEntry: async (data: any) => invokeDesktop('pool.createEntry', { data: JSON.stringify(data) }),
    updateEntryStatus: async (entryId: string, status: string) => invokeDesktop('pool.updateEntryStatus', { entryId, status }),
    applyOperation: async (action: string, data: any) => invokeDesktop('pool.applyOperation', { action, data: JSON.stringify(data) }),
    getReport: async (from: string, to: string, facilityId?: string | null) => {
      const snapshotResponse = await DesktopDataProvider.pool.getSnapshot('', facilityId);
      const snapshot = snapshotResponse?.data ?? snapshotResponse;
      const entries = snapshot?.entries ?? [];
      const fromDate = new Date(from).getTime();
      const toDate = new Date(to).getTime();
      const range = entries.filter((entry: any) => {
        const date = new Date(entry.entryDate || entry.createdAt).getTime();
        return date >= fromDate && date <= toDate;
      });
      const byPassMap = range.reduce((map: Record<string, number>, entry: any) => {
        const name = entry.passType?.name || 'Unknown pass';
        map[name] = (map[name] || 0) + 1;
        return map;
      }, {});
      return { success: true, data: { summary: { totalAdmissions: range.length, totalGuests: range.reduce((sum: number, entry: any) => sum + Number(entry.guestCount || 0), 0), posRevenue: 0, resourcesBooked: (snapshot?.resourceBookings || []).length, incidents: (snapshot?.incidents || []).length, safetyChecks: (snapshot?.safetyChecks || []).length }, byPass: byPassMap, entries: range, posOrders: [] } };
    },
    getAudit: async (params?: Record<string, string>) => {
      const facilityId = params?.facilityId || null;
      const snapshotResponse = await DesktopDataProvider.pool.getSnapshot('', facilityId);
      const snapshot = snapshotResponse?.data ?? snapshotResponse;
      const events = [
        ...(snapshot?.entries || []).map((entry: any) => ({ id: `entry-${entry.id}`, type: entry.status === 'COMPLETED' ? 'ENTRY_CHECKED_OUT' : entry.status === 'CANCELLED' ? 'ENTRY_CANCELLED' : 'ENTRY_CREATED', timestamp: entry.createdAt, actorId: entry.createdBy, description: `${entry.entryNumber || 'Pool admission'} recorded`, meta: entry })),
        ...(snapshot?.safetyChecks || []).map((check: any) => ({ id: `safety-${check.id}`, type: 'SAFETY_CHECK', timestamp: check.checkedAt, actorId: check.checkedBy, description: `${check.checkType || 'Safety'} check recorded`, meta: check })),
        ...(snapshot?.incidents || []).map((incident: any) => ({ id: `incident-${incident.id}`, type: incident.status === 'RESOLVED' ? 'INCIDENT_RESOLVED' : 'INCIDENT_CREATED', timestamp: incident.createdAt, actorId: incident.createdBy, description: incident.title || 'Pool incident reported', meta: incident })),
      ];
      const from = params?.from ? new Date(params.from).getTime() : Number.NEGATIVE_INFINITY;
      const to = params?.to ? new Date(`${params.to}T23:59:59.999Z`).getTime() : Number.POSITIVE_INFINITY;
      return { success: true, data: events.filter((event: any) => { const timestamp = new Date(event.timestamp || 0).getTime(); return timestamp >= from && timestamp <= to; }).sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()) };
    },
  },
  dashboard: {
    async get(propertyId: string) {
      return invokeDesktop('dashboard.get', { propertyId });
    }
  },
  refunds: {
    list: async (propertyId: string) => invokeDesktop('refunds.list', { propertyId }),
    request: async (data: any) => invokeDesktop('refunds.request', data),
  },

  guests: {
    list: async () => {
      return invokeDesktop('guests.list');
    },
    search: async (query: string) => {
      // The Guest Credits flow passes the canonical guest UUID. Pull once
      // before that lookup when online so a profile added/updated elsewhere is
      // available locally; offline lookups continue against the cached DB.
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(query.trim())) {
        await refreshGuestCreditSnapshot();
      }
      return invokeDesktop('guests.search', { query });
    },
    updateAlert: async (guestId: string, data: { level: 'NONE' | 'INFO' | 'CAUTION' | 'DO_NOT_RENT'; reason: string }) => {
      return invokeDesktop('guests.updateAlert', { guestId, ...data });
    },
  },
  
  corporateAccounts: {
    list: async (propertyId: string) => {
      return invokeDesktop('corporateAccounts.list', { propertyId });
    }
  },
  cityLedger: {
    list: async (propertyId: string) => invokeDesktop('cityLedger.list', { propertyId }),
    settle: async (data: any) => invokeDesktop('cityLedger.settle', data),
    advance: async (data: any) => invokeDesktop('cityLedger.advance', data),
  },
  
  roomTypes: {
    list: async (propertyId: string) => {
      return invokeDesktop('roomTypes.list', { propertyId });
    },
    create: async (data: any) => {
      void data;
      throw new Error('Creating room types is not available in offline desktop mode. Use the online web application.');
    }
  },
  
  reservations: {
    list: async (propertyId: string, params?: any) => {
      return invokeDesktop('reservations.list', { propertyId, params });
    },
    history: async (propertyId: string, params?: any) => {
      return invokeDesktop('reservations.history', { propertyId, params });
    },
    get: async (id: string) => {
      return invokeDesktop('reservations.get', { id });
    },
    lookupByRoom: async (roomNo: string, propertyId: string) => {
      try {
        const res = await invokeDesktop('reservations.lookupByRoom', { roomNo, propertyId });
        if (res && res.success && res.data) {
          return normalizeRoomLookupReservation(res.data);
        }
        return null;
      } catch (err) {
        return null;
      }
    },
    create: async (data: any) => {
      // Cloud required for creating new reservations to avoid double booking
      return invokeDesktop("reservations.create", { data: JSON.stringify(data) });
    },
    update: async (id: string, data: any) => {
      return invokeDesktop('reservations.update', { reservationId: id, ...data });
    },
    cancel: async (id: string, reason: string) => {
      return invokeDesktop('reservations.cancel', { id, reason });
    },
    markLateArrival: async (id: string, notes: string) => invokeDesktop('reservations.lateArrival', { id, notes }),
    assessNoShow: async (id: string, options) => invokeDesktop('reservations.noShow', { id, ...options }),
    reinstate: async (id: string, reason: string, newCheckInDate: string) => invokeDesktop('reservations.reinstate', { id, reason, newCheckInDate }),
    checkIn: async (id: string, userId: string, deviceId: string, options?: { manualKey?: boolean, bypassKeycard?: boolean, overrideDeposit?: boolean, acknowledgedByStaffId?: string, reason?: string }) => {
      let manualKey = options?.manualKey === true;
      let bypass = options?.bypassKeycard === true || manualKey;
      let encodedRoomId = '';
      let encodeRes: any = { success: true, data: { status: 'SUCCESS' } };

      // 1. Fetch reservation to get Room ID
      const resDetailsRaw = await invokeDesktop('reservations.get', { id });
      const resDetails = typeof resDetailsRaw === 'string' ? JSON.parse(resDetailsRaw) : resDetailsRaw;
      const reservation = resDetails?.data?.reservation || resDetails?.data || resDetails?.reservation || resDetails;
      const roomId = reservation?.reservationRooms?.find((room: any) => room?.status === 'ACTIVE')?.roomId
        || reservation?.reservationRooms?.[0]?.roomId
        || reservation?.roomId
        || reservation?.rooms?.find((room: any) => room?.status === 'ACTIVE')?.roomId
        || reservation?.rooms?.[0]?.roomId;

      // The property setting is synchronized to every terminal. Resolve it
      // locally so a manual-key property remains fully usable offline.
      if (!manualKey && reservation?.propertyId) {
        try {
          const propertiesRaw = await invokeDesktop('properties.list');
          const properties = propertiesRaw?.data || propertiesRaw || [];
          const property = Array.isArray(properties) ? properties.find((item: any) => item?.id === reservation.propertyId) : null;
          manualKey = property?.keyAccessMode === 'MANUAL_KEY';
          bypass = bypass || manualKey;
        } catch { /* retain the safe encoder default */ }
      }

      if (!roomId) {
          return { success: false, error: 'No room assigned for check-in encoding.' };
      }
      
      // 2. Process Check-In in Local DB
      const res = await invokeDesktop('reservations.checkIn', { 
        id, 
        userId, 
        deviceId, 
        bypassKeycard: bypass,
        manualKey,
        overrideDeposit: options?.overrideDeposit,
        acknowledgedByStaffId: options?.acknowledgedByStaffId,
        reason: options?.reason,
        encodedRoomId: bypass ? '' : roomId, 
        encodeData: undefined 
      });
      
      if (!res.success) {
         return { success: false, error: res.error || 'Check-in database update failed.' };
      }

      // 3. Trigger Hardware Encode AFTER Database Check-In
      if (!bypass) {
        encodeRes = await invokeDesktop('keycards.encode', { roomId, lockCode: '', reservationId: id });
        if (!encodeRes.success) {
            return { success: false, error: 'Check-in succeeded, but Hardware Error: ' + (encodeRes.error || 'Failed to encode keycard. You may need to create a duplicate key from the dashboard.') };
        }
      }
      
      const opId = !bypass ? 'sync_encode_' + Date.now() : null;
      if (opId) {
         syncOperations.set(opId, encodeRes.data);
      }
      
      // 4. Return in the identical format as Web API
      return {
        success: true,
        data: {
          operationId: opId,
          status: 'SUCCESS',
          operation: {
            id: opId,
            status: 'SUCCESS',
            command: { responseData: encodeRes.data }
          }
        }
      };
    },
    checkOut: async (id: string, userId: string, deviceId: string, options?: { managerId?: string, managerPin?: string, reason?: string }) => {
      return invokeDesktop('reservations.checkOut', { 
        id, 
        userId, 
        deviceId, 
        managerId: options?.managerId, 
        managerPin: options?.managerPin, 
        reason: options?.reason 
      });
    },
    requestSkipperCheckoutApproval: async (id: string, reason: string) => invokeDesktop('reservations.requestSkipperCheckoutApproval', { id, reason }),
    extendStay: async (id: string, newCheckOutDate: string) => {
      return invokeDesktop('reservations.extendStay', { reservationId: id, newCheckOutDate });
    },
    previewExtendStay: async (id: string, newCheckOutDate: string) => {
      return invokeDesktop('reservations.previewExtendStay', { reservationId: id, newCheckOutDate });
    },
    reassignRoom: async (id: string, data: any) => {
      return invokeDesktop('reservations.reassignRoom', { reservationId: id, ...data });
    },
    getStayTimingPolicy: async (propertyId: string) => {
      return invokeDesktop('reservations.getStayTimingPolicy', { propertyId });
    },
    updateStayTiming: async (id: string, data: any) => {
      return invokeDesktop('reservations.updateStayTiming', { reservationId: id, ...data });
    },
    updatePriorities: async (id: string, priorities: Array<{ type: string; level?: number; reason?: string | null }>) => {
      return invokeDesktop('reservations.updatePriorities', { reservationId: id, priorities });
    },
  },

  roomBlocks: {
    list: async (propertyId: string, roomId?: string) => {
      return invokeDesktop('roomBlocks.list', { propertyId, roomId });
    },
    create: async (data: any) => {
      return invokeDesktop('roomBlocks.create', data);
    },
    cancel: async (_roomId: string, blockId: string) => {
      return invokeDesktop('roomBlocks.cancel', { id: blockId });
    },
  },

  guestRequests: {
    getCatalog: async (propertyId: string) => {
      return invokeDesktop('guestRequests.getCatalog', { propertyId });
    },
    list: async (propertyId: string, params?: { status?: string; type?: string; reservationId?: string }) => {
      return invokeDesktop('guestRequests.list', { propertyId, ...(params || {}) });
    },
    create: async (data: any) => {
      return invokeDesktop('guestRequests.create', data);
    },
    updateStatus: async (id: string, status: string) => {
      return invokeDesktop('guestRequests.updateStatus', { id, status });
    },
    reply: async (id: string, replyText: string, status?: string) => {
      return invokeDesktop('guestRequests.reply', { id, replyText, ...(status ? { status } : {}) });
    },
  },

  shiftLogs: {
    list: async (propertyId: string, params?: { filter?: string; category?: string }) => {
      return invokeDesktop('shiftLogs.list', { propertyId, ...(params || {}) });
    },
    create: async (data: any) => {
      return invokeDesktop('shiftLogs.create', data);
    },
    update: async (id: string, action: string) => {
      return invokeDesktop('shiftLogs.update', { id, action });
    },
  },
  lostAndFound: {
    list: async (propertyId: string, params?: { status?: string; category?: string }) => {
      return invokeDesktop('lostAndFound.list', { propertyId, ...(params || {}) });
    },
    create: async (data: any) => {
      return invokeDesktop('lostAndFound.create', data);
    },
    update: async (id: string, data: any) => {
      return invokeDesktop('lostAndFound.update', { id, ...data });
    },
  },
  
  reservationParties: {
    async create(data: any) {
      return invokeDesktop('reservationParties.create', { data: JSON.stringify(data) });
    },
    async get(id: string) {
      return invokeDesktop('reservationParties.get', { partyId: id });
    },
    async addMember(id: string, data: any) {
      return invokeDesktop('reservationParties.addMember', { partyId: id, data: JSON.stringify(data) });
    },
  },
  rooms: {
    list: async (propertyId: string, params?: any) => {
      return invokeDesktop('rooms.list', { propertyId, params });
    },
    getAvailable: async (propertyId: string, roomTypeId: string, checkIn: string, checkOut: string) => {
      // Cloud required for availability checks
      return invokeDesktop("rooms.getAvailable", { propertyId, roomTypeId, checkIn, checkOut });
    },
    getActiveReservation: async (roomId: string) => {
      return invokeDesktop('rooms.getActiveReservation', { roomId });
    },
    updateStatus: async (roomId: string, newStatus: string, source: string) => {
      return invokeDesktop('rooms.updateStatus', { roomId, newStatus, source });
    },
    create: async (data: any) => {
      void data;
      throw new Error('Creating physical rooms is not available in offline desktop mode. Use the online web application.');
    }
  },
  
  folios: {
    get: async (id: string) => {
      return invokeDesktop('folios.get', { id });
    },
    addCharge: async (folioId: string, charge: any) => {
      return invokeDesktop('folios.addCharge', { folioId, charge });
    },
    addPayment: async (folioId: string, payment: any) => {
      return invokeDesktop('folios.addPayment', { folioId, payment });
    },
    addDeposit: async (folioId: string, deposit: any) => {
      return invokeDesktop('folios.addDeposit', { folioId, deposit });
    },
    requestPaymentCorrection: async (paymentId: string, correction: any) => {
      return invokeDesktop('folios.requestPaymentCorrection', { paymentId, correction });
    },
    requestGuestFolioTransfer: async (data: { sourceFolioId: string; targetFolioId: string; amount: number; reason: string }) => invokeDesktop('folios.requestGuestFolioTransfer', data),
  },
  eventInvoices: {
    list: async (propertyId: string, search = '') => invokeDesktop('eventInvoices.list', { propertyId, search }),
  },
  eventSchedule: {
    list: async (propertyId: string) => invokeDesktop('eventSchedule.list', { propertyId }),
  },
  eventHalls: {
    list: async (propertyId: string) => invokeDesktop('eventHalls.list', { propertyId }),
  },

  nightAudit: {
    postRoomCharges: async (propertyId: string, businessDate?: string) => {
      return invokeDesktop('nightAudit.postRoomCharges', { propertyId, businessDate });
    },
  },

  guestCredits: {
    list: async (_propertyId: string) => {
      await refreshGuestCreditSnapshot();
      return invokeDesktop('guestCredits.list');
    },
    apply: async (data: { folioId: string; creditEntryId?: string; guestId: string; amount: number; businessDate?: string }) => {
      await refreshGuestCreditSnapshot();
      return invokeDesktop('guestCredits.apply', { payload: JSON.stringify(data) });
    },
    requestApplication: async (data: { creditEntryId: string; sourceGuestId: string; targetFolioId: string; amount: number; reason: string; businessDate?: string }) => {
      return invokeDesktop('guestCredits.requestApplication', { payload: JSON.stringify(data) });
    }
  },
  
  keycards: {
    encodeMasterCard: async (payload: { startDate?: string, endDate?: string, acknowledgedByStaffId?: string, reason?: string }) => {
      const res = await invokeDesktop('hardware.encodeMasterCard', payload);
      return {
        success: res.success,
        error: typeof res.error === 'string' ? { message: res.error } : res.error,
        data: res.data
      };
    },
    encode: async (roomId, lockCode, reservationId) => {
      const res = await invokeDesktop('keycards.encode', { roomId, lockCode, reservationId });
      return {
        success: res.success,
        error: typeof res.error === 'string' ? { message: res.error } : res.error,
        data: {
          operation: {
            id: (() => { const id = 'sync_encode_' + Date.now(); syncOperations.set(id, res.data); return id; })(),
            status: res.success ? 'SUCCESS' : 'FAILED',
            errorMessage: res.data?.errorMessage || res.error,
            command: { responseData: res.data }
          }
        }
      };
    },
    read: async () => {
      const res = await invokeDesktop('keycards.read');
      return {
        success: res.success,
        error: typeof res.error === 'string' ? { message: res.error } : res.error,
        data: {
          operation: {
            id: (() => { const id = 'sync_read_' + Date.now(); syncOperations.set(id, res.data); return id; })(),
            status: res.success ? 'SUCCESS' : 'FAILED',
            errorMessage: res.data?.errorMessage || res.error,
            command: { responseData: res.data }
          }
        }
      };
    },
    cancel: async () => {
      const res = await invokeDesktop('keycards.cancel');
      return {
        success: res.success,
        error: typeof res.error === 'string' ? { message: res.error } : res.error,
        data: {
          operation: {
            id: (() => { const id = 'sync_cancel_' + Date.now(); syncOperations.set(id, res.data); return id; })(),
            status: res.success ? 'SUCCESS' : 'FAILED',
            errorMessage: res.data?.errorMessage || res.error,
            command: { responseData: res.data }
          }
        }
      };
    }
  },
  housekeeping: {
    list: async (propertyId: string) => {
      const res = await invokeDesktop('housekeeping.list', { propertyId });
      return res?.data || [];
    },
    updateTask: async (taskId: string, status: string) => {
      const res: any = await invokeDesktop('housekeeping.updateTask', { taskId, status });
      if (res?.success === false) {
        throw new Error(res.error || 'Unable to update housekeeping task');
      }
    }
  },
  maintenance: {
    list: async (propertyId: string) => {
      const res = await invokeDesktop('maintenance.list', { propertyId });
      return res?.data || [];
    },
    createTicket: async (ticket: any) => {
      const res = await invokeDesktop('maintenance.createTicket', { data: JSON.stringify(ticket) });
      return res?.data;
    },
    resolveTicket: async (ticketId: string, resolution?: any) => {
      await invokeDesktop('maintenance.resolveTicket', { ticketId, resolution: JSON.stringify(resolution || {}) });
    }
  },
  receipts: {
    generate: async (folioId) => {
      return invokeDesktop('receipts.generate', { folioId });
    }
  },
  pos: {
    getProducts: async (propertyId: string, outletId?: string) => {
      return invokeDesktop('pos.getProducts', { propertyId, outletId });
    },
    getCategories: async (propertyId: string, outletId?: string) => {
      return invokeDesktop('pos.getCategories', { propertyId, outletId });
    },
    getActiveStaff: async (propertyId: string, outletId?: string) => {
      return invokeDesktop('pos.getActiveStaff', { propertyId, outletId });
    },
    validateSupervisorPin: async (pin: string, propertyId?: string) => { return invokeDesktop("pos.validateSupervisorPin", { pin, propertyId }); },

    getCurrentOperator: async (sessionId: string, operatorToken?: string | null) => {
      return invokeDesktop('pos.getCurrentOperator', { sessionId, operatorToken });
    },
    authenticateOperator: async (staffId: string, pin: string, propertyId: string, sessionId: string, outletId: string, deviceId: string) => {
      return invokeDesktop('pos.authenticateOperator', { staffId, pin, propertyId, sessionId, outletId, deviceId });
    },
    startSession: async (data: { userId: string; propertyId: string; deviceId: string; outletId: string; openingCash: number }) => {
      return invokeDesktop('pos.startSession', { ...data, openingBalance: data.openingCash });
    },
    startEmergencyBank: async (managerId: string, pin: string, reason: string, operatorToken: string) => {
      return invokeDesktop('pos.startEmergencyBank', { managerId, pin, reason, operatorToken });
    },
    keepAlive: async () => {
      return invokeDesktop('pos.keepAlive');
    },
    getSessionContext: async (sessionId: string) => {
      const res = await invokeDesktop('pos.getSessionContext', { sessionId });
      if (!res?.success || !res.data?.id) {
        return { success: false, data: null, error: 'No active POS shift found for this operator.' };
      }
      
      const activeSessionId = res.data.id;
      const settlementRes = await invokeDesktop('pos.getSessionSettlementDetails', { sessionId: activeSessionId });
      
      if (settlementRes?.success && settlementRes.data) {
        return {
          success: true,
          data: {
            ...res.data,
            ...settlementRes.data
          }
        };
      }
      
      return res;
    },
    getAuthorizedOutlets: async (propertyId: string, deviceId: string) => {
      return invokeDesktop('pos.getAuthorizedOutlets', { propertyId, deviceId });
    },
    getFloorPlans: async (outletId: string, operatorToken?: string | null) => {
      return invokeDesktop('pos.getFloorPlans', { outletId });
    },
    getTables: async (floorPlanId: string) => {
      return invokeDesktop('pos.getTables', { floorPlanId });
    },
    getProductModifiers: async (productId: string) => {
      return invokeDesktop('pos.getProductModifiers', { productId });
    },
    splitCheck: async (orderId: string, itemIds: string[], userId: string) => {
      return invokeDesktop('pos.splitCheck', { orderId, itemIds, userId });
    },
    undoSplitCheck: async (orderId: string, userId: string) => {
      return invokeDesktop('pos.undoSplitCheck', { orderId, userId });
    },
    getWaiterTickets: async (outletId: string, operatorToken: string, sessionId: string) => {
      return invokeDesktop('pos.getWaiterTickets', { outletId, operatorToken, sessionId });
    },
    fireKot: async (orderId: string, itemIds: string[], operatorToken: string) => {
      return invokeDesktop('pos.fireKot', { orderId, itemIds, operatorToken });
    },
    createOrder: async (data: any, operatorToken: string) => {
      return invokeDesktop('pos.createOrder', { data, operatorToken });
    },
    updateOrderStatus: async (orderId: string, status: string, reason?: string, operatorToken?: string) => {
      return invokeDesktop('pos.updateOrderStatus', { orderId, status, reason });
    },
    acknowledgeRoomServiceOrder: async (orderId: string) => {
      return invokeDesktop('pos.acknowledgeRoomServiceOrder', { orderId });
    },
    rejectRoomServiceOrder: async (orderId: string, reason: string) => {
      // Fully offline: writes to local SQLite + queues outbox event.
      // The Sync Engine pushes the cancellation to the cloud on next connection.
      return invokeDesktop('pos.rejectRoomServiceOrder', { orderId, reason });
    },
    payOrder: async (orderId: string, paymentData: any, operatorToken: string) => {
      return invokeDesktop('pos.payOrder', { orderId, paymentData, operatorToken });
    },
    getOrder: async (orderId: string) => {
      return invokeDesktop('pos.getOrder', { orderId });
    },
    getReceipt: async (orderId: string) => {
      return invokeDesktop('pos.getReceipt', { orderId });
    },
    getServerOrders: async (range: string, statusFilter: string, sessionId?: string, operatorToken?: string) => {
      return invokeDesktop('pos.getServerOrders', { range, statusFilter, sessionId, operatorToken });
    },
    getServerSales: async (range: string, sessionId?: string, operatorToken?: string) => {
      return invokeDesktop('pos.getServerSales', { range, sessionId, operatorToken });
    },
    getCashMovements: async (sessionId: string) => {
      return invokeDesktop('pos.getCashMovements', { sessionId });
    },
    createCashMovement: async (propertyId: string, sessionId: string, amount: number, type: string, reasonCode: string, notes?: string, receiptReference?: string, managerId?: string, managerPin?: string) => {
      return invokeDesktop('pos.createCashMovement', { propertyId, sessionId, amount, type, reasonCode, notes, receiptReference, managerId, managerPin });
    },
    getSessionSettlementDetails: async (sessionId: string) => {
      return invokeDesktop('pos.getSessionSettlementDetails', { sessionId });
    },
    settleSession: async (sessionId: string, actualCash: number, operatorId: string, authorizerId?: string, _operatorToken?: string) => {
      // In offline mode, we just pass actualCash. cashPaidOut is legacy.
      return invokeDesktop('pos.closeSession', { sessionId, actualCash, cashPaidOut: 0 });
    },

    getPendingHandovers: async (propertyId: string) => {
      return invokeDesktop('pos.getPendingHandovers', { propertyId });
    },
    getMyApprovedShifts: async (propertyId: string) => {
      return invokeDesktop('pos.getMyApprovedShifts', { propertyId });
    },
    getCashOfficeOverview: async (propertyId: string) => {
      return invokeDesktop('pos.getCashOfficeOverview', { propertyId });
    },
    openSafe: async (propertyId: string, amount: number, managerId: string, managerPin: string, reason: string) => {
      return invokeDesktop('pos.openSafe', { propertyId, amount, managerId, managerPin, reason });
    },
    getSafeLedger: async (propertyId: string) => {
      return invokeDesktop('pos.getSafeLedger', { propertyId });
    },
    recordBankDeposit: async (propertyId: string, amount: number, reference: string, managerId: string, managerPin: string, reason: string) => {
      return invokeDesktop('pos.recordBankDeposit', { propertyId, amount, reference, managerId, managerPin, reason });
    },
    // Service-first waiter flow
    fireItems: async (orderId: string, items: any[], operatorToken: string) => {
      return invokeDesktop('pos.fireItems', { orderId, items, operatorToken });
    },
    getActiveOrders: async (sessionId: string, operatorToken: string, filter?: string, page?: number, pageSize?: number) => {
      return invokeDesktop('pos.getActiveOrders', { sessionId, operatorToken, filter, page, pageSize });
    },
    getPendingOrdersForSession: async (sessionId: string) => {
      return invokeDesktop('pos.getPendingOrdersForSession', { sessionId });
    },
    voidWholeOrder: async (orderId: string, reason: string, isBarOrder: boolean, supervisorPin?: string) => {
      return invokeDesktop('pos.voidWholeOrder', { orderId, reason, isBarOrder, supervisorPin: supervisorPin ?? '' });
    },
    transferOrderToTable: async (orderId: string, targetTableId: string) => {
      return invokeDesktop('pos.transferOrderToTable', { orderId, targetTableId });
    },
    mergeOpenOrders: async (sourceOrderId: string, targetOrderId: string) => {
      return invokeDesktop('pos.mergeOpenOrders', { sourceOrderId, targetOrderId });
    },
    getProductionBatches: async (outletId: string, station: string) => {
      return invokeDesktop('pos.getProductionBatches', { outletId, station });
    },
    updateBatchStatus: async (batchId: string, status: string) => {
      return invokeDesktop('pos.updateBatchStatus', { batchId, status });
    },
    getInHouseGuests: async (query: string) => {
      return invokeDesktop('pos.getInHouseGuests', { query });
    },
    getBreakfastEntitlement: async (reservationId: string, roomNumber: string) => {
      return invokeDesktop('pos.getBreakfastEntitlement', { reservationId, roomNumber });
    },
    getBreakfastEntitlements: async () => invokeDesktop('pos.getBreakfastEntitlements'),
    printBreakfastEntitlements: async (data: any) => invokeDesktop('hardware.printBreakfastEntitlements', { data }),
    redeemBreakfast: async (data: any) => invokeDesktop('pos.redeemBreakfast', { ...data, operatorToken: undefined }),
  },
  approvals: {
    requestItemModification: async (payload: any) => {
      const response: any = await invokeDesktop('approvals.requestItemModification', payload);
      // Desktop IPC wraps the repository result in { success, data }, while
      // the POS approval flow consumes the repository result directly.
      return response?.data ?? response;
    },
    requestDiscount: async (payload: any) => {
      return invokeDesktop('approvals.requestDiscount', payload);
    },
    requestComplimentary: async (payload: any) => {
      return invokeDesktop('approvals.requestComplimentary', payload);
    },
  },
  laundry: {
    getItems: async (propertyId: string) => {
      return invokeDesktop('laundry.getItems', { propertyId });
    },
    createItem: async () => ({ data: null, error: 'Laundry catalog changes require an online connection.' }),
    updateItem: async () => ({ data: null, error: 'Laundry catalog changes require an online connection.' }),
    getOrders: async (propertyId: string, status?: string) => {
      return invokeDesktop('laundry.getOrders', { propertyId, status });
    },
    createOrder: async (data: any) => {
      return invokeDesktop('laundry.createOrder', { data: JSON.stringify(data) });
    },
    updateOrderStatus: async (orderId: string, status: string) => {
      return invokeDesktop('laundry.updateOrderStatus', { orderId, status });
    },
    deliverOrder: async (orderId: string) => {
      return invokeDesktop('laundry.deliverOrder', { orderId });
    }
  },
  spa: {
    getSnapshot: async (params) => invokeDesktop('spa.getSnapshot', params ?? {}),
    searchCustomers: async (query: string, propertyId?: string | null) =>
      invokeDesktop('spa.searchCustomers', { query, propertyId }),
    registerCustomer: async (data: any) => invokeDesktop('spa.registerCustomer', { data: JSON.stringify(data) }),
    createAppointment: async (data: any) => invokeDesktop('spa.createAppointment', { data: JSON.stringify(data) }),
    updateAppointmentStatus: async (appointmentId: string, action, reason?: string) =>
      invokeDesktop('spa.updateAppointmentStatus', { appointmentId, action, reason }),
    rescheduleAppointment: async (appointmentId: string, scheduledStart: string, reason?: string) =>
      invokeDesktop('spa.rescheduleAppointment', { appointmentId, scheduledStart, reason }),
    assignAppointmentTherapist: async (appointmentId: string, itemId: string, therapistId: string, roomId?: string | null) =>
      invokeDesktop('spa.assignAppointmentTherapist', { appointmentId, itemId, therapistId, roomId: roomId ?? null }),
    transitionSession: async (sessionId: string, action, payload) =>
      invokeDesktop('spa.transitionSession', { sessionId, action, payloadJson: JSON.stringify(payload ?? {}) }),
    updateRoomStatus: async (roomId: string, status) =>
      invokeDesktop('spa.updateRoomStatus', { roomId, status }),
    getInventory: async (params) =>
      invokeDesktop('spa.getInventory', params ?? {}),
    upsertInventoryItem: async (data: any) =>
      invokeDesktop('spa.upsertInventoryItem', { data: JSON.stringify(data) }),
    updateRetailBarcode: async (data) =>
      invokeDesktop('spa.updateRetailBarcode', { data: JSON.stringify(data) }),
    receiveStockBatch: async (data: any) =>
      invokeDesktop('spa.receiveStockBatch', { data: JSON.stringify(data) }),
    adjustStock: async (data: any) =>
      invokeDesktop('spa.adjustStock', { data: JSON.stringify(data) }),
    saveServiceBom: async (data: any) =>
      invokeDesktop('spa.saveServiceBom', { data: JSON.stringify(data) }),
    getPosWorkspace: async (params) =>
      invokeDesktop('spa.getPosWorkspace', params ?? {}),
    checkoutPosOrder: async (data: any) =>
      invokeDesktop('spa.checkoutPosOrder', { data: JSON.stringify(data) }),
    refundPosOrder: async (data: any) =>
      invokeDesktop('spa.refundPosOrder', { data: JSON.stringify(data) }),
    updateOrderFulfillment: async (data) =>
      invokeDesktop('spa.updateOrderFulfillment', { data: JSON.stringify(data) }),
    getShiftOverview: async (params) =>
      invokeDesktop('spa.getShiftOverview', params ?? {}),
    manageShift: async (data: any) =>
      invokeDesktop('spa.manageShift', { data: JSON.stringify(data) }),
    getMemberships: async (params) =>
      invokeDesktop('spa.getMemberships', params ?? {}),
    createMembershipAction: async (data: any) =>
      invokeDesktop('spa.createMembershipAction', { data: JSON.stringify(data) }),
    redeemCredit: async (data: any) =>
      invokeDesktop('spa.redeemCredit', { data: JSON.stringify(data) }),
    getLoyalty: async (params) =>
      invokeDesktop('spa.getLoyalty', params ?? {}),
    updateLoyaltyProgram: async (data: any) =>
      invokeDesktop('spa.updateLoyaltyProgram', { data: JSON.stringify(data) }),
    adjustLoyaltyPoints: async (data: any) =>
      invokeDesktop('spa.adjustLoyaltyPoints', { data: JSON.stringify(data) }),
    getGiftCards: async () =>
      invokeDesktop('spa.getGiftCards', {}),
    redeemGiftCard: async (data) =>
      invokeDesktop('spa.redeemGiftCard', { data: JSON.stringify(data) }),
    sendAppointmentReminder: async () => ({
      data: null,
      error: 'Reminder dispatch requires the web portal or an online connection.',
    }),
    evaluateVoucher: async () => ({
      data: null,
      error: 'Offline voucher lookup uses the local POS cache.',
    }),
    createVoucher: async () => ({
      data: null,
      error: 'Promo voucher management requires an active web portal session.',
    }),
    toggleVoucher: async () => ({
      data: null,
      error: 'Promo voucher management requires an active web portal session.',
    }),
    getTeam: async () => ({
      data: null,
      error: 'Spa staff & role provisioning requires an active web connection.',
    }),
    createTeamMember: async () => ({
      data: null,
      error: 'Spa staff & role provisioning requires an active web connection.',
    }),
    updateTeamMember: async () => ({
      data: null,
      error: 'Spa staff & role provisioning requires an active web connection.',
    }),
    sackTeamMember: async () => ({
      data: null,
      error: 'Sacking staff requires an active web connection.',
    }),
    transferStock: async () => ({
      data: null,
      error: 'Cross-warehouse stock transfers require the web portal.',
    }),
    getCatalogAndResources: async () => {
      const snapRes = await invokeDesktop('spa.getSnapshot', {});
      if (snapRes.error || !snapRes.data) {
        return { data: null, error: snapRes.error || 'Unable to load offline Spa snapshot' };
      }
      const snap = snapRes.data;
      return {
        data: {
          defaultLocationId: snap.defaultLocationId ?? snap.locations?.[0]?.id ?? '',
          rooms: snap.rooms ?? [],
          equipment: snap.equipment ?? [],
          categories: snap.categories ?? [],
          services: snap.services ?? [],
          therapists: snap.therapists ?? [],
          resources: snap.resources ?? [],
        },
        error: null,
      };
    },
    getSettingsOverview: async () => {
      const snapRes = await invokeDesktop('spa.getSnapshot', {});
      if (snapRes.error || !snapRes.data) {
        return { data: null, error: snapRes.error || 'Unable to load offline Spa snapshot' };
      }
      const snap = snapRes.data;
      return {
        data: {
          locations: snap.locations ?? [],
          publicSlug: null,
          customDomain: null,
          websiteOrigin: null,
          propertyType: snap.propertyType ?? null,
          canMultiBranch: false,
          maxSpaLocations: null,
          activeLocationsCount: (snap.locations ?? []).length,
          canAddLocation: false,
          domainInfo: null,
          payInfo: null,
        },
        error: null,
      };
    },
    mutateSetup: async () => ({
      data: null,
      error: 'Branch, catalog, therapist roster, domain, and gateway setup are managed from the web manager portal.',
    }),
    getCommissions: async () => ({
      data: null,
      error: 'Spa commissions management requires an online connection.',
    }),
    createCommissionRule: async () => ({
      data: null,
      error: 'Creating commission rules requires an online connection.',
    }),
    approveCommissions: async () => ({
      data: null,
      error: 'Approving therapist commissions for payroll requires an online connection.',
    }),
    getReports: async () => ({
      data: null,
      error: 'Spa financial analytics & GL reports require an online connection.',
    }),
    getExpenses: async (params) => invokeDesktop('spa.getExpenses', params ?? {}),
    createExpense: async (data) => invokeDesktop('spa.createExpense', { data }),
    updateExpenseStatus: async () => ({
      data: null,
      error: 'Approving, rejecting, or paying expenses requires an online connection.',
    }),
    uploadExpenseReceipt: async () => ({
      data: null,
      error: 'Receipt uploads require an online connection. You can attach the receipt once online.',
    }),
    getGatewayBalances: async () => ({
      data: { configured: false, cached: false, fetchedAt: new Date().toISOString(), accounts: [] },
      error: null,
    }),
    getSubscriptionPlans: async () => ({
      data: null,
      error: 'Connect to the internet to renew or change your plan.',
    }),
    createSubscriptionCheckout: async () => ({
      data: null,
      error: 'Connect to the internet to complete plan renewal or upgrade.',
    }),
    getCommandCenter: async (params) => {
      const today = new Date().toISOString().slice(0, 10);
      const snapRes = await invokeDesktop('spa.getSnapshot', { ...(params ?? {}), date: today });
      if (snapRes.error || !snapRes.data) {
        return { data: null, error: snapRes.error || 'Unable to load offline Spa snapshot' };
      }
      const snap = snapRes.data;
      const { computeCommandCenterState } = await import('@/lib/spa/scheduler-engine');
      const opsBoard = computeCommandCenterState({
        appointments: snap.appointments ?? [],
        therapists: snap.therapists ?? [],
        rooms: snap.rooms ?? [],
      });
      return {
        data: {
          operatingMode: snap.operatingMode ?? 'STANDALONE',
          propertyId: snap.propertyId,
          defaultLocationId: snap.defaultLocationId,
          locations: snap.locations ?? [],
          rooms: snap.rooms ?? [],
          setupCounts: {
            services: (snap.services ?? []).length,
            therapists: (snap.therapists ?? []).length,
            rooms: (snap.rooms ?? []).length,
            equipment: (snap.equipment ?? []).length,
          },
          kpis: {
            todayServiceRevenue: 0,
            todayRetailRevenue: 0,
            membershipRedemptionsToday: 0,
            outstandingCommissionLiability: 0,
            lowStockCount: 0,
            expiringBatchesCount: 0,
            posConversionPct: 0,
          },
          opsBoard,
          offlineSnapshot: true,
        },
        error: null,
      };
    },
  },
};
