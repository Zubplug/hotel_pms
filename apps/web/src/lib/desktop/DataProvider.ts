export interface LodgeCoreDataProvider {
  auth: {
    getSession: () => Promise<any>;
    provisionDevice: (deviceToken: string) => Promise<any>;
    getActiveStaff: (roleScope?: string, propertyId?: string) => Promise<any>;
    login: (staffId: string, pin: string, bankingModel?: string) => Promise<{ success: boolean; error?: string; posSessionId?: string; bankingModel?: string }>;
    logout?: () => Promise<any>;
    lock?: () => Promise<any>;
    clearSession?: () => Promise<any>;
  };
  system?: {
    getAppVersion?: () => Promise<any>;
    getDesktopUpdateStatus?: () => Promise<any>;
    openDesktopUpdate?: () => Promise<any>;
    prepareDesktopUpdate?: () => Promise<any>;
    restartDesktopForUpdate?: () => Promise<any>;
    getTerminalStatus?: () => Promise<any>;
    getPropertyAccessStatus?: (propertyId?: string | null) => Promise<{ data: any; error: string | null }>;
    getTerminalActivationOptions?: (data: { enrollmentKey: string }) => Promise<any>;
    customerDisplayStatus?: () => Promise<any>;
    setCustomerDisplayEnabled?: (enabled: boolean) => Promise<any>;
    activateTerminal?: (data: any) => Promise<any>;
    forceSync?: () => Promise<any>;
    refreshControlState?: () => Promise<any>;
    getSyncHealth?: () => Promise<any>;
    getOutboxEvents?: () => Promise<any>;
    getSyncEvents?: () => Promise<any>;
    getOfflineBookingNotifications?: (propertyId: string) => Promise<any>;
    getPendingRoomServiceOrderSummary?: (propertyId: string) => Promise<any>;
    acknowledgeOfflineBookingNotification?: (propertyId: string, notificationId: string) => Promise<any>;
    recoverPosShiftLocked?: (propertyId: string, orderId: string, sessionId: string) => Promise<any>;
    retryDeadLetters?: () => Promise<any>;
  };
  frontdesk: {
    listCashAccounts(propertyId: string): Promise<any>;
    getSession(propertyId: string): Promise<any>;
    getSessionSummary?(sessionId: string): Promise<any>;
    getReport(propertyId: string, startDate: string, endDate: string): Promise<any>;
    openSession(data: { propertyId: string; cashAccountId: string; openingFloat: number }): Promise<any>;
    closeSession(sessionId: string, declaredCash: number): Promise<any>;
    initiateHandover?(propertyId: string, frontdeskSessionIds: string[]): Promise<any>;
    reconcileSession?(sessionId: string, decision: string, notes?: string): Promise<any>;
  };
  properties: {
    list(): Promise<any>;
  };
  hardware: {
    poll(operationId: string): Promise<any>;
    getLockProvider?(): Promise<any>;
    setLockProvider?(provider: string): Promise<any>;
    printShiftReport?(data: any): Promise<any>;
    printLaundryTicket?(data: any): Promise<any>;
    printLaundryDocuments?(data: any): Promise<any>;
  };
  pool: {
    getSnapshot(propertyId: string, facilityId?: string | null): Promise<any>;
    searchGuests(query: string): Promise<any>;
    createSale(data: any): Promise<any>;
    createEntry(data: any): Promise<any>;
    updateEntryStatus(entryId: string, status: string): Promise<any>;
    applyOperation(action: string, data: any): Promise<any>;
    getReport(from: string, to: string, facilityId?: string | null): Promise<any>;
    getAudit(params?: Record<string, string>): Promise<any>;
  };
  dashboard: {
    get(propertyId: string): Promise<any>;
  };
  nightAudit?: {
    postRoomCharges(propertyId: string, businessDate?: string): Promise<any>;
  };
  refunds: {
    list(propertyId: string): Promise<any>;
    request(data: any): Promise<any>;
  };
  guests: {
    list(): Promise<any>; // returns { data: any[] }
    search(query: string): Promise<any>; // returns { data: any[] }
    updateAlert?(guestId: string, data: { level: 'NONE' | 'INFO' | 'CAUTION' | 'DO_NOT_RENT'; reason: string; reference?: string }): Promise<any>;
  };
  roomTypes: {
    list(propertyId: string): Promise<any[]>;
    create(data: any): Promise<any>;
  };
  reservations: {
    list(propertyId: string, params?: any): Promise<any>;
    history(propertyId: string, params?: any): Promise<any>;
    get(id: string): Promise<any>;
    lookupByRoom(roomNo: string, propertyId: string): Promise<any>;
    create(data: any): Promise<any>;
    update(id: string, data: any): Promise<any>;
    updatePriorities?(id: string, priorities: Array<{ type: string; level?: number; reason?: string | null }>): Promise<any>;
    cancel(id: string, reason: string): Promise<any>;
    markLateArrival(id: string, notes: string): Promise<any>;
    assessNoShow(id: string, options?: { overrideLateArrival?: boolean; reason?: string }): Promise<any>;
    reinstate(id: string, reason: string, newCheckInDate: string): Promise<any>;
    checkIn(id: string, userId: string, deviceId: string, options?: { manualKey?: boolean, bypassKeycard?: boolean, overrideDeposit?: boolean, acknowledgedByStaffId?: string, reason?: string }): Promise<any>;
    checkOut(id: string, userId: string, deviceId: string, options?: { managerId?: string, managerPin?: string, reason?: string }): Promise<any>;
    requestSkipperCheckoutApproval(id: string, reason: string): Promise<any>;
    extendStay(id: string, newCheckOutDate: string): Promise<any>;
    previewExtendStay(id: string, newCheckOutDate: string): Promise<any>;
    reassignRoom(id: string, data: any): Promise<any>;
    getStayTimingPolicy?(propertyId: string): Promise<any>;
    updateStayTiming?(id: string, data: {
      earlyCheckIn?: boolean;
      lateCheckOut?: boolean;
      earlyCheckInCharge?: number | null;
      lateCheckOutCharge?: number | null;
      postChargeToFolio?: boolean;
      notes?: string;
      concession?: {
        kind: 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT';
        concessionType: 'WAIVER' | 'DISCOUNT';
        calculatedFee: number;
        finalFee: number;
        reason: string;
        timeHHMM?: string;
      };
    }): Promise<any>;
  };
  roomBlocks?: {
    list(propertyId: string, roomId?: string): Promise<any>;
    create(data: { propertyId: string; roomId: string; type: string; startDate: string; endDate: string; reason: string; notes?: string }): Promise<any>;
    cancel(roomId: string, blockId: string): Promise<any>;
  };
  guestRequests?: {
    getCatalog?(propertyId: string): Promise<any>;
    list(propertyId: string, params?: { status?: string; type?: string; reservationId?: string }): Promise<any>;
    create(data: {
      propertyId: string;
      reservationId: string;
      type: string;
      description: string;
      scheduledFor?: string | null;
      charge?: number | null;
      postChargeToFolio?: boolean;
      concession?: {
        catalogItemId?: string | null;
        serviceName?: string | null;
        concessionType: 'WAIVER' | 'DISCOUNT';
        catalogPrice: number;
        finalFee: number;
        reason: string;
      } | null;
    }): Promise<any>;
    updateStatus(id: string, status: string): Promise<any>;
    reply?(id: string, replyText: string, status?: string): Promise<any>;
  };
  shiftLogs?: {
    list(propertyId: string, params?: { filter?: string; category?: string }): Promise<any>;
    create(data: { propertyId: string; category: string; priority: string; isPinned?: boolean; message: string; roomNumber?: string | null; reservationId?: string | null }): Promise<any>;
    update(id: string, action: 'ACKNOWLEDGE' | 'RESOLVE' | 'REOPEN' | 'TOGGLE_PIN'): Promise<any>;
  };
  lostAndFound?: {
    list(propertyId: string, params?: { status?: string; category?: string }): Promise<any>;
    create(data: {
      propertyId: string;
      itemName: string;
      category: string;
      description?: string | null;
      photoUrl?: string | null;
      foundLocation: string;
      roomNumber?: string | null;
      storageLocation?: string | null;
      guestName?: string | null;
      guestPhone?: string | null;
      reservationId?: string | null;
    }): Promise<any>;
    update(id: string, data: {
      action: 'STORE' | 'CLAIM' | 'RETURN' | 'DISPOSE' | 'UPDATE';
      storageLocation?: string | null;
      guestName?: string | null;
      guestPhone?: string | null;
      returnedToName?: string | null;
      returnedToPhone?: string | null;
      returnedIdType?: string | null;
      returnedNotes?: string | null;
      disposedReason?: string | null;
    }): Promise<any>;
  };
  reservationParties: {
    create(data: any): Promise<any>;
    get(id: string): Promise<any>;
    addMember(id: string, data: any): Promise<any>;
  };
  rooms: {
    list(propertyId: string, params?: { filter?: string; page?: string; pageSize?: string }): Promise<any>;
    getAvailable(propertyId: string, roomTypeId: string, checkIn: string, checkOut: string): Promise<any>;
    getActiveReservation(roomId: string): Promise<any | null>;
    updateStatus(roomId: string, newStatus: string, source: string): Promise<any>;
    create(data: any): Promise<any>;
  };
  folios: {
    get(id: string): Promise<any>;
    addCharge(folioId: string, charge: any): Promise<any>;
    addPayment(folioId: string, payment: any): Promise<any>;
    addDeposit(folioId: string, deposit: any): Promise<any>;
    requestPaymentCorrection?(paymentId: string, correction: { correctedMethod: string; correctedAmount: number; reason: string; supportingReference?: string; idempotencyKey: string }): Promise<any>;
    requestGuestFolioTransfer?(data: { sourceFolioId: string; targetFolioId: string; amount: number; reason: string }): Promise<any>;
  };
  eventInvoices: {
    list(propertyId: string, search?: string): Promise<any>;
  };
  eventSchedule: {
    list(propertyId: string): Promise<any>;
  };
  eventHalls: {
    list(propertyId: string): Promise<any>;
  };
  guestCredits: {
    /** Returns guests with available credit for this property. */
    list(propertyId: string): Promise<any>;
    /**
     * Applies credit to a folio.  Online: uses POST /api/v1/folios/[id]/apply-credit.
     * Offline: uses atomic SQLite transaction + outbox event.
     */
    apply(data: { folioId: string; creditEntryId?: string; guestId: string; amount: number; businessDate?: string }): Promise<any>;
    requestApplication(data: { creditEntryId: string; sourceGuestId: string; targetFolioId: string; amount: number; reason: string; businessDate?: string }): Promise<any>;
  };
  keycards: {
    encode(roomId: string, lockCode: string, reservationId: string): Promise<any>;
    encodeMasterCard(payload: { startDate?: string, endDate?: string, acknowledgedByStaffId?: string, reason?: string }): Promise<any>;
    read(): Promise<any>;
    cancel(): Promise<any>;
  };
  housekeeping: {
    list(propertyId: string): Promise<any[]>;
    updateTask(taskId: string, status: string): Promise<void>;
  };
  maintenance: {
    list(propertyId: string): Promise<any[]>;
    createTicket(data: any): Promise<any>;
    resolveTicket(ticketId: string): Promise<void>;
  };
  receipts: {
    generate(folioId: string): Promise<any>;
  };
  pos: {
    getProducts(propertyId: string, outletId?: string): Promise<{ data: any[], error: string | null }>;
    getCategories(propertyId: string, outletId?: string): Promise<{ data: any[], error: string | null }>;
    getActiveStaff(propertyId: string, outletId?: string): Promise<{ data: any[], error: string | null }>;
    getCurrentOperator(sessionId: string, operatorToken?: string | null): Promise<{ data: any, error: string | null }>;
    authenticateOperator(staffId: string, pin: string, propertyId: string, sessionId: string, outletId: string, deviceId: string): Promise<{ data: any, error: string | null }>;
    validateSupervisorPin(pin: string, propertyId?: string): Promise<{ data: any, error: string | null }>;
    startSession(data: { userId: string; propertyId: string; deviceId: string; outletId: string; openingCash: number }): Promise<{ data: any, error: string | null }>;
    startEmergencyBank(managerId: string, pin: string, reason: string, operatorToken: string): Promise<{ data: any, error: string | null }>;
    keepAlive?: () => Promise<{ data?: any, error: string | null }>;
    getSessionContext(sessionId: string): Promise<{ data: any, error: string | null }>;
    getAuthorizedOutlets(propertyId: string, deviceId: string): Promise<{ data: { outlets: any[], device: any } | null, error: string | null }>;
    // Phase 1.8 — Restaurant Operations
    getFloorPlans(outletId: string, operatorToken?: string | null): Promise<{ data: any[], error: string | null }>;
    getTables(floorPlanId: string, operatorToken?: string | null): Promise<{ data: any[], error: string | null }>;
    getProductModifiers(productId: string): Promise<{ data: any[], error: string | null }>;
    splitCheck(orderId: string, itemIds: string[], userId: string): Promise<{ data: any, error: string | null }>;
    undoSplitCheck(orderId: string, userId: string): Promise<{ data: any, error: string | null }>;
    getWaiterTickets(outletId: string, operatorToken: string, sessionId: string): Promise<{ data: any, error: string | null }>;
    fireKot(orderId: string, itemIds: string[], operatorToken: string): Promise<{ data: any, error: string | null }>;
    createOrder(data: any, operatorToken: string): Promise<{ data: any, error: string | null }>;
    updateOrderStatus(orderId: string, status: string, reason?: string, operatorToken?: string): Promise<{ data: any, error: string | null }>;
    acknowledgeRoomServiceOrder(orderId: string, operatorToken?: string): Promise<{ data: any, error: string | null }>;
    rejectRoomServiceOrder(orderId: string, reason: string, operatorToken?: string): Promise<{ data: any, error: string | null }>;
    payOrder(orderId: string, paymentData: any, operatorToken: string): Promise<{ data: any, error: string | null }>;
    getOrder(orderId: string): Promise<{ data: any, error: string | null }>;
    getReceipt(orderId: string): Promise<{ data: any, error: string | null }>;
    getServerOrders(range: string, statusFilter: string, sessionId?: string, operatorToken?: string): Promise<{ data: any[], error: string | null }>;
    getServerSales(range: string, sessionId?: string, operatorToken?: string): Promise<{ data: any, error: string | null }>;
    getCashMovements(sessionId: string): Promise<{ data: any[], error: string | null }>;
    createCashMovement(propertyId: string, sessionId: string, amount: number, type: string, reasonCode: string, notes?: string, receiptReference?: string, authorizerId?: string): Promise<{ data: any, error: string | null }>;
    getSessionSettlementDetails(sessionId: string): Promise<{ data: any, error: string | null }>;
    settleSession(sessionId: string, actualCash: number, operatorId: string, authorizerId?: string, operatorToken?: string): Promise<{ data: any, error: string | null }>;

    getCashOfficeOverview: (propertyId: string) => Promise<{ data: any, error: string | null }>;
    getPendingHandovers: (propertyId: string) => Promise<{ data: any[], error: string | null }>;
    getMyApprovedShifts: (propertyId: string) => Promise<{ data: any[], error: string | null }>;
    getSafeLedger: (propertyId: string) => Promise<{ data: any, error: string | null }>;
    openSafe: (propertyId: string, amount: number, managerId: string, managerPin: string, reason: string) => Promise<{ data: any, error: string | null }>;
    recordBankDeposit: (propertyId: string, amount: number, reference: string, managerId: string, managerPin: string, reason: string) => Promise<{ data: any, error: string | null }>;
    // Service-first waiter flow
    fireItems(orderId: string, items: any[], operatorToken: string): Promise<{ data: any, error: string | null }>;
    getActiveOrders(sessionId: string, operatorToken: string, filter?: string, page?: number, pageSize?: number): Promise<{ data: any[], error: string | null, hasMore?: boolean, total?: number }>;
    getPendingOrdersForSession(sessionId: string): Promise<{ data: any[], error: string | null }>;
    voidWholeOrder(orderId: string, reason: string, isBarOrder: boolean, supervisorPin?: string): Promise<{ data: any, error: string | null }>;
    transferOrderToTable(orderId: string, targetTableId: string): Promise<{ data: any, error: string | null }>;
    mergeOpenOrders(sourceOrderId: string, targetOrderId: string): Promise<{ data: any, error: string | null }>;
    getProductionBatches(outletId: string, station: string): Promise<{ data: any[], error: string | null }>;
    updateBatchStatus(batchId: string, status: string): Promise<{ data: any, error: string | null }>;
    /** Search in-house (CHECKED_IN) guests by name or room number for room charge settlement. */
    getInHouseGuests(query: string): Promise<{ data: any[], error: string | null }>;
    /** Read breakfast entitlement from the provider's authoritative local/online source. */
    getBreakfastEntitlement(reservationId: string, roomNumber: string): Promise<{ data: any, error: string | null }>;
    getBreakfastEntitlements(): Promise<{ data: any, error: string | null }>;
    printBreakfastEntitlements(data: any): Promise<{ data: any, error: string | null }>;
    redeemBreakfast(data: { reservationId: string; roomNumber: string; coversRedeemed: number; menuItemId?: string; menuItemName: string; operationId: string; operatorToken?: string | null }): Promise<{ data: any, error: string | null }>;
  };
  approvals: {
    requestItemModification(payload: any): Promise<{ success: boolean, requiresApproval?: boolean, error?: string, order?: any }>;
    requestDiscount(payload: any): Promise<{ success: boolean, approvalId?: string, requiresApproval?: boolean, error?: string }>;
    requestComplimentary(payload: any): Promise<{ success: boolean, approvalId?: string, error?: string }>;
  };
  corporateAccounts: {
    list(propertyId: string): Promise<any>;
  };
  cityLedger: {
    list(propertyId: string): Promise<any>;
    settle(data: { entryId: string; accountId: string; invoiceId?: string; accountType: string; amount: number; method: string; reference: string }): Promise<any>;
    advance(data: { accountId: string; amount: number; method: string; reference: string }): Promise<any>;
  };
  laundry: {
    getItems(propertyId: string): Promise<{ data: any[], error: string | null }>;
    createItem?(data: any): Promise<{ data: any, error: string | null }>;
    updateItem?(itemId: string, data: any): Promise<{ data: any, error: string | null }>;
    getOrders(propertyId: string, status?: string): Promise<{ data: any[], error: string | null }>;
    createOrder(data: any): Promise<{ data: any, error: string | null }>;
    updateOrderStatus(orderId: string, status: string): Promise<{ data: any, error: string | null }>;
    deliverOrder(orderId: string): Promise<{ data: any, error: string | null }>;
  };
  spa: {
    getSnapshot(params?: { propertyId?: string | null; spaLocationId?: string | null; date?: string | null }): Promise<{ data: any; error: string | null }>;
    searchCustomers(query: string, propertyId?: string | null): Promise<{ data: any; error: string | null }>;
    registerCustomer(data: any): Promise<{ data: any; error: string | null }>;
    createAppointment(data: any): Promise<{ data: any; error: string | null }>;
    updateAppointmentStatus(appointmentId: string, action: 'CONFIRM' | 'CHECK_IN' | 'CANCEL' | 'NO_SHOW', reason?: string): Promise<{ data: any; error: string | null }>;
    rescheduleAppointment(appointmentId: string, scheduledStart: string, reason?: string): Promise<{ data: any; error: string | null }>;
    assignAppointmentTherapist(appointmentId: string, itemId: string, therapistId: string, roomId?: string | null): Promise<{ data: any; error: string | null }>;
    transitionSession(sessionId: string, action: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'STEP_COMPLETE', payload?: { therapistNotes?: string; recommendedProductNote?: string }): Promise<{ data: any; error: string | null }>;
    updateRoomStatus(roomId: string, status: 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'MAINTENANCE'): Promise<{ data: any; error: string | null }>;
    getInventory(params?: { propertyId?: string | null; spaLocationId?: string | null }): Promise<{ data: any; error: string | null }>;
    upsertInventoryItem(data: any): Promise<{ data: any; error: string | null }>;
    updateRetailBarcode(data: { retailProductId?: string | null; stockItemId?: string | null; posProductId?: string | null; barcode: string }): Promise<{ data: any; error: string | null }>;
    receiveStockBatch(data: any): Promise<{ data: any; error: string | null }>;
    adjustStock(data: any): Promise<{ data: any; error: string | null }>;
    saveServiceBom(data: any): Promise<{ data: any; error: string | null }>;
    getPosWorkspace(params?: { propertyId?: string | null; spaLocationId?: string | null }): Promise<{ data: any; error: string | null }>;
    checkoutPosOrder(data: any): Promise<{ data: any; error: string | null }>;
    refundPosOrder(data: any): Promise<{ data: any; error: string | null }>;
    updateOrderFulfillment(data: { orderId: string; fulfillmentStatus: string; note?: string | null }): Promise<{ data: any; error: string | null }>;
    getShiftOverview(params?: { spaLocationId?: string | null }): Promise<{ data: any; error: string | null }>;
    manageShift(data: any): Promise<{ data: any; error: string | null }>;
    getMemberships(params?: { propertyId?: string | null; spaLocationId?: string | null }): Promise<{ data: any; error: string | null }>;
    createMembershipAction(data: any): Promise<{ data: any; error: string | null }>;
    redeemCredit(data: any): Promise<{ data: any; error: string | null }>;
    getCommissions(params?: { propertyId?: string | null; spaLocationId?: string | null }): Promise<{ data: any; error: string | null }>;
    createCommissionRule(data: any): Promise<{ data: any; error: string | null }>;
    approveCommissions(data: {
      ids: string[];
      propertyId?: string | null;
      action?: 'APPROVE' | 'VOID';
      reason?: string | null;
    }): Promise<{ data: any; error: string | null }>;
    getReports(params?: { propertyId?: string | null; spaLocationId?: string | null; days?: number; from?: string | null; to?: string | null }): Promise<{ data: any; error: string | null }>;
    getExpenses(params?: { propertyId?: string | null; status?: string | null; category?: string | null; from?: string | null; to?: string | null }): Promise<{ data: any; error: string | null }>;
    createExpense(data: {
      propertyId?: string | null;
      category: string;
      amount: number;
      description: string;
      requestedPaymentMethod: 'CASH' | 'BANK_TRANSFER';
      receiptUrl?: string | null;
      claimNumber?: string | null;
    }): Promise<{ data: any; error: string | null }>;
    updateExpenseStatus(data: {
      id: string;
      propertyId?: string | null;
      action: 'APPROVE' | 'REJECT' | 'MARK_PAID' | 'ATTACH_RECEIPT';
      rejectionReason?: string | null;
      paymentReference?: string | null;
      paymentMethod?: 'CASH' | 'BANK_TRANSFER' | null;
      receiptUrl?: string | null;
    }): Promise<{ data: any; error: string | null }>;
    uploadExpenseReceipt(file: File): Promise<{ data: { url: string } | null; error: string | null }>;
    getGatewayBalances(params?: { propertyId?: string | null; refresh?: boolean }): Promise<{ data: any; error: string | null }>;
    getSubscriptionPlans(params?: { propertyId?: string | null }): Promise<{ data: any; error: string | null }>;
    createSubscriptionCheckout(data: { propertyId?: string | null; planId: string; priceIds: string[] }): Promise<{ data: any; error: string | null }>;
    getCommandCenter(params?: { propertyId?: string | null; spaLocationId?: string | null }): Promise<{ data: any; error: string | null }>;
    getLoyalty(params?: { propertyId?: string | null; guestId?: string | null }): Promise<{ data: any; error: string | null }>;
    updateLoyaltyProgram(data: any): Promise<{ data: any; error: string | null }>;
    adjustLoyaltyPoints(data: any): Promise<{ data: any; error: string | null }>;
    getGiftCards(): Promise<{ data: any; error: string | null }>;
    redeemGiftCard(data: { spaLocationId?: string; code: string; amount?: number; ref?: string | null }): Promise<{ data: any; error: string | null }>;
    sendAppointmentReminder(appointmentId: string): Promise<{ data: any; error: string | null }>;
    evaluateVoucher(params: { code: string; grossAmount: number }): Promise<{ data: any; error: string | null }>;
    createVoucher(data: any): Promise<{ data: any; error: string | null }>;
    toggleVoucher(data: { id: string; isActive: boolean }): Promise<{ data: any; error: string | null }>;
    transferStock(data: any): Promise<{ data: any; error: string | null }>;
    getCatalogAndResources(): Promise<{ data: any; error: string | null }>;
    getSettingsOverview(): Promise<{ data: any; error: string | null }>;
    mutateSetup(endpoint: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: any): Promise<{ data: any; error: string | null }>;
    getTeam(params?: { propertyId?: string | null }): Promise<{ data: any; error: string | null }>;
    createTeamMember(data: Record<string, unknown>): Promise<{ data: any; error: string | null }>;
    updateTeamMember(data: Record<string, unknown>): Promise<{ data: any; error: string | null }>;
    sackTeamMember(id: string): Promise<{ data: any; error: string | null }>;
  };
}
