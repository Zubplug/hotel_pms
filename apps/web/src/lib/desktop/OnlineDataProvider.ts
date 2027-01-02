import { LodgeCoreDataProvider } from './DataProvider';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';

async function apiFetchResult<T = any>(url: string, options: RequestInit = {}): Promise<{ data: T; error: string | null }> {
  const fullUrl = url.startsWith('/') && BASE_URL ? `${BASE_URL}${url}` : url;
  try {
    const res = await fetch(fullUrl, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    if (!res.ok) {
      const errorBody = await res.text();
      throw new Error(`API Error ${res.status}: ${errorBody}`);
    }
    const data = await res.json();
    return { data: (data.data || data) as T, error: (data.error || null) as string | null };
  } catch (err: any) {
    return { data: null as unknown as T, error: err.message };
  }
}

const SPA_READ_TTL_MS = 8_000;
const spaReadCache = new Map<string, { ts: number; res: { data: any; error: string | null } }>();
const spaReadInFlight = new Map<string, Promise<{ data: any; error: string | null }>>();

function dedupedSpaRead<T = any>(
  key: string,
  loader: () => Promise<{ data: T; error: string | null }>,
): Promise<{ data: T; error: string | null }> {
  const cached = spaReadCache.get(key);
  if (cached && Date.now() - cached.ts < SPA_READ_TTL_MS && !cached.res.error) {
    return Promise.resolve(cached.res);
  }
  const existing = spaReadInFlight.get(key);
  if (existing) return existing;
  const promise = loader()
    .then((res) => {
      if (!res.error) {
        spaReadCache.set(key, { ts: Date.now(), res });
      }
      return res;
    })
    .finally(() => {
      spaReadInFlight.delete(key);
    });
  spaReadInFlight.set(key, promise);
  return promise;
}

function invalidateSpaReadCache() {
  spaReadCache.clear();
}

const SPA_BOOTSTRAP_TTL_MS = 5 * 60 * 1000;
const spaBootstrapCache = new Map<string, { at: number; result: { data: any; error: string | null } }>();
const spaBootstrapInFlight = new Map<string, Promise<{ data: any; error: string | null }>>();

async function getSpaBootstrap(propertyId?: string | null) {
  const key = propertyId || '__default__';
  if (typeof window !== 'undefined') {
    const cached = spaBootstrapCache.get(key);
    if (cached && !cached.result.error && Date.now() - cached.at < SPA_BOOTSTRAP_TTL_MS) {
      return cached.result;
    }
    const existing = spaBootstrapInFlight.get(key);
    if (existing) return existing;
  }
  const url = '/api/v1/spa/bootstrap' + (propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : '');
  const req = apiFetchResult(url).then((result) => {
    if (typeof window !== 'undefined' && !result.error && result.data?.defaultLocationId) {
      spaBootstrapCache.set(key, { at: Date.now(), result });
    }
    return result;
  }).finally(() => {
    spaBootstrapInFlight.delete(key);
  });
  if (typeof window !== 'undefined') {
    spaBootstrapInFlight.set(key, req);
  }
  return req;
}

function invalidateSpaBootstrap() {
  spaBootstrapCache.clear();
}

async function apiFetch<T = any>(url: string, options: RequestInit = {}): Promise<any> {
  const res = await apiFetchResult<T>(url, options);
  if (res.error) throw new Error(res.error);
  return { success: true, data: res.data };
}

export const OnlineDataProvider: LodgeCoreDataProvider = {
  auth: {
    async getSession() {
      const res = await fetch('/api/auth/session');
      return res.json();
    },
    async provisionDevice(deviceToken) {
      throw new Error('Provisioning is only supported on Desktop');
    },
    async getActiveStaff(roleScope?: string, propertyId?: string) {
      const params = new URLSearchParams({ scope: 'all' });
      if (propertyId) params.set('propertyId', propertyId);
      if (roleScope) params.set('roleScope', roleScope);
      return apiFetchResult(`/api/v1/pos/staff?${params.toString()}`);
    },
    async login(staffId: string, pin: string, bankingModel?: string): Promise<{ success: boolean; error?: string; posSessionId?: string; bankingModel?: string }> {
      throw new Error('login is only supported on Desktop offline auth');
    }
  },
  system: {
    getPendingRoomServiceOrderSummary: async (_propertyId: string) => {
      return apiFetchResult('/api/v1/room-service/pending-summary');
    },
    getPropertyAccessStatus: async (propertyId?: string | null) => {
      const qs = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : '';
      return apiFetchResult(`/api/v1/property/access-status${qs}`);
    },
  },
  properties: {
    async list() {
      return apiFetch(`/api/v1/properties`);
    }
  },
  hardware: {
    poll: async (operationId) => {
      return apiFetch(`/api/v1/hardware/operations/${operationId}`);
    }
  },
  pool: {
    async getSnapshot(propertyId: string, facilityId?: string | null) {
      const params = new URLSearchParams({ propertyId });
      if (facilityId) params.set('facilityId', facilityId);
      return apiFetch(`/api/v1/pos/swimming-pool?${params.toString()}`);
    },
    async searchGuests(query: string) {
      return apiFetch(`/api/v1/pos/swimming-pool?search=${encodeURIComponent(query)}`);
    },
    async createSale(data: any) {
      const sessionId = typeof window !== 'undefined' ? localStorage.getItem('lodgecore_pos_session_id') : null;
      const operatorToken = typeof window !== 'undefined' ? localStorage.getItem('lodgecore_pos_operator_token') : null;
      return apiFetch('/api/v1/pos/swimming-pool', {
        method: 'POST',
        headers: operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined,
        body: JSON.stringify({ ...data, action: 'sale', sessionId: data.sessionId || sessionId || undefined }),
      });
    },
    async createEntry(data: any) {
      const sessionId = typeof window !== 'undefined' ? localStorage.getItem('lodgecore_pos_session_id') : null;
      return apiFetch('/api/v1/pos/swimming-pool', { method: 'POST', body: JSON.stringify({ ...data, sessionId: data.sessionId || sessionId || undefined }) });
    },
    async updateEntryStatus(entryId: string, status: string) {
      const action = status === 'ACTIVE' ? 'checkin' : status === 'COMPLETED' ? 'checkout' : status.toLowerCase();
      return apiFetch(`/api/v1/pos/swimming-pool/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: JSON.stringify({ action }) });
    },
    async applyOperation(action: string, data: any) {
      if (action === 'book_resource') return apiFetch('/api/v1/pos/swimming-pool/resources', { method: 'POST', body: JSON.stringify(data) });
      if (action === 'update_booking') return apiFetch(`/api/v1/pos/swimming-pool/resources/${encodeURIComponent(data.id)}`, { method: 'PATCH', body: JSON.stringify({ status: data.status }) });
      if (action === 'update_incident') return apiFetch(`/api/v1/pos/swimming-pool/incidents/${encodeURIComponent(data.id)}`, { method: 'PATCH', body: JSON.stringify({ status: data.status }) });
      if (action === 'create_pass') return apiFetch('/api/v1/pos/swimming-pool/pass-types', { method: 'POST', body: JSON.stringify(data) });
      if (action === 'configure_pass') return apiFetch(`/api/v1/pos/swimming-pool/pass-types/${encodeURIComponent(data.passTypeId)}`, { method: 'PATCH', body: JSON.stringify(data) });
      if (action === 'create_resource') return apiFetch('/api/v1/pos/swimming-pool/resources/manage', { method: 'POST', body: JSON.stringify(data) });
      if (action === 'update_resource') return apiFetch(`/api/v1/pos/swimming-pool/resources/manage/${encodeURIComponent(data.id)}`, { method: 'PATCH', body: JSON.stringify(data) });
      return apiFetch('/api/v1/pos/swimming-pool', { method: 'POST', body: JSON.stringify({ ...data, action }) });
    },
    async getReport(from: string, to: string, facilityId?: string | null) {
      const params = new URLSearchParams({ from, to });
      if (facilityId) params.set('facilityId', facilityId);
      return apiFetch(`/api/v1/pos/swimming-pool/reports?${params.toString()}`);
    },
    async getAudit(params?: Record<string, string>) {
      const query = new URLSearchParams(params || {});
      return apiFetch(`/api/v1/pos/swimming-pool/audit?${query.toString()}`);
    },
  },
  dashboard: {
    async get(propertyId: string) {
      return apiFetch(`/api/v1/frontdesk/dashboard?propertyId=${propertyId}`);
    }
  },
  frontdesk: {
    async listCashAccounts(propertyId: string) {
      return apiFetch(`/api/v1/frontdesk/cash-accounts?propertyId=${encodeURIComponent(propertyId)}`);
    },
    async getSession(propertyId: string) {
      return apiFetch(`/api/v1/frontdesk/sessions?propertyId=${encodeURIComponent(propertyId)}`);
    },
    async getSessionSummary(sessionId: string) {
      return apiFetch(`/api/v1/frontdesk/sessions/${encodeURIComponent(sessionId)}/summary`);
    },
    async getReport(propertyId: string, startDate: string, endDate: string) {
      const params = new URLSearchParams({ propertyId, startDate, endDate });
      return apiFetch(`/api/v1/reports/frontdesk-reconciliation?${params}`);
    },
    async openSession(data: any) {
      return apiFetch('/api/v1/frontdesk/sessions', { method: 'POST', body: JSON.stringify(data) });
    },
    async closeSession(sessionId: string, declaredCash: number) {
      return apiFetch(`/api/v1/frontdesk/sessions/${sessionId}/close`, { method: 'POST', body: JSON.stringify({ declaredCash }) });
    },
    async initiateHandover(propertyId: string, frontdeskSessionIds: string[]) {
      return apiFetch('/api/v1/financial-control/handovers', { method: 'POST', headers: { 'Idempotency-Key': `frontdesk-handover:${frontdeskSessionIds.join(',')}` }, body: JSON.stringify({ propertyId, frontdeskSessionIds }) });
    },
    async reconcileSession(sessionId: string, decision: string, notes?: string) {
      return apiFetch(`/api/v1/frontdesk/sessions/${sessionId}/reconcile`, { method: 'POST', body: JSON.stringify({ decision, notes }) });
    },
  },
  refunds: {
    async list(propertyId: string) {
      return apiFetch(`/api/v1/refund-requests?propertyId=${encodeURIComponent(propertyId)}`);
    },
    async request(data: any) {
      if (!data.cityLedgerEntryId) throw new Error('Refund requests must be submitted from the Guest Credits tab.');
      return apiFetch(`/api/v1/accountant/guest-credits/${data.cityLedgerEntryId}/refund-request`, { method: 'POST', body: JSON.stringify(data) });
    }
  },
  guests: {
    async list() {
      return apiFetch(`/api/v1/guests`);
    },
    async search(query: string) {
      return apiFetch(`/api/v1/guests?search=${encodeURIComponent(query)}&limit=50`);
    },
    async updateAlert(guestId: string, data: { level: 'NONE' | 'INFO' | 'CAUTION' | 'DO_NOT_RENT'; reason: string }) {
      return apiFetch(`/api/v1/guests/${guestId}/alert`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    },
  },
  corporateAccounts: {
    async list(propertyId: string) {
      return apiFetch(`/api/v1/corporate-accounts?propertyId=${propertyId}`);
    }
  },
  cityLedger: {
    async list(propertyId: string) { return apiFetch(`/api/v1/frontdesk/city-ledger?propertyId=${encodeURIComponent(propertyId)}`); },
    // Online front-desk settlement is handled by the collection route itself.
    // The route validates the user's Front Desk role and resolves the user's
    // open shift before delegating to the accounting posting service.
    async settle(data: any) { return apiFetch(`/api/v1/frontdesk/city-ledger`, { method: 'POST', body: JSON.stringify(data) }); },
    async advance(data: any) { return apiFetch(`/api/v1/frontdesk/city-ledger/advance`, { method: 'POST', body: JSON.stringify(data) }); },
  },
  roomTypes: {
    async list(propertyId: string) {
      return apiFetch(`/api/v1/room-types?propertyId=${propertyId}`);
    },
    async create(data: any) {
      return apiFetch(`/api/v1/room-types`, {
        method: 'POST',
        body: JSON.stringify(data)
      });
    }
  },
  reservations: {
    list: async (propertyId, params) => {
      const query = new URLSearchParams({ propertyId, ...params });
      return apiFetch(`/api/v1/reservations?${query.toString()}`);
    },
    history: async (propertyId, params) => {
      const query = new URLSearchParams({ propertyId, ...params });
      return apiFetch(`/api/v1/reservations?${query.toString()}`);
    },
    async get(id: string) {
      return apiFetch(`/api/v1/reservations/${id}`);
    },
    async lookupByRoom(roomNo: string, propertyId: string) {
      try {
        const res = await apiFetch(`/api/v1/reservations/lookup?roomNo=${roomNo}&propertyId=${propertyId}`);
        return res.data?.reservation || null;
      } catch {
        return null;
      }
    },
    async create(data: any) {
      return apiFetch(`/api/v1/reservations`, {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    update: async (id, data) => {
      return apiFetch(`/api/v1/reservations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      });
    },
    cancel: async (id, reason) => {
      return apiFetch(`/api/v1/reservations/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
    },
    markLateArrival: async (id, notes) => apiFetch(`/api/v1/reservations/${id}/late-arrival`, { method: 'POST', body: JSON.stringify({ notes }) }),
    assessNoShow: async (id, options) => apiFetch(`/api/v1/reservations/${id}/no-show`, { method: 'POST', body: JSON.stringify(options ?? {}) }),
    reinstate: async (id, reason, newCheckInDate) => apiFetch(`/api/v1/reservations/${id}/reinstate`, { method: 'POST', body: JSON.stringify({ reason, newCheckInDate }) }),
    checkIn: async (id, userId, deviceId, options) => {
      return apiFetch(`/api/v1/reservations/${id}/check-in`, {
        method: 'POST',
        body: JSON.stringify({ userId, deviceId, options })
      });
    },
    checkOut: async (id, userId, deviceId) => {
      return apiFetch(`/api/v1/reservations/${id}/check-out`, {
        method: 'POST',
        body: JSON.stringify({ userId, deviceId })
      });
    },
    requestSkipperCheckoutApproval: async (id: string, reason: string) => apiFetch(`/api/v1/reservations/${id}/skipper/request`, { method: 'POST', body: JSON.stringify({ reason }) }),
    extendStay: async (id, newCheckOutDate) => {
      return apiFetch(`/api/v1/reservations/${id}/extend`, {
        method: 'POST',
        body: JSON.stringify({ newCheckOutDate })
      });
    },
    previewExtendStay: async (id: string, newCheckOutDate: string) => {
      return apiFetch(`/api/v1/reservations/${id}/extend/preview`, {
        method: 'POST',
        body: JSON.stringify({ newCheckoutDate: newCheckOutDate })
      });
    },
    reassignRoom: async (id: string, data: any) => {
      return apiFetch(`/api/v1/reservations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      });
    },
    getStayTimingPolicy: async (propertyId: string) => {
      return apiFetch(`/api/v1/properties/${propertyId}/stay-timing-policy`);
    },
    updateStayTiming: async (id: string, data: any) => {
      return apiFetch(`/api/v1/reservations/${id}/stay-timing`, {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },
    updatePriorities: async (id: string, priorities: Array<{ type: string; level?: number; reason?: string | null }>) => {
      return apiFetch(`/api/v1/reservations/${id}/priorities`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priorities }),
      });
    },
  },

  roomBlocks: {
    list: async (propertyId: string, roomId?: string) => {
      if (roomId) return apiFetch(`/api/v1/rooms/${roomId}/blocks`);
      return apiFetch(`/api/v1/rooms/blocks?propertyId=${encodeURIComponent(propertyId)}`);
    },
    create: async (data: any) => {
      return apiFetch(`/api/v1/rooms/${data.roomId}/blocks`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    cancel: async (roomId: string, blockId: string) => {
      return apiFetch(`/api/v1/rooms/${roomId}/blocks/${blockId}`, {
        method: 'DELETE',
      });
    },
  },

  guestRequests: {
    getCatalog: async (propertyId: string) => {
      return apiFetch(`/api/v1/properties/${propertyId}/guest-service-catalog`);
    },
    list: async (propertyId: string, params?: { status?: string; type?: string; reservationId?: string }) => {
      const qs = new URLSearchParams({ propertyId });
      if (params?.status) qs.set('status', params.status);
      if (params?.type) qs.set('type', params.type);
      if (params?.reservationId) qs.set('reservationId', params.reservationId);
      return apiFetch(`/api/v1/frontdesk/requests?${qs.toString()}`);
    },
    create: async (data: any) => {
      return apiFetch('/api/v1/frontdesk/requests', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    updateStatus: async (id: string, status: string) => {
      return apiFetch(`/api/v1/frontdesk/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
    },
    reply: async (id: string, replyText: string, status?: string) => {
      return apiFetch(`/api/v1/frontdesk/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ replyText, ...(status ? { status } : {}) }),
      });
    },
  },

  shiftLogs: {
    list: async (propertyId: string, params?: { filter?: string; category?: string }) => {
      const qs = new URLSearchParams({ propertyId });
      if (params?.filter) qs.set('filter', params.filter);
      if (params?.category) qs.set('category', params.category);
      return apiFetch(`/api/v1/frontdesk/shift-logs?${qs.toString()}`);
    },
    create: async (data: any) => {
      return apiFetch('/api/v1/frontdesk/shift-logs', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    update: async (id: string, action: string) => {
      return apiFetch(`/api/v1/frontdesk/shift-logs/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
    },
  },
  lostAndFound: {
    list: async (propertyId: string, params?: { status?: string; category?: string }) => {
      const qs = new URLSearchParams({ propertyId });
      if (params?.status) qs.set('status', params.status);
      if (params?.category) qs.set('category', params.category);
      return apiFetch(`/api/v1/frontdesk/lost-and-found?${qs.toString()}`);
    },
    create: async (data: any) => {
      return apiFetch('/api/v1/frontdesk/lost-and-found', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    update: async (id: string, data: any) => {
      return apiFetch(`/api/v1/frontdesk/lost-and-found/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },
  },
  reservationParties: {
    async create(data: any) {
      return apiFetch('/api/v1/reservation-parties', { method: 'POST', body: JSON.stringify(data) });
    },
    async get(id: string) {
      return apiFetch(`/api/v1/reservation-parties/${id}`);
    },
    async addMember(id: string, data: any) {
      return apiFetch(`/api/v1/reservation-parties/${id}/members`, { method: 'POST', body: JSON.stringify(data) });
    },
  },
  rooms: {
    async list(propertyId: string, params?: any) {
      const qs = params ? new URLSearchParams(params).toString() : '';
      return apiFetch(`/api/v1/rooms?propertyId=${propertyId}&${qs}`);
    },
    async getAvailable(propertyId: string, roomTypeId: string, checkIn: string, checkOut: string) {
      return apiFetch(`/api/v1/rooms/available?propertyId=${propertyId}&roomTypeId=${roomTypeId}&checkIn=${checkIn}&checkOut=${checkOut}`);
    },
    async getActiveReservation(roomId: string) {
      return apiFetch(`/api/v1/rooms/${roomId}/active-reservation`);
    },
    async updateStatus(roomId: string, newStatus: string, source: string) {
      return apiFetch(`/api/v1/rooms/${roomId}/status`, {
        method: 'POST',
        body: JSON.stringify({ newStatus, source })
      });
    },
    async create(data: any) {
      return apiFetch(`/api/v1/rooms`, {
        method: 'POST',
        body: JSON.stringify(data)
      });
    }
  },
  folios: {
    get: async (id) => {
      return apiFetch(`/api/v1/folios/${id}`);
    },
    addCharge: async (folioId, charge) => {
      return apiFetch(`/api/v1/folios/${folioId}/charges`, {
        method: 'POST',
        body: JSON.stringify(charge)
      });
    },
    addPayment: async (folioId, payment) => {
      return apiFetch('/api/v1/payments', {
        method: 'POST',
        body: JSON.stringify({ ...payment, folioId })
      });
    },
    addDeposit: async (folioId, deposit) => apiFetch(`/api/v1/frontdesk/folios/${folioId}/deposits`, {
      method: 'POST',
      body: JSON.stringify(deposit),
    }),
    requestPaymentCorrection: async (paymentId, correction) => apiFetch(`/api/v1/frontdesk/payments/${paymentId}/correction`, {
      method: 'POST',
      body: JSON.stringify(correction),
    }),
    requestGuestFolioTransfer: async (data) => apiFetch(`/api/v1/frontdesk/folios/${data.sourceFolioId}/transfer-credit`, {
      method: 'POST',
      headers: { 'x-idempotency-key': `GUEST_FOLIO_TRANSFER_REQUEST:${data.sourceFolioId}:${data.targetFolioId}:${Number(data.amount).toFixed(2)}` },
      body: JSON.stringify({ targetFolioId: data.targetFolioId, amount: data.amount, reason: data.reason }),
    })
  },
  eventInvoices: {
    async list(propertyId: string, search = '') {
      const query = new URLSearchParams({ propertyId });
      if (search) query.set('search', search);
      return apiFetch(`/api/v1/frontdesk/event-invoices?${query.toString()}`);
    },
  },
  eventSchedule: {
    async list(propertyId: string) {
      return apiFetch(`/api/v1/frontdesk/event-schedule?propertyId=${encodeURIComponent(propertyId)}`);
    },
  },
  eventHalls: {
    async list(propertyId: string) {
      return apiFetch(`/api/v1/frontdesk/event-halls?propertyId=${encodeURIComponent(propertyId)}`);
    },
  },
  guestCredits: {
    list: async (propertyId: string) => {
      return apiFetch(`/api/v1/guests/credits?propertyId=${encodeURIComponent(propertyId)}`);
    },
    apply: async (data: { folioId: string; creditEntryId?: string; guestId: string; amount: number; businessDate?: string }) => {
      return apiFetch(`/api/v1/folios/${data.folioId}/apply-credit`, {
        method: 'POST',
        body: JSON.stringify({ amount: data.amount, creditEntryId: data.creditEntryId })
      });
    },
    requestApplication: async (data: { creditEntryId: string; sourceGuestId: string; targetFolioId: string; amount: number; reason: string; businessDate?: string }) => apiFetch(`/api/v1/frontdesk/guest-credits/${data.creditEntryId}/apply`, {
      method: 'POST', headers: { 'x-idempotency-key': `GUEST_CREDIT_APPLICATION:${data.creditEntryId}:${data.targetFolioId}:${Number(data.amount).toFixed(2)}` },
      body: JSON.stringify({ targetFolioId: data.targetFolioId, amount: data.amount, reason: data.reason }),
    }),
  },
  keycards: {
    encodeMasterCard: async () => {
      throw new Error('Master Card encoding is only supported on the Desktop Client with hardware connected.');
    },
    encode: async () => {
      throw new Error('Smart Access is available only in the offline LodgeCore Desktop Client.');
    },
    read: async () => {
      throw new Error('Smart Access card reading is available only in the offline LodgeCore Desktop Client.');
    },
    cancel: async () => {
      throw new Error('Smart Access card cancellation is available only in the offline LodgeCore Desktop Client.');
    }
  },
  housekeeping: {
    list: async (propertyId) => {
      return apiFetch(`/api/v1/housekeeping/tasks?propertyId=${encodeURIComponent(propertyId)}`);
    },
    updateTask: async (taskId, status) => {
      return apiFetch(`/api/v1/housekeeping/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    }
  },
  maintenance: {
    list: async (propertyId) => {
      const result = await apiFetch(`/api/v1/maintenance/tickets?propertyId=${encodeURIComponent(propertyId)}`);
      return { ...result, data: result.data?.tickets || [] };
    },
    createTicket: async (ticket) => {
      return apiFetch(`/api/v1/maintenance/tickets`, {
        method: 'POST',
        body: JSON.stringify({
          ...ticket,
          roomId: ticket.roomId || undefined,
          location: ticket.location || ticket.roomNumber || undefined,
          title: ticket.title || ticket.issueDescription || 'Maintenance issue',
          description: ticket.description || ticket.issueDescription || '',
          priority: ticket.priority === 'URGENT' ? 'CRITICAL' : ticket.priority,
        })
      });
    },
    resolveTicket: async (ticketId: string, resolution?: any) => {
      return apiFetch(`/api/v1/maintenance/tickets/${ticketId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED', ...(resolution || {}) })
      });
    }
  },
  receipts: {
    generate: async (folioId) => {
      return apiFetch(`/api/v1/payments/${folioId}/receipt`, {
        method: 'GET'
      });
    }
  },
  pos: {
    getProducts: async (propertyId: string, outletId?: string) => {
      const qs = outletId ? `&outletId=${outletId}` : '';
      return apiFetchResult(`/api/v1/pos/products?propertyId=${propertyId}${qs}`);
    },
    getCategories: async (propertyId: string, outletId?: string) => {
      const qs = outletId ? `&outletId=${outletId}` : '';
      return apiFetchResult(`/api/v1/pos/categories?propertyId=${propertyId}${qs}`);
    },
    getActiveStaff: async (propertyId: string, outletId?: string) => {
      const deviceId = typeof window !== 'undefined'
        ? localStorage.getItem('lodgecore_pos_device_id')
        : null;
      const qs = `${outletId ? `&outletId=${encodeURIComponent(outletId)}` : ''}${deviceId ? `&deviceId=${encodeURIComponent(deviceId)}` : ''}`;
      return apiFetchResult(`/api/v1/pos/staff?propertyId=${propertyId}${qs}`);
    },
    getCurrentOperator: async (sessionId: string, operatorToken?: string | null) => {
      if (!sessionId) return { success: false, data: null, error: 'No active session' };
      const headers = operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined;
      return apiFetchResult(`/api/v1/pos/operator?sessionId=${sessionId}`, { headers });
    },
    authenticateOperator: async (staffId: string, pin: string, propertyId: string, sessionId: string, outletId?: string, deviceId?: string) => {
      return apiFetchResult(`/api/v1/pos/auth`, {
        method: 'POST',
        body: JSON.stringify({ staffId, pin, propertyId, sessionId, outletId, deviceId })
      });
    },
    validateSupervisorPin: async (pin: string, propertyId?: string) => {
      return Promise.resolve({ data: null, error: 'Not implemented online' });
    },
    getAuthorizedOutlets: async (propertyId: string, deviceId: string) => {
      return apiFetchResult(`/api/v1/pos/outlets/authorized?propertyId=${propertyId}&deviceId=${deviceId}`);
    },
    startSession: async (data: { userId: string; propertyId: string; deviceId: string; outletId: string; openingCash: number }) => {
      return apiFetchResult(`/api/v1/pos/sessions`, {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },
    startEmergencyBank: async (managerId: string, pin: string, reason: string, operatorToken: string) => {
      let deviceId = 'web-browser';
      let outletId = '';
      if (typeof window !== 'undefined') {
        deviceId = localStorage.getItem('lodgecore_pos_device_id') || 'web-browser';
        outletId = localStorage.getItem('lodgecore_pos_outlet_id') || '';
      }
      return apiFetchResult(`/api/v1/pos/sessions/emergency-bank`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${operatorToken}` },
        body: JSON.stringify({ pin, reason, deviceId, outletId })
      });
    },
    getSessionContext: async (sessionId: string) => {
      if (!sessionId) return { success: false, data: null, error: 'No active session' };
      return apiFetchResult(`/api/v1/pos/sessions/${sessionId}/context`);
    },
    getFloorPlans: async (outletId: string, operatorToken?: string | null) => {
      const headers: Record<string, string> = operatorToken ? { Authorization: `Bearer ${operatorToken}` } : {};
      return apiFetchResult(`/api/v1/pos/outlets/${outletId}/floor-plans`, { headers });
    },
    getTables: async (floorPlanId: string, operatorToken?: string | null) => {
      const headers: Record<string, string> = operatorToken ? { Authorization: `Bearer ${operatorToken}` } : {};
      return apiFetchResult(`/api/v1/pos/floor-plans/${floorPlanId}/tables`, { headers });
    },
    getProductModifiers: async (productId: string) => {
      return apiFetchResult(`/api/v1/pos/products/${productId}/modifiers`);
    },
    splitCheck: async (orderId: string, itemIds: string[], userId: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/split`, {
        method: 'POST',
        body: JSON.stringify({ itemIds, userId })
      });
    },
    undoSplitCheck: async (orderId: string, userId: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/split`, {
        method: 'DELETE',
        body: JSON.stringify({ userId })
      });
    },
    getWaiterTickets: async (outletId: string, operatorToken: string, sessionId: string) => {
      const res = await fetch(`/api/v1/pos/kds/waiter-tickets?outletId=${outletId}&sessionId=${sessionId}`, {
        headers: { 'Authorization': `Bearer ${operatorToken}` }
      });
      return await res.json();
    },
    fireKot: async (orderId: string, itemIds: string[], operatorToken: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/fire`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${operatorToken}` },
        body: JSON.stringify({ itemIds })
      });
    },
    createOrder: async (data: any, operatorToken: string) => {
      return apiFetchResult(`/api/v1/pos/orders`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${operatorToken}` },
        body: JSON.stringify(data)
      });
    },
    updateOrderStatus: async (orderId: string, status: string, reason?: string, operatorToken?: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined,
        body: JSON.stringify({ status, reason })
      });
    },
    acknowledgeRoomServiceOrder: async (orderId: string, operatorToken?: string) => {
      const headers = operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined;
      return apiFetchResult(`/api/v1/room-service/orders/${orderId}/acknowledge`, {
        method: 'POST',
        headers
      });
    },
    rejectRoomServiceOrder: async (orderId: string, reason: string, operatorToken?: string) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (operatorToken) headers['Authorization'] = `Bearer ${operatorToken}`;
      return apiFetchResult(`/api/v1/room-service/orders/${orderId}/reject`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason }),
      });
    },
    payOrder: async (orderId: string, paymentData: any, operatorToken: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/pay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${operatorToken}` },
        body: JSON.stringify(paymentData)
      });
    },
    getOrder: async (orderId: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}`);
    },
    getReceipt: async (orderId: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/receipt`);
    },
    getServerOrders: async (range: string, statusFilter: string, sessionId?: string, operatorToken?: string) => {
      const headers = operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined;
      return apiFetchResult(`/api/v1/pos/reports/server-orders?range=${range}&status=${statusFilter}${sessionId ? `&sessionId=${sessionId}` : ''}`, { headers });
    },
    getServerSales: async (range: string, sessionId?: string, operatorToken?: string) => {
      const headers = operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined;
      return apiFetchResult(`/api/v1/pos/reports/server-sales?range=${range}${sessionId ? `&sessionId=${sessionId}` : ''}`, { headers });
    },
    getCashMovements: async (sessionId: string) => {
      if (!sessionId) return { success: false, data: [], error: 'No active session' };
      return apiFetchResult(`/api/v1/pos/sessions/${sessionId}/cash-movements`);
    },
    createCashMovement: async (propertyId: string, sessionId: string, amount: number, type: string, reasonCode: string, notes?: string, receiptReference?: string, authorizerId?: string) => {
      return apiFetchResult(`/api/v1/pos/sessions/${sessionId}/cash-movements`, {
        method: 'POST',
        body: JSON.stringify({ propertyId, amount, type, reasonCode, notes, receiptReference, authorizerId })
      });
    },
    getSessionSettlementDetails: async (sessionId: string) => {
      if (!sessionId) return { success: false, data: null, error: 'No active session' };
      return apiFetchResult(`/api/v1/pos/sessions/${sessionId}/settlement-details`);
    },
    settleSession: async (sessionId: string, actualCash: number, operatorId: string, authorizerId?: string, operatorToken?: string) => {
      return apiFetchResult(`/api/v1/pos/sessions/${sessionId}/settle`, {
        method: 'POST',
        headers: operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined,
        body: JSON.stringify({ actualCash, operatorId, authorizerId })
      });
    },

    getPendingHandovers: async (propertyId: string) => {
      const token = localStorage.getItem('lodgecore_pos_operator_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      return apiFetchResult(`/api/v1/pos/cash-office/handovers/pending?propertyId=${propertyId}`, { headers });
    },
    getMyApprovedShifts: async (propertyId: string) => {
      const token = localStorage.getItem('lodgecore_pos_operator_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      return apiFetchResult(`/api/v1/pos/operator/approved-shifts?propertyId=${propertyId}`, { headers });
    },
    getCashOfficeOverview: async (propertyId: string) => {
      return apiFetchResult(`/api/v1/pos/cash-office/overview?propertyId=${propertyId}`);
    },
    getSafeLedger: async (propertyId: string) => {
      return apiFetchResult(`/api/v1/pos/cash-office/safe?propertyId=${propertyId}`);
    },
    openSafe: async (propertyId: string, amount: number, managerId: string, managerPin: string, reason: string) => {
      return apiFetchResult(`/api/v1/pos/cash-office/open-safe`, {
        method: 'POST',
        body: JSON.stringify({ propertyId, amount, managerPin })
      });
    },
    recordBankDeposit: async (propertyId: string, amount: number, reference: string, managerId: string, managerPin: string, reason: string) => {
      return apiFetchResult(`/api/v1/pos/cash-office/deposit`, {
        method: 'POST',
        body: JSON.stringify({ propertyId, amount, reference, managerPin })
      });
    },
    // Service-first waiter flow
    fireItems: async (orderId: string, items: any[], operatorToken: string) => {
      return apiFetchResult(`/api/v1/pos/orders/${orderId}/fire`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${operatorToken}` },
        body: JSON.stringify({ items }),
      });
    },
    getActiveOrders: async (sessionId: string, operatorToken: string, filter?: string, page?: number, pageSize?: number) => {
      if (!sessionId) return { success: false, data: [], error: 'No active session' };
      const params = new URLSearchParams();
      if (filter) params.set('filter', filter);
      if (page) params.set('page', String(page));
      if (pageSize) params.set('pageSize', String(pageSize));
      const query = params.toString();
      return apiFetchResult(`/api/v1/pos/sessions/${sessionId}/active-orders${query ? `?${query}` : ''}`, {
        headers: { 'Authorization': `Bearer ${operatorToken}` }
      });
    },
    getPendingOrdersForSession: async (sessionId: string) => {
      // Stub for online REST API
      return { data: [], error: 'Not implemented online' };
    },
    voidWholeOrder: async (orderId: string, reason: string, isBarOrder: boolean, supervisorPin?: string) => {
      // Stub for online REST API
      return { data: null, error: 'Not implemented online' };
    },
    transferOrderToTable: async () => ({ data: null, error: 'Table transfer is available from the offline POS terminal.' }),
    mergeOpenOrders: async () => ({ data: null, error: 'Order merge is available from the offline POS terminal.' }),
    getProductionBatches: async (outletId: string, station: string) => {
      return apiFetchResult(`/api/v1/pos/outlets/${outletId}/production-batches?station=${station}`);
    },
    updateBatchStatus: async (batchId: string, status: string) => {
      return apiFetchResult(`/api/v1/pos/production-batches/${batchId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
    },
    getInHouseGuests: async (query: string) => {
      // Online mode: query the checked-in reservations endpoint
      return apiFetchResult(`/api/v1/reservations/in-house?search=${encodeURIComponent(query)}`);
    },
    getBreakfastEntitlement: async (reservationId: string, roomNumber: string) => {
      return apiFetchResult(`/api/v1/fnb/breakfast/entitlement?reservationId=${encodeURIComponent(reservationId)}&roomNumber=${encodeURIComponent(roomNumber)}`);
    },
    getBreakfastEntitlements: async () => apiFetchResult('/api/v1/fnb/breakfast/entitlements'),
    printBreakfastEntitlements: async () => ({ data: null, error: 'Direct printer output is available in the offline desktop application.' }),
    redeemBreakfast: async (data: any) => apiFetchResult('/api/v1/fnb/breakfast/redeem', { method: 'POST', headers: data.operatorToken ? { Authorization: `Bearer ${data.operatorToken}` } : undefined, body: JSON.stringify(data) }),
  },

  approvals: {
    requestItemModification: async (payload: any) => {
      // Stub for online REST API
      const res = await fetch(`/api/v1/pos/orders/${payload.orderId}/modification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return res.json();
    },
    requestDiscount: async (payload: any) => {
      const res = await apiFetchResult(`/api/v1/approvals/discount`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (res.error) return { success: false, error: res.error };
      return { success: true, approvalId: res.data?.approvalId };
    },
    requestComplimentary: async (payload: any) => {
      const res = await apiFetchResult(`/api/v1/approvals/complimentary`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (res.error) return { success: false, error: res.error };
      return { success: true, approvalId: res.data?.approvalId };
    },
  },
  laundry: {
    getItems: async (propertyId: string) => {
      return apiFetchResult(`/api/v1/laundry/items?propertyId=${propertyId}`);
    },
    createItem: async (data: any) => apiFetchResult('/api/v1/laundry/items', { method: 'POST', body: JSON.stringify(data) }),
    updateItem: async (itemId: string, data: any) => apiFetchResult(`/api/v1/laundry/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getOrders: async (propertyId: string, status?: string) => {
      let url = `/api/v1/laundry/orders?propertyId=${propertyId}`;
      if (status) url += `&status=${status}`;
      return apiFetchResult(url);
    },
    createOrder: async (data: any) => {
      return apiFetchResult(`/api/v1/laundry/orders`, {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },
    updateOrderStatus: async (orderId: string, status: string) => {
      return apiFetchResult(`/api/v1/laundry/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },
    deliverOrder: async (orderId: string) => {
      return apiFetchResult(`/api/v1/laundry/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'DELIVERED' })
      });
    }
  },
  spa: {
    getSnapshot: async (params) => {
      const key = `snapshot:${params?.propertyId || ''}:${params?.spaLocationId || ''}:${params?.date || ''}`;
      return dedupedSpaRead(key, async () => {
        const bootRes = await getSpaBootstrap(params?.propertyId);
        if (bootRes.error) return { data: null, error: bootRes.error };
        const boot = bootRes.data;
        const locId = params?.spaLocationId || boot.defaultLocationId;
        const dateQs = params?.date ? `&date=${encodeURIComponent(params.date)}` : '';
        const [svcRes, thRes, rmRes, resRes, appRes] = await Promise.all([
          apiFetchResult(`/api/v1/spa/services?spaLocationId=${encodeURIComponent(locId)}`),
          apiFetchResult(`/api/v1/spa/therapists?spaLocationId=${encodeURIComponent(locId)}`),
          apiFetchResult(`/api/v1/spa/rooms?spaLocationId=${encodeURIComponent(locId)}`),
          apiFetchResult(`/api/v1/spa/resources?spaLocationId=${encodeURIComponent(locId)}`),
          apiFetchResult(`/api/v1/spa/appointments?spaLocationId=${encodeURIComponent(locId)}${dateQs}`),
        ]);
        return {
          data: {
            operatingMode: boot.operatingMode,
            propertyId: boot.propertyId,
            locations: boot.locations ?? [],
            defaultLocationId: locId,
            categories: svcRes.data?.categories ?? [],
            services: svcRes.data?.services ?? [],
            therapists: thRes.data?.therapists ?? [],
            rooms: rmRes.data?.rooms ?? [],
            resources: resRes.data?.resources ?? [],
            equipment: rmRes.data?.equipment ?? [],
            appointments: appRes.data?.appointments ?? [],
          },
          error: appRes.error || svcRes.error || thRes.error || rmRes.error || resRes.error || null,
        };
      });
    },
    searchCustomers: async (query: string, propertyId?: string | null) => {
      const qs = new URLSearchParams({ q: query });
      if (propertyId) qs.set('propertyId', propertyId);
      return apiFetchResult(`/api/v1/spa/guests?${qs.toString()}`);
    },
    registerCustomer: async (data: any) => apiFetchResult('/api/v1/spa/guests', { method: 'POST', body: JSON.stringify(data) }),
    createAppointment: async (data: any) => {
      const res = await apiFetchResult('/api/v1/spa/appointments', { method: 'POST', body: JSON.stringify(data) });
      invalidateSpaReadCache();
      return res;
    },
    updateAppointmentStatus: async (appointmentId: string, action, reason?: string) => {
      const res = await apiFetchResult(`/api/v1/spa/appointments/${encodeURIComponent(appointmentId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action, reason }),
      });
      invalidateSpaReadCache();
      return res;
    },
    rescheduleAppointment: async (appointmentId: string, scheduledStart: string, reason?: string) => {
      const res = await apiFetchResult(`/api/v1/spa/appointments/${encodeURIComponent(appointmentId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'RESCHEDULE', scheduledStart, reason }),
      });
      invalidateSpaReadCache();
      return res;
    },
    assignAppointmentTherapist: async (appointmentId: string, itemId: string, therapistId: string, roomId?: string | null) => {
      const res = await apiFetchResult(`/api/v1/spa/appointments/${encodeURIComponent(appointmentId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'ASSIGN_THERAPIST', itemId, therapistId, roomId: roomId ?? null }),
      });
      invalidateSpaReadCache();
      return res;
    },
    transitionSession: async (sessionId: string, action, payload) => {
      const res = await apiFetchResult(`/api/v1/spa/sessions/${encodeURIComponent(sessionId)}/transition`, {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
      });
      invalidateSpaReadCache();
      return res;
    },
    updateRoomStatus: async (roomId: string, status) => {
      const res = await apiFetchResult('/api/v1/spa/rooms', {
        method: 'PATCH',
        body: JSON.stringify({ kind: 'ROOM', id: roomId, status }),
      });
      invalidateSpaReadCache();
      return res;
    },
    getInventory: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      return apiFetchResult(`/api/v1/spa/inventory${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    upsertInventoryItem: async (data: any) =>
      apiFetchResult('/api/v1/spa/inventory', { method: 'POST', body: JSON.stringify(data) }),
    updateRetailBarcode: async (data) =>
      apiFetchResult('/api/v1/spa/inventory/barcode', { method: 'POST', body: JSON.stringify(data) }),
    receiveStockBatch: async (data: any) =>
      apiFetchResult('/api/v1/spa/inventory/batches', { method: 'POST', body: JSON.stringify(data) }),
    adjustStock: async (data: any) =>
      apiFetchResult('/api/v1/spa/inventory/adjust', { method: 'POST', body: JSON.stringify(data) }),
    saveServiceBom: async (data: any) =>
      apiFetchResult('/api/v1/spa/inventory/bom', { method: 'PUT', body: JSON.stringify(data) }),
    getPosWorkspace: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      const url = `/api/v1/spa/pos/workspace${qs.toString() ? `?${qs.toString()}` : ''}`;
      return dedupedSpaRead(`pos-ws:${url}`, () => apiFetchResult(url));
    },
    checkoutPosOrder: async (data: any) => {
      const res = await apiFetchResult('/api/v1/spa/pos/checkout', { method: 'POST', body: JSON.stringify(data) });
      invalidateSpaReadCache();
      return res;
    },
    refundPosOrder: async (data: any) => {
      const res = await apiFetchResult('/api/v1/spa/pos/refund', { method: 'POST', body: JSON.stringify(data) });
      invalidateSpaReadCache();
      return res;
    },
    updateOrderFulfillment: async (data) => {
      const res = await apiFetchResult('/api/v1/spa/pos/orders/fulfillment', { method: 'POST', body: JSON.stringify(data) });
      invalidateSpaReadCache();
      return res;
    },
    getShiftOverview: async (params) => {
      const qs = new URLSearchParams();
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      const url = `/api/v1/spa/pos/shifts${qs.toString() ? `?${qs.toString()}` : ''}`;
      return dedupedSpaRead(`shifts:${url}`, () => apiFetchResult(url));
    },
    manageShift: async (data: any) => {
      const res = await apiFetchResult('/api/v1/spa/pos/shifts', { method: 'POST', body: JSON.stringify(data) });
      invalidateSpaReadCache();
      return res;
    },
    getMemberships: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      return apiFetchResult(`/api/v1/spa/memberships${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    createMembershipAction: async (data: any) =>
      apiFetchResult('/api/v1/spa/memberships', { method: 'POST', body: JSON.stringify(data) }),
    redeemCredit: async (data: any) =>
      apiFetchResult('/api/v1/spa/memberships/redeem', { method: 'POST', body: JSON.stringify(data) }),
    getGiftCards: async () =>
      apiFetchResult('/api/v1/spa/gift-cards'),
    redeemGiftCard: async (data) =>
      apiFetchResult('/api/v1/spa/gift-cards', { method: 'PATCH', body: JSON.stringify({ action: 'REDEEM', ...data }) }),
    getCommissions: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      return apiFetchResult(`/api/v1/spa/commissions${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    createCommissionRule: async (data: any) =>
      apiFetchResult('/api/v1/spa/commissions', { method: 'POST', body: JSON.stringify(data) }),
    approveCommissions: async (data) =>
      apiFetchResult('/api/v1/spa/commissions', { method: 'PATCH', body: JSON.stringify(data) }),
    getReports: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      if (params?.days) qs.set('days', String(params.days));
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      return apiFetchResult(`/api/v1/spa/reports${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getExpenses: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.status) qs.set('status', params.status);
      if (params?.category) qs.set('category', params.category);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      return apiFetchResult(`/api/v1/spa/expenses${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    createExpense: async (data) =>
      apiFetchResult('/api/v1/spa/expenses', { method: 'POST', body: JSON.stringify(data) }),
    updateExpenseStatus: async (data) =>
      apiFetchResult('/api/v1/spa/expenses', { method: 'PATCH', body: JSON.stringify(data) }),
    uploadExpenseReceipt: async (file) => {
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folder', 'spa-expenses');
        const res = await fetch('/api/v1/spa/upload', { method: 'POST', body: formData });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.url) {
          return { data: null, error: json?.error || 'Receipt upload failed' };
        }
        return { data: { url: String(json.url) }, error: null };
      } catch (err) {
        return { data: null, error: err instanceof Error ? err.message : 'Receipt upload failed' };
      }
    },
    getGatewayBalances: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.refresh) qs.set('refresh', '1');
      return apiFetchResult(`/api/v1/spa/gateway-balances${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getSubscriptionPlans: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      return apiFetchResult(`/api/v1/spa/subscription/plans${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    createSubscriptionCheckout: async (data) =>
      apiFetchResult('/api/v1/spa/subscription/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    getCommandCenter: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.spaLocationId) qs.set('spaLocationId', params.spaLocationId);
      return apiFetchResult(`/api/v1/spa/command-center${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getLoyalty: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      if (params?.guestId) qs.set('guestId', params.guestId);
      return apiFetchResult(`/api/v1/spa/loyalty${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    updateLoyaltyProgram: async (data: any) =>
      apiFetchResult('/api/v1/spa/loyalty', { method: 'PUT', body: JSON.stringify(data) }),
    adjustLoyaltyPoints: async (data: any) =>
      apiFetchResult('/api/v1/spa/loyalty', { method: 'POST', body: JSON.stringify(data) }),
    sendAppointmentReminder: async (appointmentId: string) =>
      apiFetchResult(`/api/v1/spa/appointments/${encodeURIComponent(appointmentId)}/remind`, { method: 'POST' }),
    evaluateVoucher: async (params) => {
      const qs = new URLSearchParams({ code: params.code, grossAmount: String(params.grossAmount) });
      return apiFetchResult(`/api/v1/spa/vouchers?${qs.toString()}`);
    },
    createVoucher: async (data: any) =>
      apiFetchResult('/api/v1/spa/vouchers', { method: 'POST', body: JSON.stringify(data) }),
    toggleVoucher: async (data) =>
      apiFetchResult('/api/v1/spa/vouchers', { method: 'PATCH', body: JSON.stringify(data) }),
    transferStock: async (data: any) =>
      apiFetchResult('/api/v1/spa/inventory/transfer', { method: 'POST', body: JSON.stringify(data) }),
    getCatalogAndResources: async () => {
      const boot = await getSpaBootstrap();
      if (boot.error || !boot.data?.defaultLocationId) {
        return { data: null, error: boot.error || 'Unable to load Spa location' };
      }
      const locId = String(boot.data.defaultLocationId);
      const [roomsRes, svcRes, thRes, resRes] = await Promise.all([
        apiFetchResult(`/api/v1/spa/rooms?spaLocationId=${encodeURIComponent(locId)}`),
        apiFetchResult(`/api/v1/spa/services?spaLocationId=${encodeURIComponent(locId)}`),
        apiFetchResult(`/api/v1/spa/therapists?spaLocationId=${encodeURIComponent(locId)}`),
        apiFetchResult(`/api/v1/spa/resources?spaLocationId=${encodeURIComponent(locId)}`),
      ]);
      return {
        data: {
          defaultLocationId: locId,
          rooms: roomsRes.data?.rooms ?? [],
          equipment: roomsRes.data?.equipment ?? [],
          categories: svcRes.data?.categories ?? [],
          services: svcRes.data?.services ?? [],
          therapists: thRes.data?.therapists ?? [],
          resources: resRes.data?.resources ?? [],
        },
        error: roomsRes.error || svcRes.error || thRes.error || resRes.error || null,
      };
    },
    getSettingsOverview: async () => {
      const [, initialLocRes, domRes, payRes] = await Promise.all([
        getSpaBootstrap(),
        apiFetchResult('/api/v1/spa/locations'),
        apiFetchResult('/api/v1/spa/domain'),
        apiFetchResult('/api/v1/spa/payment-account'),
      ]);
      const locRes =
        !initialLocRes.error && (initialLocRes.data?.locations?.length ?? 0) === 0
          ? await apiFetchResult('/api/v1/spa/locations')
          : initialLocRes;
      if (locRes.error) return { data: null, error: locRes.error };
      return {
        data: {
          locations: locRes.data?.locations ?? [],
          publicSlug: locRes.data?.publicSlug ?? null,
          customDomain: locRes.data?.customDomain ?? null,
          websiteOrigin: locRes.data?.websiteOrigin ?? null,
          propertyType: locRes.data?.propertyType ?? null,
          canMultiBranch: Boolean(locRes.data?.canMultiBranch),
          maxSpaLocations:
            locRes.data?.maxSpaLocations === undefined ? null : locRes.data.maxSpaLocations,
          activeLocationsCount:
            typeof locRes.data?.activeLocationsCount === 'number'
              ? locRes.data.activeLocationsCount
              : (locRes.data?.locations?.length ?? 0),
          canAddLocation: Boolean(locRes.data?.canAddLocation),
          domainInfo: domRes.error ? null : domRes.data,
          payInfo: payRes.error ? null : payRes.data,
          subscription: locRes.data?.subscription ?? null,
        },
        error: null,
      };
    },
    mutateSetup: async (endpoint, method, body) => {
      const cleanEndpoint = endpoint.replace(/^\/+/, '');
      const result = await apiFetchResult(`/api/v1/spa/${cleanEndpoint}`, {
        method,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (!result.error && cleanEndpoint.startsWith('locations')) {
        invalidateSpaBootstrap();
      }
      return result;
    },
    getTeam: async (params) => {
      const qs = new URLSearchParams();
      if (params?.propertyId) qs.set('propertyId', params.propertyId);
      return apiFetchResult(`/api/v1/spa/team${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    createTeamMember: async (data) =>
      apiFetchResult('/api/v1/spa/team', { method: 'POST', body: JSON.stringify(data) }),
    updateTeamMember: async (data) =>
      apiFetchResult('/api/v1/spa/team', { method: 'PATCH', body: JSON.stringify(data) }),
    sackTeamMember: async (id) =>
      apiFetchResult('/api/v1/spa/team', { method: 'DELETE', body: JSON.stringify({ id }) }),
  },
};
