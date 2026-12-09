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
    }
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
    }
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
  }
};
