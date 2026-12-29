using System.Text.Json;
using System.Text.Json.Nodes;
using System.Globalization;
using LodgeCore.Desktop.Data;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LodgeCore.Desktop.Services;

/// <summary>
/// Handles local database mutations and automatically records SyncEvents for cloud replication.
/// </summary>
public partial class LocalRepository
{
    private static readonly SemaphoreSlim PosShiftOpenLock = new(1, 1);
    private readonly LocalDbContext _dbContext;

    private sealed class LocalStockUnit
    {
        public string? Unit { get; set; }
        public JsonElement UnitsInBase { get; set; }
    }

    public LocalRepository(LocalDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    private async Task AssertNightAuditAllowsAsync(string propertyId, DateTime? businessDate = null)
    {
        // The desktop is an offline operational client. AuditStatus is a
        // cloud control-plane projection and may be stale while the terminal
        // is offline or while a completed audit is still being pulled. It must
        // never block local login or local work. The cloud remains authoritative
        // when queued events are synchronized and can keep those events pending
        // while an audit is active.
        var property = await _dbContext.Properties.FindAsync(propertyId);
        if (property == null) throw new InvalidOperationException("Property is not available offline.");
    }

    private async Task AssertLocalRoomAvailableAsync(
        string reservationId,
        string roomId,
        DateTime checkIn,
        DateTime checkOut,
        bool blockFutureArrivalBoundary = false)
    {
        var conflict = await _dbContext.ReservationRooms
            .Where(rr => rr.ReservationId != reservationId
                && rr.RoomId == roomId
                && rr.Reservation != null
                && (rr.Reservation.Status == "CONFIRMED" || rr.Reservation.Status == "CHECKED_IN")
                && rr.Status == "ACTIVE"
                && (blockFutureArrivalBoundary
                    ? rr.CheckInDate <= checkOut
                    : rr.CheckInDate < checkOut)
                && rr.CheckOutDate > checkIn)
            .AnyAsync();

        if (conflict)
            throw new InvalidOperationException("The room is not available for the requested stay because another reservation occupies the room during those dates.");
    }

    private async Task AssertCanOpenShiftAsync(string propertyId)
    {
        var property = await _dbContext.Properties.FindAsync(propertyId);
        if (property == null) throw new InvalidOperationException("Property is not available offline.");

        // Offline is the operational ledger, not the audit control plane. Do
        // not compare the cached property date with the workstation clock and
        // do not use cached AuditStatus to block a local shift. The cached
        // date may legitimately be one business day behind while disconnected.
        // Cloud reconciliation owns rollover correction and the next pull
        // repairs the local projection.
    }

    private static DateTime ResolvePropertyBusinessDate(LocalProperty? property)
    {
        return (property != null && property.BusinessDate > new DateTime(2000, 1, 1))
            ? property.BusinessDate.Date
            : DateTime.UtcNow.Date;
    }

    /// <summary>
    /// The cloud auto-corrects a Front Desk session date only when it is one
    /// business day behind the date the shift was opened. A larger stale gap
    /// is rejected by the cloud and cannot recover from the terminal alone,
    /// so stop the shift before it creates an unsyncable session.
    /// </summary>
    private static void AssertFrontdeskBusinessDateIsOpenable(LocalProperty? property)
    {
        if (property == null) throw new InvalidOperationException("Property is not available offline.");
        var cachedBusinessDate = ResolvePropertyBusinessDate(property).Date;
        var localToday = ResolveLocalCalendarDate(property.Timezone);
        if ((localToday - cachedBusinessDate).TotalDays > 1)
        {
            throw new InvalidOperationException(
                $"NIGHT_AUDIT_REQUIRED: The terminal business date is {cachedBusinessDate:yyyy-MM-dd}, which is more than one day behind today ({localToday:yyyy-MM-dd}). Connect the terminal, complete Night Audit and refresh before opening a new Front Desk shift.");
        }
    }

    private static DateTime ResolveLocalCalendarDate(string? timezone)
    {
        if (!string.IsNullOrWhiteSpace(timezone))
        {
            try
            {
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById(timezone)).Date;
            }
            catch (TimeZoneNotFoundException) { }
            catch (InvalidTimeZoneException) { }
        }
        return DateTime.Now.Date;
    }

    private static List<LocalPosOrder> FilterOrdersByBusinessDateRange(
        List<LocalPosOrder> orders,
        DateTime businessDate,
        string? range)
    {
        var anchor = businessDate.Date;
        var normalized = (range ?? "today").Trim().ToLowerInvariant();
        if (normalized == "all")
        {
            return orders;
        }

        DateTime EffectiveDate(LocalPosOrder o) => (o.BusinessDate > new DateTime(2000, 1, 1) ? o.BusinessDate : o.CreatedAt).Date;

        return normalized switch
        {
            "today" => orders.Where(o => EffectiveDate(o) == anchor).ToList(),
            "yesterday" => orders.Where(o => EffectiveDate(o) == anchor.AddDays(-1)).ToList(),
            "week" or "this_week" => orders.Where(o =>
            {
                var start = anchor.AddDays(-(int)((7 + (anchor.DayOfWeek - DayOfWeek.Monday)) % 7));
                return EffectiveDate(o) >= start && EffectiveDate(o) <= anchor;
            }).ToList(),
            _ => orders
        };
    }

    private async Task AssertFrontdeskOperationsResolvedAsync(string propertyId, DateTime businessDate)
    {
        var date = businessDate.Date;
        var reservations = await _dbContext.Reservations
            .Where(reservation => reservation.PropertyId == propertyId
                && ((reservation.CheckInDate.Date == date
                    && reservation.Status == "CONFIRMED"
                    && !reservation.LateArrivalExpected)
                || (reservation.CheckOutDate.Date == date
                    && reservation.Status == "CHECKED_IN")))
            .Select(reservation => new
            {
                reservation.CheckInDate,
                reservation.CheckOutDate,
                reservation.Status,
                reservation.LateArrivalExpected,
            })
            .ToListAsync();

        var pendingArrivals = reservations.Count(reservation =>
            reservation.CheckInDate.Date == date
            && reservation.Status == "CONFIRMED"
            && !reservation.LateArrivalExpected);
        var pendingDepartures = reservations.Count(reservation =>
            reservation.CheckOutDate.Date == date
            && reservation.Status == "CHECKED_IN");

        if (pendingArrivals == 0 && pendingDepartures == 0) return;

        var details = new List<string>();
        if (pendingArrivals > 0) details.Add($"{pendingArrivals} pending arrival{(pendingArrivals == 1 ? "" : "s")}");
        if (pendingDepartures > 0) details.Add($"{pendingDepartures} pending departure{(pendingDepartures == 1 ? "" : "s")}");
        throw new InvalidOperationException(
            $"Resolve {string.Join(" and ", details)} before closing the Front Desk shift. Record a late arrival or complete the required Front Desk departure action.");
    }

    private async Task AssertPosSessionOpenAsync(string? sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId))
            throw new InvalidOperationException("An open POS shift is required before posting a transaction.");

        var session = await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == sessionId);
        if (session == null || session.Status != "OPEN" || (!string.IsNullOrEmpty(session.ControlStatus) && session.ControlStatus != "OPEN"))
            throw new InvalidOperationException("This POS shift is closed or pending approval. Open a new approved shift before posting transactions.");

        var property = await _dbContext.Properties.FindAsync(session.PropertyId);
        if (property == null)
            throw new InvalidOperationException("The POS property is not available offline.");
        // A queued session may retain the last locally known business date.
        // Cloud reconciliation owns rollover correction; do not block local
        // operations because the cached property date has advanced.
        await AssertNightAuditAllowsAsync(session.PropertyId, session.BusinessDate);
    }

    /// Queues a cross-guest property-credit application for cloud approval.
    /// No local allocation, folio payment, or balance mutation is performed.
    /// </summary>
    public async Task<object> QueueGuestCreditApplicationRequestAsync(
        string creditEntryId,
        string targetFolioId,
        string sourceGuestId,
        decimal amount,
        string reason,
        string userId,
        string deviceId,
        DateTime businessDate)
    {
        if (amount <= 0) throw new InvalidOperationException("Amount must be greater than zero.");
        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 10) throw new InvalidOperationException("A reason of at least 10 characters is required.");
        var entry = await _dbContext.CityLedgerEntries.FirstOrDefaultAsync(e => e.Id == creditEntryId && e.GuestId == sourceGuestId && e.Type == "REFUND_OWED" && e.Status == "OPEN");
        if (entry == null) throw new InvalidOperationException("Guest credit is no longer available.");
        var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == targetFolioId && f.PropertyId == entry.PropertyId && f.Status == "OPEN");
        if (folio == null) throw new InvalidOperationException("Target guest folio is not available.");
        if (!string.Equals(entry.Currency, folio.Currency ?? "NGN", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Credit currency does not match the target folio.");
        var allocated = (await _dbContext.CityLedgerAllocations.Where(a => a.CreditEntryId == creditEntryId && a.SyncStatus != "CONFLICTED").Select(a => a.Amount).ToListAsync()).Sum();
        if (amount > entry.Amount - allocated + 0.01m) throw new InvalidOperationException("Amount exceeds the available guest credit.");
        var operationId = Guid.NewGuid().ToString();
        var session = await GetActiveFrontdeskSessionAsync(entry.PropertyId, userId);
        if (session == null) throw new InvalidOperationException("An open Front Desk shift is required.");
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(), IdempotencyKey = operationId, PropertyId = entry.PropertyId, DeviceId = deviceId, OperatorId = userId,
            AggregateType = "CITY_LEDGER", AggregateId = creditEntryId, EventType = "GUEST_CREDIT_APPLICATION",
            AggregateVersion = Math.Max(1, entry.Version), Status = "PENDING", CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new { type = "GUEST_CREDIT_APPLICATION", approvalRequestOnly = true, creditEntryId, sourceGuestId, targetFolioId, amount, currency = folio.Currency ?? "NGN", reason = reason.Trim(), appliedBy = userId, deviceId, businessDate = session.BusinessDate.ToString("yyyy-MM-dd"), source = "OFFLINE_FRONTDESK", timestamp = DateTime.UtcNow.ToString("O") })
        });
        await _dbContext.SaveChangesAsync();
        return new { success = true, pendingSync = true, operationId, status = "PENDING_APPROVAL" };
    }

    /// <summary>
    /// Repairs an order left on a stale local shift after a terminal reinstall.
    /// The repair is deliberately narrow: the replacement shift must be open
    /// and belong to the same property/outlet. Normal manual rebinding still
    /// requires the same business date; the automatic locked-shift recovery
    /// path may move the order to the recovered shift's current business date.
    /// Pending sync envelopes are moved with the order so the cloud receives
    /// the repaired shift ID as well.
    /// </summary>
    public async Task<bool> RebindOrderToOpenSessionAsync(
        string orderId,
        string? targetSessionId,
        bool triggerSync = true,
        bool allowBusinessDateRecovery = false)
    {
        if (string.IsNullOrWhiteSpace(targetSessionId)) return false;

        var order = await _dbContext.PosOrders.FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new InvalidOperationException("Order not found");

        if (string.Equals(order.SessionId, targetSessionId, StringComparison.OrdinalIgnoreCase))
        {
            await AssertPosSessionOpenAsync(targetSessionId);
            return false;
        }

        var target = await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == targetSessionId);
        if (target == null) throw new InvalidOperationException("The selected POS shift is not available offline.");
        await AssertPosSessionOpenAsync(target.Id);

        if (!string.Equals(order.PropertyId, target.PropertyId, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(order.OutletId, target.OutletId, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The order and selected POS shift belong to different outlets.");

        var originalBusinessDate = order.BusinessDate.Date;
        var businessDateChanged = originalBusinessDate != target.BusinessDate.Date;
        var orderStatus = (order.Status ?? string.Empty).Trim().ToUpperInvariant();
        var paymentStatus = (order.PaymentStatus ?? string.Empty).Trim().ToUpperInvariant();
        var isTerminalOrder = orderStatus is "COMPLETED" or "CLOSED" or "VOIDED" or "CANCELLED" or "MERGED"
            || paymentStatus is "PAID" or "REFUNDED";

        // An open order can legitimately remain on the terminal across a
        // business-date rollover. Carry it into the currently open shift so
        // the operator can finish service, while terminal orders remain
        // protected from historical rebinding. The original date is retained
        // in the audit event below; the active posting context becomes the
        // current shift date for all still-unsynced order activity.
        var automaticCarryForward = businessDateChanged && !allowBusinessDateRecovery && !isTerminalOrder;
        if (businessDateChanged && !allowBusinessDateRecovery && isTerminalOrder)
            throw new InvalidOperationException("This completed transaction belongs to a previous business date and cannot be moved to the current shift.");

        var oldSessionId = order.SessionId;
        order.SessionId = target.Id;
        if (businessDateChanged)
        {
            // A recovered shift is the authoritative posting context for the
            // still-unsynced transaction. Move only records belonging to this
            // order; unrelated prior-day activity remains untouched locally.
            var recoveredBusinessDate = target.BusinessDate.Date;
            order.BusinessDate = recoveredBusinessDate;

            var payments = await _dbContext.PosPayments
                .Where(p => p.OrderId == orderId)
                .ToListAsync();
            foreach (var payment in payments)
            {
                payment.BusinessDate = recoveredBusinessDate;
                payment.SessionId = target.Id;
            }

            var kots = await _dbContext.PosKots
                .Where(k => k.OrderId == orderId)
                .ToListAsync();
            foreach (var kot in kots)
                kot.BusinessDate = recoveredBusinessDate;

            var checks = await _dbContext.PosChecks
                .Where(c => c.OrderId == orderId)
                .ToListAsync();
            foreach (var check in checks)
                check.BusinessDate = recoveredBusinessDate;

            var voids = await _dbContext.PosVoids
                .Where(v => v.OrderId == orderId)
                .ToListAsync();
            foreach (var posVoid in voids)
                posVoid.BusinessDate = recoveredBusinessDate;

            var discounts = await _dbContext.PosDiscounts
                .Where(d => d.OrderId == orderId)
                .ToListAsync();
            foreach (var discount in discounts)
                discount.BusinessDate = recoveredBusinessDate;
        }
        order.UpdatedAt = DateTime.UtcNow;

        // Keep payload matching out of the EF expression tree. Older SQLite
        // providers can try to evaluate string.Contains as a query parameter
        // and throw the raw "evaluate a LINQ query parameter" exception.
        // EntityId remains the fast path; the local fallback covers child
        // events whose aggregate is the payment/KOT/check rather than order.
        var pendingEvents = await _dbContext.SyncEvents
            .Where(e => e.Status != "SYNCED")
            .ToListAsync();
        pendingEvents = pendingEvents
            .Where(e => e.EntityId == orderId
                || (!string.IsNullOrWhiteSpace(e.PayloadJson)
                    && e.PayloadJson.Contains(orderId, StringComparison.OrdinalIgnoreCase)))
            .ToList();

        foreach (var syncEvent in pendingEvents)
        {
            syncEvent.SessionId = target.Id;
            if (string.IsNullOrWhiteSpace(syncEvent.PayloadJson)) continue;

            try
            {
                var payload = JsonNode.Parse(syncEvent.PayloadJson);
                ReplaceSessionIds(payload, target.Id);
                if (businessDateChanged)
                    ReplaceBusinessDates(payload, target.BusinessDate.Date);
                syncEvent.PayloadJson = payload?.ToJsonString() ?? syncEvent.PayloadJson;
                var hashBytes = System.Security.Cryptography.SHA256.HashData(
                    System.Text.Encoding.UTF8.GetBytes(syncEvent.PayloadJson));
                syncEvent.PayloadHash = BitConverter.ToString(hashBytes).Replace("-", "").ToLowerInvariant();
            }
            catch (JsonException)
            {
                // The envelope can still be sent with the corrected header;
                // do not prevent the cashier from completing the local sale.
            }
        }

        if (businessDateChanged && (allowBusinessDateRecovery || automaticCarryForward))
        {
            // Append after rewriting the order's existing envelopes so this
            // audit record retains both dates and is not rewritten as part of
            // the carry-forward itself.
            AppendSyncEvent("POS_ORDER", order.Id, "ORDER_SHIFT_CARRIED_FORWARD", new
            {
                orderId = order.Id,
                orderNumber = order.OrderNumber,
                previousSessionId = oldSessionId,
                currentSessionId = target.Id,
                previousBusinessDate = originalBusinessDate,
                currentBusinessDate = target.BusinessDate.Date,
                reason = automaticCarryForward
                    ? "Active order carried forward to the current open shift after business-date rollover."
                    : "Controlled POS shift recovery.",
                paymentStatus = order.PaymentStatus,
                orderStatus = order.Status,
                occurredAt = DateTime.UtcNow,
            }, target.DeviceId, order.OutletId, target.Id, order.UpdatedBy ?? order.CreatedBy);
        }

        await _dbContext.SaveChangesAsync();
        if (triggerSync) SyncEngine.Instance?.TriggerManualSync();
        return !string.Equals(oldSessionId, target.Id, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Recovers one POS order whose original shift was locked before the
    /// offline events reached the cloud. This never creates a second payment;
    /// it moves and requeues only the order's own unsynced events.
    /// </summary>
    public async Task<bool> RecoverPosShiftLockedAsync(string propertyId, string orderId, string? targetSessionId, string operatorId)
    {
        if (string.IsNullOrWhiteSpace(orderId) || string.IsNullOrWhiteSpace(targetSessionId) || string.IsNullOrWhiteSpace(operatorId)) return false;

        var order = await _dbContext.PosOrders.FirstOrDefaultAsync(o => o.Id == orderId && o.PropertyId == propertyId);
        if (order == null) throw new InvalidOperationException("The offline POS order could not be found.");

        // Recovery is restricted to the operator recorded on the failed
        // payment. A different cashier may open their own shift, but must not
        // rebind or retry another cashier's payment.
        var lockedEvents = await _dbContext.SyncEvents
            .Where(e => e.Status != "SYNCED"
                && (e.ErrorCode == "SHIFT_LOCKED" || (e.ErrorMessage != null && e.ErrorMessage.Contains("SHIFT_LOCKED")))
                && (e.EntityId == orderId || e.PayloadJson.Contains(orderId)))
            .OrderByDescending(e => e.CreatedAt)
            .ToListAsync();
        var paymentEvent = lockedEvents.FirstOrDefault(e => e.EntityType == "POS_PAYMENT");
        var ownerId = paymentEvent?.OperatorId;
        if (string.IsNullOrWhiteSpace(ownerId) && paymentEvent != null)
        {
            var payment = await _dbContext.PosPayments.FirstOrDefaultAsync(p => p.Id == paymentEvent.EntityId);
            ownerId = payment?.ProcessedById;
        }
        ownerId ??= order.ServerStaffId ?? order.CreatedBy;
        if (string.IsNullOrWhiteSpace(ownerId) || !string.Equals(ownerId, operatorId, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("This failed payment belongs to another POS operator. Sign in as the original operator to recover it.");

        // The cloud recovery flow has already verified rollover, night-audit,
        // and the previous shift approval. Allow this controlled path to move
        // the still-unsynced local transaction onto that recovered business
        // date; ordinary manual rebinding remains same-date only.
        await RebindOrderToOpenSessionAsync(
            orderId,
            targetSessionId,
            triggerSync: false,
            allowBusinessDateRecovery: true);

        var relatedEvents = await _dbContext.SyncEvents
            .Where(e => e.Status != "SYNCED" && (e.EntityId == orderId || e.PayloadJson.Contains(orderId)))
            .ToListAsync();

        foreach (var syncEvent in relatedEvents)
        {
            syncEvent.SessionId = targetSessionId;
            syncEvent.Status = "PENDING";
            syncEvent.AttemptCount = 0;
            syncEvent.LastAttemptAt = null;
            syncEvent.ErrorCode = null;
            syncEvent.ErrorMessage = null;
        }

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return relatedEvents.Count > 0;
    }

    private static void ReplaceSessionIds(JsonNode? node, string sessionId)
    {
        if (node is JsonObject obj)
        {
            foreach (var property in obj.ToList())
            {
                if (property.Key.Equals("SessionId", StringComparison.OrdinalIgnoreCase) ||
                    property.Key.Equals("PosSessionId", StringComparison.OrdinalIgnoreCase))
                {
                    obj[property.Key] = sessionId;
                }
                else
                {
                    ReplaceSessionIds(property.Value, sessionId);
                }
            }
        }
        else if (node is JsonArray array)
        {
            foreach (var item in array) ReplaceSessionIds(item, sessionId);
        }
    }

    private static void ReplaceBusinessDates(JsonNode? node, DateTime recoveredDate)
    {
        if (node is JsonObject obj)
        {
            foreach (var property in obj.ToList())
            {
                if (property.Key.Equals("BusinessDate", StringComparison.OrdinalIgnoreCase))
                {
                    obj[property.Key] = recoveredDate.ToString("O");
                }
                else
                {
                    ReplaceBusinessDates(property.Value, recoveredDate);
                }
            }
        }
        else if (node is JsonArray array)
        {
            foreach (var item in array) ReplaceBusinessDates(item, recoveredDate);
        }
    }

    /// <summary>
    /// Validates that a folio can receive a POS room charge:
    /// - Folio must exist and belong to the correct property
    /// - Folio must be OPEN (not closed or voided)
    /// - Linked reservation must be CHECKED_IN
    /// Called inside PayOrderAsync before any DB mutation to enforce the guard.
    /// </summary>
    private async Task AssertFolioValidForPosChargeAsync(string folioId, string propertyId)
    {
        var folio = await _dbContext.Folios.FindAsync(folioId);
        if (folio == null)
            throw new InvalidOperationException("Guest folio not found. Please search for the guest again.");

        if (!string.Equals(folio.PropertyId, propertyId, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The selected folio does not belong to this property.");

        if (string.Equals(folio.Status, "CLOSED", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(folio.Status, "VOID", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The guest folio is closed and cannot accept new charges.");

        if (!string.IsNullOrEmpty(folio.ReservationId))
        {
            var reservation = await _dbContext.Reservations.FindAsync(folio.ReservationId);
            if (reservation == null)
                throw new InvalidOperationException("The reservation linked to this folio was not found.");
            if (!string.Equals(reservation.Status, "CHECKED_IN", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException(
                    $"Guest is no longer checked in (status: {reservation.Status}). Cannot post room charge.");
        }
    }

    /// <summary>
    /// Returns all CHECKED_IN guests for the property, optionally filtered by guest name
    /// or room number. Used by the POS cashier to search for a guest at settlement time.
    /// </summary>
    public async Task<List<object>> GetInHouseGuestsAsync(string propertyId, string? query = null)
    {
        // Use the property's operational date as the local source of truth.
        // The desktop may be used while the terminal clock is still on the
        // previous calendar day during/after Night Audit.
        var property = await _dbContext.Properties
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == propertyId);
        var businessDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;

        var reservations = await _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.Folio)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .Where(r => r.PropertyId == propertyId
                && r.Status == "CHECKED_IN"
                // Only surface guests whose stay covers the current hotel
                // business date. This prevents an old cached reservation from
                // being selected for today's complimentary breakfast.
                && r.CheckInDate.Date <= businessDate
                // A guest checking out on the current business date still
                // consumed the prior night's stay and is eligible for the
                // current morning's breakfast.
                && r.CheckOutDate.Date >= businessDate)
            .OrderBy(r => r.Guest != null ? r.Guest.LastName : "")
            .ToListAsync();

        if (!string.IsNullOrWhiteSpace(query))
        {
            var q = query.Trim().ToLowerInvariant();
            reservations = reservations.Where(r =>
                (r.Guest != null &&
                    ($"{r.Guest.FirstName} {r.Guest.LastName}").ToLowerInvariant().Contains(q)) ||
                r.Rooms.Any(rr => rr.Room != null &&
                    rr.Room.Number.ToLowerInvariant().Contains(q))
            ).ToList();
        }

        return reservations.Select(r =>
        {
            var room = r.Rooms.FirstOrDefault()?.Room;
            return (object)new
            {
                reservationId = r.Id,
                guestId = r.GuestId,
                folioId = r.Folio?.Id,
                // Keep the signed folio position for POS display:
                // positive = amount due (debit), negative = guest credit.
                folioBalance = r.Folio?.CheckoutBalance ?? 0m,
                outstandingBalance = r.Folio?.OutstandingBalance ?? 0m,
                availableCredit = r.Folio?.AvailableCredit ?? 0m,
                currency = r.Folio?.Currency ?? "NGN",
                guestName = r.Guest != null
                    ? $"{r.Guest.FirstName} {r.Guest.LastName}".Trim()
                    : "Unknown Guest",
                roomNumber = room?.Number ?? "–",
                checkIn = r.CheckInDate,
                checkOut = r.CheckOutDate,
                isVip = r.Guest?.IsVip ?? false
            };
        }).ToList();
    }

    public async Task<object> GetBreakfastEntitlementAsync(string reservationId, string roomNumber)
    {
        var reservation = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null || !string.Equals(reservation.Status, "CHECKED_IN", StringComparison.OrdinalIgnoreCase))
        {
            return new { eligible = false, reasonMessage = "No active checked-in reservation found." };
        }

        var localProperty = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == reservation.PropertyId);
        var businessDate = localProperty?.BusinessDate.Date ?? DateTime.UtcNow.Date;
        var auditedBreakfastRows = await _dbContext.BreakfastEligibilitySnapshots
            .Where(s => s.PropertyId == reservation.PropertyId
                && s.RedeemableBusinessDate.Date == businessDate)
            .ToListAsync();
        if (localProperty?.BreakfastEligibilitySnapshotDate?.Date == businessDate)
        {
            var auditedGuest = auditedBreakfastRows.FirstOrDefault(s => s.ReservationId == reservationId
                && (string.IsNullOrWhiteSpace(roomNumber) || s.RoomNumber == roomNumber));
            if (auditedGuest == null || !string.Equals(auditedGuest.Status, "ELIGIBLE", StringComparison.OrdinalIgnoreCase))
            {
                return new { eligible = false, reasonMessage = auditedGuest?.Reason ?? "Guest was not included in the completed Night Audit breakfast eligibility list." };
            }

            var auditedRedeemed = await _dbContext.BreakfastRedemptions
                .Where(r => r.ReservationId == reservationId && r.BusinessDate.Date == businessDate)
                .SumAsync(r => (int?)r.CoversRedeemed) ?? 0;
            var auditedMax = Math.Max(1, auditedGuest.MaxCoversAllowed);
            var auditedRemaining = Math.Max(0, auditedMax - auditedRedeemed);
            return new
            {
                eligible = auditedRemaining > 0,
                maxCoversAllowed = auditedMax,
                coversAlreadyRedeemed = auditedRedeemed,
                remainingCovers = auditedRemaining,
                reasonMessage = auditedRemaining > 0 ? null : "All complimentary breakfast covers for this stay have already been redeemed today."
            };
        }

        string? ratePlanId = reservation.RatePlanId;
        if (string.IsNullOrEmpty(ratePlanId) && !string.IsNullOrEmpty(reservation.CorporateAccountId))
        {
            var corporate = await _dbContext.CorporateAccounts.FirstOrDefaultAsync(c => c.Id == reservation.CorporateAccountId);
            ratePlanId = corporate?.RatePlanId;
        }
        if (!string.IsNullOrEmpty(ratePlanId) && !string.IsNullOrEmpty(reservation.CorporateAccountId))
        {
            var ratePlan = await _dbContext.RatePlans.FirstOrDefaultAsync(rp => rp.Id == ratePlanId);
            if (ratePlan != null && !ratePlan.IncludeFoodAllocation)
                return new { eligible = false, reasonMessage = "Breakfast is excluded under this corporate rate agreement." };
        }

        var activeRoom = reservation.Rooms.FirstOrDefault(r => r.Status == "ACTIVE") ?? reservation.Rooms.FirstOrDefault();
        var discounted = activeRoom != null && (!string.IsNullOrEmpty(activeRoom.DiscountType)
            || (activeRoom.DiscountAmount ?? 0m) > 0m || (activeRoom.DiscountPercent ?? 0m) > 0m);
        if (discounted)
        {
            var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == reservation.PropertyId);
            var allowed = false;
            if (!string.IsNullOrWhiteSpace(property?.RateBreakdownJson))
            {
                try
                {
                    using var doc = JsonDocument.Parse(property.RateBreakdownJson);
                    allowed = doc.RootElement.TryGetProperty("allowComplimentaryFoodOnDiscountedRooms", out var value) && value.GetBoolean();
                }
                catch (JsonException) { return new { eligible = false, reasonMessage = "Room-rate configuration is unavailable. Sync the terminal before redeeming breakfast." }; }
            }
            if (!allowed) return new { eligible = false, reasonMessage = "Breakfast is suppressed for this discounted room rate." };
        }

        var redeemed = await _dbContext.BreakfastRedemptions
            .Where(r => r.ReservationId == reservationId && r.BusinessDate.Date == businessDate)
            .SumAsync(r => (int?)r.CoversRedeemed) ?? 0;
        var max = Math.Max(1, reservation.Adults);
        var remaining = Math.Max(0, max - redeemed);
        return new
        {
            eligible = remaining > 0,
            maxCoversAllowed = max,
            coversAlreadyRedeemed = redeemed,
            remainingCovers = remaining,
            reasonMessage = remaining > 0 ? null : "All breakfast covers for this stay have already been redeemed today."
        };
    }

    public async Task<object> GetBreakfastEntitlementsAsync(string propertyId)
    {
        var property = await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == propertyId);
        if (property == null) throw new InvalidOperationException("Property is not available offline.");
        var businessDate = property.BusinessDate.Date;
        if (!property.BreakfastEligibilitySnapshotDate.HasValue || property.BreakfastEligibilitySnapshotDate.Value.Date != businessDate)
        {
            return new { available = false, reason = "Night Audit has not completed the breakfast eligibility snapshot for the current business date.", businessDate = businessDate.ToString("yyyy-MM-dd"), auditedBusinessDate = (string?)null, rows = new List<object>() };
        }

        var snapshots = await _dbContext.BreakfastEligibilitySnapshots.AsNoTracking()
            .Where(s => s.PropertyId == propertyId && s.RedeemableBusinessDate.Date == businessDate && s.Status == "ELIGIBLE")
            .OrderBy(s => s.RoomNumber).ThenBy(s => s.GuestName)
            .ToListAsync();
        var reservationIds = snapshots.Select(s => s.ReservationId).Distinct().ToList();
        var redemptions = await _dbContext.BreakfastRedemptions.AsNoTracking()
            .Where(r => r.PropertyId == propertyId && r.BusinessDate.Date == businessDate && reservationIds.Contains(r.ReservationId))
            .ToListAsync();
        var redeemedByReservation = redemptions.GroupBy(r => r.ReservationId).ToDictionary(g => g.Key, g => g.Sum(r => r.CoversRedeemed));
        var rows = snapshots.Select(snapshot =>
        {
            var redeemed = redeemedByReservation.TryGetValue(snapshot.ReservationId, out var value) ? value : 0;
            return new
            {
                reservationId = snapshot.ReservationId,
                roomNumber = snapshot.RoomNumber,
                guestName = snapshot.GuestName,
                maxCoversAllowed = snapshot.MaxCoversAllowed,
                coversRedeemed = redeemed,
                remainingCovers = Math.Max(0, snapshot.MaxCoversAllowed - redeemed),
            };
        }).Where(row => row.remainingCovers > 0).Cast<object>().ToList();

        var propertyName = property.Name;
        var auditedDate = snapshots.FirstOrDefault()?.BusinessDate.ToString("yyyy-MM-dd");
        return new { available = true, propertyId, propertyName, businessDate = businessDate.ToString("yyyy-MM-dd"), auditedBusinessDate = auditedDate, rows };
    }

    public async Task<object> RedeemBreakfastAsync(string propertyId, string reservationId, string roomNumber, int covers, string? menuItemId, string menuItemName, string operationId, string deviceId, string outletId, string sessionId, string userId)
    {
        if (string.IsNullOrWhiteSpace(operationId)) throw new InvalidOperationException("A stable breakfast redemption reference is required.");
        if (covers < 1) throw new InvalidOperationException("At least one breakfast cover is required.");
        if (string.IsNullOrWhiteSpace(menuItemName)) throw new InvalidOperationException("Select the breakfast item served today.");

        var outlet = await _dbContext.PosOutlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == outletId && o.PropertyId == propertyId);
        // Cloud outlets expose both the operational type (RESTAURANT) and the
        // terminal family (RESTAURANT_POS). Older offline snapshots only
        // persisted the operational type, so accept both equivalent values.
        var isRestaurantOutlet = outlet != null &&
            (string.Equals(outlet.Type?.Trim(), "RESTAURANT_POS", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(outlet.Type?.Trim(), "RESTAURANT", StringComparison.OrdinalIgnoreCase));
        if (outlet == null || !outlet.IsActive || !isRestaurantOutlet)
            throw new InvalidOperationException("Breakfast service is available only on an active Restaurant POS outlet.");

        var property = await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == propertyId)
            ?? throw new InvalidOperationException("Property is not available offline.");
        var businessDate = property.BusinessDate.Date;
        if (property.BreakfastEligibilitySnapshotDate?.Date != businessDate)
            throw new InvalidOperationException("Breakfast service is unavailable until Night Audit publishes today's entitlement list.");

        var existing = await _dbContext.BreakfastRedemptions.FirstOrDefaultAsync(r => r.OperationId == operationId);
        if (existing != null) return new { redemption = existing, alreadyRecorded = true, businessDate = businessDate.ToString("yyyy-MM-dd") };

        var snapshot = await _dbContext.BreakfastEligibilitySnapshots.AsNoTracking().FirstOrDefaultAsync(s =>
            s.PropertyId == propertyId && s.ReservationId == reservationId && s.RedeemableBusinessDate.Date == businessDate && s.Status == "ELIGIBLE" && (string.IsNullOrWhiteSpace(roomNumber) || s.RoomNumber == roomNumber));
        if (snapshot == null) throw new InvalidOperationException("This checked-in guest is not on the audited breakfast list.");

        var redeemed = await _dbContext.BreakfastRedemptions.Where(r => r.PropertyId == propertyId && r.ReservationId == reservationId && r.BusinessDate.Date == businessDate).SumAsync(r => (int?)r.CoversRedeemed) ?? 0;
        var remaining = Math.Max(0, snapshot.MaxCoversAllowed - redeemed);
        if (covers > remaining) throw new InvalidOperationException($"Only {remaining} breakfast cover(s) remain for this guest today.");

        var redemption = new LocalBreakfastRedemption { Id = Guid.NewGuid().ToString(), PropertyId = propertyId, ReservationId = reservationId, RoomNumber = snapshot.RoomNumber, BusinessDate = businessDate, CoversRedeemed = covers, Method = "POS_TICKET", ServerStaffId = userId, MenuItemId = menuItemId, MenuItemName = menuItemName.Trim(), OperationId = operationId, CreatedAt = DateTime.UtcNow };
        _dbContext.BreakfastRedemptions.Add(redemption);
        AppendSyncEvent("BREAKFAST_REDEMPTION", redemption.Id, "BREAKFAST_REDEEMED", new { redemption, PropertyId = propertyId, ReservationId = reservationId, RoomNumber = snapshot.RoomNumber, CoversRedeemed = covers, MenuItemId = menuItemId, MenuItemName = menuItemName.Trim(), BusinessDate = businessDate, OperationId = operationId }, deviceId, outletId, sessionId, userId);
        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return new { redemption, alreadyRecorded = false, businessDate = businessDate.ToString("yyyy-MM-dd") };
    }

    public async Task<LocalReservation> CreateReservationAsync(LocalReservation reservation, string userId, string deviceId, bool isWalkIn = false)
    {
        await AssertNightAuditAllowsAsync(reservation.PropertyId);
        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == reservation.PropertyId);
        // Never block offline front-desk operations if BusinessDate has not been
        // initialized yet or if a background sync advanced LocalProperty while
        // the operator already had the form open. Cloud reconciliation owns
        // authoritative business-date correction when the outbox syncs.
        var businessDate = (property != null && property.BusinessDate > new DateTime(2000, 1, 1))
            ? property.BusinessDate.Date
            : DateTime.UtcNow.Date;

        reservation.CheckInDate = reservation.CheckInDate == default
            ? businessDate
            : reservation.CheckInDate.Date;

        reservation.CheckOutDate = reservation.CheckOutDate == default
            ? reservation.CheckInDate.AddDays(1)
            : reservation.CheckOutDate.Date;

        if (isWalkIn && reservation.CheckInDate > businessDate && reservation.CheckOutDate > reservation.CheckInDate)
        {
            var stayNights = Math.Max(1, (reservation.CheckOutDate - reservation.CheckInDate).Days);
            reservation.CheckInDate = businessDate;
            reservation.CheckOutDate = businessDate.AddDays(stayNights);
        }
        else if (!isWalkIn && reservation.CheckInDate <= businessDate && reservation.CheckOutDate > reservation.CheckInDate)
        {
            // New reservations are future bookings. Keep walk-ins on the active
            // business date, but never create a non-walk-in arrival for today or
            // an earlier cached date while operating offline.
            var stayNights = Math.Max(1, (reservation.CheckOutDate - reservation.CheckInDate).Days);
            reservation.CheckInDate = businessDate.AddDays(1);
            reservation.CheckOutDate = reservation.CheckInDate.AddDays(stayNights);
        }

        foreach (var assignedRoom in reservation.Rooms)
        {
            assignedRoom.CheckInDate = reservation.CheckInDate;
            assignedRoom.CheckOutDate = reservation.CheckOutDate;
        }

        reservation.IsDirty = true;

        // Ensure a confirmation number exists
        if (string.IsNullOrEmpty(reservation.ConfirmationNumber))
        {
            reservation.ConfirmationNumber = "RES-" + DateTime.UtcNow.Ticks.ToString().Substring(10) + "-" + new Random().Next(100, 999);
        }

        if (!string.IsNullOrWhiteSpace(reservation.CorporateAccountId))
        {
            var corporateAccount = await _dbContext.CorporateAccounts.FirstOrDefaultAsync(c => c.Id == reservation.CorporateAccountId);
            if (corporateAccount == null || corporateAccount.PropertyId != reservation.PropertyId)
                throw new InvalidOperationException("Corporate account not found for this property.");
            if (!corporateAccount.IsActive)
                throw new InvalidOperationException("This corporate account is inactive and cannot be used for new reservations.");
        }

        // Calculate Pricing if RoomType is provided
        decimal baseRate = 0;
        string currency = "NGN";
        if (!string.IsNullOrEmpty(reservation.RoomTypeId))
        {
            var roomType = await _dbContext.RoomTypes.FirstOrDefaultAsync(rt => rt.Id == reservation.RoomTypeId);
            if (roomType != null)
            {
                baseRate = roomType.BasePrice;
                if (!string.IsNullOrEmpty(roomType.Currency)) currency = roomType.Currency;
                
                string? ratePlanId = null;
                if (!string.IsNullOrEmpty(reservation.CorporateAccountId))
                {
                    var ca = await _dbContext.CorporateAccounts.FirstOrDefaultAsync(c => c.Id == reservation.CorporateAccountId);
                    if (ca == null || ca.PropertyId != reservation.PropertyId)
                        throw new InvalidOperationException("Corporate account not found for this property.");
                    if (!ca.IsActive)
                        throw new InvalidOperationException("This corporate account is inactive and cannot be used for new reservations.");
                    if (ca != null && !string.IsNullOrEmpty(ca.RatePlanId))
                    {
                        ratePlanId = ca.RatePlanId;
                    }
                }
                
                if (string.IsNullOrEmpty(ratePlanId))
                {
                    var propertyRatePlan = await _dbContext.RatePlans.FirstOrDefaultAsync(rp => rp.PropertyId == reservation.PropertyId && rp.IsActive);
                    if (propertyRatePlan != null) ratePlanId = propertyRatePlan.Id;
                }
                
                if (!string.IsNullOrEmpty(ratePlanId))
                {
                    var rate = await _dbContext.Rates.FirstOrDefaultAsync(r => r.RatePlanId == ratePlanId && r.RoomTypeId == reservation.RoomTypeId);
                    if (rate != null)
                    {
                        baseRate = rate.Amount;
                        currency = rate.Currency;
                    }
                }
            }
        }

        if (reservation.CheckOutDate <= reservation.CheckInDate)
            throw new InvalidOperationException("Check-out must be after check-in.");

        if (!string.IsNullOrEmpty(reservation.RoomId))
        {
            var roomAlreadyReserved = await _dbContext.Reservations
                .Where(r => r.PropertyId == reservation.PropertyId
                         && r.Id != reservation.Id
                         && r.Status != "CANCELLED"
                         && r.Status != "NO_SHOW"
                         && r.Status != "CHECKED_OUT")  // checked-out rooms are free to rebook
                .AnyAsync(r => r.Rooms.Any(rr => rr.RoomId == reservation.RoomId &&
                    rr.Status == "ACTIVE" &&
                    rr.CheckInDate < reservation.CheckOutDate &&
                    rr.CheckOutDate > reservation.CheckInDate));
            if (roomAlreadyReserved)
                throw new InvalidOperationException("The selected room is already reserved for the requested dates.");
        }

        int nights = (int)Math.Ceiling((reservation.CheckOutDate - reservation.CheckInDate).TotalDays);
        decimal totalAmount = baseRate * nights;

        reservation.Currency = currency;

        if (reservation.Guest != null && _dbContext.Entry(reservation.Guest).State == EntityState.Detached)
        {
            _dbContext.Guests.Add(reservation.Guest);
        }

        _dbContext.Reservations.Add(reservation);

        // Create Folio
        var folioId = Guid.NewGuid().ToString();
        var folio = !string.IsNullOrEmpty(reservation.CorporateAccountId)
            ? await _dbContext.Folios.FirstOrDefaultAsync(f => f.CorporateAccountId == reservation.CorporateAccountId && f.Type == "CITY_LEDGER" && f.Status == "OPEN")
            : null;
        folio ??= new LocalFolio
        {
            Id = folioId,
            PropertyId = reservation.PropertyId,
            // Corporate/city-ledger folios are not reservation folios. Keep
            // ReservationId null rather than using an empty-string sentinel,
            // because ReservationId has a unique index in the local database.
            ReservationId = string.IsNullOrEmpty(reservation.CorporateAccountId) ? reservation.Id : null,
            Reservation = string.IsNullOrEmpty(reservation.CorporateAccountId) ? reservation : null,
            CorporateAccountId = reservation.CorporateAccountId,
            Type = string.IsNullOrEmpty(reservation.CorporateAccountId) ? "ROOM" : "CITY_LEDGER",
            Status = "OPEN",
            TotalCharges = 0,
            TotalPayments = 0,
            Currency = currency,
            IsDirty = true, // Force sync down to grab real ID later, or cloud matches by reservation? Actually, cloud API creates the folio, so this local one will get overwritten/merged on next pull. We just need it for UI.
        };

        // Initialize empty Transactions JSON since we no longer post upfront room charges
        folio.TransactionsJson = JsonSerializer.Serialize(new { items = new List<object>(), payments = new List<object>() });
        
        if (folio.Id == folioId) _dbContext.Folios.Add(folio);
        if (string.IsNullOrEmpty(reservation.CorporateAccountId)) reservation.Folio = folio;
        
        // Bundle the mutation with an immutable OutboxEvent
        var outboxEvent = new LocalOutboxEvent
        {
            PropertyId = reservation.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservation.Id,
            AggregateVersion = reservation.Version,
            EventType = "CREATE",
            PayloadJson = JsonSerializer.Serialize(new
            {
                PropertyId = reservation.PropertyId,
                FolioId = folio.Id,
                GuestId = reservation.GuestId,
                Guest = reservation.Guest == null ? null : new
                {
                    reservation.Guest.Id,
                    reservation.Guest.OrganizationId,
                    reservation.Guest.FirstName,
                    reservation.Guest.LastName,
                    reservation.Guest.Email,
                    reservation.Guest.Phone,
                    reservation.Guest.Gender
                },
                RoomId = reservation.RoomId,
                RoomNumber = reservation.RoomNumber,
                RoomTypeId = reservation.RoomTypeId,
                // The server must preserve this identity because subsequent
                // offline discount events target the ReservationRoom ID.
                ReservationRoomId = reservation.Rooms.FirstOrDefault()?.Id,
                CheckInDate = reservation.CheckInDate,
                CheckOutDate = reservation.CheckOutDate,
                Adults = reservation.Adults,
                Children = reservation.Children,
                SpecialRequests = reservation.SpecialRequests,
                CorporateAccountId = reservation.CorporateAccountId,
                Status = reservation.Status,
                Source = reservation.Source,
                IsWalkIn = isWalkIn,
                ClientBusinessDate = businessDate.ToString("yyyy-MM-dd"),
                DepositRequired = reservation.DepositRequired,
                DepositPaid = reservation.DepositPaid,
                // Discount fields — only included when a discount is being applied
                DiscountType = reservation.Rooms.FirstOrDefault()?.DiscountType,
                DiscountValue = (reservation.Rooms.FirstOrDefault()?.DiscountType == "FIXED_AMOUNT" || reservation.Rooms.FirstOrDefault()?.DiscountType == "COMPLIMENTARY")
                    ? reservation.Rooms.FirstOrDefault()?.DiscountAmount
                    : reservation.Rooms.FirstOrDefault()?.DiscountPercent,
                DiscountReason = reservation.Rooms.FirstOrDefault()?.DiscountReason,
                DiscountApprovingManagerId = reservation.Rooms.FirstOrDefault()?.DiscountApprovingManagerId,
                BeneficiaryType = reservation.ConcessionBeneficiaryType ?? "GUEST",
                BeneficiaryStaffId = reservation.ConcessionBeneficiaryStaffId,
                BeneficiaryGuestId = reservation.GuestId,
                AcknowledgedByStaffId = reservation.ConcessionAcknowledgedByStaffId,
                SettlementType = reservation.ConcessionSettlementType ?? "DUTY_MANAGER",
            })
        };
        
        _dbContext.OutboxEvents.Add(outboxEvent);
        
        if (!string.IsNullOrEmpty(reservation.RoomId) && reservation.Status == "CONFIRMED")
        {
            if (reservation.CheckInDate.Date == businessDate)
            {
                var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == reservation.RoomId);
                if (room != null && room.Status is "AVAILABLE" or "CLEAN" or "INSPECTED")
                {
                    room.Status = "RESERVED";
                    room.UpdatedAt = DateTime.UtcNow;
                }
            }
        }
        else if (!string.IsNullOrEmpty(reservation.RoomId) && reservation.Status == "CHECKED_IN")
        {
            var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == reservation.RoomId);
            if (room != null && room.Status != "OCCUPIED")
            {
                room.Status = "OCCUPIED";
                room.UpdatedAt = DateTime.UtcNow;
            }
        }
        
        // This transaction ensures the local DB and the Sync Queue are atomically updated
        await _dbContext.SaveChangesAsync();
        
        return reservation;
    }

    /// <summary>
    /// Creates a payer-led party completely offline. The member reservations,
    /// their folios, the billing relationship, and one composite outbox event
    /// commit in a single SQLite transaction. This prevents a partially
    /// created party if the terminal loses power between members.
    /// </summary>
    public async Task<(LocalReservationParty Party, List<LocalReservation> Reservations)> CreateReservationPartyAsync(
        LocalReservationParty party,
        IReadOnlyList<LocalReservation> reservations,
        string userId,
        string deviceId)
    {
        if (reservations.Count < 2 || reservations.Count > 20)
            throw new InvalidOperationException("A payer-led party must contain between 2 and 20 reservations.");
        if (string.IsNullOrWhiteSpace(party.PayerGuestId))
            throw new InvalidOperationException("A payer guest is required.");
        if (reservations.Any(r => r.PropertyId != party.PropertyId))
            throw new InvalidOperationException("All party reservations must belong to the same property.");
        if (reservations.Select(r => r.GuestId).Distinct(StringComparer.OrdinalIgnoreCase).Count() != reservations.Count)
            throw new InvalidOperationException("Each party reservation must have a different guest.");
        if (!string.Equals(reservations[0].GuestId, party.PayerGuestId, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The first reservation must belong to the payer guest.");
        var guestIds = reservations.Select(r => r.GuestId).Where(id => !string.IsNullOrWhiteSpace(id)).Cast<string>().ToList();
        var cachedGuestCount = await _dbContext.Guests.CountAsync(g => guestIds.Contains(g.Id) && g.PropertyId == party.PropertyId);
        if (cachedGuestCount != guestIds.Count)
            throw new InvalidOperationException("Every party member must have a guest profile available on this terminal.");

        party.Reference = string.IsNullOrWhiteSpace(party.Reference)
            ? $"PTY-{DateTime.UtcNow:yyyyMMddHHmmss}-{Random.Shared.Next(100, 999)}"
            : party.Reference.Trim();
        party.CreatedBy ??= userId;
        party.UpdatedAt = DateTime.UtcNow;

        await using var transaction = await _dbContext.Database.BeginTransactionAsync();
        try
        {
            foreach (var reservation in reservations)
            {
                await CreateReservationAsync(reservation, userId, deviceId);
            }

            party.PayerReservationId = reservations[0].Id;
            foreach (var (reservation, index) in reservations.Select((value, index) => (value, index)))
            {
                reservation.PartyId = party.Id;
                reservation.PartyRole = index == 0 ? "PAYER" : "MEMBER";
                reservation.UpdatedAt = DateTime.UtcNow;
            }
            var payerFolioId = reservations[0].Folio?.Id;
            if (!string.IsNullOrWhiteSpace(payerFolioId))
            {
                foreach (var reservation in reservations.Skip(1))
                {
                    if (reservation.Folio != null) reservation.Folio.BillingFolioId = payerFolioId;
                }
            }

            // Replace the individual reservation-create events with one
            // composite event. Cloud reconciliation can then create the party
            // and all reservations atomically and idempotently.
            var individualEvents = await _dbContext.OutboxEvents
                .Where(e => e.AggregateType == "RESERVATION" && reservations.Select(r => r.Id).Contains(e.AggregateId) && e.EventType == "CREATE")
                .ToListAsync();
            _dbContext.OutboxEvents.RemoveRange(individualEvents);

            _dbContext.ReservationParties.Add(party);
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                PropertyId = party.PropertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "RESERVATION_PARTY",
                AggregateId = party.Id,
                AggregateVersion = 1,
                EventType = "CREATE_PARTY",
                IdempotencyKey = $"reservation-party-create:{party.Id}",
                PayloadJson = JsonSerializer.Serialize(new
                {
                    partyId = party.Id,
                    propertyId = party.PropertyId,
                    reference = party.Reference,
                    payerGuestId = party.PayerGuestId,
                    source = reservations.FirstOrDefault()?.Source ?? "WALK_IN",
                    payerReservationId = party.PayerReservationId,
                    billingMode = party.BillingMode,
                    reservations = reservations.Select(reservation => new
                    {
                        reservationId = reservation.Id,
                        reservation.PartyRole,
                        propertyId = reservation.PropertyId,
                        guestId = reservation.GuestId,
                        folioId = reservation.Folio?.Id,
                        reservationRoomId = reservation.Rooms.FirstOrDefault()?.Id,
                        roomId = reservation.RoomId,
                        roomNumber = reservation.RoomNumber,
                        roomTypeId = reservation.RoomTypeId,
                        checkIn = reservation.CheckInDate,
                        checkOut = reservation.CheckOutDate,
                        adults = reservation.Adults,
                        children = reservation.Children,
                        status = reservation.Status,
                        source = reservation.Source,
                        currency = reservation.Currency,
                        confirmationNumber = reservation.ConfirmationNumber,
                        adjustmentType = reservation.Rooms.FirstOrDefault()?.DiscountType == "PERCENTAGE" ? "DISCOUNT_PERCENTAGE" : reservation.Rooms.FirstOrDefault()?.DiscountType == "FIXED_AMOUNT" ? "DISCOUNT_FIXED" : null,
                        adjustmentValue = reservation.Rooms.FirstOrDefault()?.DiscountType == "PERCENTAGE" ? reservation.Rooms.FirstOrDefault()?.DiscountPercent : reservation.Rooms.FirstOrDefault()?.DiscountAmount,
                        adjustmentReason = reservation.Rooms.FirstOrDefault()?.DiscountReason,
                        acknowledgedByStaffId = reservation.Rooms.FirstOrDefault()?.DiscountApprovingManagerId,
                        guest = reservation.Guest == null ? null : new
                        {
                            reservation.Guest.Id,
                            reservation.Guest.OrganizationId,
                            reservation.Guest.FirstName,
                            reservation.Guest.LastName,
                            reservation.Guest.Email,
                            reservation.Guest.Phone,
                            reservation.Guest.Gender,
                        },
                    }),
                }),
            });
            await _dbContext.SaveChangesAsync();
            await transaction.CommitAsync();
            return (party, reservations.ToList());
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    public async Task<List<LocalOutboxEvent>> GetOutboxEventsAsync()
    {
        var events = await _dbContext.OutboxEvents
            .OrderByDescending(e => e.CreatedAt)
            .ToListAsync();
            
        // Strip sensitive payloads before sending to the UI
        foreach(var evt in events)
        {
            evt.PayloadJson = "{}";
        }
        
        return events;
    }

    private static bool IsNotificationVisibleToOperator(LocalOfflineNotification notification, string? operatorId)
    {
        if (!string.Equals(notification.NotificationType, "POS_SYNC_RECOVERY_REQUIRED", StringComparison.OrdinalIgnoreCase))
            return true;
        if (string.IsNullOrWhiteSpace(operatorId)) return false;
        try
        {
            var metadata = JsonNode.Parse(notification.MetadataJson)?.AsObject();
            var ownerId = metadata?["operatorId"]?.ToString();
            // Fail closed for legacy recovery alerts that cannot be attributed
            // to a specific operator. They must never be shown property-wide.
            return !string.IsNullOrWhiteSpace(ownerId)
                && string.Equals(ownerId, operatorId, StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    public async Task<List<LocalOfflineNotification>> GetOfflineBookingNotificationsAsync(string propertyId, string? operatorId = null)
    {
        await OfflineNotificationStore.Gate.WaitAsync();
        try
        {
            var metadata = await _dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton");
            if (metadata == null) return new List<LocalOfflineNotification>();
            var notifications = string.IsNullOrWhiteSpace(metadata.OfflineNotificationsJson)
                ? new List<LocalOfflineNotification>()
                : JsonSerializer.Deserialize<List<LocalOfflineNotification>>(metadata.OfflineNotificationsJson) ?? new List<LocalOfflineNotification>();

            // Materialize locally-generated recovery alerts so an error that
            // happened before the next application start is still shown once
            // after the operator logs in.
            var lockedEvents = await _dbContext.SyncEvents
                .Where(e => e.Status != "SYNCED" &&
                    (e.ErrorCode == "SHIFT_LOCKED" || (e.ErrorMessage != null && e.ErrorMessage.Contains("SHIFT_LOCKED"))) &&
                    (e.EntityType == "POS_ORDER" || e.EntityType == "POS_PAYMENT"))
                .OrderByDescending(e => e.CreatedAt)
                .ToListAsync();
            foreach (var syncEvent in lockedEvents)
            {
                var orderId = syncEvent.EntityType == "POS_ORDER" ? syncEvent.EntityId : null;
                if (string.IsNullOrWhiteSpace(orderId))
                {
                    try
                    {
                        var payload = JsonNode.Parse(syncEvent.PayloadJson)?.AsObject();
                        orderId = payload?["OrderId"]?.ToString() ?? payload?["orderId"]?.ToString();
                    }
                    catch (Exception) { }
                }
                if (string.IsNullOrWhiteSpace(orderId) && syncEvent.EntityType == "POS_PAYMENT")
                    orderId = (await _dbContext.PosPayments.FirstOrDefaultAsync(p => p.Id == syncEvent.EntityId))?.OrderId;
                if (string.IsNullOrWhiteSpace(orderId)) continue;

                var order = await _dbContext.PosOrders.FirstOrDefaultAsync(o => o.Id == orderId && o.PropertyId == propertyId);
                if (order == null) continue;
                var notificationId = $"pos-shift-recovery:{orderId}";
                var failedPaymentEvent = lockedEvents
                    .Where(e => e.EntityType == "POS_PAYMENT" && (e.EntityId == orderId || e.PayloadJson.Contains(orderId)))
                    .OrderByDescending(e => e.CreatedAt)
                    .FirstOrDefault();
                var ownerId = failedPaymentEvent?.OperatorId;
                if (string.IsNullOrWhiteSpace(ownerId) && failedPaymentEvent != null)
                {
                    var payment = await _dbContext.PosPayments.FirstOrDefaultAsync(p => p.Id == failedPaymentEvent.EntityId);
                    ownerId = payment?.ProcessedById;
                }
                ownerId ??= order.ServerStaffId ?? order.CreatedBy ?? syncEvent.OperatorId;
                if (string.IsNullOrWhiteSpace(ownerId)) continue;

                var existing = notifications.FirstOrDefault(n => n.Id == notificationId && n.PropertyId == propertyId);
                if (existing != null)
                {
                    // Backfill alerts created by older desktop builds, which
                    // did not persist operator ownership.
                    try
                    {
                        var existingMetadata = JsonNode.Parse(existing.MetadataJson)?.AsObject();
                        if (existingMetadata != null && string.IsNullOrWhiteSpace(existingMetadata["operatorId"]?.ToString()))
                        {
                            existingMetadata["operatorId"] = ownerId;
                            existing.MetadataJson = existingMetadata.ToJsonString();
                        }
                    }
                    catch (Exception) { }
                    continue;
                }
                notifications.Add(new LocalOfflineNotification
                {
                    Id = notificationId,
                    PropertyId = propertyId,
                    NotificationType = "POS_SYNC_RECOVERY_REQUIRED",
                    Subject = "Payment recovery in progress",
                    Body = $"Order {order.OrderNumber} is safely queued and will retry automatically after shift recovery. Do not charge the guest again.",
                    Category = "POS",
                    Priority = "NORMAL",
                    MetadataJson = JsonSerializer.Serialize(new { shiftType = "POS", recoveryType = "SHIFT_LOCKED", recoveryState = "AUTOMATIC_RETRY", orderId, orderNumber = order.OrderNumber, operationId = syncEvent.OperationId, operatorId = ownerId }),
                    CreatedAt = syncEvent.CreatedAt,
                    Acknowledged = false,
                });
            }

            // Keep the alert honest as the outbox moves through recovery. A
            // locked shift is transient; only a dead-lettered or otherwise
            // permanently rejected event requires operator action. Remove the
            // local alert once every related event has reached the cloud.
            foreach (var notification in notifications
                .Where(n => string.Equals(n.NotificationType, "POS_SYNC_RECOVERY_REQUIRED", StringComparison.OrdinalIgnoreCase))
                .ToList())
            {
                string? orderId = null;
                var orderLabel = "the affected order";
                try
                {
                    var notificationMetadata = JsonNode.Parse(notification.MetadataJson)?.AsObject();
                    orderId = notificationMetadata?["orderId"]?.ToString();
                    orderLabel = notificationMetadata?["orderNumber"]?.ToString() ?? orderLabel;
                }
                catch (Exception) { }
                if (string.IsNullOrWhiteSpace(orderId)) continue;

                var relatedEvents = await _dbContext.SyncEvents
                    .Where(e => e.Status != "SYNCED" &&
                        (e.EntityId == orderId || e.PayloadJson.Contains(orderId)))
                    .ToListAsync();
                if (relatedEvents.Count == 0)
                {
                    notifications.Remove(notification);
                    continue;
                }

                var requiresAction = relatedEvents.Any(e =>
                {
                    if (e.Status == "DEAD_LETTER") return true;
                    var hasError = !string.IsNullOrWhiteSpace(e.ErrorCode) || !string.IsNullOrWhiteSpace(e.ErrorMessage);
                    if (!hasError) return false; // Pending/processing events are still retrying.
                    var isTransientRecovery =
                        string.Equals(e.ErrorCode, "SHIFT_LOCKED", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(e.ErrorCode, "SHIFT_REOPEN_PENDING", StringComparison.OrdinalIgnoreCase) ||
                        (e.ErrorMessage?.Contains("SHIFT_LOCKED", StringComparison.OrdinalIgnoreCase) ?? false) ||
                        (e.ErrorMessage?.Contains("RETRYABLE_SHIFT_REOPEN", StringComparison.OrdinalIgnoreCase) ?? false) ||
                        (e.ErrorMessage?.Contains("RETRYABLE_CLOUD_APPROVAL", StringComparison.OrdinalIgnoreCase) ?? false);
                    return !isTransientRecovery;
                });

                try
                {
                    var notificationMetadata = JsonNode.Parse(notification.MetadataJson)?.AsObject();
                    if (notificationMetadata != null)
                    {
                        notificationMetadata["recoveryState"] = requiresAction ? "ACTION_REQUIRED" : "AUTOMATIC_RETRY";
                        notification.MetadataJson = notificationMetadata.ToJsonString();
                    }
                }
                catch (Exception) { }

                if (requiresAction)
                {
                    notification.Subject = "Payment recovery needs attention";
                    notification.Body = $"Order {orderLabel} could not be recovered automatically. Review the sync details before taking action. Do not charge the guest again.";
                    notification.Priority = "HIGH";
                }
                else
                {
                    notification.Subject = "Payment recovery in progress";
                    notification.Body = $"Order {orderLabel} is safely queued and will retry automatically after shift recovery. Do not charge the guest again.";
                    notification.Priority = "NORMAL";
                }
            }
            metadata.OfflineNotificationsJson = JsonSerializer.Serialize(notifications);
            await _dbContext.SaveChangesAsync();
            return notifications
                .Where(n => n.PropertyId == propertyId && !n.Acknowledged && IsNotificationVisibleToOperator(n, operatorId))
                .OrderByDescending(n => n.CreatedAt)
                .ToList();
        }
        catch
        {
            return new List<LocalOfflineNotification>();
        }
        finally
        {
            OfflineNotificationStore.Gate.Release();
        }
    }

    public async Task<bool> AcknowledgeOfflineBookingNotificationAsync(string propertyId, string notificationId, string? operatorId = null)
    {
        await OfflineNotificationStore.Gate.WaitAsync();
        try
        {
        var metadata = await _dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton");
        if (metadata == null || string.IsNullOrWhiteSpace(metadata.OfflineNotificationsJson)) return false;
        List<LocalOfflineNotification> notifications;
        try
        {
            notifications = JsonSerializer.Deserialize<List<LocalOfflineNotification>>(metadata.OfflineNotificationsJson) ?? new List<LocalOfflineNotification>();
        }
        catch
        {
            return false;
        }

        var notification = notifications.FirstOrDefault(n => n.PropertyId == propertyId && n.Id == notificationId);
        // Acknowledge is intentionally idempotent. Two desktop UI surfaces can
        // race while closing the same alert; an already acknowledged row is a
        // successful outcome and must not cause the alert to be replayed.
        if (notification == null) return false;
        if (!IsNotificationVisibleToOperator(notification, operatorId)) return false;

        // A sync retry can leave multiple local rows for the same cloud event.
        // Acknowledge the whole event group so the next polling cycle cannot
        // reveal another copy of the same alert.
        string? eventKey = null;
        try
        {
            using var metadataDoc = JsonDocument.Parse(notification.MetadataJson ?? "{}");
            if (metadataDoc.RootElement.ValueKind == JsonValueKind.Object)
            {
                if (metadataDoc.RootElement.TryGetProperty("idempotencyKey", out var idempotencyEl))
                    eventKey = idempotencyEl.GetString();
                if (string.IsNullOrWhiteSpace(eventKey) && metadataDoc.RootElement.TryGetProperty("incidentKey", out var incidentEl))
                    eventKey = incidentEl.GetString();
            }
        }
        catch { /* Fall back to the individual notification ID. */ }

        var grouped = notifications.Where(candidate =>
            candidate.PropertyId == propertyId &&
            (!string.IsNullOrWhiteSpace(eventKey)
                ? HasNotificationEventKey(candidate, eventKey!)
                : candidate.Id == notificationId));
        foreach (var candidate in grouped)
            candidate.Acknowledged = true;
        metadata.OfflineNotificationsJson = JsonSerializer.Serialize(notifications);
        await _dbContext.SaveChangesAsync();
        return true;
        }
        finally
        {
            OfflineNotificationStore.Gate.Release();
        }
    }

    private static bool HasNotificationEventKey(LocalOfflineNotification notification, string eventKey)
    {
        try
        {
            using var document = JsonDocument.Parse(notification.MetadataJson ?? "{}");
            if (document.RootElement.ValueKind != JsonValueKind.Object) return false;
            return (document.RootElement.TryGetProperty("idempotencyKey", out var idempotencyEl) && idempotencyEl.GetString() == eventKey)
                || (document.RootElement.TryGetProperty("incidentKey", out var incidentEl) && incidentEl.GetString() == eventKey);
        }
        catch
        {
            return false;
        }
    }

    public async Task<List<LocalSyncEvent>> GetSyncEventsAsync()
    {
        return await _dbContext.SyncEvents
            .OrderByDescending(e => e.CreatedAt)
            .Take(500)
            .ToListAsync();
    }
    
    public async Task<List<LocalReservation>> GetActiveReservationsAsync(bool includeCancelled = false)
    {
        var query = _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.CorporateAccount).ThenInclude(c => c.CorporateFolio)
            .Include(r => r.Party).ThenInclude(p => p!.Reservations).ThenInclude(member => member.Guest)
            .Include(r => r.Party).ThenInclude(p => p!.Reservations).ThenInclude(member => member.Rooms).ThenInclude(room => room.Room)
            .Include(r => r.Folio)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .Where(r => includeCancelled || r.Status != "CANCELLED");

        return await query.OrderByDescending(r => r.UpdatedAt).ToListAsync();
    }

    public async Task<LocalReservation?> GetReservationAsync(string id)
    {
        var reservation = await _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.CorporateAccount).ThenInclude(c => c.CorporateFolio)
            .Include(r => r.Party).ThenInclude(p => p!.Reservations).ThenInclude(member => member.Guest)
            .Include(r => r.Party).ThenInclude(p => p!.Reservations).ThenInclude(member => member.Rooms).ThenInclude(room => room.Room)
            .Include(r => r.Folio)
            .Include(r => r.LockCredentials)
            .Include(r => r.LockOperations)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .FirstOrDefaultAsync(r => r.Id == id);

        return reservation;
    }

    public async Task<LocalReservationParty?> GetReservationPartyAsync(string id)
    {
        return await _dbContext.ReservationParties
            .Include(p => p.Reservations).ThenInclude(r => r.Guest)
            .Include(p => p.Reservations).ThenInclude(r => r.Rooms).ThenInclude(r => r.Room)
            .Include(p => p.Reservations).ThenInclude(r => r.Folio)
            .FirstOrDefaultAsync(p => p.Id == id);
    }

    public async Task<LocalReservation> AddReservationPartyMemberAsync(LocalReservationParty party, LocalReservation reservation, string userId, string deviceId)
    {
        if (party.Status is "CLOSED" or "CANCELLED") throw new InvalidOperationException("This reservation party is closed.");
        if (party.Reservations.Any(existing => existing.GuestId == reservation.GuestId)) throw new InvalidOperationException("This guest is already linked to the party.");
        await using var transaction = await _dbContext.Database.BeginTransactionAsync();
        try
        {
            reservation.PartyId = party.Id;
            reservation.PartyRole = "MEMBER";
            await CreateReservationAsync(reservation, userId, deviceId);
            var payerFolio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == party.PayerReservationId || f.ReservationId == party.PayerReservationId);
            if (reservation.Folio != null && payerFolio != null) reservation.Folio.BillingFolioId = payerFolio.Id;
            var createEvent = await _dbContext.OutboxEvents.FirstOrDefaultAsync(e => e.AggregateType == "RESERVATION" && e.AggregateId == reservation.Id && e.EventType == "CREATE");
            if (createEvent != null) _dbContext.OutboxEvents.Remove(createEvent);
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                PropertyId = party.PropertyId, DeviceId = deviceId, OperatorId = userId,
                AggregateType = "RESERVATION_PARTY", AggregateId = party.Id, AggregateVersion = 1,
                EventType = "ADD_MEMBER", IdempotencyKey = $"reservation-party-add:{party.Id}:{reservation.Id}",
                PayloadJson = JsonSerializer.Serialize(new { partyId = party.Id, propertyId = party.PropertyId, reservationId = reservation.Id, guestId = reservation.GuestId, folioId = reservation.Folio?.Id, roomId = reservation.RoomId, roomTypeId = reservation.RoomTypeId, checkIn = reservation.CheckInDate, checkOut = reservation.CheckOutDate, adults = reservation.Adults, children = reservation.Children, confirmationNumber = reservation.ConfirmationNumber, adjustmentType = reservation.Rooms.FirstOrDefault()?.DiscountType == "PERCENTAGE" ? "DISCOUNT_PERCENTAGE" : reservation.Rooms.FirstOrDefault()?.DiscountType == "FIXED_AMOUNT" ? "DISCOUNT_FIXED" : null, adjustmentValue = reservation.Rooms.FirstOrDefault()?.DiscountType == "PERCENTAGE" ? reservation.Rooms.FirstOrDefault()?.DiscountPercent : reservation.Rooms.FirstOrDefault()?.DiscountAmount, adjustmentReason = reservation.Rooms.FirstOrDefault()?.DiscountReason, acknowledgedByStaffId = reservation.Rooms.FirstOrDefault()?.DiscountApprovingManagerId })
            });
            await _dbContext.SaveChangesAsync();
            await transaction.CommitAsync();
            return reservation;
        }
        catch { await transaction.RollbackAsync(); throw; }
    }

    public async Task<LocalProperty?> GetPropertyAsync(string id)
    {
        return await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(property => property.Id == id);
    }

    private async Task<decimal> GetUnusedGuestCreditAsync(string guestId)
    {
        var entries = await _dbContext.CityLedgerEntries
            .Where(entry => entry.GuestId == guestId && entry.Type == "REFUND_OWED" && entry.Status == "OPEN")
            .ToListAsync();

        decimal available = 0m;
        foreach (var entry in entries)
        {
            // SQLite cannot translate SUM over EF-mapped decimal columns.
            // Materialize the values and aggregate in managed code instead.
            var allocated = (await _dbContext.CityLedgerAllocations
                .Where(allocation => allocation.CreditEntryId == entry.Id && allocation.SyncStatus != "CONFLICTED")
                .Select(allocation => allocation.Amount)
                .ToListAsync())
                .Sum();
            available += Math.Max(0m, entry.Amount - allocated);
        }

        return available;
    }

    private async Task<LocalFolio?> GetCorporateFolioAsync(LocalReservation reservation)
    {
        if (string.IsNullOrWhiteSpace(reservation.CorporateAccountId)) return null;
        return await _dbContext.Folios.FirstOrDefaultAsync(f =>
            f.PropertyId == reservation.PropertyId &&
            f.CorporateAccountId == reservation.CorporateAccountId &&
            f.Type == "CITY_LEDGER" &&
            f.Status == "OPEN");
    }

    /// <summary>
    /// Shared corporate folios contain charges for many reservations. Calculate
    /// only the current reservation's un-settled activity instead of treating
    /// the whole corporate account balance as this guest's balance.
    /// </summary>
    private static decimal GetReservationCorporateBalance(LocalFolio folio, string reservationId)
    {
        try
        {
            using var document = JsonDocument.Parse(folio.TransactionsJson ?? "{}");
            if (!document.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
                return 0m;

            decimal balance = 0m;
            foreach (var item in items.EnumerateArray())
            {
                var itemReservationId = item.TryGetProperty("reservationId", out var reservationValue)
                    ? reservationValue.GetString()
                    : null;
                if (!string.Equals(itemReservationId, reservationId, StringComparison.OrdinalIgnoreCase)) continue;
                if (!item.TryGetProperty("amount", out var amountValue)) continue;
                if (amountValue.ValueKind == JsonValueKind.Number && amountValue.TryGetDecimal(out var amount)) balance += amount;
                else if (amountValue.ValueKind == JsonValueKind.String && decimal.TryParse(amountValue.GetString(), out var parsed)) balance += parsed;
            }
            return Math.Max(0m, balance);
        }
        catch
        {
            return 0m;
        }
    }
    
    public async Task<bool> AssignRoomAsync(string reservationId, string roomId, string roomNumber, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .Include(r => r.Folio)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);

        var currentRoom = res.Rooms.FirstOrDefault(rr => rr.Status == "ACTIVE") ?? res.Rooms.FirstOrDefault();
        if (currentRoom != null)
            await AssertLocalRoomAvailableAsync(reservationId, roomId, currentRoom.CheckInDate, currentRoom.CheckOutDate);

        var oldRoomId = res.RoomId;
        res.RoomId = roomId;
        res.RoomNumber = roomNumber;
        res.UpdatedAt = DateTime.UtcNow;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "REASSIGN_ROOM",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new { newRoomId = roomId, newRoomNumber = roomNumber, oldRoomId })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<bool> CancelReservationAsync(string reservationId, string reason, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations.FindAsync(reservationId);
        if (res == null) return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);

        // Guard: already cancelled is a no-op (idempotent)
        if (res.Status == "CANCELLED") return true;

        // Guard: cannot cancel a checked-out reservation
        if (res.Status == "CHECKED_OUT")
            throw new InvalidOperationException("Cannot cancel a reservation that has already been checked out.");

        // Guard: cannot cancel with an unsettled folio
        if (res.Folio != null && res.Folio.OutstandingBalance > 0)
            throw new InvalidOperationException("Cannot cancel reservation with an outstanding balance. Settle the folio first.");

        var cancellationReason = string.IsNullOrWhiteSpace(reason) ? "No reason provided" : reason.Trim();
        var cancelledAt = DateTime.UtcNow;
        res.Status = "CANCELLED";
        res.CancellationReason = cancellationReason;
        res.CancelledAt = cancelledAt;
        res.CancelledBy = userId;
        res.UpdatedAt = cancelledAt;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        foreach (var reservationRoom in await _dbContext.ReservationRooms
            .Where(rr => rr.ReservationId == reservationId && rr.Status == "ACTIVE")
            .ToListAsync())
        {
            reservationRoom.Status = "CANCELLED";
            var room = await _dbContext.Rooms.FindAsync(reservationRoom.RoomId);
            if (room != null && !await _dbContext.ReservationRooms.AnyAsync(rr =>
                rr.RoomId == room.Id && rr.ReservationId != reservationId && rr.Status == "ACTIVE" &&
                rr.CheckInDate < res.CheckOutDate && rr.CheckOutDate > res.CheckInDate))
            {
                room.Status = "AVAILABLE";
                room.UpdatedAt = DateTime.UtcNow;
            }
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "CANCEL",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new
            {
                status = "CANCELLED",
                roomId = res.RoomId,
                reason = cancellationReason,
                cancelledAt,
                cancelledBy = userId
            })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<object?> MarkLateArrivalAsync(string reservationId, string notes, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations.FindAsync(reservationId);
        if (res == null) throw new InvalidOperationException("Reservation not found");
        await AssertNightAuditAllowsAsync(res.PropertyId);
        var reservation = await _dbContext.Reservations.Include(r => r.Folio).FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null) throw new InvalidOperationException("Reservation not found");
        
        if (reservation.Status != "CONFIRMED") throw new InvalidOperationException("Late arrival can only be recorded for confirmed reservations.");
        if ((reservation.Folio?.AvailableCredit ?? 0m) <= 0.01m) throw new InvalidOperationException("Record late arrival is available only for reservations with available approved advance credit.");
        reservation.LateArrivalExpected = true; reservation.LateArrivalNotes = notes; reservation.LateArrivalAt = DateTime.UtcNow; reservation.LateArrivalBy = userId; reservation.IsDirty = true; reservation.LocalSequence++;
        int eventVersion = reservation.Version;
        reservation.Version++;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent { PropertyId = reservation.PropertyId, DeviceId = deviceId, OperatorId = userId, AggregateType = "RESERVATION", AggregateId = reservation.Id, AggregateVersion = eventVersion, EventType = "LATE_ARRIVAL", Sequence = reservation.LocalSequence, PayloadJson = JsonSerializer.Serialize(new { reservationId = reservation.Id, notes, lateArrivalExpected = true }) });
        await _dbContext.SaveChangesAsync();
        return reservation;
    }

    public async Task<object?> AssessNoShowAsync(string reservationId, string userId, string deviceId, bool overrideLateArrival = false, string reason = "")
    {
        var res = await _dbContext.Reservations.FindAsync(reservationId);
        if (res == null) throw new InvalidOperationException("Reservation not found");
        await AssertNightAuditAllowsAsync(res.PropertyId);
        var reservation = await _dbContext.Reservations.Include(r => r.Folio).FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null) throw new InvalidOperationException("Reservation not found");
        
        if (reservation.Status != "CONFIRMED") throw new InvalidOperationException($"Cannot assess a {reservation.Status} reservation as no-show.");
        if ((reservation.Folio?.AvailableCredit ?? 0m) <= 0.01m) throw new InvalidOperationException("No-show assessment is available only for reservations with available approved advance credit.");
        if (reservation.LateArrivalExpected && !overrideLateArrival) throw new InvalidOperationException("Late arrival is authorized for this reservation.");
        if (reservation.LateArrivalExpected && reason.Trim().Length < 10) throw new InvalidOperationException("A reason of at least 10 characters is required to convert an authorised late arrival to no-show.");
        var property = await _dbContext.Properties.FindAsync(reservation.PropertyId);
        var cutoff = reservation.CheckInDate.Date.AddDays(1);
        if (TimeSpan.TryParse(property?.NoShowCutoffTime ?? "02:00", out var cutoffTime)) cutoff = cutoff.Add(cutoffTime);
        cutoff = cutoff.AddMinutes(property?.NoShowGracePeriodMinutes ?? 0);
        if (DateTime.UtcNow < cutoff) throw new InvalidOperationException($"No-show assessment is available after {cutoff:u}.");

        var totalNights = Math.Max(1, (reservation.CheckOutDate - reservation.CheckInDate).Days);
        var bookedValue = Math.Max(0, reservation.Folio?.TotalCharges ?? 0);
        var totalPaid = Math.Max(0, reservation.Folio?.TotalPayments ?? 0);
        var firstNight = bookedValue / totalNights;
        var chargeType = (property?.NoShowChargeType ?? "FIRST_NIGHT").ToUpperInvariant();
        var chargeValue = Math.Max(0, property?.NoShowChargeValue ?? 0);
        var noShowCharge = chargeType switch
        {
            "FULL_STAY" => bookedValue,
            "PERCENTAGE" => bookedValue * chargeValue / 100m,
            "FIRST_NIGHT" => firstNight,
            "FLAT" => chargeValue,
            _ => 0m
        };
        var refundableAmount = property?.NoShowRefundableUnusedNights == true
            ? Math.Max(0, Math.Min(totalPaid, bookedValue > 0 ? bookedValue : totalPaid) - noShowCharge)
            : 0m;

        reservation.Status = "NO_SHOW"; reservation.LateArrivalExpected = false; reservation.NoShowAt = DateTime.UtcNow; reservation.NoShowBy = userId; reservation.NoShowAssessedAt = DateTime.UtcNow; reservation.NoShowChargeAmount = noShowCharge; reservation.NoShowRefundableAmount = refundableAmount; reservation.IsDirty = true; reservation.LocalSequence++;
        var activeAssignments = await _dbContext.ReservationRooms
            .Where(rr => rr.ReservationId == reservationId && rr.Status == "ACTIVE")
            .ToListAsync();
        foreach (var assignment in activeAssignments)
        {
            assignment.Status = "NO_SHOW";
            if (string.IsNullOrWhiteSpace(assignment.RoomId)) continue;

            var room = await _dbContext.Rooms.FindAsync(assignment.RoomId);
            if (room == null) continue;

            var otherActiveReservation = await _dbContext.ReservationRooms.AnyAsync(rr =>
                rr.RoomId == room.Id
                && rr.ReservationId != reservationId
                && rr.Status == "ACTIVE"
                && rr.CheckInDate < reservation.CheckOutDate
                && rr.CheckOutDate > reservation.CheckInDate);
            if (otherActiveReservation) continue;

            room.Status = "AVAILABLE";
            room.IsOccupied = false;
            room.UpdatedAt = DateTime.UtcNow;
        }
        int eventVersion = reservation.Version;
        reservation.Version++;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent { PropertyId = reservation.PropertyId, DeviceId = deviceId, OperatorId = userId, AggregateType = "RESERVATION", AggregateId = reservation.Id, AggregateVersion = eventVersion, EventType = "NO_SHOW", Sequence = reservation.LocalSequence, PayloadJson = JsonSerializer.Serialize(new { reservationId = reservation.Id, reason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim(), overrideLateArrival }) });
        await _dbContext.SaveChangesAsync();
        return new { reservation = reservation, assessment = new { totalNights, bookedValue, noShowCharge, refundableAmount }, refundRequired = refundableAmount > 0 };
    }

    public async Task<object?> ReinstateReservationAsync(string reservationId, string reason, string newCheckInDate, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations.FindAsync(reservationId);
        if (res == null) throw new InvalidOperationException("Reservation not found");
        await AssertNightAuditAllowsAsync(res.PropertyId);
        
        if (res.Status != "NO_SHOW") throw new InvalidOperationException("Only no-show reservations can be reinstated.");
        var property = await _dbContext.Properties.FindAsync(res.PropertyId);
        if (property?.NoShowAllowReinstatement == false) throw new InvalidOperationException("Reinstatement is disabled by property policy.");
        if (!DateTime.TryParseExact(newCheckInDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var requestedCheckIn))
            throw new InvalidOperationException("A valid new arrival date is required.");
        var businessDate = (property?.BusinessDate ?? DateTime.UtcNow).Date;
        requestedCheckIn = requestedCheckIn.Date;
        if (requestedCheckIn < businessDate)
            throw new InvalidOperationException("The reinstatement arrival date cannot be before the current business date.");
        var stayNights = Math.Max(1, (res.CheckOutDate.Date - res.CheckInDate.Date).Days);
        var requestedCheckOut = requestedCheckIn.AddDays(stayNights);
        var reinstatementRooms = await _dbContext.ReservationRooms
            .Where(rr => rr.ReservationId == reservationId && rr.Status == "NO_SHOW")
            .ToListAsync();
        foreach (var reservationRoom in reinstatementRooms)
        {
            if (string.IsNullOrWhiteSpace(reservationRoom.RoomId)) continue;
            var roomConflict = await _dbContext.ReservationRooms.AnyAsync(rr =>
                rr.RoomId == reservationRoom.RoomId
                && rr.ReservationId != reservationId
                && rr.Status == "ACTIVE"
                && rr.CheckInDate < requestedCheckOut
                && rr.CheckOutDate > requestedCheckIn);
            if (roomConflict)
                throw new InvalidOperationException("The assigned room is no longer available for the new arrival date.");
        }

        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 10)
            throw new InvalidOperationException("A reinstatement reason of at least 10 characters is required.");
        // Reinstatement is an approval workflow. Keep the local reservation in
        // NO_SHOW until the cloud approval is applied; otherwise an offline
        // terminal would appear reinstated before management has approved it.
        int eventVersion = res.Version;
        res.LocalSequence++;
        res.IsDirty = true;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent { PropertyId = res.PropertyId, DeviceId = deviceId, OperatorId = userId, AggregateType = "RESERVATION", AggregateId = res.Id, AggregateVersion = eventVersion, EventType = "REINSTATE", Sequence = res.LocalSequence, PayloadJson = JsonSerializer.Serialize(new { reservationId = res.Id, reason, newCheckInDate = requestedCheckIn.ToString("yyyy-MM-dd"), newCheckOutDate = requestedCheckOut.ToString("yyyy-MM-dd") }) });
        await _dbContext.SaveChangesAsync();
        return new { reservation = res, status = "PENDING_APPROVAL", message = "Reinstatement request submitted for approval." };
    }

    public async Task<bool> ReassignRoomAsync(string reservationId, string roomId, string? roomTypeId, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations.FindAsync(reservationId);
        if (res == null) return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);
        
        res = await _dbContext.Reservations
            .Include(r => r.Folio)
            .Include(r => r.Rooms)
                .ThenInclude(rr => rr.Room)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) return false;

        var room = await _dbContext.Rooms.FindAsync(roomId);
        if (room == null) throw new InvalidOperationException("Target room not found locally.");

        var currentRoom = res.Rooms
            .Where(rr => rr.Status == "ACTIVE")
            .FirstOrDefault(rr => rr.RoomId == res.RoomId)
            ?? res.Rooms.FirstOrDefault(rr => rr.Status == "ACTIVE")
            ?? res.Rooms.FirstOrDefault();
        var isSameDayStay = res.CheckInDate.Date == res.CheckOutDate.Date;
        var availabilityStart = isSameDayStay
            ? res.CheckInDate.Date
            : res.Status == "CHECKED_IN"
                // A checked-in guest may need to move during the current
                // night. Starting tomorrow incorrectly rejects one-night
                // stays whose checkout is tomorrow.
                ? new[] { currentRoom?.CheckInDate.Date ?? res.CheckInDate.Date, DateTime.UtcNow.Date }.Max()
                : currentRoom?.CheckInDate.Date ?? res.CheckInDate.Date;
        var availabilityEnd = currentRoom?.CheckOutDate.Date ?? res.CheckOutDate.Date;
        if (availabilityEnd <= availabilityStart && !isSameDayStay)
            throw new InvalidOperationException("The reservation has no remaining stay to reassign.");

        var sellableStatuses = new[] { "AVAILABLE", "CLEAN", "INSPECTED", "RESERVED" };
        if (!sellableStatuses.Contains((room.Status ?? string.Empty).Trim(), StringComparer.OrdinalIgnoreCase))
            throw new InvalidOperationException("The selected room is not sellable in its current status.");

        var roomConflict = await _dbContext.ReservationRooms.AnyAsync(rr =>
            rr.RoomId == roomId
            && rr.ReservationId != reservationId
            && rr.Reservation != null
            && (rr.Reservation.Status == "CONFIRMED" || rr.Reservation.Status == "CHECKED_IN")
            && rr.Status == "ACTIVE"
            && rr.CheckInDate < availabilityEnd
            && rr.CheckOutDate > availabilityStart);
        if (roomConflict)
            throw new InvalidOperationException("The selected room is not available for the remaining stay.");

        var oldRoomId = currentRoom?.RoomId ?? res.RoomId;
        var effectiveRoomTypeId = roomTypeId ?? room.RoomTypeId;

        if (oldRoomId == roomId)
            return true;

        // LodgeCore reservations have exactly one active physical room. Keep
        // old assignment rows for audit, but deactivate and release every
        // active assignment before creating the replacement.
        foreach (var activeRoom in res.Rooms.Where(rr => rr.Status == "ACTIVE"))
        {
            activeRoom.Status = "INACTIVE";
            if (activeRoom.Room != null)
            {
                activeRoom.Room.Status = res.Status == "CHECKED_IN" ? "DIRTY" : "AVAILABLE";
                activeRoom.Room.HousekeepingStatus = res.Status == "CHECKED_IN" ? "CLEANING" : activeRoom.Room.HousekeepingStatus;
                activeRoom.Room.IsOccupied = false;
                activeRoom.Room.UpdatedAt = DateTime.UtcNow;
            }
        }

        var replacement = new LocalReservationRoom
        {
            Id = Guid.NewGuid().ToString(),
            ReservationId = res.Id,
            RoomTypeId = effectiveRoomTypeId,
            RoomId = roomId,
            CheckInDate = currentRoom?.CheckInDate ?? res.CheckInDate,
            CheckOutDate = currentRoom?.CheckOutDate ?? res.CheckOutDate,
            Adults = currentRoom?.Adults ?? res.Adults,
            Children = currentRoom?.Children ?? res.Children,
            RateAmount = currentRoom?.RateAmount ?? 0m,
            DiscountType = currentRoom?.DiscountType,
            DiscountAmount = currentRoom?.DiscountAmount,
            DiscountPercent = currentRoom?.DiscountPercent,
            DiscountReason = currentRoom?.DiscountReason,
            DiscountApprovalId = currentRoom?.DiscountApprovalId,
            DiscountApprovingManagerId = currentRoom?.DiscountApprovingManagerId,
            Status = "ACTIVE",
        };
        _dbContext.ReservationRooms.Add(replacement);

        res.RoomId = roomId;
        res.RoomNumber = room.Number;
        res.RoomTypeId = effectiveRoomTypeId;

        res.UpdatedAt = DateTime.UtcNow;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "REASSIGN_ROOM",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new
            {
                newRoomId = roomId,
                oldRoomId,
                roomTypeId = effectiveRoomTypeId,
                reservationRoomId = currentRoom?.Id,
            })
        });

        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == res.PropertyId);
        var assignedCheckInDate = (currentRoom?.CheckInDate ?? res.CheckInDate).Date;
        var isArrivalToday = assignedCheckInDate == (property?.BusinessDate.Date ?? DateTime.UtcNow.Date);
        room.Status = res.Status == "CHECKED_IN"
            ? "OCCUPIED"
            : res.Status == "CONFIRMED" && isArrivalToday ? "RESERVED" : "AVAILABLE";
        room.IsOccupied = res.Status == "CHECKED_IN";
        room.UpdatedAt = DateTime.UtcNow;

        await _dbContext.SaveChangesAsync();

        // Do not post upgrade/downgrade money immediately. Night Audit prices
        // the remaining eligible night(s) from the reassigned room type. This
        // prevents Front Desk from creating accommodation revenue outside the
        // audit and prevents an upgrade charge being duplicated at audit.
        return true;
    }

    public async Task<bool> IsRoomAvailableAsync(string roomNumber, DateTime checkIn, DateTime checkOut)
    {
        var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Number == roomNumber || r.Code == roomNumber);
        if (room == null) return false;

        // RESERVED is date-scoped: a room reserved for a future stay can still
        // be sold today. Physical/housekeeping restrictions remain absolute.
        var sellableStatuses = new[] { "AVAILABLE", "CLEAN", "INSPECTED", "RESERVED" };
        if (!sellableStatuses.Contains((room.Status ?? string.Empty).Trim(), StringComparer.OrdinalIgnoreCase)) return false;

        var overlapping = await _dbContext.Set<LocalReservationRoom>()
            .Where(rr => rr.RoomId == room.Id
                && rr.Reservation != null
                && (rr.Reservation.Status == "CONFIRMED" || rr.Reservation.Status == "CHECKED_IN")
                && rr.Status == "ACTIVE"
                && rr.CheckInDate < checkOut
                && rr.CheckOutDate > checkIn)
            .AnyAsync();

        return !overlapping;
    }

    public async Task<bool> ExtendStayAsync(string reservationId, DateTime newCheckOut, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations.FindAsync(reservationId);
        if (res == null) return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);
        
        res = await _dbContext.Reservations
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .Include(r => r.Folio)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) return false;

        if (res.Status != "CHECKED_IN" && res.Status != "PENDING" && res.Status != "CONFIRMED")
            throw new InvalidOperationException($"Cannot extend a reservation with status '{res.Status}'.");

        if (newCheckOut <= res.CheckInDate)
            throw new InvalidOperationException("New checkout date must be after the check-in date.");

        if (newCheckOut <= res.CheckOutDate)
            throw new InvalidOperationException("New checkout date must be after the current checkout date.");

        // Overlap check: is the room taken by another reservation during the extension window?
        var assignedRoomId = res.Rooms.FirstOrDefault()?.RoomId;
        if (!string.IsNullOrEmpty(assignedRoomId))
        {
            var conflict = await _dbContext.ReservationRooms
                .Where(rr => rr.ReservationId != reservationId
                         && rr.RoomId == assignedRoomId
                         && rr.Reservation != null
                         && (rr.Reservation.Status == "CONFIRMED" || rr.Reservation.Status == "CHECKED_IN")
                         && rr.Status == "ACTIVE"
                         // Hotel stays use a half-open interval: [check-in,
                         // check-out). An exact-date handoff is valid.
                         && rr.CheckInDate < newCheckOut
                         && rr.CheckOutDate > res.CheckOutDate)
                .AnyAsync();

            if (conflict)
                throw new InvalidOperationException("The room is not available for the extended period.");
        }

        var previousCheckOut = res.CheckOutDate;
        var activeFrontdeskSession = await GetActiveFrontdeskSessionAsync(res.PropertyId, userId);
        if (activeFrontdeskSession == null)
            throw new InvalidOperationException("Open your front desk cashier session before extending a stay.");
        res.CheckOutDate = newCheckOut;
        var reservationRoom = res.Rooms.FirstOrDefault();
        if (reservationRoom != null) reservationRoom.CheckOutDate = newCheckOut;
        res.UpdatedAt = DateTime.UtcNow;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "EXTEND_STAY",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new
            {
                previousCheckOutDate = previousCheckOut.ToString("o"),
                newCheckOutDate = newCheckOut.ToString("o"),
                frontdeskSessionId = activeFrontdeskSession.Id,
                businessDate = activeFrontdeskSession.BusinessDate,
                roomId = res.RoomId
            })
        });

        await _dbContext.SaveChangesAsync();



        return true;
    }

    public async Task<object> PreviewExtendStayAsync(string reservationId, DateTime newCheckOut)
    {
        var res = await _dbContext.Reservations
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) throw new InvalidOperationException("Reservation not found");

        if (newCheckOut <= res.CheckInDate)
            throw new InvalidOperationException("New checkout date must be after the check-in date.");

        if (newCheckOut <= res.CheckOutDate)
            throw new InvalidOperationException("New checkout date must be after the current checkout date.");

        var additionalNights = (int)(newCheckOut.Date - res.CheckOutDate.Date).TotalDays;

        // Resolve room type from all available sources
        var firstResRoom = res.Rooms.FirstOrDefault();
        var roomTypeId = res.RoomTypeId
            ?? firstResRoom?.RoomTypeId
            ?? firstResRoom?.Room?.RoomTypeId;
        if (string.IsNullOrWhiteSpace(roomTypeId) && !string.IsNullOrWhiteSpace(firstResRoom?.RoomId))
        {
            roomTypeId = (await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == firstResRoom.RoomId))?.RoomTypeId;
        }
        var roomType = !string.IsNullOrEmpty(roomTypeId)
            ? await _dbContext.RoomTypes.FirstOrDefaultAsync(rt => rt.Id == roomTypeId)
            : null;

        // If room type unavailable offline, return a zero-rate preview so the UI can still proceed
        var ratePerNight = roomType?.BasePrice ?? 0m;
        var currency = roomType?.Currency ?? res.Currency ?? "NGN";

        var assignedRoomId = res.Rooms.FirstOrDefault()?.RoomId;
        if (!string.IsNullOrEmpty(assignedRoomId))
        {
            var conflict = await _dbContext.ReservationRooms
                .Where(rr => rr.ReservationId != reservationId
                         && rr.RoomId == assignedRoomId
                         && rr.Reservation != null
                         && (rr.Reservation.Status == "CONFIRMED" || rr.Reservation.Status == "CHECKED_IN")
                         && rr.Status == "ACTIVE"
                         // Hotel stays use a half-open interval: [check-in,
                         // check-out). An exact-date handoff is valid.
                         && rr.CheckInDate < newCheckOut
                         && rr.CheckOutDate > res.CheckOutDate)
                .AnyAsync();

            if (conflict)
                throw new InvalidOperationException("The room is not available through the future reservation boundary.");
        }

        return new
        {
            additionalNights,
            ratePerNight,
            additionalCharge = additionalNights * ratePerNight,
            currency,
            rateUnavailableOffline = roomType == null
        };
    }

    public async Task<bool> RecordKeycardEncodingAsync(string reservationId, string roomId, string userId, string deviceId, string? encodeData)
    {
        var res = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .Include(r => r.Folio)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) throw new InvalidOperationException("Reservation not found.");
        if (res.RoomId != roomId) throw new InvalidOperationException("The reservation is not assigned to this room.");

        JsonElement? parsedEncodeData = null;
        if (!string.IsNullOrWhiteSpace(encodeData))
        {
            parsedEncodeData = JsonSerializer.Deserialize<JsonElement>(encodeData);
        }

        var now = DateTime.UtcNow;
        var operationId = Guid.NewGuid().ToString();
        string? cardSerialNumber = null;
        if (parsedEncodeData.HasValue
            && parsedEncodeData.Value.ValueKind == JsonValueKind.Object
            && parsedEncodeData.Value.TryGetProperty("cardSnr", out var cardSnr))
        {
            cardSerialNumber = cardSnr.GetString();
        }

        var credential = new LocalLockCredential
        {
            Id = Guid.NewGuid().ToString(),
            ReservationId = res.Id,
            RoomId = roomId,
            LockId = $"ENCODER-{roomId}",
            CredentialType = "RFID",
            Status = "ACTIVE",
            ValidFrom = now,
            ValidUntil = res.CheckOutDate,
            CardSerialNumber = cardSerialNumber,
            IssueOperationId = operationId,
            IssuedAt = now,
            MetadataJson = encodeData,
            CreatedAt = now,
            UpdatedAt = now
        };

        var operation = new LocalLockOperation
        {
            Id = operationId,
            PropertyId = res.PropertyId,
            ReservationId = res.Id,
            LockId = credential.LockId,
            RoomId = roomId,
            CredentialId = credential.Id,
            Operation = "ENCODE_CARD",
            Status = "COMPLETED",
            RequestedAt = now,
            StartedAt = now,
            CompletedAt = now,
            AgentId = "DESKTOP",
            DeviceId = deviceId,
            MetadataJson = JsonSerializer.Serialize(new { initiatedBy = userId }),
            CommandJson = JsonSerializer.Serialize(new { responseData = parsedEncodeData })
        };

        res.IsDirty = true;
        res.UpdatedAt = now;
        res.LocalSequence++;
        var eventVersion = res.Version;
        res.Version++;

        _dbContext.LockCredentials.Add(credential);
        _dbContext.LockOperations.Add(operation);
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = res.Id,
            AggregateVersion = eventVersion,
            EventType = "KEYCARD_ENCODE",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new
            {
                roomId,
                encodeData = parsedEncodeData,
                operationId,
                credentialId = credential.Id
            })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<bool> EditReservationAsync(string reservationId, LocalReservationPatch patch, string userId, string deviceId)
    {
        var res = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);

        var isCheckoutCorrection = res.Status == "CHECKED_IN"
            && patch.CheckOut.HasValue
            && !string.IsNullOrWhiteSpace(patch.CorrectionReason)
            && patch.GuestId == null
            && patch.CheckIn == null
            && patch.RoomId == null
            && patch.RoomTypeId == null
            && patch.Adults == null
            && patch.Children == null
            && patch.SpecialRequests == null;

        if (isCheckoutCorrection)
        {
            var currentCheckOut = res.CheckOutDate.Date;
            var correctedCheckOut = patch.CheckOut!.Value.Date;
            if (correctedCheckOut >= currentCheckOut)
                throw new InvalidOperationException("Correction date must be before the current checkout date.");
            if (correctedCheckOut <= res.CheckInDate.Date)
                throw new InvalidOperationException("Check-out must be after check-in.");
            var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == res.PropertyId);
            var businessDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;
            if (correctedCheckOut <= businessDate)
                throw new InvalidOperationException("Only future checkout dates can be corrected. Use the financial correction workflow for a current or past stay.");

            var linkedFolioIds = await _dbContext.Folios
                .Where(f => f.ReservationId == reservationId || (res.Folio != null && f.Id == res.Folio.BillingFolioId))
                .Select(f => f.Id)
                .ToListAsync();
            var hasPostedCharges = await _dbContext.Folios
                .Where(f => linkedFolioIds.Contains(f.Id))
                .AnyAsync(f => f.TotalCharges > 0.01m);
            if (hasPostedCharges)
                throw new InvalidOperationException("This stay already has posted charges. Use the financial correction workflow.");

            var correctionRoom = res.Rooms.FirstOrDefault(rr => rr.Status == "ACTIVE") ?? res.Rooms.FirstOrDefault();
            if (correctionRoom != null)
                await AssertLocalRoomAvailableAsync(reservationId, correctionRoom.RoomId, correctionRoom.CheckInDate, correctedCheckOut);

            var previousCheckOut = res.CheckOutDate;
            res.CheckOutDate = correctedCheckOut;
            if (correctionRoom != null) correctionRoom.CheckOutDate = correctedCheckOut;
            res.UpdatedAt = DateTime.UtcNow;
            res.IsDirty = true;
            res.LocalSequence++;
            var correctionEventVersion = res.Version;
            res.Version++;
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                PropertyId = res.PropertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "RESERVATION",
                AggregateId = reservationId,
                AggregateVersion = correctionEventVersion,
                EventType = "EDIT",
                Sequence = res.LocalSequence,
                PayloadJson = JsonSerializer.Serialize(new
                {
                    checkOut = correctedCheckOut.ToString("o"),
                    correctionReason = patch.CorrectionReason!.Trim(),
                    previousCheckOut = previousCheckOut.ToString("o"),
                }),
            });
            await _dbContext.SaveChangesAsync();
            return true;
        }

        if (res.Status != "CONFIRMED")
            throw new InvalidOperationException($"Edit Details is only available for confirmed reservations; current status is {res.Status}.");

        var currentRoom = res.Rooms.FirstOrDefault(rr => rr.Status == "ACTIVE") ?? res.Rooms.FirstOrDefault();
        var requestedRoomId = patch.RoomId ?? currentRoom?.RoomId;
        var requestedCheckIn = patch.CheckIn ?? currentRoom?.CheckInDate ?? res.CheckInDate;
        var requestedCheckOut = patch.CheckOut ?? currentRoom?.CheckOutDate ?? res.CheckOutDate;
        if (requestedCheckOut <= requestedCheckIn)
            throw new InvalidOperationException("Check-out must be after check-in.");

        if (currentRoom != null
            && !string.IsNullOrWhiteSpace(requestedRoomId)
            && (patch.RoomId != null || patch.CheckIn != null || patch.CheckOut != null))
        {
            await AssertLocalRoomAvailableAsync(
                reservationId,
                requestedRoomId!,
                requestedCheckIn,
                requestedCheckOut);
        }

        // Apply non-null patches
        if (patch.GuestId        != null) res.GuestId         = patch.GuestId;
        if (patch.CheckIn        != null) res.CheckInDate      = patch.CheckIn.Value;
        if (patch.CheckOut       != null) res.CheckOutDate     = patch.CheckOut.Value;
        if (patch.RoomId         != null) res.RoomId           = patch.RoomId;
        if (patch.RoomTypeId     != null) res.RoomTypeId       = patch.RoomTypeId;
        if (patch.Adults         != null) res.Adults           = patch.Adults.Value;
        if (patch.Children       != null) res.Children         = patch.Children.Value;
        if (patch.SpecialRequests != null) res.SpecialRequests = patch.SpecialRequests;

        if (res.CheckOutDate <= res.CheckInDate)
            throw new InvalidOperationException("Check-out must be after check-in.");

        // Keep the denormalized reservation header and its active assignment
        // aligned. Otherwise an offline date edit could pass validation while
        // the room row retained the old dates and later sync produced a
        // different availability result than the desktop displayed.
        if (currentRoom != null)
        {
            if (patch.RoomId != null) currentRoom.RoomId = patch.RoomId;
            if (patch.RoomTypeId != null) currentRoom.RoomTypeId = patch.RoomTypeId;
            if (patch.CheckIn != null) currentRoom.CheckInDate = patch.CheckIn.Value;
            if (patch.CheckOut != null) currentRoom.CheckOutDate = patch.CheckOut.Value;
            if (patch.Adults != null) currentRoom.Adults = patch.Adults.Value;
            if (patch.Children != null) currentRoom.Children = patch.Children.Value;
        }

        res.UpdatedAt = DateTime.UtcNow;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "EDIT",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new
            {
                guestId         = patch.GuestId,
                checkIn         = patch.CheckIn?.ToString("o"),
                checkOut        = patch.CheckOut?.ToString("o"),
                roomId          = patch.RoomId,
                roomTypeId      = patch.RoomTypeId,
                adults          = patch.Adults,
                children        = patch.Children,
                specialRequests = patch.SpecialRequests
            })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<bool> RecordChargeAsync(string folioId, decimal amount, string description, string userId, string deviceId, string? idempotencyKey = null, bool requireFrontdeskSession = true, string? posTransactionId = null, string source = "ROOM_CHARGE", string? reservationId = null, string? itemType = null, string? revenueCategory = null, string? revenueClass = null, string transactionType = "CHARGE")
    {
        var folio = await _dbContext.Folios.FindAsync(folioId);
        if (folio == null) return false;
        var memberFolioId = folio.Id;
        if (!string.IsNullOrWhiteSpace(folio.BillingFolioId))
            folio = await _dbContext.Folios.FindAsync(folio.BillingFolioId) ?? folio;
        reservationId ??= (await _dbContext.Folios.AsNoTracking().FirstOrDefaultAsync(f => f.Id == memberFolioId))?.ReservationId;
        source = string.IsNullOrWhiteSpace(source) ? "ROOM_CHARGE" : source.Trim().ToUpperInvariant();
        await AssertNightAuditAllowsAsync(folio.PropertyId);

        if (!string.IsNullOrEmpty(idempotencyKey) && CheckFolioIdempotency(folio, idempotencyKey))
            return true;

        var frontdeskSession = requireFrontdeskSession
            ? await GetActiveFrontdeskSessionAsync(folio.PropertyId, userId)
            : null;
        if (requireFrontdeskSession && frontdeskSession == null)
            throw new InvalidOperationException("Open your front desk cashier session before posting a charge.");

        var reservation = await _dbContext.Reservations
            .Include(r => r.CorporateAccount)
            .FirstOrDefaultAsync(r => r.Id == (reservationId ?? folio.ReservationId));
        var corporateAccount = string.IsNullOrWhiteSpace(folio.CorporateAccountId)
            ? null
            : await _dbContext.CorporateAccounts.FirstOrDefaultAsync(c => c.Id == folio.CorporateAccountId);

        if (!string.IsNullOrWhiteSpace(folio.CorporateAccountId) &&
            (corporateAccount == null || corporateAccount.PropertyId != folio.PropertyId))
            throw new InvalidOperationException("Corporate account is not valid for this property.");
        if (corporateAccount != null && !corporateAccount.IsActive)
            throw new InvalidOperationException("This corporate account is inactive and cannot accept new charges.");

        var chargeCorporateAccount = corporateAccount ?? reservation?.CorporateAccount;
        if (chargeCorporateAccount != null && chargeCorporateAccount.CreditLimit > 0 && !chargeCorporateAccount.ExemptFromHighBalance)
        {
            if (folio.NetBalance + amount > chargeCorporateAccount.CreditLimit)
            {
                throw new InvalidOperationException("CREDIT_LIMIT_EXCEEDED: Adding this charge exceeds the corporate account's credit limit.");
            }
        }

        folio.TotalCharges += amount;
        var creditApplicationAmount = Math.Min(folio.AvailableCredit, Math.Max(0m, amount));
        folio.AvailableCredit -= creditApplicationAmount;
        if (creditApplicationAmount > 0)
            ApplyCreditToTransactionsJson(folio, creditApplicationAmount);
        folio.UpdatedAt = DateTime.UtcNow;
        folio.IsDirty = true;
        folio.LocalSequence++;
        int eventVersion = folio.Version;
        folio.Version++;

        var newItem = new
        {
            id = Guid.NewGuid().ToString(),
            amount = amount,
            description = description,
            type = transactionType,
            source,
            itemType,
            revenueCategory,
            revenueClass,
            reservationId = reservation?.Id ?? folio.ReservationId,
            idempotencyKey = idempotencyKey,
            frontdeskSessionId = frontdeskSession?.Id,
            createdAt = DateTime.UtcNow
        };

        UpdateFolioTransactionsJson(folio, "items", newItem);
        if (creditApplicationAmount > 0)
        {
            UpdateFolioTransactionsJson(folio, "creditApplications", new
            {
                id = Guid.NewGuid().ToString(),
                amount = creditApplicationAmount,
                source = transactionType,
                description = $"Applied guest credit to {description}",
                status = "PENDING_SYNC",
                idempotencyKey = $"CREDIT_APPLICATION:{idempotencyKey ?? newItem.id}",
                createdAt = DateTime.UtcNow
            });
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = folio.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "FOLIO",
            AggregateId = folioId,
            AggregateVersion = eventVersion,
            EventType = source == "ROOM_CHARGE" ? "ROOM_CHARGE" : "POST_CHARGE",
            Sequence = folio.LocalSequence,
            IdempotencyKey = idempotencyKey ?? Guid.NewGuid().ToString(),
            PayloadJson = JsonSerializer.Serialize(new
            {
                amount,
                description,
                currency = folio.Currency ?? "NGN",
                businessDate = frontdeskSession?.BusinessDate,
                originalBusinessDate = frontdeskSession?.BusinessDate,
                idempotencyKey,
                posTransactionId,        // links cloud FolioItem → source PosPayment (audit)
                source,
                itemType,
                revenueCategory,
                revenueClass,
                creditApplicationAmount,
                creditApplicationKey = creditApplicationAmount > 0 ? $"CREDIT_APPLICATION:{idempotencyKey ?? newItem.id}" : null,
                frontdeskSessionId = frontdeskSession?.Id,
                frontdeskTransaction = requireFrontdeskSession,
                reservationId = reservation?.Id ?? folio.ReservationId,
                guestId = reservation?.GuestId
            })
        });

        await _dbContext.SaveChangesAsync();

        // Night audit charges can also consume unused guest credit from a
        // previous stay after same-folio deposits have been applied.
        var guestCreditToApply = amount - creditApplicationAmount;
        if (guestCreditToApply > 0.01m && string.IsNullOrWhiteSpace(folio.CorporateAccountId) && !string.IsNullOrWhiteSpace(reservation?.GuestId))
        {
            // Apply whatever previous-stay credit is available. A partial
            // credit must still reduce the charge (for example, 30,000 of a
            // 40,000 room charge).
            var availableGuestCredit = await GetUnusedGuestCreditAsync(reservation.GuestId!);
            var amountToApply = Math.Min(guestCreditToApply, availableGuestCredit);
            if (amountToApply <= 0.01m) return true;

            await ApplyGuestCreditAsync(
                folioId,
                null,
                reservation.GuestId!,
                amountToApply,
                userId,
                deviceId,
                frontdeskSession?.BusinessDate ?? DateTime.UtcNow.Date,
                mirrorAsFolioCredit: false);
        }
        return true;
    }

    public record RoomRateBreakdownResult(
        decimal NetAccommodation,
        decimal ComplimentaryFoodAmount,
        decimal VatAmount,
        decimal ServiceChargeAmount,
        string ComplimentaryAllocationName,
        bool IsFoodAllocated,
        decimal ComplimentaryFoodNetRevenue = 0m,
        decimal ComplimentaryFoodVatAmount = 0m,
        decimal ComplimentaryFoodServiceChargeAmount = 0m);

    public RoomRateBreakdownResult DecomposeRoomRate(
        decimal grossRate,
        string? rateBreakdownJson,
        bool hasDiscount = false,
        bool? corporateFoodAllocationOverride = null)
    {
        if (grossRate <= 0m)
            return new RoomRateBreakdownResult(0m, 0m, 0m, 0m, "Complimentary Breakfast Allocation", false);

        bool enabled = true;
        string allocationName = "Complimentary Breakfast Allocation";
        decimal foodAmount = 3000m;
        decimal vatRate = 0.075m;
        decimal scRate = 0.10m;
        bool vatIncludesServiceCharge = true;
        bool breakfastTaxable = true;
        decimal breakfastVatRate = 0.075m;
        decimal breakfastScRate = 0.10m;
        bool allowOnDiscounted = false;

        if (!string.IsNullOrWhiteSpace(rateBreakdownJson))
        {
            try
            {
                using var doc = System.Text.Json.JsonDocument.Parse(rateBreakdownJson);
                var root = doc.RootElement;
                if (root.TryGetProperty("enabled", out var enEl)) enabled = enEl.GetBoolean();
                if (root.TryGetProperty("complimentaryAllocationName", out var nameEl)) allocationName = nameEl.GetString() ?? allocationName;
                if (root.TryGetProperty("complimentaryFoodAmount", out var foodEl) && foodEl.TryGetDecimal(out var f)) foodAmount = f;
                if (root.TryGetProperty("vatRate", out var vatEl) && vatEl.TryGetDecimal(out var v)) vatRate = v;
                if (root.TryGetProperty("serviceChargeRate", out var scEl) && scEl.TryGetDecimal(out var s)) scRate = s;
                if (root.TryGetProperty("breakfastTaxable", out var breakfastTaxableEl)) breakfastTaxable = breakfastTaxableEl.GetBoolean();
                if (root.TryGetProperty("breakfastVatRate", out var breakfastVatEl) && breakfastVatEl.TryGetDecimal(out var parsedBreakfastVat)) breakfastVatRate = parsedBreakfastVat;
                if (root.TryGetProperty("breakfastServiceChargeRate", out var breakfastScEl) && breakfastScEl.TryGetDecimal(out var parsedBreakfastSc)) breakfastScRate = parsedBreakfastSc;
                if (root.TryGetProperty("vatIncludesServiceCharge", out var vatBaseEl)) vatIncludesServiceCharge = vatBaseEl.GetBoolean();
                if (root.TryGetProperty("allowComplimentaryFoodOnDiscountedRooms", out var allowEl)) allowOnDiscounted = allowEl.GetBoolean();
            }
            catch (JsonException ex)
            {
                throw new InvalidOperationException(
                    "The synced room-rate breakdown configuration is malformed. Sync again before running offline Night Audit.",
                    ex);
            }
        }

        if (!enabled)
        {
            return new RoomRateBreakdownResult(grossRate, 0m, 0m, 0m, allocationName, false);
        }

        bool foodSuppressed = false;
        if (corporateFoodAllocationOverride.HasValue)
        {
            foodSuppressed = !corporateFoodAllocationOverride.Value;
        }
        else if (hasDiscount && !allowOnDiscounted)
        {
            foodSuppressed = true;
        }

        decimal effectiveFood = foodSuppressed ? 0m : foodAmount;
        decimal denominator = vatIncludesServiceCharge
            ? 1m + scRate + vatRate * (1m + scRate)
            : 1m + vatRate + scRate;
        decimal grossMinusFood = Math.Max(0m, grossRate - effectiveFood);
        decimal netAccommodation = denominator > 0m ? grossMinusFood / denominator : grossMinusFood;
        decimal vatAmount = netAccommodation * vatRate;
        decimal scAmount = netAccommodation * scRate;

        decimal r(decimal val) => Math.Round(val, 2, MidpointRounding.AwayFromZero);

        decimal netR = r(netAccommodation);
        decimal vatR = r(vatAmount);
        decimal scR = r(scAmount);
        decimal foodR = r(effectiveFood);

        // Penny reconciliation onto netAccommodation
        decimal componentTotal = r(netR + vatR + scR + foodR);
        decimal delta = r(grossRate - componentTotal);
        decimal finalNet = r(netR + delta);
        decimal breakfastDenominator = 1m + breakfastScRate + breakfastVatRate * (1m + breakfastScRate);
        decimal breakfastNet = breakfastTaxable && foodR > 0m && breakfastDenominator > 0m ? r(foodR / breakfastDenominator) : foodR;
        decimal breakfastSc = breakfastTaxable ? r(breakfastNet * breakfastScRate) : 0m;
        decimal breakfastVat = breakfastTaxable ? r(breakfastNet * breakfastVatRate * (1m + breakfastScRate)) : 0m;

        return new RoomRateBreakdownResult(finalNet, foodR, vatR, scR, allocationName, foodR > 0m, breakfastNet, breakfastVat, breakfastSc);
    }

    /// <summary>
    /// Offline Night Audit room-posting entry point. Corporate reservations
    /// are charged to their shared CITY_LEDGER folio, while individual guests
    /// use their reservation folio. Every posting is idempotent by reservation
    /// and business date; Front Desk cannot call this without the dedicated
    /// night_audit:execute permission enforced by OfflinePMSInterop.
    /// Decomposes gross room rates into Net Accommodation (GL 4050), Complimentary
    /// Breakfast Allocation (GL 4250), VAT (GL 2200), and Service Charge (GL 2210).
    /// </summary>
    public async Task<object> PostNightAuditRoomChargesAsync(string propertyId, string userId, string deviceId, DateTime? auditDate = null)
    {
        await AssertNightAuditAllowsAsync(propertyId, auditDate);
        var property = await _dbContext.Properties.FindAsync(propertyId);
        if (property == null) throw new InvalidOperationException("Property is not available offline.");
        var businessDate = (auditDate ?? property.BusinessDate).Date;

        var reservations = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .Include(r => r.CorporateAccount)
            .Where(r => r.PropertyId == propertyId && r.Status == "CHECKED_IN" && r.CheckInDate.Date <= businessDate && r.CheckOutDate.Date > businessDate)
            .ToListAsync();

        var posted = 0;
        var skipped = 0;
        var total = 0m;
        var errors = new List<object>();

        foreach (var reservation in reservations)
        {
            try
            {
                var assignment = reservation.Rooms.FirstOrDefault(room => room.Status == "ACTIVE") ?? reservation.Rooms.FirstOrDefault();
                if (assignment == null) { skipped++; continue; }

                var folio = reservation.CorporateAccountId != null
                    ? await GetCorporateFolioAsync(reservation)
                    : await _dbContext.Folios.FirstOrDefaultAsync(f => f.ReservationId == reservation.Id && f.Status == "OPEN");
                if (folio == null) throw new InvalidOperationException("Open folio is missing.");

                var roomType = await _dbContext.RoomTypes.FirstOrDefaultAsync(type => type.Id == assignment.RoomTypeId);
                var rate = roomType?.BasePrice ?? 0m;
                var ratePlanId = reservation.CorporateAccount?.RatePlanId ?? reservation.RatePlanId;
                if (!string.IsNullOrWhiteSpace(ratePlanId))
                {
                    var configuredRate = await _dbContext.Rates.FirstOrDefaultAsync(item => item.RatePlanId == ratePlanId && item.RoomTypeId == assignment.RoomTypeId);
                    if (configuredRate != null) rate = configuredRate.Amount;
                }
                if (rate <= 0m) { skipped++; continue; }

                var operationKey = $"ROOM_CHARGE_{reservation.Id}_{businessDate:yyyy-MM-dd}";
                if (CheckFolioIdempotency(folio, operationKey)) { skipped++; continue; }

                bool? corporateOverride = null;
                if (!string.IsNullOrWhiteSpace(ratePlanId))
                {
                    var plan = await _dbContext.RatePlans.FirstOrDefaultAsync(p => p.Id == ratePlanId);
                    // Match the cloud rule: only a linked corporate account
                    // represents a corporate stay. A normal room reservation
                    // may use a rate plan labelled CORPORATE and still gets
                    // the standard food allocation.
                    if (plan != null && reservation.CorporateAccountId != null)
                    {
                        corporateOverride = plan.IncludeFoodAllocation;
                    }
                }

                bool hasDiscount = (assignment.DiscountAmount > 0 || assignment.DiscountPercent > 0 || !string.IsNullOrWhiteSpace(assignment.DiscountApprovalId));
                var breakdown = DecomposeRoomRate(rate, property.RateBreakdownJson, hasDiscount, corporateOverride);

                if (breakdown.ComplimentaryFoodAmount > 0 || breakdown.VatAmount > 0 || breakdown.ServiceChargeAmount > 0)
                {
                    // 1. Net Accommodation (GL 4050 / ROOM)
                    await RecordChargeAsync(
                        folio.Id,
                        breakdown.NetAccommodation,
                        $"Net Accommodation for {businessDate:yyyy-MM-dd}",
                        userId,
                        deviceId,
                        operationKey,
                        requireFrontdeskSession: false,
                        source: "ROOM_CHARGE",
                        reservationId: reservation.Id,
                        revenueCategory: "ROOM",
                        revenueClass: "ROOM");

                    // 2. Complimentary Breakfast Allocation (GL 4250 / FNB)
                    if (breakdown.ComplimentaryFoodAmount > 0)
                    {
                        await RecordChargeAsync(
                            folio.Id,
                            breakdown.ComplimentaryFoodNetRevenue,
                            $"{breakdown.ComplimentaryAllocationName} for {businessDate:yyyy-MM-dd}",
                            userId,
                            deviceId,
                            $"{operationKey}:FNB",
                            requireFrontdeskSession: false,
                            source: "ROOM_CHARGE",
                            reservationId: reservation.Id,
                            revenueCategory: "FNB",
                            revenueClass: "FOOD");
                    }

                    if (breakdown.ComplimentaryFoodVatAmount > 0m)
                    {
                        await RecordChargeAsync(folio.Id, breakdown.ComplimentaryFoodVatAmount,
                            $"Breakfast VAT for {businessDate:yyyy-MM-dd}", userId, deviceId, $"{operationKey}:FNB:VAT",
                            requireFrontdeskSession: false, source: "ROOM_CHARGE", reservationId: reservation.Id,
                            itemType: "TAX", revenueCategory: "TAX", revenueClass: "VAT");
                    }
                    if (breakdown.ComplimentaryFoodServiceChargeAmount > 0m)
                    {
                        await RecordChargeAsync(folio.Id, breakdown.ComplimentaryFoodServiceChargeAmount,
                            $"Breakfast Service Charge for {businessDate:yyyy-MM-dd}", userId, deviceId, $"{operationKey}:FNB:SC",
                            requireFrontdeskSession: false, source: "ROOM_CHARGE", reservationId: reservation.Id,
                            revenueCategory: "OTHER", revenueClass: "SERVICE_CHARGE");
                    }

                    // 3. VAT (GL 2200 / TAX)
                    if (breakdown.VatAmount > 0)
                    {
                        await RecordChargeAsync(
                            folio.Id,
                            breakdown.VatAmount,
                            $"VAT for {businessDate:yyyy-MM-dd}",
                            userId,
                            deviceId,
                            $"{operationKey}:VAT",
                            requireFrontdeskSession: false,
                            source: "ROOM_CHARGE",
                            reservationId: reservation.Id,
                            itemType: "TAX",
                            revenueCategory: "TAX",
                            revenueClass: "VAT");
                    }

                    // 4. Service Charge (GL 2210 / SERVICE_CHARGE)
                    if (breakdown.ServiceChargeAmount > 0)
                    {
                        await RecordChargeAsync(
                            folio.Id,
                            breakdown.ServiceChargeAmount,
                            $"Service Charge for {businessDate:yyyy-MM-dd}",
                            userId,
                            deviceId,
                            $"{operationKey}:SC",
                            requireFrontdeskSession: false,
                            source: "ROOM_CHARGE",
                            reservationId: reservation.Id,
                            revenueCategory: "OTHER",
                            revenueClass: "SERVICE_CHARGE");
                    }
                }
                else
                {
                    // Single gross charge line
                    await RecordChargeAsync(
                        folio.Id,
                        rate,
                        $"Room Charge for {businessDate:yyyy-MM-dd}",
                        userId,
                        deviceId,
                        operationKey,
                        requireFrontdeskSession: false,
                        source: "ROOM_CHARGE",
                        reservationId: reservation.Id);
                }

                posted++;
                total += rate;
            }
            catch (Exception ex)
            {
                errors.Add(new { reservationId = reservation.Id, confirmationNumber = reservation.ConfirmationNumber, error = ex.Message });
            }
        }

        return new { success = errors.Count == 0, businessDate, eligible = reservations.Count, posted, skipped, total, errors };
    }

    public async Task<bool> RecordCreditAsync(string folioId, decimal amount, string description, string userId, string deviceId, string? idempotencyKey = null)
    {
        var folio = await _dbContext.Folios.FindAsync(folioId);
        if (folio == null) return false;
        await AssertNightAuditAllowsAsync(folio.PropertyId);
        var creditSession = await GetActiveFrontdeskSessionAsync(folio.PropertyId, userId);
        if (creditSession == null)
            throw new InvalidOperationException("Open your front desk cashier session before posting a credit adjustment.");
        if (amount <= 0) throw new InvalidOperationException("Credit amount must be positive.");
        if (!string.IsNullOrEmpty(idempotencyKey) && CheckFolioIdempotency(folio, idempotencyKey)) return true;
        var property = await _dbContext.Properties.FindAsync(folio.PropertyId);
        if (property != null && amount >= property.CreditAdjustmentApprovalThreshold && property.OfflineHighValueDepositPolicy == "BLOCK")
            throw new InvalidOperationException("Credit adjustments are blocked while offline. Connect to the server for manager approval.");
        var requiresApproval = property != null && amount >= property.CreditAdjustmentApprovalThreshold && property.OfflineHighValueDepositPolicy == "ALLOW_WITH_APPROVAL";
        if (!requiresApproval) folio.AvailableCredit += amount;
        folio.UpdatedAt = DateTime.UtcNow;
        folio.IsDirty = true;
        folio.LocalSequence++;
        int eventVersion = folio.Version;
        folio.Version++;

        UpdateFolioTransactionsJson(folio, "credits", new
        {
            id = Guid.NewGuid().ToString(),
            amount,
            remainingAmount = amount,
            description,
            type = "CREDIT_ADJUSTMENT",
            source = "ROOM_DOWNGRADE_CREDIT",
            status = requiresApproval ? "PENDING_APPROVAL" : "PENDING_SYNC",
            idempotencyKey,
            frontdeskSessionId = creditSession.Id,
            createdAt = DateTime.UtcNow
        });

        if (!requiresApproval && folio.NetBalance > 0m)
        {
            var debitAmount = Math.Min(folio.NetBalance, amount);
            ApplyCreditToTransactionsJson(folio, debitAmount);
            folio.AvailableCredit -= debitAmount;
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = folio.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "FOLIO",
            AggregateId = folioId,
            AggregateVersion = eventVersion,
            EventType = requiresApproval ? "CREDIT_ADJUSTMENT_REQUEST" : "ROOM_CREDIT",
            Sequence = folio.LocalSequence,
            IdempotencyKey = idempotencyKey ?? Guid.NewGuid().ToString(),
            PayloadJson = JsonSerializer.Serialize(new { amount, description, currency = folio.Currency ?? "NGN", businessDate = creditSession?.BusinessDate, originalBusinessDate = creditSession?.BusinessDate, idempotencyKey, requiresApproval, frontdeskSessionId = creditSession?.Id })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<LocalFrontdeskSession?> GetActiveFrontdeskSessionAsync(string propertyId, string staffId)
    {
        return await _dbContext.FrontdeskSessions.FirstOrDefaultAsync(session =>
            session.PropertyId == propertyId
            && session.StaffId == staffId
            && (session.Status == "OPEN" || session.Status == "CLOSING"
                || session.ControlStatus == "OPEN" || session.ControlStatus == "RETURNED")
            && (string.IsNullOrWhiteSpace(session.ControlStatus)
                || session.ControlStatus == "OPEN"
                || session.ControlStatus == "RETURNED"));
    }

    public async Task<LocalFrontdeskSession?> GetLatestFrontdeskSessionAsync(string propertyId, string staffId)
    {
        // A historical submitted/reconciled row can be newer than an open
        // session after recovery or delayed cloud reconciliation. The live
        // session must win so the cashier resumes the existing till instead
        // of being shown the New Shift Setup screen.
        var active = await GetActiveFrontdeskSessionAsync(propertyId, staffId);
        if (active != null) return active;

        return await _dbContext.FrontdeskSessions
            .Where(session => session.PropertyId == propertyId && session.StaffId == staffId)
            .OrderByDescending(session => session.UpdatedAt)
            .ThenByDescending(session => session.CreatedAt)
            .FirstOrDefaultAsync();
    }

    public async Task<object> GetFrontdeskSessionSummaryAsync(string sessionId)
    {
        var session = await _dbContext.FrontdeskSessions.FirstOrDefaultAsync(item => item.Id == sessionId);
        if (session == null) throw new InvalidOperationException("Front desk session not found.");

        var staff = await _dbContext.Staff.FirstOrDefaultAsync(item => item.Id == session.StaffId);
        var account = await _dbContext.CashAccounts.FirstOrDefaultAsync(item => item.Id == session.CashAccountId);
        var property = await _dbContext.Properties.FirstOrDefaultAsync(item => item.Id == session.PropertyId);
        var businessDate = session.BusinessDate.Date;
        var operationalReservations = await _dbContext.Reservations
            .Where(reservation => reservation.PropertyId == session.PropertyId
                && ((reservation.CheckInDate.Date == businessDate
                    && reservation.Status == "CONFIRMED"
                    && !reservation.LateArrivalExpected)
                || (reservation.CheckOutDate.Date == businessDate
                    && reservation.Status == "CHECKED_IN")))
            .Select(reservation => new { reservation.CheckInDate, reservation.CheckOutDate, reservation.Status, reservation.LateArrivalExpected })
            .ToListAsync();
        var pendingArrivals = operationalReservations.Count(reservation => reservation.CheckInDate.Date == businessDate && reservation.Status == "CONFIRMED" && !reservation.LateArrivalExpected);
        var pendingDepartures = operationalReservations.Count(reservation => reservation.CheckOutDate.Date == businessDate && reservation.Status == "CHECKED_IN");
        var movements = await _dbContext.PosCashMovements
            .Where(item => item.FrontdeskSessionId == sessionId || (item.FrontdeskSessionId == null && item.PropertyId == session.PropertyId && item.CreatedAt >= session.OpenedAt && item.CreatedAt <= (session.ClosedAt ?? DateTime.UtcNow)))
            .OrderByDescending(item => item.CreatedAt)
            .ToListAsync();

        // The offline report must hydrate the same guest and room context as
        // the online report. Without these includes, EF returns the folio
        // ledger but leaves Reservation/Guest/Room navigations null, producing
        // blank room and guest columns in the A4 control sheet.
        var folios = await _dbContext.Folios
            .Where(item => item.PropertyId == session.PropertyId)
            .Include(item => item.Reservation)
                .ThenInclude(reservation => reservation!.Guest)
            .Include(item => item.Reservation)
                .ThenInclude(reservation => reservation!.Rooms)
                    .ThenInclude(reservationRoom => reservationRoom.Room)
            .ToListAsync();
        var rows = new List<Dictionary<string, object?>>();
        decimal cashPayments = 0m, cardPayments = 0m, bankTransfers = 0m, otherPayments = 0m;
        decimal roomCharges = 0m, laundryCharges = 0m, otherCharges = 0m;
        int paymentCount = 0, chargeCount = 0;

        foreach (var folio in folios)
        {
            if (string.IsNullOrWhiteSpace(folio.TransactionsJson)) continue;
            try
            {
                using var document = JsonDocument.Parse(folio.TransactionsJson);
                
                var reservation = folio.Reservation;
                var guestName = reservation?.Guest == null ? null : $"{reservation.Guest.FirstName} {reservation.Guest.LastName}".Trim();
                // Reports use the guest-facing room number only (for example
                // 203), not the hierarchical display label (1.2.203).
                var rooms = reservation?.Rooms.Select(room => room.Room?.Number ?? room.Room?.DisplayName).Where(number => !string.IsNullOrWhiteSpace(number)).ToArray() ?? Array.Empty<string>();
                var roomNumber = rooms.FirstOrDefault() ?? "—";

                // Only include transactions that belong to this session.
                // Each item/payment/credit in TransactionsJson carries a frontdeskSessionId
                // field written at recording time. Filtering here prevents transactions from
                // other sessions (or night-audit postings) from appearing in this shift's
                // activity view and prevents double-counting across sessions.
                bool BelongsToSession(JsonElement item)
                {
                    if (item.TryGetProperty("frontdeskSessionId", out var sid))
                    {
                        var sidStr = sid.ValueKind == JsonValueKind.Null ? null : sid.GetString();
                        // If the item has a session ID it must match this session.
                        // If it has no session ID (older records / night-audit) include it
                        // only when the session has no closed time (still open) and the
                        // item timestamp falls within the session window.
                        if (!string.IsNullOrEmpty(sidStr))
                            return sidStr == sessionId;
                    }
                    // Fallback: include un-tagged items within the session time window.
                    if (item.TryGetProperty("createdAt", out var ca) &&
                        DateTime.TryParse(ca.GetString(), out var caDate))
                        return caDate >= session.OpenedAt && caDate <= (session.ClosedAt ?? DateTime.UtcNow);
                    return false;
                }

                Action<JsonElement, string, string> processArray = (arrayElement, defaultType, defaultKind) =>
                {
                    foreach (var item in arrayElement.EnumerateArray())
                    {
                        // Skip items belonging to a different session.
                        if (!BelongsToSession(item)) continue;

                        var createdAt = item.TryGetProperty("createdAt", out var createdAtElement) && DateTime.TryParse(createdAtElement.GetString(), out var parsedCreatedAt) ? parsedCreatedAt : folio.UpdatedAt;
                        var amount = ReadDecimal(item, "amount");
                        if (amount == 0) continue;

                        var type = item.TryGetProperty("type", out var itemType) ? itemType.GetString() : defaultType;
                        var eventInvoiceId = item.TryGetProperty("eventInvoiceId", out var eventInvoiceElement) && eventInvoiceElement.ValueKind != JsonValueKind.Null
                            ? eventInvoiceElement.GetString()
                            : null;
                        var source = item.TryGetProperty("source", out var sourceElement) ? sourceElement.GetString() : null;
                        var category = string.Equals(folio.Type, "CITY_LEDGER", StringComparison.OrdinalIgnoreCase)
                            ? "CITY_LEDGER"
                            : !string.IsNullOrWhiteSpace(eventInvoiceId) || type?.Contains("EVENT_INVOICE", StringComparison.OrdinalIgnoreCase) == true || source?.Contains("EVENT_INVOICE", StringComparison.OrdinalIgnoreCase) == true
                                ? "EVENT_INVOICE"
                                : "ROOM_FOLIO";

                        // PAYMENT-type entries in the items[] array are mirror records of
                        // the entries in payments[]. Skip them here to prevent double-counting
                        // — payments[] is processed separately as kind=PAYMENT below.
                        if (defaultKind == "FOLIO_ITEM" && type == "PAYMENT") continue;

                        // Accumulate totals.
                        if (defaultKind == "PAYMENT")
                        {
                            var payStatus = item.TryGetProperty("status", out var ps) ? ps.GetString() ?? "COMPLETED" : "COMPLETED";
                            if (!payStatus.Equals("COMPLETED", StringComparison.OrdinalIgnoreCase) && !payStatus.Equals("PARTIALLY_REFUNDED", StringComparison.OrdinalIgnoreCase))
                                continue;
                            paymentCount++;
                            var method = item.TryGetProperty("method", out var mv) ? mv.GetString() ?? "" : "";
                            if (method.Equals("CASH", StringComparison.OrdinalIgnoreCase)) cashPayments += Math.Abs(amount);
                            else if (method.Equals("CARD", StringComparison.OrdinalIgnoreCase) || method.Equals("CREDIT_CARD", StringComparison.OrdinalIgnoreCase) || method.Equals("DEBIT_CARD", StringComparison.OrdinalIgnoreCase) || method.Equals("POS", StringComparison.OrdinalIgnoreCase) || method.Equals("CARD_OFFLINE", StringComparison.OrdinalIgnoreCase)) cardPayments += Math.Abs(amount);
                            else if (method.Equals("BANK_TRANSFER", StringComparison.OrdinalIgnoreCase) || method.Equals("TRANSFER", StringComparison.OrdinalIgnoreCase)) bankTransfers += Math.Abs(amount);
                            else otherPayments += Math.Abs(amount);
                        }
                        else if (defaultKind == "FOLIO_ITEM")
                        {
                            chargeCount++;
                            var src = item.TryGetProperty("source", out var sv) ? sv.GetString() ?? "" : "";
                            if (src.Equals("ROOM_CHARGE", StringComparison.OrdinalIgnoreCase) || type?.Equals("ROOM_CHARGE", StringComparison.OrdinalIgnoreCase) == true) roomCharges += Math.Abs(amount);
                            else if (src.Contains("LAUNDRY", StringComparison.OrdinalIgnoreCase)) laundryCharges += Math.Abs(amount);
                            else otherCharges += Math.Abs(amount);
                        }

                        rows.Add(new Dictionary<string, object?>
                        {
                            ["id"] = item.TryGetProperty("id", out var itemId) ? itemId.GetString() : Guid.NewGuid().ToString(),
                            ["kind"] = defaultKind,
                            ["category"] = category,
                            ["date"] = createdAt,
                            ["direction"] = (defaultKind == "PAYMENT" || defaultKind == "CREDIT") ? "INFLOW" : (amount >= 0 ? "CHARGE" : "OUTFLOW"),
                            ["amount"] = Math.Abs(amount),
                            ["currency"] = folio.Currency ?? "NGN",
                            ["method"] = item.TryGetProperty("method", out var methodVal) ? methodVal.GetString() ?? "FOLIO" : "FOLIO",
                            ["type"] = type,
                            ["description"] = item.TryGetProperty("description", out var description) ? description.GetString() : (item.TryGetProperty("notes", out var notes) ? notes.GetString() : "Folio transaction"),
                            ["reference"] = item.TryGetProperty("idempotencyKey", out var key) ? key.GetString() : null,
                            ["shiftReference"] = session.ShiftReference ?? "",
                            ["folioNumber"] = folio.Id,
                            ["confirmationNumber"] = reservation?.ConfirmationNumber,
                            ["guest"] = guestName,
                            ["guestName"] = guestName,
                            ["room"] = roomNumber,
                            ["roomNumber"] = roomNumber,
                            ["rooms"] = rooms,
                        });
                    }
                };

                if (document.RootElement.TryGetProperty("items", out var itemsArray) && itemsArray.ValueKind == JsonValueKind.Array)
                    processArray(itemsArray, "CHARGE", "FOLIO_ITEM");

                if (document.RootElement.TryGetProperty("payments", out var paymentsArray) && paymentsArray.ValueKind == JsonValueKind.Array)
                    processArray(paymentsArray, "PAYMENT", "PAYMENT");

                if (document.RootElement.TryGetProperty("credits", out var creditsArray) && creditsArray.ValueKind == JsonValueKind.Array)
                    processArray(creditsArray, "CREDIT_ADJUSTMENT", "CREDIT");
            }
            catch (JsonException) { }
        }

        var cashRefunds = movements.Where(item => item.Type.Equals("REFUND", StringComparison.OrdinalIgnoreCase) || item.Type.Equals("REFUND_CASH", StringComparison.OrdinalIgnoreCase)).Sum(item => item.Amount);
        var cashIn = movements.Where(item => item.Type.Equals("CASH_IN", StringComparison.OrdinalIgnoreCase) || item.Type.Equals("CASH_TRANSFER_IN", StringComparison.OrdinalIgnoreCase)).Sum(item => item.Amount);
        var cashDrops = movements.Where(item => item.Type.Equals("CASH_DROP", StringComparison.OrdinalIgnoreCase)).Sum(item => item.Amount);
        var paidOuts = movements.Where(item => item.Type.Equals("PAID_OUT", StringComparison.OrdinalIgnoreCase)).Sum(item => item.Amount);
        var transfersOut = movements.Where(item => item.Type.Equals("CASH_TRANSFER_OUT", StringComparison.OrdinalIgnoreCase)).Sum(item => item.Amount);
        foreach (var movement in movements)
        {
            rows.Add(new Dictionary<string, object?> { ["kind"] = "CASH_MOVEMENT", ["date"] = movement.CreatedAt, ["amount"] = movement.Amount, ["method"] = "CASH", ["description"] = movement.Notes ?? movement.ReasonCode, ["type"] = movement.Type, ["folioId"] = null });
        }

        var totalPayments = cashPayments + cardPayments + bankTransfers + otherPayments;
        var totalCharges = roomCharges + laundryCharges + otherCharges;
        var expectedCash = session.OpeningFloat + cashPayments + cashIn - cashDrops - paidOuts - transfersOut - cashRefunds;
        var cashTouched = session.OpeningFloat > 0m || cashPayments > 0m || movements.Count > 0;
        var isCashlessShift = !cashTouched && Math.Abs(expectedCash) < 0.005m;
        return new
        {
            property = property == null ? null : new
            {
                name = property.Name,
                address = property.Address,
                city = property.City,
                state = property.State,
                phone = property.Phone,
                email = property.Email,
                baseCurrency = property.Currency,
            },
            session = new { session.Id, session.ShiftReference, session.PropertyId, session.BusinessDate, session.Status, session.OpeningFloat, expectedCash, cashTouched, isCashlessShift, session.DeclaredCash, session.Variance, session.OpenedAt, session.ClosedAt, staffName = staff == null ? "Unknown cashier" : $"{staff.FirstName} {staff.LastName}".Trim(), till = account?.Name ?? "Assigned till" },
            payments = new { count = paymentCount, cash = cashPayments, card = cardPayments, bankTransfer = bankTransfers, other = otherPayments, total = totalPayments },
            charges = new { count = chargeCount, room = roomCharges, laundry = laundryCharges, other = otherCharges, total = totalCharges },
            cash = new { openingFloat = session.OpeningFloat, cashIn, cashDrops, paidOuts, transfersOut, refunds = cashRefunds, expected = expectedCash, cashTouched, isCashlessShift, cashMovementCount = movements.Count, declared = session.DeclaredCash, variance = session.Variance ?? (session.DeclaredCash.HasValue ? session.DeclaredCash.Value - expectedCash : (decimal?)null) },
            exceptions = new { pendingSync = await _dbContext.OutboxEvents.CountAsync(item => item.PropertyId == session.PropertyId && (item.Status == "PENDING" || item.Status == "FAILED" || item.Status == "CONFLICT") && item.CreatedAt >= session.OpenedAt), failedSync = await _dbContext.OutboxEvents.CountAsync(item => item.PropertyId == session.PropertyId && (item.Status == "FAILED" || item.Status == "CONFLICT") && item.CreatedAt >= session.OpenedAt), pendingArrivals, pendingDepartures },
            rows = rows.OrderByDescending(item => item["date"]).ToList()
        };
    }

    public async Task<List<LocalCashAccount>> GetCashAccountsAsync(string propertyId)
    {
        // The system recovery till holds late postings and is not a cashier drawer.
        return await _dbContext.CashAccounts
            .Where(account => account.PropertyId == propertyId && account.IsActive && account.Type == "FRONTDESK_TILL" && account.Name != "Front Desk Recovery")
            .OrderBy(account => account.Name)
            .ToListAsync();
    }

    public async Task<object> GetFrontdeskReconciliationReportAsync(string propertyId, DateTime startDate, DateTime endDate)
    {
        // Date-only requests must include the full closing day, not just
        // midnight. This is especially important for the offline end-of-day
        // report, where the web client sends the same date for both bounds.
        startDate = startDate.Date;
        endDate = endDate.Date.AddDays(1).AddTicks(-1);
        var sessions = await _dbContext.FrontdeskSessions
            .Where(session => session.PropertyId == propertyId && session.BusinessDate >= startDate.Date && session.BusinessDate <= endDate.Date)
            .OrderByDescending(session => session.BusinessDate)
            .ThenByDescending(session => session.OpenedAt)
            .ToListAsync();

        var movements = await _dbContext.PosCashMovements
            .Where(movement => movement.PropertyId == propertyId && movement.CreatedAt >= startDate && movement.CreatedAt <= endDate)
            .OrderByDescending(movement => movement.CreatedAt)
            .ToListAsync();

        var folios = await _dbContext.Folios
            .Where(folio => folio.PropertyId == propertyId)
            .Include(folio => folio.Reservation)
            .ThenInclude(reservation => reservation!.Guest)
            .Include(folio => folio.Reservation)
            .ThenInclude(reservation => reservation!.Rooms)
            .ThenInclude(room => room.Room)
            .ToListAsync();

        var sessionById = sessions.ToDictionary(session => session.Id);
        var accountIds = sessions.Select(session => session.CashAccountId).Distinct().ToList();
        var accounts = await _dbContext.CashAccounts.Where(account => accountIds.Contains(account.Id)).ToDictionaryAsync(account => account.Id);
        var rows = new List<Dictionary<string, object?>>();

        foreach (var movement in movements)
        {
            var inflow = movement.Type is "OPENING_FLOAT" or "PAYMENT" or "CASH_TRANSFER_IN";
            var session = sessionById.Values.FirstOrDefault(item => item.CashAccountId == movement.SourceAccountId && item.BusinessDate == movement.BusinessDate);
            rows.Add(new Dictionary<string, object?>
            {
                ["id"] = movement.Id,
                ["kind"] = "CASH_MOVEMENT",
                ["date"] = movement.CreatedAt,
                ["direction"] = inflow ? "INFLOW" : "OUTFLOW",
                ["amount"] = movement.Amount,
                ["currency"] = movement.Currency,
                // Cash movements are not folio payments. Leaving method null
                // keeps the shift folio-payment table limited to guest
                // deposits and prevents cash drops/paid-outs being listed as
                // guest payments.
                ["method"] = null,
                ["type"] = movement.Type,
                ["description"] = movement.Notes ?? movement.ReasonCode,
                ["reference"] = movement.ReceiptReference ?? movement.OperationId,
                ["shiftReference"] = session?.ShiftReference ?? "",
                ["folioNumber"] = null,
                ["confirmationNumber"] = null,
                ["guest"] = null,
                ["rooms"] = Array.Empty<string>(),
            });
        }

        foreach (var folio in folios)
        {
            if (string.IsNullOrWhiteSpace(folio.TransactionsJson)) continue;
            try
            {
                using var document = JsonDocument.Parse(folio.TransactionsJson);
                if (!document.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) continue;
                var reservation = folio.Reservation;
                var guestName = reservation?.Guest == null ? null : $"{reservation.Guest.FirstName} {reservation.Guest.LastName}".Trim();
                // Reports use the guest-facing room number only (for example
                // 203), not the hierarchical display label (1.2.203).
                var rooms = reservation?.Rooms.Select(room => room.Room?.Number ?? room.Room?.DisplayName).Where(number => !string.IsNullOrWhiteSpace(number)).ToArray() ?? Array.Empty<string>();
                var roomNumber = rooms.FirstOrDefault() ?? "—";

                foreach (var item in items.EnumerateArray())
                {
                    var createdAt = item.TryGetProperty("createdAt", out var createdAtElement) && DateTime.TryParse(createdAtElement.GetString(), out var parsedCreatedAt) ? parsedCreatedAt : folio.UpdatedAt;
                    if (createdAt < startDate || createdAt > endDate) continue;
                    var amount = ReadDecimal(item, "amount");
                    rows.Add(new Dictionary<string, object?>
                    {
                        ["id"] = item.TryGetProperty("id", out var itemId) ? itemId.GetString() : Guid.NewGuid().ToString(),
                        ["kind"] = "FOLIO_ITEM",
                        ["date"] = createdAt,
                        ["direction"] = amount >= 0 ? "INFLOW" : "OUTFLOW",
                        ["amount"] = Math.Abs(amount),
                        ["currency"] = folio.Currency ?? "NGN",
                        ["method"] = "FOLIO",
                        ["type"] = item.TryGetProperty("type", out var itemType) ? itemType.GetString() : "CHARGE",
                        ["description"] = item.TryGetProperty("description", out var description) ? description.GetString() : "Folio transaction",
                        ["reference"] = item.TryGetProperty("idempotencyKey", out var key) ? key.GetString() : null,
                        ["shiftReference"] = "",
                        ["folioNumber"] = folio.Id,
                        ["confirmationNumber"] = reservation?.ConfirmationNumber,
                        ["guest"] = guestName,
                        ["rooms"] = rooms,
                    });
                }

                if (document.RootElement.TryGetProperty("payments", out var payments) && payments.ValueKind == JsonValueKind.Array)
                {
                    foreach (var payment in payments.EnumerateArray())
                    {
                        var createdAt = payment.TryGetProperty("createdAt", out var createdAtElement) && DateTime.TryParse(createdAtElement.GetString(), out var parsedCreatedAt) ? parsedCreatedAt : folio.UpdatedAt;
                        if (createdAt < startDate || createdAt > endDate) continue;
                        var amount = ReadDecimal(payment, "amount");
                        rows.Add(new Dictionary<string, object?>
                        {
                            ["id"] = payment.TryGetProperty("id", out var paymentId) ? paymentId.GetString() : Guid.NewGuid().ToString(),
                            ["kind"] = "PAYMENT",
                            ["date"] = createdAt,
                            ["direction"] = "INFLOW",
                            ["amount"] = Math.Abs(amount),
                            ["currency"] = folio.Currency ?? "NGN",
                            ["method"] = payment.TryGetProperty("method", out var method) ? method.GetString() ?? "OTHER" : "OTHER",
                            ["type"] = "PAYMENT",
                            ["description"] = "Folio payment",
                            ["reference"] = payment.TryGetProperty("idempotencyKey", out var key) ? key.GetString() : null,
                            ["shiftReference"] = "",
                            ["folioNumber"] = folio.Id,
                            ["confirmationNumber"] = reservation?.ConfirmationNumber,
                            ["guest"] = guestName,
                            ["guestName"] = guestName,
                            ["room"] = roomNumber,
                            ["roomNumber"] = roomNumber,
                            ["rooms"] = rooms,
                        });
                    }
                }
            }
            catch (JsonException)
            {
            }
        }

        var checkInLines = folios
            .Where(folio => folio.Reservation != null && folio.Reservation.CheckInDate.Date >= startDate.Date && folio.Reservation.CheckInDate.Date <= endDate.Date)
            .GroupBy(folio => folio.Reservation!.Id)
            .Select(group =>
            {
                var folio = group.First();
                var reservation = folio.Reservation!;
                decimal gross = 0m;
                decimal discounts = 0m;
                foreach (var candidate in group)
                {
                    if (string.IsNullOrWhiteSpace(candidate.TransactionsJson)) continue;
                    try
                    {
                        using var document = JsonDocument.Parse(candidate.TransactionsJson);
                        if (!document.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) continue;
                        foreach (var item in items.EnumerateArray())
                        {
                            var createdAt = item.TryGetProperty("createdAt", out var createdAtElement) && DateTime.TryParse(createdAtElement.GetString(), out var parsedCreatedAt) ? parsedCreatedAt : candidate.UpdatedAt;
                            if (createdAt.Date < startDate.Date || createdAt.Date > endDate.Date) continue;
                            var amount = ReadDecimal(item, "amount");
                            var source = item.TryGetProperty("source", out var sourceElement) ? sourceElement.GetString() : null;
                            var type = item.TryGetProperty("type", out var typeElement) ? typeElement.GetString() : null;
                            if (!string.Equals(source, "ROOM_CHARGE", StringComparison.OrdinalIgnoreCase) && !string.Equals(type, "ROOM_CHARGE", StringComparison.OrdinalIgnoreCase) && !string.Equals(type, "DISCOUNT", StringComparison.OrdinalIgnoreCase) && !string.Equals(type, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase)) continue;
                            if (amount >= 0) gross += amount;
                            else discounts += Math.Abs(amount);
                        }
                    }
                    catch (JsonException) { }
                }
                var room = reservation.Rooms.FirstOrDefault()?.Room;
                var roomNumber = room?.Number ?? room?.DisplayName ?? reservation.RoomNumber ?? "—";
                var guestName = reservation.Guest == null ? "Guest" : $"{reservation.Guest.FirstName} {reservation.Guest.LastName}".Trim();
                return new
                {
                    roomNumber,
                    guestName,
                    grossAmount = gross,
                    discountAmount = discounts,
                    netAmount = Math.Max(0m, gross - discounts),
                    currency = folio.Currency ?? "NGN",
                    confirmationNumber = reservation.ConfirmationNumber,
                };
            })
            .OrderBy(line => line.roomNumber)
            .ToList();

        var paymentSummary = rows
            .Where(row => string.Equals(row["kind"]?.ToString(), "PAYMENT", StringComparison.OrdinalIgnoreCase))
            .GroupBy(row => string.IsNullOrWhiteSpace(row["method"]?.ToString()) ? "OTHER" : row["method"]!.ToString()!.ToUpperInvariant())
            .Select(group => new { method = group.Key, amount = group.Sum(row => row["amount"] is decimal value ? value : Convert.ToDecimal(row["amount"] ?? 0)), count = group.Count() })
            .OrderBy(item => item.method)
            .ToList();

        var inflows = movements.Where(movement => movement.Type is "OPENING_FLOAT" or "PAYMENT" or "CASH_TRANSFER_IN").Sum(movement => movement.Amount);
        var outflows = movements.Where(movement => movement.Type is not ("OPENING_FLOAT" or "PAYMENT" or "CASH_TRANSFER_IN")).Sum(movement => movement.Amount);

        return new
        {
            propertyId,
            startDate,
            endDate,
            sessions = sessions.Select(session => new
            {
                session.Id,
                session.ShiftReference,
                session.BusinessDate,
                session.Status,
                session.OpeningFloat,
                session.SystemExpectedCash,
                session.DeclaredCash,
                session.Variance,
                cashAccount = accounts.TryGetValue(session.CashAccountId, out var account) ? new { account.Id, account.Name, account.Type } : null,
            }),
            rows = rows.OrderByDescending(row => row["date"]).ToList(),
            checkIns = checkInLines,
            paymentSummary,
            totals = new { inflows, outflows, net = inflows - outflows, sessions = sessions.Count },
        };
    }

    private static decimal ReadDecimal(JsonElement element, string propertyName)
    {
        if (!element.TryGetProperty(propertyName, out var value)) return 0m;
        if (value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out var number)) return number;
        return value.ValueKind == JsonValueKind.String && decimal.TryParse(value.GetString(), out var text) ? text : 0m;
    }

    public async Task<LocalFrontdeskSession> OpenFrontdeskSessionAsync(string propertyId, string staffId, string cashAccountId, decimal openingFloat, string deviceId)
    {
        await AssertCanOpenShiftAsync(propertyId);
        var property = await _dbContext.Properties.FindAsync(propertyId);
        AssertFrontdeskBusinessDateIsOpenable(property);
        var existing = await GetActiveFrontdeskSessionAsync(propertyId, staffId);
        if (existing != null) throw new InvalidOperationException("Staff already has an open front desk session.");
        var tillInUse = await _dbContext.FrontdeskSessions.AnyAsync(session => session.PropertyId == propertyId && session.CashAccountId == cashAccountId && session.Status == "OPEN");
        if (tillInUse) throw new InvalidOperationException("Till is already in use by another open session.");
        var now = DateTime.UtcNow;
        var session = new LocalFrontdeskSession
        {
            Id = Guid.NewGuid().ToString(), PropertyId = propertyId, StaffId = staffId, CashAccountId = cashAccountId,
            ShiftReference = $"FD-{now:yyyyMMdd}-{Guid.NewGuid().ToString()[..8].ToUpperInvariant()}",
            BusinessDate = property?.BusinessDate.Date ?? now.Date, OpeningFloat = openingFloat, SystemExpectedCash = openingFloat,
            OpenedAt = now, CreatedAt = now, UpdatedAt = now
        };
        _dbContext.FrontdeskSessions.Add(session);
        if (openingFloat > 0)
        {
            _dbContext.PosCashMovements.Add(new LocalPosCashMovement
            {
                Id = Guid.NewGuid().ToString(), PropertyId = propertyId, DeviceId = deviceId, FrontdeskSessionId = session.Id, UserId = staffId,
                Amount = openingFloat, Type = "OPENING_FLOAT", SourceAccountId = cashAccountId, DestinationAccountId = cashAccountId,
                ReasonCode = "OPEN_SHIFT", OperationId = $"FLOAT-{session.Id}", BusinessDate = session.BusinessDate, CreatedAt = now
            });
        }
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            IdempotencyKey = $"frontdesk-open:{session.Id}", PropertyId = propertyId, DeviceId = deviceId, OperatorId = staffId,
            AggregateType = "FRONTDESK_SESSION", AggregateId = session.Id, EventType = "FRONTDESK_SESSION_OPENED", Sequence = 1,
            PayloadJson = JsonSerializer.Serialize(new { sessionId = session.Id, propertyId, staffId, cashAccountId, session.ShiftReference, session.BusinessDate, openingFloat })
        });
        await _dbContext.SaveChangesAsync();
        return session;
    }

    public async Task<LocalFrontdeskSession> CloseFrontdeskSessionAsync(string sessionId, decimal declaredCash, string staffId, string deviceId)
    {
        var session = await _dbContext.FrontdeskSessions.FirstOrDefaultAsync(item => item.Id == sessionId && item.StaffId == staffId);
        if (session == null) throw new InvalidOperationException("Front desk session not found.");
        var closingStaff = await _dbContext.Staff.FirstOrDefaultAsync(staff => staff.Id == staffId);
        var closingRole = closingStaff?.Role ?? string.Empty;
        if (closingRole.Contains("NIGHT_AUDITOR", StringComparison.OrdinalIgnoreCase)
            || closingRole.Contains("NIGHT AUDITOR", StringComparison.OrdinalIgnoreCase)
            || closingRole.Contains("NIGHT AUDIT", StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException(
                "Night Auditors cannot close Front Desk shifts. The cashier must submit the shift; Night Audit can review and approve it.");
        }
        // Shift submission is a local cashier control. It must remain
        // available while offline events are pending or in conflict; the
        // cloud/Night Auditor reconciles those events after synchronization.
        // AssertNightAuditAllowsAsync is intentionally non-blocking here.
        await AssertNightAuditAllowsAsync(session.PropertyId, session.BusinessDate);
        await AssertFrontdeskOperationsResolvedAsync(session.PropertyId, session.BusinessDate);
        // A returned shift remains operationally CLOSED on the server and is
        // reopened for declaration through controlStatus=RETURNED. Accept
        // either local projection so offline resubmission matches the cloud
        // RETURNED -> SUBMITTED transition.
        if (session.Status != "OPEN" && session.Status != "RETURNED" && session.ControlStatus != "RETURNED")
            throw new InvalidOperationException($"Session is already {session.Status}.");
        var movements = await _dbContext.PosCashMovements.Where(item => item.FrontdeskSessionId == session.Id || (item.FrontdeskSessionId == null && item.PropertyId == session.PropertyId && item.CreatedAt >= session.OpenedAt && item.CreatedAt <= DateTime.UtcNow)).ToListAsync();
        decimal cashPayments = 0m;
        var sessionFolios = await _dbContext.Folios
            .Where(item => item.PropertyId == session.PropertyId && !string.IsNullOrEmpty(item.TransactionsJson))
            .Select(item => item.TransactionsJson)
            .ToListAsync();
        var windowEnd = DateTime.UtcNow;
        foreach (var txJson in sessionFolios)
        {
            if (string.IsNullOrWhiteSpace(txJson)) continue;
            try
            {
                using var doc = JsonDocument.Parse(txJson);
                var paymentsEl = doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("payments", out var pArr) && pArr.ValueKind == JsonValueKind.Array
                    ? pArr
                    : (doc.RootElement.ValueKind == JsonValueKind.Array ? doc.RootElement : default);
                if (paymentsEl.ValueKind != JsonValueKind.Array) continue;
                foreach (var el in paymentsEl.EnumerateArray())
                {
                    if (el.TryGetProperty("type", out var tProp))
                    {
                        var type = tProp.GetString() ?? "";
                        if (!string.IsNullOrEmpty(type) && !type.Equals("PAYMENT", StringComparison.OrdinalIgnoreCase)) continue;
                    }
                    var status = el.TryGetProperty("status", out var stProp) ? stProp.GetString() ?? "COMPLETED" : "COMPLETED";
                    if (!status.Equals("COMPLETED", StringComparison.OrdinalIgnoreCase) && !status.Equals("PARTIALLY_REFUNDED", StringComparison.OrdinalIgnoreCase)) continue;
                    var method = el.TryGetProperty("method", out var mProp) ? mProp.GetString() ?? "" : "";
                    if (!method.Equals("CASH", StringComparison.OrdinalIgnoreCase)) continue;
                    var txSessionId = el.TryGetProperty("frontdeskSessionId", out var sProp) ? sProp.GetString() : null;
                    if (!string.IsNullOrWhiteSpace(txSessionId) && txSessionId != session.Id) continue;
                    if (string.IsNullOrWhiteSpace(txSessionId))
                    {
                        var dateStr = el.TryGetProperty("createdAt", out var dProp) ? dProp.GetString() : el.TryGetProperty("date", out var d2Prop) ? d2Prop.GetString() : null;
                        if (!DateTime.TryParse(dateStr, out var txAt)) continue;
                        var txUtc = txAt.Kind == DateTimeKind.Utc ? txAt : txAt.ToUniversalTime();
                        if (txUtc < session.OpenedAt || txUtc > windowEnd) continue;
                    }
                    if (el.TryGetProperty("amount", out var aProp) && decimal.TryParse(aProp.ToString(), out var amt))
                        cashPayments += Math.Abs(amt);
                }
            }
            catch { /* Ignore malformed folio JSON rows */ }
        }
        var movementPayments = movements.Where(item => item.Type is "PAYMENT").Sum(item => item.Amount);
        var cashIn = movements.Where(item => item.Type is "CASH_IN" or "CASH_TRANSFER_IN").Sum(item => item.Amount);
        var cashOut = movements.Where(item => item.Type is "REFUND" or "REFUND_CASH" or "PAID_OUT" or "CASH_DROP" or "CASH_TRANSFER_OUT").Sum(item => item.Amount);
        var expected = session.OpeningFloat + Math.Max(cashPayments, movementPayments) + cashIn - cashOut;
        session.Status = "CLOSED"; session.ControlStatus = "SUBMITTED"; session.VarianceStatus = Math.Abs(declaredCash - expected) > 0.01m ? "OPEN" : null;
        session.DeclaredCash = declaredCash; session.SystemExpectedCash = expected; session.Variance = declaredCash - expected; session.ClosingAt = DateTime.UtcNow; session.ClosedAt = DateTime.UtcNow;
        session.SubmittedAt = session.ClosingAt; session.SubmittedBy = staffId; session.UpdatedAt = DateTime.UtcNow;
        
        // Clear any previous review statuses since it's a resubmission
        session.ReviewStartedAt = null;
        session.ReviewStartedBy = null;
        session.ApprovalDecision = null;
        session.ApprovalNotes = null;
        session.ReconciliationDecision = null;
        session.ReconciliationNotes = null;
        
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            IdempotencyKey = $"frontdesk-close:{session.Id}:{DateTime.UtcNow.Ticks}", PropertyId = session.PropertyId, DeviceId = deviceId, OperatorId = staffId,
            AggregateType = "FRONTDESK_SESSION", AggregateId = session.Id, EventType = "FRONTDESK_SESSION_CLOSED", Sequence = 2,
            PayloadJson = JsonSerializer.Serialize(new { sessionId = session.Id, declaredCash, systemExpectedCash = expected, variance = session.Variance, businessDate = session.BusinessDate })
        });
        await _dbContext.SaveChangesAsync();
        return session;
    }

    public async Task<LocalFrontdeskSession> ReconcileFrontdeskSessionAsync(string sessionId, string decision, string? notes, string staffId, string deviceId)
    {
        if (decision is not ("APPROVED" or "APPROVED_WITH_VARIANCE" or "REJECTED"))
            throw new InvalidOperationException("Invalid reconciliation decision.");

        var session = await _dbContext.FrontdeskSessions.FirstOrDefaultAsync(item => item.Id == sessionId);
        if (session == null) throw new InvalidOperationException("Front desk session not found.");
        if (session.Status is not ("CLOSED" or "UNDER_REVIEW"))
            throw new InvalidOperationException($"Cannot reconcile session in status {session.Status}.");
        if (session.StaffId == staffId)
            throw new UnauthorizedAccessException("The operator cannot approve their own Front Desk shift.");
        if (decision == "APPROVED" && session.Variance.HasValue && Math.Abs(session.Variance.Value) > 0.01m)
            throw new InvalidOperationException("A session with a cash variance must be approved with variance or rejected.");
        if (decision == "APPROVED_WITH_VARIANCE" && session.Variance.HasValue && Math.Abs(session.Variance.Value) > 0.01m && string.IsNullOrWhiteSpace(notes))
            throw new InvalidOperationException("Reviewer notes are required when approving a cash variance.");

        // Approval is not reconciliation. Keep the local projection aligned
        // with the server control workflow until handover/deposit completes.
        var reviewedAt = DateTime.UtcNow;
        session.Status = decision == "REJECTED"
            ? "RETURNED"
            : decision == "APPROVED_WITH_VARIANCE" ? "APPROVED_WITH_VARIANCE" : "APPROVED";
        session.ReconciledAt = null;
        session.ReconciledBy = null;
        session.ReconciliationDecision = decision;
        session.ReconciliationNotes = notes;
        session.ControlStatus = decision == "REJECTED" ? "RETURNED" : decision;
        session.VarianceStatus = decision == "APPROVED_WITH_VARIANCE"
            ? "ACCEPTED"
            : decision == "APPROVED" ? "BALANCED" : null;
        if (decision == "REJECTED")
        {
            session.DeclaredCash = null;
            session.Variance = null;
            session.ClosedAt = null;
            session.SubmittedAt = null;
            session.SubmittedBy = null;
        }
        session.ReviewStartedAt ??= reviewedAt;
        session.ReviewStartedBy ??= staffId;
        session.ApprovalDecision = decision;
        session.ApprovalNotes = notes;
        session.UpdatedAt = DateTime.UtcNow;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            IdempotencyKey = $"frontdesk-review:{session.Id}:{reviewedAt:O}",
            PropertyId = session.PropertyId, DeviceId = deviceId, OperatorId = staffId,
            AggregateType = "FRONTDESK_SESSION", AggregateId = session.Id, EventType = "FRONTDESK_SESSION_REVIEWED", Sequence = 3,
            PayloadJson = JsonSerializer.Serialize(new { sessionId, decision, notes, status = session.Status, controlStatus = session.ControlStatus, varianceStatus = session.VarianceStatus, reviewedAt, reviewerId = staffId })
        });
        await _dbContext.SaveChangesAsync();
        return session;
    }

    public async Task<bool> RecordPaymentAsync(string folioId, decimal amount, string method, string userId, string deviceId, string? idempotencyKey = null, string? eventInvoiceId = null, string? notes = null)
    {
        var folio = await _dbContext.Folios.FindAsync(folioId);
        if (folio == null) return false;
        if (!string.IsNullOrWhiteSpace(folio.BillingFolioId))
            folio = await _dbContext.Folios.FindAsync(folio.BillingFolioId) ?? folio;
        await AssertNightAuditAllowsAsync(folio.PropertyId);

        var frontdeskSession = await GetActiveFrontdeskSessionAsync(folio.PropertyId, userId);
        if (frontdeskSession == null)
            throw new InvalidOperationException("Open your front desk cashier session before posting a payment.");

        if (!string.IsNullOrEmpty(idempotencyKey) && CheckFolioIdempotency(folio, idempotencyKey))
            return true;

        if (amount <= 0)
            throw new InvalidOperationException("Payment amount must be positive.");
        if (amount > folio.OutstandingBalance + 0.01m)
            throw new InvalidOperationException("Payment amount exceeds the outstanding balance.");

        folio.TotalPayments += amount;
        folio.UpdatedAt = DateTime.UtcNow;
        folio.IsDirty = true;
        folio.LocalSequence++;
        int eventVersion = folio.Version;
        folio.Version++;

        var newPayment = new
        {
            id = Guid.NewGuid().ToString(),
            amount = amount,
            method = method,
            type = "PAYMENT",
            status = "COMPLETED",
            idempotencyKey = idempotencyKey,
            eventInvoiceId = eventInvoiceId,
            notes = notes,
            reference = notes,
            frontdeskSessionId = frontdeskSession.Id,
            createdAt = DateTime.UtcNow
        };

        UpdateFolioTransactionsJson(folio, "payments", newPayment);

        var newItem = new
        {
            id = Guid.NewGuid().ToString(),
            amount = -amount,
            description = $"{method} payment",
            type = "PAYMENT",
            idempotencyKey = idempotencyKey,
            notes = notes,
            frontdeskSessionId = frontdeskSession.Id,
            createdAt = DateTime.UtcNow
        };

        UpdateFolioTransactionsJson(folio, "items", newItem);

        if (frontdeskSession != null && string.Equals(method, "CASH", StringComparison.OrdinalIgnoreCase))
        {
            _dbContext.PosCashMovements.Add(new LocalPosCashMovement
            {
                Id = Guid.NewGuid().ToString(), PropertyId = folio.PropertyId, DeviceId = deviceId, PosSessionId = null, FrontdeskSessionId = frontdeskSession.Id,
                UserId = userId, Amount = amount, Type = "PAYMENT", SourceAccountId = frontdeskSession.CashAccountId,
                DestinationAccountId = frontdeskSession.CashAccountId, ReasonCode = "FOLIO_PAYMENT", OperationId = $"FD-PAYMENT-{newPayment.id}",
                BusinessDate = frontdeskSession.BusinessDate, CreatedAt = DateTime.UtcNow
            });
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = folio.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "FOLIO",
            AggregateId = folioId,
            AggregateVersion = eventVersion,
            EventType = "POST_PAYMENT",
            Sequence = folio.LocalSequence,
            IdempotencyKey = idempotencyKey ?? Guid.NewGuid().ToString(),
            PayloadJson = JsonSerializer.Serialize(new { amount, method, notes, reference = notes, reservationId = folio.ReservationId, currency = folio.Currency ?? "NGN", businessDate = frontdeskSession?.BusinessDate, originalBusinessDate = frontdeskSession?.BusinessDate, idempotencyKey, eventInvoiceId, frontdeskSessionId = frontdeskSession?.Id })
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return true;
    }

    public async Task<bool> RequestPaymentCorrectionAsync(string paymentId, string correctedMethod, decimal correctedAmount, string reason, string? supportingReference, string userId, string deviceId, string idempotencyKey)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey)) throw new InvalidOperationException("Payment correction requires an idempotency key.");
        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 10) throw new InvalidOperationException("A correction reason of at least 10 characters is required.");

        var allowedMethods = new[] { "CASH", "POS", "BANK_TRANSFER", "CARD" };
        correctedMethod = (correctedMethod ?? string.Empty).Trim().ToUpperInvariant();
        if (!string.IsNullOrWhiteSpace(correctedMethod) && !allowedMethods.Contains(correctedMethod)) throw new InvalidOperationException("Invalid corrected payment method.");

        var folio = await _dbContext.Folios.FirstOrDefaultAsync(item => item.TransactionsJson.Contains(paymentId));
        if (folio == null) throw new InvalidOperationException("Payment was not found in the local folio cache.");
        await AssertNightAuditAllowsAsync(folio.PropertyId);
        var session = await GetActiveFrontdeskSessionAsync(folio.PropertyId, userId);
        if (session == null) throw new InvalidOperationException("Open your front desk cashier session before requesting a payment correction.");

        using var document = JsonDocument.Parse(folio.TransactionsJson ?? "{}");
        if (!document.RootElement.TryGetProperty("payments", out var payments) || payments.ValueKind != JsonValueKind.Array)
            throw new InvalidOperationException("The payment is not available in the local folio ledger.");
        var payment = payments.EnumerateArray().FirstOrDefault(item => item.TryGetProperty("id", out var id) && id.GetString() == paymentId);
        if (payment.ValueKind == JsonValueKind.Undefined) throw new InvalidOperationException("Payment was not found in the local folio ledger.");
        var originalMethod = payment.TryGetProperty("method", out var methodValue) ? methodValue.GetString() ?? string.Empty : string.Empty;
        var originalAmount = payment.TryGetProperty("amount", out var amountValue) && amountValue.TryGetDecimal(out var parsedAmount) ? parsedAmount : 0m;
        if (correctedAmount <= 0) correctedAmount = originalAmount;
        if (string.IsNullOrWhiteSpace(correctedMethod)) correctedMethod = originalMethod;
        var paymentStatus = payment.TryGetProperty("status", out var statusValue) ? statusValue.GetString() ?? string.Empty : string.Empty;
        var paymentKey = payment.TryGetProperty("idempotencyKey", out var keyValue) ? keyValue.GetString() : null;
        if (!string.Equals(paymentStatus, "COMPLETED", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Only completed payments can be corrected.");
        var advanceDeposit = document.RootElement.TryGetProperty("credits", out var credits) && credits.ValueKind == JsonValueKind.Array
            ? credits.EnumerateArray().FirstOrDefault(credit =>
                credit.TryGetProperty("idempotencyKey", out var creditKey)
                && !string.IsNullOrWhiteSpace(paymentKey)
                && creditKey.GetString() != null
                && paymentKey.Equals($"dep_pay_{creditKey.GetString()}", StringComparison.Ordinal))
            : default;
        if (advanceDeposit.ValueKind == JsonValueKind.Undefined)
            throw new InvalidOperationException("Only an unused advance deposit can be corrected. Online and ordinary payments are not correctable here.");
        var creditStatus = advanceDeposit.TryGetProperty("status", out var creditStatusValue) ? creditStatusValue.GetString() : null;
        var creditAmount = advanceDeposit.TryGetProperty("amount", out var creditAmountValue) && creditAmountValue.TryGetDecimal(out var parsedCreditAmount) ? parsedCreditAmount : 0m;
        var remainingAmount = advanceDeposit.TryGetProperty("remainingAmount", out var remainingValue) && remainingValue.TryGetDecimal(out var parsedRemainingAmount) ? parsedRemainingAmount : 0m;
        if (!(string.Equals(creditStatus, "AVAILABLE", StringComparison.OrdinalIgnoreCase)
            || string.Equals(creditStatus, "PENDING_SYNC", StringComparison.OrdinalIgnoreCase))
            || remainingAmount < creditAmount - 0.01m)
            throw new InvalidOperationException("This advance deposit has already been used and can no longer be corrected.");
        var paymentBusinessDate = payment.TryGetProperty("businessDate", out var paymentDateValue) ? paymentDateValue.GetString() : null;
        var creditBusinessDate = advanceDeposit.TryGetProperty("businessDate", out var creditDateValue) ? creditDateValue.GetString() : null;
        if (!DateTime.TryParse(paymentBusinessDate, out var parsedPaymentBusinessDate)
            || !DateTime.TryParse(creditBusinessDate, out var parsedCreditBusinessDate)
            || parsedPaymentBusinessDate.Date != session.BusinessDate.Date
            || parsedCreditBusinessDate.Date != session.BusinessDate.Date)
            throw new InvalidOperationException("Advance deposit corrections are available only on the current business date.");
        if (string.Equals(originalMethod, correctedMethod, StringComparison.OrdinalIgnoreCase) && Math.Abs(originalAmount - correctedAmount) < 0.005m) throw new InvalidOperationException("The payment method and amount are unchanged.");
        if (await _dbContext.OutboxEvents.AnyAsync(item => item.IdempotencyKey == idempotencyKey)) return true;

        folio.UpdatedAt = DateTime.UtcNow;
        folio.IsDirty = true;
        folio.LocalSequence++;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = folio.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "FOLIO",
            AggregateId = folio.Id,
            AggregateVersion = folio.Version,
            EventType = "PAYMENT_CORRECTION_REQUESTED",
            Sequence = folio.LocalSequence,
            IdempotencyKey = idempotencyKey,
            PayloadJson = JsonSerializer.Serialize(new
            {
                paymentId,
                paymentIdempotencyKey = paymentKey,
                correctedMethod,
                originalMethod,
                originalAmount,
                correctedAmount,
                reason = reason.Trim(),
                supportingReference,
                reservationId = folio.ReservationId,
                frontdeskSessionId = session.Id,
                businessDate = session.BusinessDate,
                currency = folio.Currency ?? "NGN",
            })
        });
        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return true;
    }

    public async Task<bool> RecordAdvanceDepositAsync(string folioId, decimal amount, string method, string? reference, string? notes, string userId, string deviceId, string? idempotencyKey = null)
    {
        var folio = await _dbContext.Folios.FindAsync(folioId);
        if (folio == null) return false;
        await AssertNightAuditAllowsAsync(folio.PropertyId);
        var frontdeskSession = await GetActiveFrontdeskSessionAsync(folio.PropertyId, userId);
        if (frontdeskSession == null)
            throw new InvalidOperationException("Open your front desk cashier session before posting an advance deposit.");
        if (amount <= 0) throw new InvalidOperationException("Deposit amount must be positive.");
        if (string.IsNullOrWhiteSpace(idempotencyKey)) throw new InvalidOperationException("Deposit requires an idempotency key.");
        if (CheckFolioIdempotency(folio, idempotencyKey)) return true;

        var property = await _dbContext.Properties.FindAsync(folio.PropertyId);
        var requiresApproval = property != null && amount >= property.DepositApprovalThreshold && property.OfflineHighValueDepositPolicy == "ALLOW_WITH_APPROVAL";
        if (property != null && amount >= property.DepositApprovalThreshold && property.OfflineHighValueDepositPolicy == "BLOCK")
            throw new InvalidOperationException($"High-value deposits of {amount:N2} are blocked while offline. Connect to the server for manager approval.");

        if (!requiresApproval)
        {
            folio.AvailableCredit += amount;
            // Treat advance deposit as money received so the Payments counter
            // in the UI reflects true cash collected, not just direct payments.
            folio.TotalPayments += amount;
        }
        folio.UpdatedAt = DateTime.UtcNow;
        folio.IsDirty = true;
        folio.LocalSequence++;
        int eventVersion = folio.Version;
        folio.Version++;

        UpdateFolioTransactionsJson(folio, "credits", new
        {
            id = Guid.NewGuid().ToString(),
            amount,
            remainingAmount = amount,
            method,
            reference,
            notes,
            type = "ADVANCE_DEPOSIT",
            status = requiresApproval ? "PENDING_APPROVAL" : "PENDING_SYNC",
            businessDate = frontdeskSession.BusinessDate,
            idempotencyKey,
            frontdeskSessionId = frontdeskSession.Id,
            createdAt = DateTime.UtcNow
        });

        // Keep the local payment mirror aligned with the cloud deposit payment.
        // FolioSection hides this backing row beneath the advance-deposit row,
        // but needs it there to expose the correction control offline.
        if (!requiresApproval)
        {
            UpdateFolioTransactionsJson(folio, "payments", new
            {
                id = Guid.NewGuid().ToString(),
                amount,
                method,
                status = "COMPLETED",
                idempotencyKey = $"dep_pay_{idempotencyKey}",
                businessDate = frontdeskSession.BusinessDate,
                createdAt = DateTime.UtcNow
            });
        }

        if (!requiresApproval && frontdeskSession != null && string.Equals(method, "CASH", StringComparison.OrdinalIgnoreCase))
        {
            _dbContext.PosCashMovements.Add(new LocalPosCashMovement
            {
                Id = Guid.NewGuid().ToString(), PropertyId = folio.PropertyId, DeviceId = deviceId, PosSessionId = null, FrontdeskSessionId = frontdeskSession.Id,
                UserId = userId, Amount = amount, Type = "PAYMENT", SourceAccountId = frontdeskSession.CashAccountId,
                DestinationAccountId = frontdeskSession.CashAccountId, ReasonCode = "ADVANCE_DEPOSIT", OperationId = $"FD-DEPOSIT-{idempotencyKey}",
                BusinessDate = frontdeskSession.BusinessDate, CreatedAt = DateTime.UtcNow
            });
        }

        if (!requiresApproval && folio.NetBalance > 0m)
        {
            var debitAmount = Math.Min(folio.NetBalance, amount);
            ApplyCreditToTransactionsJson(folio, debitAmount);
            folio.AvailableCredit -= debitAmount;
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = folio.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "FOLIO",
            AggregateId = folioId,
            AggregateVersion = eventVersion,
            EventType = requiresApproval ? "ADVANCE_DEPOSIT_REQUEST" : "ADVANCE_DEPOSIT",
            Sequence = folio.LocalSequence,
            IdempotencyKey = idempotencyKey,
            PayloadJson = JsonSerializer.Serialize(new
            {
                amount,
                method,
                reference,
                notes,
                reservationId = folio.ReservationId,
                currency = folio.Currency ?? "NGN",
                businessDate = frontdeskSession.BusinessDate,
                originalBusinessDate = frontdeskSession.BusinessDate,
                idempotencyKey,
                requiresApproval,
                frontdeskSessionId = frontdeskSession.Id
            })
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return true;
    }

    private bool CheckFolioIdempotency(LocalFolio folio, string idempotencyKey)
    {
        if (string.IsNullOrEmpty(folio.TransactionsJson) || string.IsNullOrEmpty(idempotencyKey)) return false;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(folio.TransactionsJson);
            if (doc.RootElement.TryGetProperty("items", out var items) && items.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var item in items.EnumerateArray())
                {
                    if (item.TryGetProperty("idempotencyKey", out var keyProp) && keyProp.ValueKind == System.Text.Json.JsonValueKind.String && keyProp.GetString() == idempotencyKey)
                        return true;
                }
            }
            if (doc.RootElement.TryGetProperty("payments", out var payments) && payments.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var payment in payments.EnumerateArray())
                {
                    if (payment.TryGetProperty("idempotencyKey", out var keyProp) && keyProp.ValueKind == System.Text.Json.JsonValueKind.String && keyProp.GetString() == idempotencyKey)
                        return true;
                }
            }
            if (doc.RootElement.TryGetProperty("credits", out var credits) && credits.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var credit in credits.EnumerateArray())
                {
                    if (credit.TryGetProperty("idempotencyKey", out var keyProp) && keyProp.ValueKind == System.Text.Json.JsonValueKind.String && keyProp.GetString() == idempotencyKey)
                        return true;
                }
            }
        }
        catch { }
        return false;
    }

    private void UpdateFolioTransactionsJson(LocalFolio folio, string arrayName, object newItem)
    {
        System.Text.Json.Nodes.JsonObject rootObj;
        if (string.IsNullOrEmpty(folio.TransactionsJson))
        {
            rootObj = new System.Text.Json.Nodes.JsonObject();
        }
        else
        {
            try
            {
                var node = System.Text.Json.Nodes.JsonNode.Parse(folio.TransactionsJson);
                rootObj = node as System.Text.Json.Nodes.JsonObject ?? new System.Text.Json.Nodes.JsonObject();
            }
            catch
            {
                rootObj = new System.Text.Json.Nodes.JsonObject();
            }
        }

        if (!rootObj.TryGetPropertyValue(arrayName, out var arrayNode) || arrayNode is not System.Text.Json.Nodes.JsonArray array)
        {
            array = new System.Text.Json.Nodes.JsonArray();
            rootObj[arrayName] = array;
        }

        var serializedNewItem = JsonSerializer.SerializeToNode(newItem);
        if (serializedNewItem != null)
        {
            array.Add(serializedNewItem);
        }

        folio.TransactionsJson = rootObj.ToJsonString();
    }

    private void ApplyCreditToTransactionsJson(LocalFolio folio, decimal amount)
    {
        if (amount <= 0 || string.IsNullOrWhiteSpace(folio.TransactionsJson)) return;

        try
        {
            var root = System.Text.Json.Nodes.JsonNode.Parse(folio.TransactionsJson) as System.Text.Json.Nodes.JsonObject;
            if (root == null || root["credits"] is not System.Text.Json.Nodes.JsonArray credits) return;

            var remainingToApply = amount;
            foreach (var creditNode in credits)
            {
                if (remainingToApply <= 0 || creditNode is not System.Text.Json.Nodes.JsonObject credit) break;
                var remaining = credit["remainingAmount"]?.GetValue<decimal>() ?? 0m;
                if (remaining <= 0) continue;

                var applied = Math.Min(remainingToApply, remaining);
                var newRemaining = remaining - applied;
                credit["remainingAmount"] = newRemaining;
                credit["status"] = newRemaining <= 0 ? "EXHAUSTED" : "PARTIALLY_APPLIED";
                remainingToApply -= applied;
            }

            folio.TransactionsJson = root.ToJsonString();
        }
        catch
        {
        }
    }

    private static decimal ReadReservationStayTotal(string? snapshotJson)
    {
        if (string.IsNullOrWhiteSpace(snapshotJson)) return 0m;

        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(snapshotJson);
            var root = doc.RootElement;
            var total = root.TryGetProperty("total", out var totalElement) && totalElement.TryGetDecimal(out var totalValue)
                ? Math.Max(0m, totalValue)
                : (root.TryGetProperty("subtotal", out var subtotalElement) && subtotalElement.TryGetDecimal(out var subtotalValue)
                    ? Math.Max(0m, subtotalValue)
                    : 0m);

            if (!root.TryGetProperty("promotion", out var promotion) || promotion.ValueKind != JsonValueKind.Object)
                return total;

            var discountedSubtotal = promotion.TryGetProperty("subtotal", out var discountedElement) && discountedElement.TryGetDecimal(out var discountedValue)
                ? Math.Max(0m, discountedValue)
                : 0m;
            var originalSubtotal = promotion.TryGetProperty("originalSubtotal", out var originalElement) && originalElement.TryGetDecimal(out var originalValue)
                ? Math.Max(0m, originalValue)
                : 0m;
            var discountAmount = promotion.TryGetProperty("discountAmount", out var discountElement) && discountElement.TryGetDecimal(out var discountValue)
                ? Math.Max(0m, discountValue)
                : 0m;

            // Online booking promotions are authoritative commercial pricing.
            // Prefer the stored net subtotal so an old/gross `total` cannot
            // block a guest whose discounted deposit has already been paid.
            if (promotion.TryGetProperty("subtotal", out _) || originalSubtotal > 0m)
                return discountedSubtotal > 0m || originalSubtotal == 0m
                    ? discountedSubtotal
                    : Math.Max(0m, originalSubtotal - discountAmount);

            return total;
        }
        catch
        {
            return 0m;
        }
    }

    public async Task<bool> ProcessCheckInAsync(string reservationId, string userId, string deviceId, string? encodeData = null, bool overrideDeposit = false, string? acknowledgedByStaffId = null, string? reason = null, string? operationId = null)
    {
        var res = await _dbContext.Reservations
            .Include(r => r.Folio)
            .Include(r => r.Rooms)
            .Include(r => r.CorporateAccount)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null || (res.Status != "PENDING" && res.Status != "CONFIRMED")) return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);

        // Room assignments are retained for audit after a reassignment. The
        // active assignment is the only one whose room type and Front Desk
        // discount should affect check-in deposit validation. Keep the
        // fallback for older local databases that did not persist status.
        var activeReservationRoom = res.Rooms.FirstOrDefault(room =>
            string.Equals(room.Status, "ACTIVE", StringComparison.OrdinalIgnoreCase))
            ?? res.Rooms.FirstOrDefault();

        // Corporate reservations use one shared CITY_LEDGER folio and do not
        // have a reservationId on that folio. Resolve it explicitly for all
        // offline check-in and financial guards.
        if (res.CorporateAccountId != null && res.Folio == null)
            res.Folio = await GetCorporateFolioAsync(res);
        if (res.Folio != null && !string.IsNullOrWhiteSpace(res.Folio.BillingFolioId))
            res.Folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == res.Folio!.BillingFolioId) ?? res.Folio;
        if (res.CorporateAccountId != null && res.Folio == null)
            throw new InvalidOperationException("Corporate shared CITY_LEDGER folio is missing.");
        
        bool waiveDeposit = (res.CorporateAccount != null && res.CorporateAccount.DepositPolicy == "WAIVED");
        if (!waiveDeposit)
        {
            decimal expectedCost = ReadReservationStayTotal(res.RatePlanSnapshotJson);
            if (expectedCost == 0 && activeReservationRoom != null)
            {
                var roomType = await _dbContext.RoomTypes.FirstOrDefaultAsync(rt => rt.Id == activeReservationRoom.RoomTypeId);
                if (roomType != null) {
                    expectedCost = roomType.BasePrice * Math.Max(1, (res.CheckOutDate - res.CheckInDate).Days);
                }
            }
            if (expectedCost > 0 && activeReservationRoom != null)
            {
                var resRoom = activeReservationRoom;
                var nights = Math.Max(1, (res.CheckOutDate - res.CheckInDate).Days);
                // Offline Front Desk reservations persist the discount values
                // and acknowledging manager before synchronization creates the
                // cloud approval ID. Do not require DiscountApprovalId here.
                // The cloud remains authoritative when the event is posted.
                var hasRoomDiscount =
                    (string.Equals(resRoom.DiscountType, "FIXED_AMOUNT", StringComparison.OrdinalIgnoreCase) &&
                        ((resRoom.DiscountAmount ?? 0m) > 0m ||
                         !string.IsNullOrWhiteSpace(resRoom.DiscountApprovalId) ||
                         !string.IsNullOrWhiteSpace(resRoom.DiscountApprovingManagerId)))
                    || (string.Equals(resRoom.DiscountType, "PERCENTAGE", StringComparison.OrdinalIgnoreCase) &&
                        ((resRoom.DiscountPercent ?? 0m) > 0m ||
                         !string.IsNullOrWhiteSpace(resRoom.DiscountApprovalId) ||
                         !string.IsNullOrWhiteSpace(resRoom.DiscountApprovingManagerId)))
                    || (string.Equals(resRoom.DiscountType, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase) &&
                        (!string.IsNullOrWhiteSpace(resRoom.DiscountApprovalId) ||
                         !string.IsNullOrWhiteSpace(resRoom.DiscountApprovingManagerId)));
                if (hasRoomDiscount && resRoom.DiscountType == "FIXED_AMOUNT")
                {
                    expectedCost -= (resRoom.DiscountAmount ?? 0m) * nights;
                }
                else if (hasRoomDiscount && resRoom.DiscountType == "PERCENTAGE")
                {
                    expectedCost -= expectedCost * ((resRoom.DiscountPercent ?? 0m) / 100m);
                }
                else if (hasRoomDiscount && resRoom.DiscountType == "COMPLIMENTARY")
                {
                    if ((resRoom.DiscountAmount ?? 0m) > 0)
                    {
                        expectedCost -= (resRoom.DiscountAmount ?? 0m) * nights;
                    }
                    else
                    {
                        expectedCost = 0m;
                    }
                }
                expectedCost = Math.Max(0, expectedCost);
                if (expectedCost < 0) expectedCost = 0;
            }

            decimal totalDeposits = res.Folio?.TotalPayments ?? 0m;
            decimal totalCharges = res.Folio?.TotalCharges ?? 0m;
            decimal advanceDeposit = res.Folio?.AvailableCredit ?? 0m;
            // TotalPayments includes advance deposits as well as direct
            // payments. Do not add the same deposit twice; use the larger of
            // the explicit unspent credit and the net collected amount.
            decimal availableCredit = Math.Max(advanceDeposit, totalDeposits - totalCharges);

            if (availableCredit < expectedCost)
            {
                if (overrideDeposit)
                {
                    if (string.IsNullOrEmpty(acknowledgedByStaffId) || string.IsNullOrEmpty(reason))
                    {
                        throw new InvalidOperationException("BAD_REQUEST: Missing required fields for deposit override.");
                    }
                    var staff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == acknowledgedByStaffId);
                    if (staff == null)
                    {
                        throw new InvalidOperationException("BAD_REQUEST: Invalid acknowledging staff ID.");
                    }

                    _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                    {
                        PropertyId = res.PropertyId,
                        DeviceId = deviceId,
                        OperatorId = userId,
                        AggregateType = "RESERVATION",
                        AggregateId = reservationId,
                        AggregateVersion = res.Version,
                        EventType = "CHECKIN_BYPASS",
                        Sequence = res.LocalSequence + 1,
                        PayloadJson = JsonSerializer.Serialize(new
                        {
                            acknowledgedByStaffId,
                            reason,
                            overrideDeposit = true
                        })
                    });
                    res.LocalSequence++;
                    res.Version++;
                }
                else
                {
                    throw new InvalidOperationException($"PAYMENT_REQUIRED: Check-in blocked. A deposit of {expectedCost:N2} is required but only {availableCredit:N2} is available in credit.");
                }
            }
        }
        
        if (res.CorporateAccount != null && res.CorporateAccount.CreditLimit > 0)
        {
            decimal projectedCharges = ReadReservationStayTotal(res.RatePlanSnapshotJson);
            if (projectedCharges == 0 && activeReservationRoom != null)
            {
                var roomType = await _dbContext.RoomTypes.FirstOrDefaultAsync(rt => rt.Id == activeReservationRoom.RoomTypeId);
                if (roomType != null) {
                    projectedCharges = roomType.BasePrice * Math.Max(1, (res.CheckOutDate - res.CheckInDate).Days);
                }
            }
            
            decimal currentBalance = res.Folio?.CheckoutBalance ?? 0m;
            if (currentBalance + projectedCharges > res.CorporateAccount.CreditLimit && !res.CorporateAccount.ExemptFromHighBalance)
            {
                throw new InvalidOperationException("CREDIT_LIMIT_EXCEEDED: The projected charges exceed the corporate account's credit limit.");
            }
        }

        if (res.CorporateAccountId == null && res.Folio != null && res.Folio.CheckoutBalance > 0.01m)
            throw new InvalidOperationException("Cannot check in with an outstanding balance. Settle the folio first.");

        res.Status = "CHECKED_IN";
        res.UpdatedAt = DateTime.UtcNow;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "CHECK_IN",
            Sequence = res.LocalSequence,
            PayloadJson = JsonSerializer.Serialize(new 
            { 
                roomId = res.RoomId
            })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<bool> RequestSkipperCheckoutApprovalAsync(string reservationId, string userId, string deviceId, string reason)
    {
        var res = await _dbContext.Reservations.Include(r => r.Folio).Include(r => r.Rooms).ThenInclude(rr => rr.Room).FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) throw new InvalidOperationException("Reservation not found.");
        if (res.Status != "CHECKED_IN") throw new InvalidOperationException("Only checked-in guests can request a skipper checkout.");
        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 10) throw new InvalidOperationException("A clear reason of at least 10 characters is required.");
        var balance = res.Folio?.CheckoutBalance ?? 0m;
        // The local folio is only a snapshot. Do not reject an individual
        // City Ledger checkout request because this terminal has not received
        // a charge or payment that already exists in the cloud. The server
        // approval handler recalculates the authoritative balance and either
        // creates the approval or returns a controlled no-balance result.
        var property = await _dbContext.Properties.FindAsync(res.PropertyId);
        var businessDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;
        var idempotencyKey = $"SKIPPER_CHECKOUT_REQUEST:{res.Id}:{businessDate:yyyy-MM-dd}";
        var existing = await _dbContext.OutboxEvents.FirstOrDefaultAsync(e => e.IdempotencyKey == idempotencyKey);
        if (existing != null) return true;
        var previousCheckOutDate = res.CheckOutDate;
        int eventVersion = res.Version;
        res.Status = "CHECKED_OUT";
        res.CheckOutDate = businessDate;
        res.UpdatedAt = DateTime.UtcNow;
        res.LocalSequence++;
        res.Version++;
        foreach (var assignment in res.Rooms)
        {
            assignment.CheckOutDate = businessDate;
            if (assignment.Room != null)
            {
                assignment.Room.Status = "DIRTY";
                assignment.Room.HousekeepingStatus = "CLEANING";
                assignment.Room.IsOccupied = false;
                assignment.Room.UpdatedAt = DateTime.UtcNow;
            }
        }
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = res.Id,
            AggregateVersion = eventVersion,
            EventType = "SKIPPER_CHECKOUT_REQUESTED",
            Sequence = res.LocalSequence,
            IdempotencyKey = idempotencyKey,
            PayloadJson = JsonSerializer.Serialize(new
            {
                reservationId = res.Id,
                reason = reason.Trim(),
                requestedBalance = balance,
                currency = res.Folio?.Currency ?? "NGN",
                businessDate,
                previousCheckOutDate,
                offlineFinancialValidation = "SERVER_AUTHORITATIVE",
                localBalanceCapturedAt = DateTime.UtcNow,
            })
        });
        await _dbContext.SaveChangesAsync();
        return true;
    }

    /// <summary>
    /// Queues a guest-credit transfer request while offline.  The local
    /// terminal never posts either folio for this operation: the cloud creates
    /// the approval and, after approval, applies both folio entries and the
    /// balanced internal AR journal atomically.
    /// </summary>
    public async Task<object> RequestGuestFolioTransferAsync(string sourceFolioId, string targetFolioId, decimal amount, string userId, string deviceId, string reason)
    {
        if (amount <= 0.01m) throw new InvalidOperationException("Transfer amount must be greater than zero.");
        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 10) throw new InvalidOperationException("A clear reason of at least 10 characters is required.");
        if (string.Equals(sourceFolioId, targetFolioId, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Source and target folios must be different.");

        var source = await _dbContext.Folios.Include(f => f.Reservation).FirstOrDefaultAsync(f => f.Id == sourceFolioId);
        var target = await _dbContext.Folios.Include(f => f.Reservation).FirstOrDefaultAsync(f => f.Id == targetFolioId);
        if (source == null || target == null) throw new InvalidOperationException("Source or target folio was not found on this terminal.");
        if (source.PropertyId != target.PropertyId) throw new InvalidOperationException("Folios must belong to the same property.");
        if (source.ReservationId == null || target.ReservationId == null || source.ReservationId == target.ReservationId) throw new InvalidOperationException("Transfer must be between two different guest reservations.");
        if (!string.Equals(source.Status, "OPEN", StringComparison.OrdinalIgnoreCase) || !string.Equals(target.Status, "OPEN", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Both folios must be open.");
        if (!string.Equals(source.Currency ?? "NGN", target.Currency ?? "NGN", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Folios must use the same currency.");
        // Do not use the terminal's cached credit balance as an authorization
        // decision. A payment, credit application, or Night Audit posting may
        // have reached the cloud while this terminal was offline. Queue the
        // request with the observed value for audit; the cloud approval handler
        // re-reads and validates the authoritative source folio.
        var localAvailableCredit = source.CreditBalance;

        var property = await _dbContext.Properties.FindAsync(source.PropertyId);
        var businessDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;
        var idempotencyKey = $"GUEST_FOLIO_TRANSFER_REQUEST:{source.Id}:{target.Id}:{amount:0.00}:{businessDate:yyyy-MM-dd}";
        var existing = await _dbContext.OutboxEvents.FirstOrDefaultAsync(e => e.IdempotencyKey == idempotencyKey);
        if (existing != null)
        {
            return new { success = true, pendingApproval = true, idempotencyKey, eventId = existing.Id };
        }

        // The outbox aggregate is the source folio. The target folio is
        // validated by the cloud approval handler but is not version-locked by
        // this request-only event; using its version can create false OCC
        // conflicts when the target changed independently.
        var eventVersion = source.Version;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = source.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "FOLIO",
            AggregateId = source.Id,
            AggregateVersion = eventVersion,
            EventType = "GUEST_FOLIO_TRANSFER_REQUEST",
            Sequence = Math.Max(source.LocalSequence, target.LocalSequence),
            IdempotencyKey = idempotencyKey,
            PayloadJson = JsonSerializer.Serialize(new
            {
                sourceFolioId = source.Id,
                targetFolioId = target.Id,
                sourceReservationId = source.ReservationId,
                targetReservationId = target.ReservationId,
                amount,
                currency = source.Currency ?? "NGN",
                reason = reason.Trim(),
                businessDate,
                requiresApproval = true,
                offlineFinancialValidation = "SERVER_AUTHORITATIVE",
                localAvailableCredit,
                localBalanceCapturedAt = DateTime.UtcNow
            })
        });
        await _dbContext.SaveChangesAsync();
        return new { success = true, pendingApproval = true, idempotencyKey };
    }

    public async Task<bool> ProcessCheckOutAsync(string reservationId, string userId, string deviceId, string? managerId = null, string? managerPin = null, string? reason = null)
    {
        var res = await _dbContext.Reservations
            .Include(r => r.Folio)
            .Include(r => r.CorporateAccount)
            .Include(r => r.Rooms)
                .ThenInclude(rr => rr.Room)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (res == null) return false;

        // Checkout is a reservation-level operation. A second click, retry, or
        // stale UI must reuse the existing event rather than create another
        // checkout/housekeeping chain.
        var existingCheckout = await _dbContext.OutboxEvents
            .Where(e => e.AggregateType == "RESERVATION"
                && e.AggregateId == reservationId
                && e.EventType == "CHECK_OUT")
            .OrderByDescending(e => e.CreatedAt)
            .FirstOrDefaultAsync();
        if (existingCheckout != null)
        {
            if (existingCheckout.Status == "SYNCED" || res.Status == "CHECKED_OUT") return true;
            throw new InvalidOperationException(
                $"Checkout is already queued ({existingCheckout.Status}). Sync the existing checkout before trying again.");
        }
        if (res.Status != "CHECKED_IN") return false;
        await AssertNightAuditAllowsAsync(res.PropertyId);

        if (res.CorporateAccountId != null && res.Folio == null)
            res.Folio = await GetCorporateFolioAsync(res);
        if (res.Folio != null && !string.IsNullOrWhiteSpace(res.Folio.BillingFolioId))
            res.Folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == res.Folio!.BillingFolioId) ?? res.Folio;
        if (res.CorporateAccountId != null && res.Folio == null)
            throw new InvalidOperationException("Corporate shared CITY_LEDGER folio is missing.");

        var property = await _dbContext.Properties.FindAsync(res.PropertyId);
        var operationalDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;

        // Do not block an offline checkout because the local financial queue or
        // folio snapshot is stale. Night Audit, another terminal, or a payment
        // may have changed the authoritative folio while this device was
        // offline. Preserve the local observation in the checkout payload and
        // let the cloud transaction re-read the folio, reconcile credits, and
        // either complete or return a controlled exception.
        var unresolvedFinancialEvents = await _dbContext.OutboxEvents
            .Where(e => e.PropertyId == res.PropertyId &&
                        ((e.AggregateType == "FOLIO" && e.AggregateId == res.Folio!.Id) ||
                         (e.AggregateType == "RESERVATION" && e.AggregateId == res.Id)) &&
                        (e.EventType == "ADVANCE_DEPOSIT" ||
                         e.EventType == "POST_PAYMENT" ||
                         e.EventType == "GUEST_CREDIT_TRANSFER" ||
                         e.EventType == "ROOM_CREDIT" ||
                         e.EventType == "ROOM_CHARGE" ||
                         e.EventType == "EXTEND_STAY" ||
                         e.EventType == "CHECK_OUT") &&
                        e.Status != "SYNCED")
            .Select(e => new { e.EventType, e.Status, e.LastError })
            .ToListAsync();
        var unresolvedFinancialEventSummary = unresolvedFinancialEvents.Count == 0
            ? null
            : string.Join(", ", unresolvedFinancialEvents
                .Select(e => $"{e.EventType}/{e.Status}")
                .Distinct());

        // Day-use stays are no longer CHECKED_IN when Night Audit runs, so
        // post their room charge at checkout. The idempotency key keeps this
        // from duplicating a charge already posted by an audit/recovery flow.
        // Early checkout on the arrival date is operationally a day-use stay,
        // even when the original reservation was scheduled to check out later.
        if (res.Folio != null &&
            (res.CheckInDate.Date == res.CheckOutDate.Date || res.CheckInDate.Date == operationalDate))
        {
            var dayUseKey = $"ROOM_CHARGE_{res.Id}_{operationalDate:yyyy-MM-dd}:DAY_USE";
            if (!CheckFolioIdempotency(res.Folio, dayUseKey))
            {
                decimal dayUseAmount = 0m;
                var currentRoomType = string.IsNullOrWhiteSpace(res.RoomTypeId)
                    ? null
                    : await _dbContext.RoomTypes.FirstOrDefaultAsync(rt => rt.Id == res.RoomTypeId);
                if (currentRoomType != null)
                {
                    dayUseAmount = currentRoomType.BasePrice;
                    if (!string.IsNullOrWhiteSpace(res.RatePlanId))
                    {
                        var currentRate = await _dbContext.Rates.FirstOrDefaultAsync(rate => rate.RatePlanId == res.RatePlanId && rate.RoomTypeId == res.RoomTypeId);
                        if (currentRate != null) dayUseAmount = currentRate.Amount;
                    }
                }

                if (dayUseAmount <= 0m && !string.IsNullOrWhiteSpace(res.RatePlanSnapshotJson))
                {
                    try
                    {
                        using var snapshot = JsonDocument.Parse(res.RatePlanSnapshotJson);
                        if (snapshot.RootElement.TryGetProperty("total", out var total) && total.TryGetDecimal(out var parsedTotal))
                            dayUseAmount = parsedTotal;
                    }
                    catch { }
                }

                if (dayUseAmount > 0m)
                {
                    var activeRoom = res.Rooms.FirstOrDefault(room => room.Status == "ACTIVE") ?? res.Rooms.FirstOrDefault();
                    var isComplimentaryRoom = activeRoom != null &&
                        string.Equals(activeRoom.DiscountType, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase);
                    var hasDiscount = isComplimentaryRoom || (activeRoom != null && (
                        (activeRoom.DiscountAmount ?? 0m) > 0m ||
                        (activeRoom.DiscountPercent ?? 0m) > 0m ||
                        !string.IsNullOrWhiteSpace(activeRoom.DiscountApprovalId)));
                    // A full complimentary reservation is represented by
                    // discountType=COMPLIMENTARY with a zero amount. Only an
                    // approved/non-pending marker may create the concession;
                    // a pending record must remain financially reversible if
                    // Night Audit rejects it. The cloud approval path will
                    // reconcile a charge posted while approval was pending.
                    var complimentaryApproved = isComplimentaryRoom &&
                        !string.IsNullOrWhiteSpace(activeRoom!.DiscountApprovalId) &&
                        !activeRoom.DiscountApprovalId.StartsWith("PENDING:", StringComparison.OrdinalIgnoreCase);
                    var approvedDiscount = complimentaryApproved
                        ? Math.Min(dayUseAmount, Math.Max(0m, activeRoom!.DiscountAmount ?? dayUseAmount))
                        : activeRoom != null &&
                        !string.IsNullOrWhiteSpace(activeRoom.DiscountApprovalId) &&
                        !activeRoom.DiscountApprovalId.StartsWith("PENDING:", StringComparison.OrdinalIgnoreCase)
                        ? (activeRoom.DiscountAmount ?? (dayUseAmount * (activeRoom.DiscountPercent ?? 0m) / 100m))
                        : 0m;
                    approvedDiscount = Math.Min(dayUseAmount, Math.Max(0m, approvedDiscount));

                    bool? corporateFoodAllocationOverride = null;
                    if (res.CorporateAccountId != null && !string.IsNullOrWhiteSpace(res.CorporateAccount?.RatePlanId))
                    {
                        var corporateRatePlan = await _dbContext.RatePlans.FirstOrDefaultAsync(plan => plan.Id == res.CorporateAccount!.RatePlanId);
                        if (corporateRatePlan != null) corporateFoodAllocationOverride = corporateRatePlan.IncludeFoodAllocation;
                    }

                    var breakdown = DecomposeRoomRate(
                        dayUseAmount,
                        property?.RateBreakdownJson,
                        hasDiscount,
                        corporateFoodAllocationOverride);
                    var breakdownLines = new List<(decimal Amount, string Description, string Key, string ItemType, string Category, string RevenueClass, string TransactionType)>();
                    breakdownLines.Add((breakdown.NetAccommodation, $"Net Accommodation for {operationalDate:yyyy-MM-dd}", dayUseKey, "CHARGE", "ROOM", "ROOM", "CHARGE"));
                    if (breakdown.ComplimentaryFoodAmount > 0m)
                        breakdownLines.Add((breakdown.ComplimentaryFoodNetRevenue, $"{breakdown.ComplimentaryAllocationName} for {operationalDate:yyyy-MM-dd}", $"{dayUseKey}:FNB", "CHARGE", "FNB", "FOOD", "CHARGE"));
                    if (breakdown.ComplimentaryFoodVatAmount > 0m)
                        breakdownLines.Add((breakdown.ComplimentaryFoodVatAmount, $"Breakfast VAT for {operationalDate:yyyy-MM-dd}", $"{dayUseKey}:FNB:VAT", "TAX", "TAX", "VAT", "CHARGE"));
                    if (breakdown.ComplimentaryFoodServiceChargeAmount > 0m)
                        breakdownLines.Add((breakdown.ComplimentaryFoodServiceChargeAmount, $"Breakfast Service Charge for {operationalDate:yyyy-MM-dd}", $"{dayUseKey}:FNB:SC", "CHARGE", "OTHER", "SERVICE_CHARGE", "CHARGE"));
                    if (breakdown.VatAmount > 0m)
                        breakdownLines.Add((breakdown.VatAmount, $"VAT for {operationalDate:yyyy-MM-dd}", $"{dayUseKey}:VAT", "TAX", "TAX", "VAT", "CHARGE"));
                    if (breakdown.ServiceChargeAmount > 0m)
                        breakdownLines.Add((breakdown.ServiceChargeAmount, $"Service Charge for {operationalDate:yyyy-MM-dd}", $"{dayUseKey}:SC", "CHARGE", "OTHER", "SERVICE_CHARGE", "CHARGE"));
                    if (approvedDiscount > 0m)
                        breakdownLines.Add((-approvedDiscount, $"Approved room discount for {operationalDate:yyyy-MM-dd}", $"{dayUseKey}:CONCESSION", "DISCOUNT", "ROOM", "ROOM", "DISCOUNT"));

                    foreach (var line in breakdownLines)
                    {
                        await RecordChargeAsync(
                            res.Folio.Id,
                            line.Amount,
                            line.Description,
                            userId,
                            deviceId,
                            line.Key,
                            requireFrontdeskSession: false,
                            source: "DAY_USE_ROOM_CHARGE",
                            reservationId: res.Id,
                            itemType: line.ItemType,
                            revenueCategory: line.Category,
                            revenueClass: line.RevenueClass,
                            transactionType: line.TransactionType);
                    }
                }
            }
        }

        var frontdeskSession = await GetActiveFrontdeskSessionAsync(res.PropertyId, userId);

        var corporateReservationBalance = res.CorporateAccountId != null && res.Folio != null
            ? GetReservationCorporateBalance(res.Folio, res.Id)
            : 0m;

        // A missing local cashier session must not prevent an offline checkout.
        // The cloud records the eventual city-ledger posting against its
        // authoritative session/accounting context, while the event retains
        // the terminal and operator identity for reconciliation.

        if (res.CorporateAccountId != null && res.CorporateAccount != null && res.Folio != null
            && corporateReservationBalance > 0.01m
            && !string.IsNullOrWhiteSpace(res.CorporateAccount.CityLedgerAccountId))
        {
            var idempotencyKey = Guid.NewGuid().ToString();
            decimal settleAmount = corporateReservationBalance;
            
            res.Folio.TotalPayments += settleAmount;
            res.Folio.UpdatedAt = DateTime.UtcNow;
            res.Folio.IsDirty = true;
            res.Folio.LocalSequence++;
            int folioEventVersion = res.Folio.Version++;

            var newItem = new
            {
                id = Guid.NewGuid().ToString(),
                amount = -settleAmount,
                description = $"Transfer to Corporate Receivable: {res.CorporateAccount.Name}",
                type = "CITY_LEDGER_TRANSFER",
                reservationId = res.Id,
                idempotencyKey = idempotencyKey,
                frontdeskSessionId = frontdeskSession?.Id,
                createdAt = DateTime.UtcNow
            };
            UpdateFolioTransactionsJson(res.Folio, "items", newItem);

            var ledgerEntry = new LocalCityLedgerEntry
            {
                Id = Guid.NewGuid().ToString(),
                PropertyId = res.PropertyId,
                OrganizationId = res.CorporateAccount.OrganizationId,
                AccountId = res.CorporateAccount.CityLedgerAccountId,
                Type = "TRANSFER_IN",
                Amount = settleAmount,
                Currency = res.Folio.Currency ?? "NGN",
                ReservationId = res.Id,
                GuestId = res.GuestId,
                FolioId = res.Folio.Id,
                Description = $"Auto-routed from Folio upon checkout",
                OperatorId = userId,
                DeviceId = deviceId,
                IdempotencyKey = idempotencyKey,
                BusinessDate = frontdeskSession?.BusinessDate ?? DateTime.UtcNow,
                CreatedAt = DateTime.UtcNow
            };
            _dbContext.CityLedgerEntries.Add(ledgerEntry);

            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                PropertyId = res.PropertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "FOLIO",
                AggregateId = res.Folio.Id,
                AggregateVersion = folioEventVersion,
                EventType = "CITY_LEDGER_SETTLEMENT",
                Sequence = res.Folio.LocalSequence,
                IdempotencyKey = idempotencyKey,
                PayloadJson = JsonSerializer.Serialize(new { 
                    amount = settleAmount, 
                    accountId = res.CorporateAccount.CityLedgerAccountId,
                    reservationId = res.Id,
                    confirmationNumber = res.ConfirmationNumber,
                    invoiceNumber = $"AR-{res.ConfirmationNumber}-{res.Folio.Id.Substring(0, Math.Min(8, res.Folio.Id.Length)).ToUpperInvariant()}",
                    invoiceDescription = $"Corporate folio {res.Folio.Id} for reservation {res.ConfirmationNumber}",
                    guestId = res.GuestId,
                    currency = res.Folio.Currency ?? "NGN", 
                    businessDate = frontdeskSession?.BusinessDate
                })
            });
        }

        if (res.CorporateAccountId != null && corporateReservationBalance > 0.01m)
        {
            // The corporate branch above must have routed this reservation's
            // balance. A shared folio may still have other reservations open.
            corporateReservationBalance = GetReservationCorporateBalance(res.Folio!, res.Id);
        }
        // CloudBalance is the server-authoritative value when available;
        // CheckoutBalance falls back to local arithmetic only when no cloud
        // snapshot has been received yet.
        var checkoutBalance = res.Folio?.CheckoutBalance ?? 0m;

        if (res.CorporateAccountId == null && res.Folio != null && checkoutBalance < -0.01m)
        {
            var creditAmount = Math.Abs(checkoutBalance);
            var idempotencyKey = $"checkout_cr_routing_{res.Id}_{DateTime.UtcNow.Ticks}";
            
            if (!CheckFolioIdempotency(res.Folio, idempotencyKey))
            {
                var newItem = new
                {
                    id = Guid.NewGuid().ToString(),
                    amount = creditAmount,
                    description = "City Ledger credit at checkout",
                    type = "CHARGE",
                    source = "CITY_LEDGER",
                    idempotencyKey = idempotencyKey,
                    frontdeskSessionId = frontdeskSession?.Id,
                    createdAt = DateTime.UtcNow
                };
                UpdateFolioTransactionsJson(res.Folio, "items", newItem);

                // Match the server handler: transferring guest credit off the
                // folio is an offsetting CHARGE that brings a negative balance
                // back to zero (never a PAYMENT, which doubled the credit).
                res.Folio.TotalCharges += creditAmount;
                res.Folio.AvailableCredit = Math.Max(0m, res.Folio.AvailableCredit - creditAmount);
                res.Folio.UpdatedAt = DateTime.UtcNow;
                res.Folio.IsDirty = true;
                res.Folio.LocalSequence++;
                int folioEventVersion = res.Folio.Version;
                res.Folio.Version++;
                
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    PropertyId = res.PropertyId,
                    DeviceId = deviceId,
                    OperatorId = userId,
                    AggregateType = "FOLIO",
                    AggregateId = res.Folio.Id,
                    AggregateVersion = folioEventVersion,
                    EventType = "GUEST_CREDIT_TRANSFER",
                    Sequence = res.Folio.LocalSequence,
                    IdempotencyKey = idempotencyKey,
                    PayloadJson = JsonSerializer.Serialize(new { 
                        amount = creditAmount, 
                        guestId = res.GuestId,
                        reservationId = res.Id,
                        folioId = res.Folio.Id,
                        propertyId = res.PropertyId,
                        frontdeskSessionId = frontdeskSession?.Id,
                        businessDate = frontdeskSession?.BusinessDate ?? operationalDate,
                        offlineOperationId = idempotencyKey,
                        offlineFinancialValidation = "SERVER_AUTHORITATIVE",
                        localAvailableCredit = creditAmount,
                        localBalanceCapturedAt = DateTime.UtcNow
                    })
                });
            }
        }

        var previousCheckOutDate = res.CheckOutDate;
        var previousRoomStates = res.Rooms
            .Where(rr => !string.IsNullOrWhiteSpace(rr.RoomId))
            .Select(rr => new
            {
                roomId = rr.RoomId,
                checkOutDate = rr.CheckOutDate.ToString("O"),
                status = rr.Room?.Status,
                isOccupied = rr.Room?.IsOccupied,
                housekeepingStatus = rr.Room?.HousekeepingStatus,
            })
            .ToArray();

        res.Status = "CHECKED_OUT";
        res.CheckOutDate = operationalDate;
        foreach (var rr in res.Rooms)
        {
            rr.CheckOutDate = operationalDate;
        }
        res.UpdatedAt = DateTime.UtcNow;
        res.IsDirty = true;
        res.LocalSequence++;
        int eventVersion = res.Version;
        res.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = res.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            AggregateVersion = eventVersion,
            EventType = "CHECK_OUT",
            Sequence = res.LocalSequence,
            IdempotencyKey = $"CHECK_OUT_{res.Id}_{operationalDate:yyyy-MM-dd}",
            PayloadJson = JsonSerializer.Serialize(new
            {
                roomId = res.RoomId,
                previousCheckOutDate = previousCheckOutDate.ToString("O"),
                previousRoomStates,
                offlineFinancialValidation = "SERVER_AUTHORITATIVE",
                localCheckoutBalance = checkoutBalance,
                localCorporateReservationBalance = corporateReservationBalance,
                unresolvedFinancialEvents = unresolvedFinancialEventSummary,
                localBalanceCapturedAt = DateTime.UtcNow,
            })
        });
        
        // Also auto-generate a cleaning task upon checkout
        var checkoutRoom = res.Rooms.FirstOrDefault(rr => !string.IsNullOrWhiteSpace(rr.RoomId));
        var checkoutRoomId = checkoutRoom?.RoomId ?? res.RoomId;
        if (!string.IsNullOrWhiteSpace(checkoutRoomId))
        {
            var room = checkoutRoom?.Room
                ?? await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == checkoutRoomId);
            if (room != null)
            {
                // Checkout/stayover creates a housekeeping task, but the
                // operational room status remains DIRTY until housekeeping
                // completes inspection. CLEANING is a task/housekeeping
                // status, not a room status that Front Desk should manually
                // clear before the room can be released.
                room.Status = "DIRTY";
                room.HousekeepingStatus = "CLEANING";
                room.IsOccupied = false;
                room.UpdatedAt = DateTime.UtcNow;
            }

            var cleaningTask = await _dbContext.HousekeepingTasks
                .Where(task => task.PropertyId == res.PropertyId
                    && task.RoomId == checkoutRoomId
                    && (task.TaskType == "STAYOVER" || task.TaskType == "CHECKOUT" || task.TaskType == "CLEANING")
                    && task.Status != "INSPECTED"
                    && task.Status != "CANCELLED")
                .OrderByDescending(task => task.CreatedAt)
                .FirstOrDefaultAsync();

            if (cleaningTask == null)
            {
                cleaningTask = new LocalHousekeepingTask
                {
                    PropertyId = res.PropertyId,
                    RoomId = checkoutRoomId,
                    RoomNumber = room?.Number ?? res.RoomNumber ?? "",
                    TaskType = "CHECKOUT",
                    Status = "CLEANING"
                };
                _dbContext.HousekeepingTasks.Add(cleaningTask);
            }
            else
            {
                cleaningTask.TaskType = "CHECKOUT";
                cleaningTask.Status = "CLEANING";
                cleaningTask.RoomNumber = room?.Number ?? cleaningTask.RoomNumber;
                cleaningTask.IsDirty = true;
                cleaningTask.UpdatedAt = DateTime.UtcNow;
            }

            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                PropertyId = cleaningTask.PropertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "HOUSEKEEPING_TASK",
                AggregateId = cleaningTask.Id,
                AggregateVersion = 1,
                EventType = cleaningTask.IsDirty ? "UPDATE_STATUS" : "CREATE",
                Sequence = 1,
                PayloadJson = cleaningTask.IsDirty
                    ? JsonSerializer.Serialize(new { status = "CLEANING", taskType = "CHECKOUT", roomId = checkoutRoomId })
                    : JsonSerializer.Serialize(cleaningTask)
            });
        }

        await _dbContext.SaveChangesAsync();
        return true;
    }

    /// <summary>
    /// Reconciles an optimistic offline checkout when the cloud rejects the
    /// authoritative checkout.  Offline checkout is intentionally optimistic,
    /// but a rejected cloud payment validation must never leave the terminal
    /// showing a checked-out reservation that is still checked in on the PMS.
    /// </summary>
    public async Task RevertRejectedOfflineCheckoutAsync(string reservationId, string checkoutPayloadJson, string reason)
    {
        var reservation = await _dbContext.Reservations
            .Include(r => r.Folio)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null) return;

        DateTime? previousCheckOutDate = null;
        var previousRoomStates = new Dictionary<string, (DateTime? checkOutDate, string? status, bool? isOccupied, string? housekeepingStatus)>();
        try
        {
            using var document = JsonDocument.Parse(checkoutPayloadJson ?? "{}");
            if (document.RootElement.TryGetProperty("previousCheckOutDate", out var previousDate)
                && DateTime.TryParse(previousDate.GetString(), out var parsedDate))
                previousCheckOutDate = parsedDate;

            if (document.RootElement.TryGetProperty("previousRoomStates", out var roomStates)
                && roomStates.ValueKind == JsonValueKind.Array)
            {
                foreach (var state in roomStates.EnumerateArray())
                {
                    var roomId = state.TryGetProperty("roomId", out var roomIdValue) ? roomIdValue.GetString() : null;
                    if (string.IsNullOrWhiteSpace(roomId)) continue;
                    DateTime? roomCheckout = null;
                    if (state.TryGetProperty("checkOutDate", out var roomDate)
                        && DateTime.TryParse(roomDate.GetString(), out var parsedRoomDate))
                        roomCheckout = parsedRoomDate;
                    var status = state.TryGetProperty("status", out var statusValue) && statusValue.ValueKind != JsonValueKind.Null ? statusValue.GetString() : null;
                    var occupied = state.TryGetProperty("isOccupied", out var occupiedValue) && occupiedValue.ValueKind != JsonValueKind.Null ? occupiedValue.GetBoolean() : (bool?)null;
                    var housekeeping = state.TryGetProperty("housekeepingStatus", out var housekeepingValue) && housekeepingValue.ValueKind != JsonValueKind.Null ? housekeepingValue.GetString() : null;
                    previousRoomStates[roomId] = (roomCheckout, status, occupied, housekeeping);
                }
            }
        }
        catch (JsonException)
        {
            // Older checkout payloads did not contain rollback metadata. The
            // reservation status is still safely restored below.
        }

        reservation.Status = "CHECKED_IN";
        if (previousCheckOutDate.HasValue) reservation.CheckOutDate = previousCheckOutDate.Value;
        reservation.UpdatedAt = DateTime.UtcNow;
        reservation.IsDirty = false;

        foreach (var roomReservation in reservation.Rooms)
        {
            if (roomReservation.RoomId != null && previousRoomStates.TryGetValue(roomReservation.RoomId, out var state))
            {
                if (state.checkOutDate.HasValue) roomReservation.CheckOutDate = state.checkOutDate.Value;
                if (roomReservation.Room != null)
                {
                    if (state.status != null) roomReservation.Room.Status = state.status;
                    if (state.isOccupied.HasValue) roomReservation.Room.IsOccupied = state.isOccupied.Value;
                    if (state.housekeepingStatus != null) roomReservation.Room.HousekeepingStatus = state.housekeepingStatus;
                    roomReservation.Room.UpdatedAt = DateTime.UtcNow;
                }
            }
        }

        if (reservation.Folio != null)
        {
            var transferEvents = await _dbContext.OutboxEvents
                .Where(e => e.AggregateType == "FOLIO"
                    && e.AggregateId == reservation.Folio.Id
                    && e.EventType == "GUEST_CREDIT_TRANSFER")
                .ToListAsync();

            foreach (var transferEvent in transferEvents)
            {
                if (string.IsNullOrWhiteSpace(transferEvent.LastError)
                    || !transferEvent.LastError.StartsWith("GUEST_CREDIT_TRANSFER_IGNORED:", StringComparison.OrdinalIgnoreCase))
                    continue;

                try
                {
                    using var transferDocument = JsonDocument.Parse(transferEvent.PayloadJson ?? "{}");
                    if (!transferDocument.RootElement.TryGetProperty("reservationId", out var transferReservation)
                        || transferReservation.GetString() != reservationId)
                        continue;
                    var amount = transferDocument.RootElement.TryGetProperty("amount", out var amountValue)
                        && amountValue.TryGetDecimal(out var parsedAmount) ? parsedAmount : 0m;
                    if (amount <= 0m) continue;

                    var removed = RemoveFolioItemFromTransactionsJson(reservation.Folio, transferEvent.IdempotencyKey, out var removedType);
                    if (string.Equals(removedType, "CHARGE", StringComparison.OrdinalIgnoreCase))
                        reservation.Folio.TotalCharges = Math.Max(0m, reservation.Folio.TotalCharges - amount);
                    else if (removed)
                        reservation.Folio.TotalPayments = Math.Max(0m, reservation.Folio.TotalPayments - amount);
                    reservation.Folio.IsDirty = false;
                }
                catch (JsonException)
                {
                    // Keep the checkout rollback safe even if a legacy transfer
                    // payload cannot be parsed.
                }
            }
        }

        await _dbContext.SaveChangesAsync();
    }

    /// <summary>
    /// Rolls back the optimistic local date change when the cloud rejects an
    /// offline extension because the room is occupied for the requested
    /// period. The extension is a business conflict, not a transient sync
    /// failure, so the terminal must stop retrying it and show the original
    /// stay date again.
    /// </summary>
    public async Task RevertRejectedOfflineExtensionAsync(string reservationId, string extensionPayloadJson)
    {
        var reservation = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null) return;

        DateTime? previousCheckOutDate = null;
        try
        {
            using var document = JsonDocument.Parse(extensionPayloadJson ?? "{}");
            if (document.RootElement.TryGetProperty("previousCheckOutDate", out var previousDate)
                && DateTime.TryParse(previousDate.GetString(), out var parsedDate))
                previousCheckOutDate = parsedDate;
        }
        catch (JsonException)
        {
            // Preserve the dead-letter state if an older payload has no
            // rollback metadata; never invent a checkout date.
        }

        if (!previousCheckOutDate.HasValue) return;

        reservation.CheckOutDate = previousCheckOutDate.Value;
        reservation.UpdatedAt = DateTime.UtcNow;
        reservation.IsDirty = false;
        foreach (var assignment in reservation.Rooms)
            assignment.CheckOutDate = previousCheckOutDate.Value;

        await _dbContext.SaveChangesAsync();
    }

    /// <summary>
    /// Removes the optimistic local mirror created for an offline guest-credit
    /// transfer when the cloud acknowledges that no credit remains. The cloud
    /// may already have routed the credit, or another terminal may have
    /// consumed it while this terminal was offline.
    /// </summary>
    public async Task ReconcileIgnoredGuestCreditTransferAsync(string idempotencyKey)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey)) return;

        var transferEvent = await _dbContext.OutboxEvents
            .FirstOrDefaultAsync(e => e.IdempotencyKey == idempotencyKey
                && e.AggregateType == "FOLIO"
                && e.EventType == "GUEST_CREDIT_TRANSFER");
        if (transferEvent == null) return;

        var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == transferEvent.AggregateId);
        if (folio == null) return;

        decimal amount = 0m;
        try
        {
            using var document = JsonDocument.Parse(transferEvent.PayloadJson ?? "{}");
            if (document.RootElement.TryGetProperty("amount", out var amountValue))
                amountValue.TryGetDecimal(out amount);
        }
        catch (JsonException)
        {
            // The next authoritative folio pull can repair totals for legacy
            // events whose payload cannot be parsed.
        }

        var removed = RemoveFolioItemFromTransactionsJson(folio, idempotencyKey, out var removedType);
        if (removed && amount > 0m)
        {
            if (string.Equals(removedType, "CHARGE", StringComparison.OrdinalIgnoreCase))
                folio.TotalCharges = Math.Max(0m, folio.TotalCharges - amount);
            else
                folio.TotalPayments = Math.Max(0m, folio.TotalPayments - amount);
        }

        folio.IsDirty = false;
        folio.UpdatedAt = DateTime.UtcNow;
        await _dbContext.SaveChangesAsync();
    }

    public async Task<bool> UpdateHousekeepingTaskStatusAsync(string taskId, string status, string userId, string deviceId)
    {
        var task = await _dbContext.HousekeepingTasks.FindAsync(taskId);
        if (task == null) return false;
        await AssertNightAuditAllowsAsync(task.PropertyId);

        var allowedTransitions = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
        {
            ["CLEANING"] = ["INSPECTED", "MAINTENANCE_REQUIRED"],
            ["INSPECTED"] = [],
            ["CANCELLED"] = [],
            ["MAINTENANCE_REQUIRED"] = ["CLEANING"]
        };
        var currentStatus = task.Status is "PENDING" or "ASSIGNED" or "CLEAN" ? "CLEANING" : task.Status;
        if (!allowedTransitions.TryGetValue(currentStatus, out var allowed) || !allowed.Contains(status, StringComparer.OrdinalIgnoreCase))
            throw new InvalidOperationException($"Cannot transition housekeeping task from {currentStatus} to {status}.");

        task.Status = status.ToUpperInvariant();
        task.UpdatedAt = DateTime.UtcNow;
        task.IsDirty = true;
        var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == task.RoomId);
        if (room != null)
        {
            room.HousekeepingStatus = task.Status;
            room.Status = task.Status switch
            {
                "CLEANING" => room.Status == "OCCUPIED" ? "OCCUPIED" : "DIRTY",
                "INSPECTED" => room.Status == "OCCUPIED" ? "OCCUPIED" : "AVAILABLE",
                "MAINTENANCE_REQUIRED" => "MAINTENANCE",
                _ => room.Status
            };
            room.UpdatedAt = DateTime.UtcNow;
        }
        int eventVersion = task.Version;
        task.Version++;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = task.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "HOUSEKEEPING_TASK",
            AggregateId = taskId,
            AggregateVersion = eventVersion,
            EventType = "UPDATE_STATUS",
            Sequence = task.Version,
            PayloadJson = JsonSerializer.Serialize(new { status = task.Status, taskType = task.TaskType, roomId = task.RoomId })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<LocalMaintenanceTicket> CreateMaintenanceTicketAsync(LocalMaintenanceTicket ticket, string userId, string deviceId)
    {
        ticket.IsDirty = true;
        ticket.UpdatedAt = DateTime.UtcNow;
        if (ticket.RequiresRoomRestriction && !string.IsNullOrWhiteSpace(ticket.RoomId))
        {
            var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == ticket.RoomId);
            if (room != null)
            {
                room.Status = "MAINTENANCE";
                room.MaintenanceStatus = "OPEN";
                room.UpdatedAt = DateTime.UtcNow;
            }
        }
        _dbContext.MaintenanceTickets.Add(ticket);
        
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = ticket.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "MAINTENANCE_TICKET",
            AggregateId = ticket.Id,
            AggregateVersion = 1,
            EventType = "CREATE",
            Sequence = 1,
            PayloadJson = JsonSerializer.Serialize(ticket)
        });

        await _dbContext.SaveChangesAsync();
        return ticket;
    }

    public async Task<bool> ResolveMaintenanceTicketAsync(string ticketId, string userId, string deviceId)
    {
        var ticket = await _dbContext.MaintenanceTickets.FindAsync(ticketId);
        if (ticket == null) return false;

        ticket.Status = "RESOLVED";
        ticket.RequiresRoomRestriction = false;
        ticket.UpdatedAt = DateTime.UtcNow;
        ticket.IsDirty = true;
        int eventVersion = ticket.Version;
        ticket.Version++;

        if (!string.IsNullOrWhiteSpace(ticket.RoomId))
        {
            var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == ticket.RoomId);
            if (room != null && (room.Status == "MAINTENANCE" || room.Status == "OUT_OF_ORDER"))
            {
                room.Status = "DIRTY";
                room.MaintenanceStatus = "RESOLVED";
                // A resolved maintenance issue returns the room to the same
                // cleaning pipeline used by the online workflow. The room is
                // still DIRTY until housekeeping completes and inspection
                // releases it.
                room.HousekeepingStatus = "CLEANING";
                room.UpdatedAt = DateTime.UtcNow;

                var housekeepingTask = new LocalHousekeepingTask
                {
                    PropertyId = ticket.PropertyId,
                    RoomId = room.Id,
                    RoomNumber = room.Number,
                    TaskType = "INSPECTION",
                    Status = "CLEANING",
                    Notes = "Maintenance resolved; housekeeping must clean and inspect the room before release."
                };
                _dbContext.HousekeepingTasks.Add(housekeepingTask);
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    PropertyId = ticket.PropertyId,
                    DeviceId = deviceId,
                    OperatorId = userId,
                    AggregateType = "HOUSEKEEPING_TASK",
                    AggregateId = housekeepingTask.Id,
                    AggregateVersion = 1,
                    EventType = "CREATE",
                    Sequence = 1,
                    PayloadJson = JsonSerializer.Serialize(housekeepingTask),
                    CreatedAt = DateTime.UtcNow
                });
            }
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = ticket.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "MAINTENANCE_TICKET",
            AggregateId = ticketId,
            AggregateVersion = eventVersion,
            EventType = "RESOLVE",
            Sequence = ticket.Version,
            PayloadJson = JsonSerializer.Serialize(new { status = "RESOLVED", requiresRoomRestriction = false })
        });

        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<LocalFolio?> GetFolioAsync(string folioId)
    {
        var folio = await _dbContext.Folios
            .Include(f => f.Reservation)
            .FirstOrDefaultAsync(f => f.Id == folioId);

        return folio;
    }

    public async Task<List<LocalEventInvoice>> GetEventInvoicesAsync(string propertyId, string? search = null)
    {
        var query = _dbContext.EventInvoices.Where(invoice => invoice.PropertyId == propertyId && (invoice.Status == "ISSUED" || invoice.Status == "UNPAID" || invoice.Status == "PARTIAL"));
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(invoice => invoice.EventName.ToLower().Contains(term) || invoice.ClientName.ToLower().Contains(term) || invoice.Id.ToLower().Contains(term));
        }
        var invoices = await query.OrderByDescending(invoice => invoice.UpdatedAt).Take(100).ToListAsync();
        // Keep the offline front-desk list aligned with the online API: only
        // invoices with a positive remaining balance are actionable.
        return invoices.Where(invoice => invoice.TotalAmount - invoice.PaidAmount > 0.01m).ToList();
    }

    public async Task<List<LocalEventScheduleItem>> GetEventScheduleAsync(string propertyId)
    {
        return await _dbContext.EventScheduleItems
            .Where(item => item.PropertyId == propertyId && item.Status != "CANCELLED")
            .OrderBy(item => item.StartTime)
            .ToListAsync();
    }

    public async Task<List<LocalEventHall>> GetEventHallsAsync(string propertyId)
    {
        return await _dbContext.EventHalls
            .Where(hall => hall.PropertyId == propertyId && hall.IsActive)
            .OrderBy(hall => hall.Name)
            .ToListAsync();
    }

    public async Task<LocalReservation?> GetReservationByRoomNumberAsync(string roomNumber, string propertyId)
    {
        return await _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.Folio)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .FirstOrDefaultAsync(r => r.PropertyId == propertyId
                && r.Rooms.Any(rr => rr.Room != null && rr.Status == "ACTIVE" && (rr.Room.Number == roomNumber || rr.Room.Code == roomNumber))
                && (r.Status == "CHECKED_IN" || r.Status == "CONFIRMED"));
    }

    public async Task<List<LocalHousekeepingTask>> GetHousekeepingTasksAsync(string propertyId)
    {
        var twoDaysAgo = DateTime.UtcNow.AddDays(-2);
        return await _dbContext.HousekeepingTasks
            .Where(t => (t.PropertyId == propertyId || t.PropertyId == "") && t.CreatedAt >= twoDaysAgo)
            .OrderByDescending(t => t.CreatedAt)
            .ToListAsync();
    }

    public async Task<List<LocalMaintenanceTicket>> GetMaintenanceTicketsAsync(string propertyId)
    {
        return await _dbContext.MaintenanceTickets
            .Where(t => t.PropertyId == propertyId)
            .ToListAsync();
    }

    public async Task EnsureDatabaseCreatedAsync()
    {
        await _dbContext.ApplyMigrationsSafelyAsync();
        // Repair databases created by older desktop versions. Corporate and
        // city-ledger folios previously used "" for ReservationId, which
        // violates the one-folio-per-reservation unique constraint as soon as
        // a second corporate folio is synchronized.
        await _dbContext.Database.ExecuteSqlRawAsync(
            "UPDATE Folios SET ReservationId = NULL WHERE ReservationId = ''");
        await _dbContext.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS RefundRequests (
            Id TEXT NOT NULL PRIMARY KEY, PropertyId TEXT NOT NULL, ReservationId TEXT NOT NULL,
            FolioId TEXT NOT NULL, PaymentId TEXT NOT NULL, IdempotencyKey TEXT NOT NULL, RequestedAmount TEXT NOT NULL,
            ApprovedAmount TEXT NULL, Currency TEXT NOT NULL, RequestedMethod TEXT NOT NULL,
            ApprovedMethod TEXT NULL, Category TEXT NOT NULL, Reason TEXT NOT NULL,
            Status TEXT NOT NULL, CurrentApprovalStep INTEGER NOT NULL DEFAULT 1,
            CreatedAt TEXT NOT NULL, UpdatedAt TEXT NOT NULL, IsDirty INTEGER NOT NULL DEFAULT 0
        );");
        try { await _dbContext.Database.ExecuteSqlRawAsync("ALTER TABLE RefundRequests ADD COLUMN CityLedgerEntryId TEXT NOT NULL DEFAULT ''"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await _dbContext.Database.ExecuteSqlRawAsync("ALTER TABLE RefundRequests ADD COLUMN GuestId TEXT NOT NULL DEFAULT ''"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await _dbContext.Database.ExecuteSqlRawAsync("ALTER TABLE RefundRequests ADD COLUMN BankAccountName TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await _dbContext.Database.ExecuteSqlRawAsync("ALTER TABLE RefundRequests ADD COLUMN BankAccountNumber TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await _dbContext.Database.ExecuteSqlRawAsync("ALTER TABLE RefundRequests ADD COLUMN BankName TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        await _dbContext.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS FrontdeskSessions (
            Id TEXT NOT NULL PRIMARY KEY, PropertyId TEXT NOT NULL, StaffId TEXT NOT NULL,
            CashAccountId TEXT NOT NULL, ShiftReference TEXT NOT NULL UNIQUE, BusinessDate TEXT NOT NULL,
            Status TEXT NOT NULL, OpeningFloat TEXT NOT NULL DEFAULT '0', SystemExpectedCash TEXT NOT NULL DEFAULT '0',
            DeclaredCash TEXT NULL, Variance TEXT NULL, OpenedAt TEXT NOT NULL, ClosingAt TEXT NULL,
            ClosedAt TEXT NULL, ReconciledAt TEXT NULL, ReconciledBy TEXT NULL, ReconciliationDecision TEXT NULL,
            ReconciliationNotes TEXT NULL, CreatedAt TEXT NOT NULL, UpdatedAt TEXT NOT NULL
        );");
        try
        {
            await _dbContext.Database.ExecuteSqlRawAsync("ALTER TABLE PosCashMovements ADD COLUMN FrontdeskSessionId TEXT NULL");
        }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        await _dbContext.ApplyPosRoutingSchemaAsync();
        await _dbContext.ApplyFolioBalanceSchemaAsync();
        
        // Seed Stanzel Grand Resort for the pilot if it doesn't exist
        if (!await _dbContext.Properties.AnyAsync())
        {
            _dbContext.Properties.Add(new LocalProperty
            {
                Id = "prop_stanzel_001",
                Name = "Stanzel Grand Resort",
                Code = "SGR",
                City = "Los Angeles",
                Currency = "NGN",
                Timezone = "America/Los_Angeles",
                BusinessDate = DateTime.UtcNow.Date,
                IsActive = true,
                EarlyCheckinWindowHours = 2, // Configurable; synced from cloud settings
                BankingModel = "SERVER_BANKING"
            });
            await _dbContext.SaveChangesAsync();
        }
    }

    public async Task<List<LocalProperty>> GetPropertiesAsync()
    {
        return await _dbContext.Properties.Where(p => p.IsActive).ToListAsync();
    }

    public async Task<List<LocalRefundRequest>> GetRefundRequestsAsync(string propertyId)
    {
        return await _dbContext.RefundRequests.Where(request => request.PropertyId == propertyId).OrderByDescending(request => request.CreatedAt).Take(100).ToListAsync();
    }

    public async Task<LocalRefundRequest> QueueGuestCreditRefundRequestAsync(string entryId, string guestId, string propertyId, decimal amount, string currency, string reason, string requestedMethod, string? bankAccountName, string? bankAccountNumber, string? bankName, string userId, string deviceId, string accountType = "GUEST_CREDIT")
    {
        var isCorporateAdvance = string.Equals(accountType, "CORPORATE", StringComparison.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(entryId)) throw new InvalidOperationException("A city-ledger entry is required.");
        if (!isCorporateAdvance && string.IsNullOrWhiteSpace(guestId)) throw new InvalidOperationException("Guest credit and guest are required.");
        if (amount <= 0) throw new InvalidOperationException("Refund amount must be positive.");
        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 5) throw new InvalidOperationException("A refund reason of at least 5 characters is required.");
        if (!string.Equals(requestedMethod, "CASH", StringComparison.OrdinalIgnoreCase) && !string.Equals(requestedMethod, "BANK_TRANSFER", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Choose bank transfer or cash for a standalone credit refund.");
        if (string.Equals(requestedMethod, "BANK_TRANSFER", StringComparison.OrdinalIgnoreCase) && (string.IsNullOrWhiteSpace(bankAccountName) || string.IsNullOrWhiteSpace(bankName) || string.IsNullOrWhiteSpace(bankAccountNumber) || !System.Text.RegularExpressions.Regex.IsMatch(bankAccountNumber, "^\\d{6,20}$"))) throw new InvalidOperationException("Bank name, account name, and a valid account number are required.");
        var entry = await _dbContext.CityLedgerEntries.FirstOrDefaultAsync(e => e.Id == entryId && e.PropertyId == propertyId);
        if (entry == null) throw new InvalidOperationException("City-ledger entry not found.");
        if (!string.Equals(entry.Status, "OPEN", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("This credit is no longer available for refund.");
        if (isCorporateAdvance && !string.Equals(entry.Type, "PAYMENT", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Corporate advance refund requires a corporate payment entry.");
        if (!isCorporateAdvance && !string.Equals(entry.Type, "REFUND_OWED", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Guest refund requires a guest credit entry.");
        var allocated = (await _dbContext.CityLedgerAllocations
            .Where(a => a.CreditEntryId == entryId)
            .Select(a => a.Amount)
            .ToListAsync())
            .Sum();
        if (amount > entry.Amount - allocated + 0.01m) throw new InvalidOperationException("Refund exceeds the available city-ledger credit.");
        var idempotencyKey = Guid.NewGuid().ToString();
        var request = new LocalRefundRequest { PropertyId = propertyId, CityLedgerEntryId = entryId, GuestId = guestId, RequestedAmount = amount, Currency = currency, RequestedMethod = requestedMethod, BankAccountName = requestedMethod.Equals("BANK_TRANSFER", StringComparison.OrdinalIgnoreCase) ? bankAccountName : null, BankAccountNumber = requestedMethod.Equals("BANK_TRANSFER", StringComparison.OrdinalIgnoreCase) ? bankAccountNumber : null, BankName = requestedMethod.Equals("BANK_TRANSFER", StringComparison.OrdinalIgnoreCase) ? bankName : null, Category = isCorporateAdvance ? "CORPORATE_ADVANCE_BALANCE" : "FOLIO_CREDIT_BALANCE", Reason = reason, IdempotencyKey = idempotencyKey, IsDirty = true };
        _dbContext.RefundRequests.Add(request);
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent { IdempotencyKey = idempotencyKey, PropertyId = propertyId, DeviceId = deviceId, OperatorId = userId, AggregateType = "CITY_LEDGER", AggregateId = entryId, EventType = "GUEST_CREDIT_REFUND_REQUESTED", PayloadJson = JsonSerializer.Serialize(new { cityLedgerEntryId = entryId, guestId = string.IsNullOrWhiteSpace(guestId) ? null : guestId, accountType = isCorporateAdvance ? "CORPORATE" : "GUEST_CREDIT", propertyId, amount, currency, reason, requestedMethod, bankAccountName, bankAccountNumber, bankName, idempotencyKey, timestamp = DateTime.UtcNow }) });
        await _dbContext.SaveChangesAsync();
        return request;
    }

    public async Task UpsertRefundRequestsAsync(IEnumerable<LocalRefundRequest> requests, string propertyId)
    {
        foreach (var incoming in requests.Where(request => request.PropertyId == propertyId))
        {
            var existing = await _dbContext.RefundRequests.FirstOrDefaultAsync(request => request.Id == incoming.Id || request.IdempotencyKey == incoming.IdempotencyKey);
            if (existing == null)
            {
                _dbContext.RefundRequests.Add(incoming);
                continue;
            }
            if (existing.IsDirty) continue;
            existing.RequestedAmount = incoming.RequestedAmount;
            existing.IdempotencyKey = incoming.IdempotencyKey;
            existing.ApprovedAmount = incoming.ApprovedAmount;
            existing.Currency = incoming.Currency;
            existing.RequestedMethod = incoming.RequestedMethod;
            existing.ApprovedMethod = incoming.ApprovedMethod;
            existing.BankAccountName = incoming.BankAccountName;
            existing.BankAccountNumber = incoming.BankAccountNumber;
            existing.BankName = incoming.BankName;
            existing.Category = incoming.Category;
            existing.Reason = incoming.Reason;
            existing.Status = incoming.Status;
            existing.CurrentApprovalStep = incoming.CurrentApprovalStep;
            existing.UpdatedAt = incoming.UpdatedAt;
        }
        await _dbContext.SaveChangesAsync();
    }

    public async Task<List<LocalGuest>> GetGuestsAsync()
    {
        return await _dbContext.Guests.Where(g => g.DeletedAt == null).ToListAsync();
    }

    public async Task<List<LocalGuest>> SearchGuestsAsync(string query)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            return await _dbContext.Guests
                .Where(g => g.DeletedAt == null)
                .OrderByDescending(g => g.UpdatedAt)
                .Take(50)
                .ToListAsync();
        }

        query = query.ToLower();
        return await _dbContext.Guests
            .Where(g => g.DeletedAt == null && 
                        (g.Id == query ||
                         g.FirstName.ToLower().Contains(query) || 
                         g.LastName.ToLower().Contains(query) || 
                         (g.Email != null && g.Email.ToLower().Contains(query)) || 
                         (g.Phone != null && g.Phone.Contains(query))))
            .OrderByDescending(g => g.UpdatedAt)
            .Take(50)
            .ToListAsync();
    }

    public async Task UpsertGuestPageTransactionAsync(string propertyId, List<LocalGuest> guests, string? nextCursor)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        await using var transaction = await _dbContext.Database.BeginTransactionAsync();
        try
        {
            // Guest pages are authoritative cloud data. Use SQLite's atomic
            // upsert instead of EF tracked UPDATEs: a stale/missing local row
            // must never abort the whole sync cycle with a concurrency error.
            const string guestSql = """
                INSERT INTO Guests
                    (Id, OrganizationId, PropertyId, FirstName, LastName, Email, Phone,
                     DateOfBirth, Gender, Nationality, AddressLine1, City, State, Country,
                     IdType, CompanyName, IsVip, Notes, PreferencesJson, UpdatedAt, DeletedAt, Version, IsDirty, CreatedAt)
                VALUES
                    (@id, @organizationId, @propertyId, @firstName, @lastName, @email, @phone,
                     @dateOfBirth, @gender, @nationality, @addressLine1, @city, @state, @country,
                     @idType, @companyName, @isVip, @notes, @preferencesJson, @updatedAt, @deletedAt, @version, 0, @createdAt)
                ON CONFLICT(Id) DO UPDATE SET
                    FirstName = excluded.FirstName,
                    LastName = excluded.LastName,
                    Email = excluded.Email,
                    Phone = excluded.Phone,
                    DateOfBirth = excluded.DateOfBirth,
                    Gender = excluded.Gender,
                    Nationality = excluded.Nationality,
                    AddressLine1 = excluded.AddressLine1,
                    City = excluded.City,
                    State = excluded.State,
                    Country = excluded.Country,
                    IdType = excluded.IdType,
                    CompanyName = excluded.CompanyName,
                    IsVip = excluded.IsVip,
                    Notes = excluded.Notes,
                    PreferencesJson = excluded.PreferencesJson,
                    UpdatedAt = excluded.UpdatedAt,
                    DeletedAt = excluded.DeletedAt,
                    Version = excluded.Version
                WHERE Guests.IsDirty = 0;
                """;

            foreach (var guest in guests)
            {
                await _dbContext.Database.ExecuteSqlRawAsync(guestSql,
                    new Microsoft.Data.Sqlite.SqliteParameter("@id", guest.Id),
                    new Microsoft.Data.Sqlite.SqliteParameter("@organizationId", guest.OrganizationId),
                    new Microsoft.Data.Sqlite.SqliteParameter("@propertyId", guest.PropertyId),
                    new Microsoft.Data.Sqlite.SqliteParameter("@firstName", guest.FirstName),
                    new Microsoft.Data.Sqlite.SqliteParameter("@lastName", guest.LastName),
                    new Microsoft.Data.Sqlite.SqliteParameter("@email", (object?)guest.Email ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@phone", (object?)guest.Phone ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@dateOfBirth", (object?)guest.DateOfBirth ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@gender", (object?)guest.Gender ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@nationality", (object?)guest.Nationality ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@addressLine1", (object?)guest.AddressLine1 ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@city", (object?)guest.City ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@state", (object?)guest.State ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@country", (object?)guest.Country ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@idType", (object?)guest.IdType ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@companyName", (object?)guest.CompanyName ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@isVip", guest.IsVip ? 1 : 0),
                    new Microsoft.Data.Sqlite.SqliteParameter("@notes", (object?)guest.Notes ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@preferencesJson", (object?)guest.PreferencesJson ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@updatedAt", guest.UpdatedAt),
                    new Microsoft.Data.Sqlite.SqliteParameter("@deletedAt", (object?)guest.DeletedAt ?? DBNull.Value),
                    new Microsoft.Data.Sqlite.SqliteParameter("@version", guest.Version),
                    new Microsoft.Data.Sqlite.SqliteParameter("@createdAt", guest.CreatedAt));
            }

            const string checkpointSql = """
                INSERT INTO GuestSyncCheckpoints (PropertyId, Cursor, UpdatedAt)
                VALUES (@propertyId, @cursor, @updatedAt)
                ON CONFLICT(PropertyId) DO UPDATE SET
                    Cursor = excluded.Cursor,
                    UpdatedAt = excluded.UpdatedAt;
                """;
            await _dbContext.Database.ExecuteSqlRawAsync(checkpointSql,
                new Microsoft.Data.Sqlite.SqliteParameter("@propertyId", propertyId),
                new Microsoft.Data.Sqlite.SqliteParameter("@cursor", (object?)nextCursor ?? DBNull.Value),
                new Microsoft.Data.Sqlite.SqliteParameter("@updatedAt", DateTime.UtcNow));

            await transaction.CommitAsync();
        }
        catch (Exception ex)
        {
            await transaction.RollbackAsync();
            throw new Exception($"Failed to process guest page: {ex.Message}", ex);
        }
    }

    public async Task MarkRefundRequestRejectedAsync(string idempotencyKey, string serverMessage)
    {
        var request = await _dbContext.RefundRequests.FirstOrDefaultAsync(item => item.IdempotencyKey == idempotencyKey);
        if (request == null) return;
        request.Status = "REJECTED";
        request.IsDirty = false;
        request.UpdatedAt = DateTime.UtcNow;
        request.Reason = $"{request.Reason} [Sync rejected: {serverMessage}]";
        await _dbContext.SaveChangesAsync();
    }

    public async Task ReopenCityLedgerPaymentAsync(string idempotencyKey)
    {
        var evt = await _dbContext.OutboxEvents.FirstOrDefaultAsync(item => item.IdempotencyKey == idempotencyKey && item.EventType == "CITY_LEDGER_PAYMENT");
        if (evt == null) return;
        var entry = await _dbContext.CityLedgerEntries.FirstOrDefaultAsync(item => item.Id == evt.AggregateId);
        if (entry == null || !string.Equals(entry.Status, "PENDING_SETTLEMENT", StringComparison.OrdinalIgnoreCase)) return;
        entry.Status = "OPEN";
        await _dbContext.SaveChangesAsync();
    }

    /// <summary>
    /// Completes the local optimistic state after the cloud accepts a city
    /// ledger payment. The outbox is marked SYNCED by SyncEngine, but the
    /// invoice entry is a separate local projection and otherwise remains
    /// PENDING_SETTLEMENT until a later pull happens to refresh it.
    /// </summary>
    public async Task MarkCityLedgerPaymentSyncedAsync(string idempotencyKey)
    {
        var evt = await _dbContext.OutboxEvents.FirstOrDefaultAsync(item =>
            item.IdempotencyKey == idempotencyKey && item.EventType == "CITY_LEDGER_PAYMENT");
        if (evt == null) return;

        var entry = await _dbContext.CityLedgerEntries.FirstOrDefaultAsync(item => item.Id == evt.AggregateId);
        if (entry == null || !string.Equals(entry.Status, "PENDING_SETTLEMENT", StringComparison.OrdinalIgnoreCase)) return;

        var payload = JsonNode.Parse(evt.PayloadJson)?.AsObject();
        var invoiceId = entry.InvoiceId ?? payload?["invoiceId"]?.GetValue<string>();
        decimal paidBefore = 0m;
        if (!string.IsNullOrWhiteSpace(invoiceId))
        {
            paidBefore = (await _dbContext.CityLedgerAllocations
                .Where(item => item.InvoiceId == invoiceId && item.SyncStatus != "CONFLICTED")
                .Select(item => (decimal?)item.Amount)
                .ToListAsync())
                .Sum() ?? 0m;
        }

        var paymentAmount = payload?["amount"]?.GetValue<decimal>() ?? 0m;
        var outstandingAfterPayment = entry.Amount - paidBefore - paymentAmount;
        entry.Status = outstandingAfterPayment <= 0.01m ? "SETTLED" : "OPEN";
        await _dbContext.SaveChangesAsync();
    }

    public async Task<bool> UpdateGuestAsync(string guestId, string firstName, string lastName, string? email, string? phone, string operatorId, string deviceId)
    {
        var guest = await _dbContext.Guests.FindAsync(guestId);
        if (guest == null) return false;

        guest.FirstName = firstName;
        guest.LastName = lastName;
        guest.Email = email;
        guest.Phone = phone;
        guest.UpdatedAt = DateTime.UtcNow;
        guest.Version++;

        var payload = new 
        {
            guestId = guest.Id,
            firstName = guest.FirstName,
            lastName = guest.LastName,
            email = guest.Email,
            phone = guest.Phone
        };

        var evt = new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            AggregateType = "GUEST",
            AggregateId = guest.Id,
            AggregateVersion = guest.Version,
            EventType = "EDIT_GUEST",
            PayloadJson = JsonSerializer.Serialize(payload),
            OperatorId = operatorId,
            DeviceId = deviceId
        };
        _dbContext.OutboxEvents.Add(evt);
        await _dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<List<LocalRoomType>> GetRoomTypesAsync(string propertyId)
    {
        return await _dbContext.RoomTypes
            .Where(rt => string.IsNullOrEmpty(propertyId) || rt.PropertyId == propertyId)
            .ToListAsync();
    }

    public async Task<List<LocalCorporateAccount>> GetCorporateAccountsAsync(string propertyId)
    {
        return await _dbContext.CorporateAccounts
            .Where(ca => string.IsNullOrEmpty(propertyId) || ca.PropertyId == propertyId)
            .ToListAsync();
    }

    public async Task<List<LocalRate>> GetRatesForRatePlanAsync(string ratePlanId)
    {
        return await _dbContext.Rates
            .Where(rate => rate.RatePlanId == ratePlanId)
            .ToListAsync();
    }

    public async Task<object> GetRoomsAsync(string propertyId)
    {
        var rooms = await _dbContext.Rooms.Where(r => r.PropertyId == propertyId).ToListAsync();
        var roomTypes = await _dbContext.RoomTypes.Where(rt => rt.PropertyId == propertyId).ToDictionaryAsync(rt => rt.Id);
        
        return rooms.Select(r => new {
            id = r.Id,
            propertyId = r.PropertyId,
            buildingId = r.BuildingId,
            floorId = r.FloorId,
            code = r.Code,
            number = r.Number,
            displayName = r.DisplayName,
            status = r.Status,
            housekeepingStatus = r.HousekeepingStatus,
            maintenanceStatus = r.MaintenanceStatus,
            roomTypeId = r.RoomTypeId,
            maxOccupancy = r.MaxOccupancy,
            maxAdults = r.MaxAdults,
            maxChildren = r.MaxChildren,
            isAccessible = r.IsAccessible,
            isActive = r.IsActive,
            isOccupied = r.IsOccupied,
            lockSystemCode = r.LockSystemCode,
            createdAt = r.CreatedAt,
            updatedAt = r.UpdatedAt,
            building = string.IsNullOrEmpty(r.BuildingName) ? null : new { name = r.BuildingName },
            floor = string.IsNullOrEmpty(r.FloorName) ? null : new { name = r.FloorName, number = r.FloorNumber ?? 0 },
            roomType = roomTypes.TryGetValue(r.RoomTypeId, out var rt) ? new { name = rt.Name, code = rt.Code } : null
        }).ToList();
    }

    public async Task<object?> GetActiveReservationByRoomAsync(string roomId)
    {
        var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == roomId);
        if (room == null) return null;

        var reservation = await _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.Folio)
            .Where(r => r.Rooms.Any(reservationRoom => reservationRoom.RoomId == room.Id && reservationRoom.Status == "ACTIVE")
                && (r.Status == "CHECKED_IN" || r.Status == "CONFIRMED"))
            .FirstOrDefaultAsync();

        if (reservation == null) return null;

        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == room.PropertyId);

        return new
        {
            reservationId = reservation.Id,
            checkIn = reservation.CheckInDate,
            checkOut = reservation.CheckOutDate,
            folioId = reservation.Folio?.Id,
            folioBalance = reservation.Folio?.CheckoutBalance ?? 0,
            currency = property?.Currency ?? "NGN",
            room = new { number = room.Number },
            guest = reservation.Guest != null ? new
            {
                firstName = reservation.Guest.FirstName,
                lastName = reservation.Guest.LastName,
                isVip = reservation.Guest.IsVip,
                email = reservation.Guest.Email,
                phone = reservation.Guest.Phone
            } : null,
            lockCredentials = (string[]?)null,
            reservationStatus = reservation.Status
        };
    }

    public async Task<object> UpdateRoomStatusAsync(string roomId, string newStatus, string source)
    {
        var room = await _dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == roomId);
        if (room == null) throw new Exception("Room not found");
        await AssertNightAuditAllowsAsync(room.PropertyId);

        newStatus = newStatus.ToUpperInvariant();
        var currentStatus = room.Status.ToUpperInvariant();
        var activeReservationId = await _dbContext.Reservations
            .Where(reservation => reservation.PropertyId == room.PropertyId
                && reservation.Status == "CHECKED_IN"
                && reservation.Rooms.Any(assignment => assignment.RoomId == room.Id && assignment.Status == "ACTIVE"))
            .Select(reservation => reservation.Id)
            .FirstOrDefaultAsync();
        if (currentStatus == "AVAILABLE" && (newStatus == "RESERVED" || newStatus == "OCCUPIED"))
            throw new InvalidOperationException("An available room cannot be manually changed to Reserved or Occupied from the Front Desk room status model.");
        if (newStatus == "AVAILABLE" && currentStatus == "DIRTY")
        {
            if (room.IsOccupied || activeReservationId != null)
                throw new InvalidOperationException("An occupied room cannot be marked Available from the room status dialog.");
        }

        room.Status = newStatus;
        // If it's CLEAN or DIRTY, also update HousekeepingStatus to match cloud behavior if necessary.
        if (newStatus == "CLEAN" || newStatus == "DIRTY") {
            room.HousekeepingStatus = newStatus == "DIRTY" ? "PENDING" : newStatus;
        }

        // A manual maintenance restriction must create an actionable ticket,
        // not only change the room colour on the Front Desk board. Reuse an
        // existing open ticket when one already exists so repeated status
        // changes do not create duplicate work for the managers.
        if (newStatus == "MAINTENANCE" || newStatus == "OUT_OF_ORDER")
        {
            room.MaintenanceStatus = "OPEN";
            var activeMaintenanceTicket = await _dbContext.MaintenanceTickets
                .Where(ticket => ticket.RoomId == room.Id
                    && ticket.Status != "RESOLVED"
                    && ticket.Status != "CLOSED"
                    && ticket.Status != "CANCELLED")
                .OrderByDescending(ticket => ticket.CreatedAt)
                .FirstOrDefaultAsync();

            if (activeMaintenanceTicket == null)
            {
                var maintenanceTicket = new LocalMaintenanceTicket
                {
                    PropertyId = room.PropertyId,
                    RoomId = room.Id,
                    RoomNumber = room.Number,
                    IssueDescription = $"Room {room.Number} was placed {newStatus.Replace("_", " ")} from Front Desk.",
                    Priority = newStatus == "OUT_OF_ORDER" ? "CRITICAL" : "HIGH",
                    Status = "OPEN",
                    RequiresRoomRestriction = true,
                };
                _dbContext.MaintenanceTickets.Add(maintenanceTicket);
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    PropertyId = maintenanceTicket.PropertyId,
                    DeviceId = "System",
                    OperatorId = "System",
                    AggregateType = "MAINTENANCE_TICKET",
                    AggregateId = maintenanceTicket.Id,
                    AggregateVersion = maintenanceTicket.Version,
                    EventType = "CREATE",
                    Sequence = 1,
                    PayloadJson = JsonSerializer.Serialize(maintenanceTicket),
                    CreatedAt = DateTime.UtcNow,
                });
            }
        }

        if (newStatus == "DIRTY")
        {
            var cleaningTask = new LocalHousekeepingTask
            {
                PropertyId = room.PropertyId,
                RoomId = room.Id,
                RoomNumber = room.Number,
                TaskType = "INSPECTION",
                Status = "PENDING",
                Notes = "Room marked Dirty and requires housekeeping attention."
            };
            _dbContext.HousekeepingTasks.Add(cleaningTask);
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                Id = Guid.NewGuid().ToString(),
                PropertyId = room.PropertyId,
                DeviceId = "System",
                OperatorId = "System",
                AggregateType = "HOUSEKEEPING_TASK",
                AggregateId = cleaningTask.Id,
                AggregateVersion = 1,
                EventType = "CREATE",
                Sequence = 1,
                PayloadJson = JsonSerializer.Serialize(cleaningTask),
                CreatedAt = DateTime.UtcNow
            });
        }

        if (newStatus == "AVAILABLE" && currentStatus == "DIRTY")
        {
            // Front Desk release completes the active housekeeping task in the
            // offline workflow, matching the cloud status transition behavior.
            var openTask = await _dbContext.HousekeepingTasks
                .Where(task => task.PropertyId == room.PropertyId
                    && task.RoomId == room.Id
                    && task.Status != "INSPECTED"
                    && task.Status != "CANCELLED")
                .OrderByDescending(task => task.CreatedAt)
                .FirstOrDefaultAsync();

            if (openTask != null)
            {
                openTask.Status = "INSPECTED";
                openTask.UpdatedAt = DateTime.UtcNow;
                openTask.IsDirty = true;
                openTask.Version++;
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    PropertyId = openTask.PropertyId,
                    DeviceId = "System",
                    OperatorId = "System",
                    AggregateType = "HOUSEKEEPING_TASK",
                    AggregateId = openTask.Id,
                    AggregateVersion = openTask.Version,
                    EventType = "UPDATE_STATUS",
                    Sequence = openTask.Version,
                    PayloadJson = JsonSerializer.Serialize(new { status = "INSPECTED" }),
                    CreatedAt = DateTime.UtcNow
                });
            }
            room.HousekeepingStatus = "INSPECTED";
        }

        if (newStatus == "AVAILABLE" && (currentStatus == "MAINTENANCE" || currentStatus == "OUT_OF_ORDER"))
        {
            var activeTickets = await _dbContext.MaintenanceTickets
                .Where(ticket => ticket.RoomId == room.Id
                    && ticket.Status != "RESOLVED"
                    && ticket.Status != "CLOSED"
                    && ticket.Status != "CANCELLED")
                .ToListAsync();

            foreach (var ticket in activeTickets)
            {
                ticket.Status = "RESOLVED";
                ticket.RequiresRoomRestriction = false;
                ticket.UpdatedAt = DateTime.UtcNow;
                ticket.IsDirty = true;
                ticket.Version++;
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    PropertyId = ticket.PropertyId,
                    DeviceId = "System",
                    OperatorId = "System",
                    AggregateType = "MAINTENANCE_TICKET",
                    AggregateId = ticket.Id,
                    AggregateVersion = ticket.Version,
                    EventType = "RESOLVE",
                    Sequence = ticket.Version,
                    PayloadJson = JsonSerializer.Serialize(new { status = "RESOLVED", requiresRoomRestriction = false }),
                    CreatedAt = DateTime.UtcNow
                });
            }

            room.MaintenanceStatus = "COMPLETED";
        }
        
        room.UpdatedAt = DateTime.UtcNow;

        var payload = JsonSerializer.Serialize(new
        {
            roomId = room.Id,
            // Link the room status change to the in-house reservation so the
            // sync worker waits for its pending check-in instead of letting a
            // room update reach the cloud first.
            reservationId = activeReservationId,
            newStatus = newStatus,
            source = source,
            updatedAt = room.UpdatedAt
        });

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = room.PropertyId,
            DeviceId = "System", // Replace with real device ID if available
            OperatorId = "System", // Replace with real operator ID if available
            AggregateType = "ROOM",
            AggregateId = room.Id,
            AggregateVersion = 1,
            EventType = "ROOM_STATUS_UPDATE",
            Sequence = 1,
            PayloadJson = payload,
            CreatedAt = DateTime.UtcNow
        });

        await _dbContext.SaveChangesAsync();

        return room;
    }

    public async Task<object> GetDashboardAsync(string propertyId)
    {
        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == propertyId);
        var today = (property != null && property.BusinessDate > new DateTime(2000, 1, 1))
            ? property.BusinessDate.Date
            : DateTime.UtcNow.Date;

        var reservations = await _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.Folio)
            .Include(r => r.CorporateAccount)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .Where(r => r.PropertyId == propertyId && r.Status != "CANCELLED" && r.Status != "NO_SHOW" && r.Status != "EXPIRED")
            .ToListAsync();
            
        var rooms = await _dbContext.Rooms
            .Where(r => r.PropertyId == propertyId && r.IsActive)
            .ToListAsync();
            
        var roomTypes = await _dbContext.RoomTypes
            .Where(rt => rt.PropertyId == propertyId)
            .ToListAsync();

        var roomDict = rooms.ToDictionary(r => r.Id);
        var roomTypeDict = roomTypes.ToDictionary(rt => rt.Id);

        var arrivalsRaw = reservations
            .Where(r => r.CheckInDate.Date == today && r.Status == "CONFIRMED")
            .ToList();
        var departuresRaw = reservations
            .Where(r => r.CheckOutDate.Date == today && r.Status == "CHECKED_IN")
            .ToList();

        // A confirmed arrival may be assigned to a room whose current guest
        // departs today. Keep the arrival visible, but expose the same
        // handover state as the cloud dashboard instead of reporting the
        // physical room status as simply OCCUPIED.
        var departingRoomIdsToday = departuresRaw
            .SelectMany(r => r.Rooms)
            .Where(rr => rr.Status == "ACTIVE" && !string.IsNullOrWhiteSpace(rr.RoomId))
            .Select(rr => rr.RoomId!)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var inHouseCount = reservations.Count(r => r.Status == "CHECKED_IN");
        var totalRooms = rooms.Count;
        var availableRooms = rooms.Count(r => r.Status == "AVAILABLE" || r.Status == "CLEAN");

        Func<LocalReservation, object> mapArrival = r => {
            // Use the canonical folio balance so applied credits reduce the
            // amount due in the offline dashboard as they do at checkout.
            var balance = r.Folio?.OutstandingBalance;
            var availableCredit = r.Folio?.AvailableCredit ?? 0m;
            var room = r.RoomId != null && roomDict.ContainsKey(r.RoomId) ? roomDict[r.RoomId] : null;
            var roomType = room != null && room.RoomTypeId != null && roomTypeDict.ContainsKey(room.RoomTypeId) ? roomTypeDict[room.RoomTypeId] : null;
            var roomStatus = room?.Status ?? "UNKNOWN";
            if (r.Status == "CONFIRMED"
                && room != null
                && string.Equals(room.Status, "OCCUPIED", StringComparison.OrdinalIgnoreCase)
                && departingRoomIdsToday.Contains(room.Id))
            {
                roomStatus = "TURNOVER_TODAY";
            }

            var billingLabel = r.CorporateAccountId != null
                ? $"City Ledger · {r.CorporateAccount?.Name ?? r.CorporateAccount?.Code ?? "Corporate account"}"
                : null;
            
            string arrivalStatus = "Ready";
            string arrivalColor = "green";
            
            if (r.Status == "CHECKED_IN") {
                arrivalStatus = "Checked In";
                arrivalColor = "blue";
            } else if (balance != null && balance > 0) {
                arrivalStatus = "Payment Due";
                arrivalColor = "yellow";
            } else if (room == null) {
                arrivalStatus = "Unassigned";
                arrivalColor = "yellow";
            } else if (roomStatus == "OUT_OF_ORDER" || roomStatus == "MAINTENANCE") {
                arrivalStatus = "Room Issue";
                arrivalColor = "red";
            }

            return new {
                id = r.Id,
                guestName = r.Guest != null ? $"{r.Guest.FirstName} {r.Guest.LastName}" : "Unknown",
                guestPhone = r.Guest?.Phone ?? "",
                confirmationNumber = r.ConfirmationNumber,
                roomName = room?.Number ?? "Unassigned",
                roomTypeName = roomType?.Name ?? "",
                arrivalTime = "14:00", // Fallback, would normally use property.checkInTime
                balance = balance,
                billingLabel = billingLabel,
                availableCredit = availableCredit,
                status = r.Status,
                lateArrivalExpected = r.LateArrivalExpected,
                arrivalState = new { label = arrivalStatus, color = arrivalColor },
                roomStatus = roomStatus
            };
        };

        var arrivals = arrivalsRaw.Select(mapArrival).ToList();
        var lateArrivals = reservations
            .Where(r => r.Status == "CONFIRMED" && r.LateArrivalExpected)
            .Select(mapArrival)
            .ToList();

        var departures = departuresRaw.Select(r => {
            // Use the canonical folio balance so applied credits reduce the
            // amount due in the offline dashboard as they do at checkout.
            var balance = r.Folio?.OutstandingBalance;
            var availableCredit = r.Folio?.AvailableCredit ?? 0m;
            var room = r.RoomId != null && roomDict.ContainsKey(r.RoomId) ? roomDict[r.RoomId] : null;
            var roomType = room != null && room.RoomTypeId != null && roomTypeDict.ContainsKey(room.RoomTypeId) ? roomTypeDict[room.RoomTypeId] : null;
            
            return new {
                id = r.Id,
                guestName = r.Guest != null ? $"{r.Guest.FirstName} {r.Guest.LastName}" : "Unknown",
                guestPhone = r.Guest?.Phone ?? "",
                confirmationNumber = r.ConfirmationNumber,
                roomName = room?.Number ?? "Unassigned",
                roomTypeName = roomType?.Name ?? "",
                checkOutDate = r.CheckOutDate,
                checkOutTime = "12:00",
                stayEndsToday = true,
                balance = balance,
                billingLabel = r.CorporateAccountId != null
                    ? $"City Ledger · {r.CorporateAccount?.Name ?? r.CorporateAccount?.Code ?? "Corporate account"}"
                    : null,
                availableCredit = availableCredit,
                status = r.Status,
                roomStatus = room?.Status ?? "UNKNOWN"
            };
        }).ToList();

        var paymentRequired = reservations
            .Where(r => r.Status == "CHECKED_IN"
                && (r.Folio?.OutstandingBalance ?? 0m) > 0.01m)
            .Select(r => {
                var room = r.RoomId != null && roomDict.ContainsKey(r.RoomId) ? roomDict[r.RoomId] : null;
                var availableCredit = r.Folio?.AvailableCredit ?? 0m;
                var balance = r.Folio?.OutstandingBalance ?? 0m;
                return new {
                    id = r.Id,
                    guestName = r.Guest != null ? $"{r.Guest.FirstName} {r.Guest.LastName}" : "Unknown",
                    guestPhone = r.Guest?.Phone ?? "",
                    confirmationNumber = r.ConfirmationNumber,
                    roomName = room?.Number ?? "Unassigned",
                    roomStatus = room?.Status ?? "UNKNOWN",
                    balance,
                    availableCredit,
                    extensionNights = 0,
                    extensionCharge = 0m,
                    amountDue = balance,
                    status = r.Status,
                    billingLabel = r.CorporateAccountId != null
                        ? $"City Ledger · {r.CorporateAccount?.Name ?? r.CorporateAccount?.Code ?? "Corporate account"}"
                        : null
                };
            })
            .ToList();

        return new {
            property = property != null ? new { name = property.Name } : null,
            businessDate = today.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
            kpis = new {
                arrivals = arrivalsRaw.Count,
                departures = departuresRaw.Count,
                inHouse = inHouseCount,
                roomsAvailable = availableRooms,
                roomsTotal = totalRooms
            },
            hardware = new {
                status = "ONLINE",
                message = "Local Desktop Client",
                name = "Desktop Agent"
            },
            arrivals = arrivals,
            lateArrivals = lateArrivals,
            departures = departures,
            paymentRequired
        };
    }

    public async Task<List<LocalRoom>> GetAvailableRoomsAsync(string propertyId, string roomTypeId, DateTime checkIn, DateTime checkOut)
    {
        // RESERVED is not a permanent room lock. Its reservation is checked
        // against the requested dates below, so a room reserved for tomorrow
        // remains sellable for today.
        var sellableStatuses = new[] { "AVAILABLE", "CLEAN", "INSPECTED", "RESERVED" };
        // Normalize values after reading the local snapshot. SQLite string
        // comparisons are exact here, while synced data can legitimately
        // contain casing/whitespace differences from older payloads.
        var allRooms = (await _dbContext.Rooms
            .Where(r => r.PropertyId == propertyId)
            .ToListAsync())
            .Where(r => sellableStatuses.Contains(
                (r.Status ?? string.Empty).Trim().ToUpperInvariant()))
            .Where(r => string.IsNullOrWhiteSpace(roomTypeId)
                || string.Equals(r.RoomTypeId?.Trim(), roomTypeId.Trim(), StringComparison.OrdinalIgnoreCase))
            .ToList();

        // Use reservation-room dates, not the parent reservation dates. This is
        // important for multi-room reservations and keeps future bookings from
        // blocking a room outside their actual stay window.
        var conflictingRoomIds = await _dbContext.Set<LocalReservationRoom>()
            .Where(rr => rr.RoomId != null
                && rr.Reservation != null
                && rr.Reservation.PropertyId == propertyId
                // ReservationRoom rows are retained after checkout for audit
                // history. Only live reservations can block a new booking.
                && (rr.Reservation.Status == "CONFIRMED" || rr.Reservation.Status == "CHECKED_IN")
                && rr.Status == "ACTIVE"
                && rr.CheckInDate < checkOut
                && rr.CheckOutDate > checkIn)
            .Select(rr => rr.RoomId)
            .ToListAsync();

        var outOfOrderRooms = await _dbContext.MaintenanceTickets
            .Where(m => m.PropertyId == propertyId && m.Status != "RESOLVED" && m.RequiresRoomRestriction)
            .Select(m => m.RoomId)
            .Where(id => id != null)
            .ToListAsync();

        var availableRooms = allRooms
            .Where(r => !conflictingRoomIds.Contains(r.Id))
            .Where(r => !outOfOrderRooms.Contains(r.Id))
            .ToList();

        return availableRooms;
    }

    public async Task<LocalPoolEntry> CreatePoolEntryAsync(LocalPoolEntry entry, string userId, string deviceId, string sessionId, int facilityCapacity)
    {
        if (string.IsNullOrWhiteSpace(entry.PropertyId) || string.IsNullOrWhiteSpace(entry.FacilityId) || string.IsNullOrWhiteSpace(entry.PassTypeId))
            throw new InvalidOperationException("Pool facility and pass type are required.");
        if (!entry.WaiverAccepted)
            throw new InvalidOperationException("A guest waiver must be accepted before admission.");
        if (facilityCapacity < 1)
            throw new InvalidOperationException("Pool capacity is unavailable offline; refresh pool configuration before admitting guests.");

        var property = await _dbContext.Properties.FindAsync(entry.PropertyId)
            ?? throw new InvalidOperationException("Property is not available offline.");
        await AssertPosSessionOpenAsync(sessionId);
        await AssertNightAuditAllowsAsync(entry.PropertyId, property.BusinessDate.Date);

        entry.Id = string.IsNullOrWhiteSpace(entry.Id) ? Guid.NewGuid().ToString() : entry.Id;
        entry.OperationId = string.IsNullOrWhiteSpace(entry.OperationId)
            ? $"POOL-{deviceId}-{DateTime.UtcNow.Ticks}-{Guid.NewGuid():N}"
            : entry.OperationId;
        entry.DeviceId = deviceId;
        entry.CreatedBy = userId;
        entry.CheckedInBy = entry.Status == "ACTIVE" ? userId : null;
        entry.EntryDate = entry.EntryDate > new DateTime(2000, 1, 1) ? entry.EntryDate.Date : ResolvePropertyBusinessDate(property);
        entry.GuestCount = Math.Clamp(entry.GuestCount, 1, 20);
        entry.EntryNumber = string.IsNullOrWhiteSpace(entry.EntryNumber)
            ? $"POOL-{DateTime.UtcNow:yyyyMMddHHmmss}-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}"
            : entry.EntryNumber;
        entry.AdmittedAt = entry.Status == "ACTIVE" ? (entry.AdmittedAt ?? DateTime.UtcNow) : null;
        entry.CreatedAt = DateTime.UtcNow;
        entry.UpdatedAt = entry.CreatedAt;

        var duplicate = await _dbContext.PoolEntries.FirstOrDefaultAsync(item => item.OperationId == entry.OperationId);
        if (duplicate != null) return duplicate;

        var entryDayStart = entry.EntryDate.Date;
        var entryDayEnd = entryDayStart.AddDays(1);
        var activeGuests = await _dbContext.PoolEntries
            .Where(item => item.PropertyId == entry.PropertyId && item.FacilityId == entry.FacilityId && item.Status == "ACTIVE" && item.EntryDate >= entryDayStart && item.EntryDate < entryDayEnd)
            .Select(item => item.GuestCount)
            .ToListAsync();
        if (entry.Status == "ACTIVE" && activeGuests.Sum() + entry.GuestCount > facilityCapacity)
            throw new InvalidOperationException("POOL_CAPACITY_EXCEEDED");

        _dbContext.PoolEntries.Add(entry);
        AppendSyncEvent("POOL_ENTRY", entry.Id, "POOL_ENTRY_CREATED", new
        {
            entry.Id, entry.PropertyId, entry.FacilityId, entry.PassTypeId,
            entry.GuestId, entry.ReservationId, entry.FolioId, entry.PosOrderId,
            entry.EntryNumber, entry.Identifier, entry.Status, entry.EntryDate,
            entry.AdmittedAt, entry.GuestCount, entry.WaiverAccepted, entry.Notes,
            entry.OperationId, SessionId = sessionId,
        }, deviceId, null, sessionId, userId);
        await _dbContext.SaveChangesAsync();
        return entry;
    }

    public async Task<LocalPoolEntry?> GetPoolEntryAsync(string entryId)
        => await _dbContext.PoolEntries.FirstOrDefaultAsync(entry => entry.Id == entryId);

    public async Task<List<LocalPoolEntry>> GetPoolEntriesAsync(string propertyId, string? status = null)
    {
        var query = _dbContext.PoolEntries.Where(entry => entry.PropertyId == propertyId);
        if (!string.IsNullOrWhiteSpace(status)) query = query.Where(entry => entry.Status == status);
        return await query.OrderByDescending(entry => entry.CreatedAt).Take(200).ToListAsync();
    }

    public async Task<JsonNode?> GetPoolSnapshotAsync(string propertyId)
    {
        var metadata = await _dbContext.SyncMetadata.FirstOrDefaultAsync(item => item.Id == "singleton");
        if (metadata == null || string.IsNullOrWhiteSpace(metadata.PoolSnapshotJson)) return null;
        try
        {
            var snapshot = JsonNode.Parse(metadata.PoolSnapshotJson);
            if (snapshot is JsonObject obj)
            {
                var localEntries = await GetPoolEntriesAsync(propertyId);
                var localNodes = JsonSerializer.SerializeToNode(localEntries, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase }) as JsonArray;
                var entries = obj["entries"] as JsonArray ?? new JsonArray();
                var byId = entries
                    .OfType<JsonObject>()
                    .Where(item => item["id"] != null)
                    .ToDictionary(item => item["id"]!.ToString(), StringComparer.OrdinalIgnoreCase);
                foreach (var localNode in localNodes ?? new JsonArray())
                {
                    if (localNode is not JsonObject localObject || localObject["id"] == null) continue;
                    var id = localObject["id"]!.ToString();
                    if (byId.TryGetValue(id, out var existing))
                    {
                        foreach (var property in localObject) existing[property.Key] = property.Value?.DeepClone();
                    }
                    else entries.Add(localObject);
                }
                obj["entries"] = entries;
            }
            return snapshot;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public async Task<JsonNode?> ApplyPoolOperationAsync(string propertyId, string action, JsonObject data, string userId, string deviceId, string sessionId)
    {
        var metadata = await _dbContext.SyncMetadata.FirstOrDefaultAsync(item => item.Id == "singleton");
        if (metadata == null || string.IsNullOrWhiteSpace(metadata.PoolSnapshotJson))
            throw new InvalidOperationException("Pool configuration is not available offline. Sync the terminal before using pool operations.");

        var snapshot = JsonNode.Parse(metadata.PoolSnapshotJson) as JsonObject
            ?? throw new InvalidOperationException("Pool configuration is not available offline.");
        var operationId = data["operationId"]?.ToString() ?? $"POOL-{deviceId}-{DateTime.UtcNow.Ticks}-{Guid.NewGuid():N}";
        data["operationId"] = operationId;
        data["propertyId"] = propertyId;

        static JsonArray Array(JsonObject root, string key)
        {
            if (root[key] is not JsonArray value) root[key] = value = new JsonArray();
            return value;
        }

        JsonObject? Find(JsonArray values, string id) => values.OfType<JsonObject>().FirstOrDefault(item => string.Equals(item["id"]?.ToString(), id, StringComparison.OrdinalIgnoreCase));
        var now = DateTime.UtcNow.ToString("O");
        switch (action)
        {
            case "safety_check":
                data["id"] ??= Guid.NewGuid().ToString();
                data["checkedAt"] = now;
                data["checkedBy"] = userId;
                Array(snapshot, "safetyChecks").Add(data.DeepClone());
                break;
            case "incident":
                data["id"] ??= Guid.NewGuid().ToString();
                data["status"] = "OPEN";
                data["createdAt"] = now;
                data["createdBy"] = userId;
                Array(snapshot, "incidents").Insert(0, data.DeepClone());
                break;
            case "update_incident":
                {
                    var incident = Find(Array(snapshot, "incidents"), data["id"]?.ToString() ?? "") ?? throw new InvalidOperationException("Incident not found offline.");
                    incident["status"] = data["status"]?.ToString() ?? incident["status"]?.ToString() ?? "OPEN";
                    if (string.Equals(incident["status"]?.ToString(), "RESOLVED", StringComparison.OrdinalIgnoreCase)) incident["resolvedAt"] = now;
                    break;
                }
            case "book_resource":
                {
                var resourceId = data["resourceId"]?.ToString() ?? "";
                var resource = Array(snapshot, "facilities").OfType<JsonObject>().SelectMany(f => Array(f, "resources")).FirstOrDefault(item => string.Equals(item["id"]?.ToString(), resourceId, StringComparison.OrdinalIgnoreCase));
                if (resource == null) throw new InvalidOperationException("Pool resource not found offline.");
                if (string.Equals(resource["status"]?.ToString(), "MAINTENANCE", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Resource is under maintenance.");
                if (!DateTime.TryParse(data["startAt"]?.ToString(), out var startAt) || !DateTime.TryParse(data["endAt"]?.ToString(), out var endAt) || endAt <= startAt) throw new InvalidOperationException("Resource start and end times are required.");
                var collision = Array(snapshot, "resourceBookings").OfType<JsonObject>().Any(booking => string.Equals(booking["resourceId"]?.ToString(), resourceId, StringComparison.OrdinalIgnoreCase)
                    && new[] { "BOOKED", "ACTIVE" }.Contains(booking["status"]?.ToString(), StringComparer.OrdinalIgnoreCase)
                    && DateTime.TryParse(booking["startAt"]?.ToString(), out var existingStart) && DateTime.TryParse(booking["endAt"]?.ToString(), out var existingEnd)
                    && existingStart < endAt && existingEnd > startAt);
                if (collision) throw new InvalidOperationException("Resource is already booked for that time.");
                data["id"] ??= Guid.NewGuid().ToString();
                data["status"] = "BOOKED";
                Array(snapshot, "resourceBookings").Add(data.DeepClone());
                break;
                }
            case "update_booking":
                {
                    var booking = Find(Array(snapshot, "resourceBookings"), data["id"]?.ToString() ?? "") ?? throw new InvalidOperationException("Resource booking not found offline.");
                    booking["status"] = data["status"]?.ToString() ?? booking["status"]?.ToString() ?? "BOOKED";
                    break;
                }
            case "update_resource":
                {
                    var resourceId = data["id"]?.ToString() ?? "";
                    var resources = Array(snapshot, "facilities").OfType<JsonObject>().SelectMany(f => Array(f, "resources")).ToList();
                    var resource = resources.FirstOrDefault(item => string.Equals(item["id"]?.ToString(), resourceId, StringComparison.OrdinalIgnoreCase)) ?? throw new InvalidOperationException("Pool resource not found offline.");
                    foreach (var key in new[] { "name", "code", "type", "status", "isActive" }) if (data[key] != null) resource[key] = data[key]!.DeepClone();
                    break;
                }
            case "configure_pass":
                {
                    var passId = data["passTypeId"]?.ToString() ?? "";
                    var passes = Array(snapshot, "facilities").OfType<JsonObject>().SelectMany(f => Array(f, "passTypes")).ToList();
                    var pass = passes.FirstOrDefault(item => string.Equals(item["id"]?.ToString(), passId, StringComparison.OrdinalIgnoreCase)) ?? throw new InvalidOperationException("Pool pass type not found offline.");
                    foreach (var key in new[] { "name", "code", "guestClass", "productId", "price", "currency", "maxDuration", "isComplimentary", "isActive" }) if (data[key] != null) pass[key] = data[key]!.DeepClone();
                    break;
                }
            case "create_pass":
                data["id"] ??= Guid.NewGuid().ToString();
                data["isActive"] = data["isActive"] ?? true;
                data["currency"] = data["currency"] ?? "NGN";
                data["maxDuration"] = data["maxDuration"] ?? 480;
                {
                    var facility = Find(Array(snapshot, "facilities"), data["facilityId"]?.ToString() ?? "") ?? throw new InvalidOperationException("Pool facility not found offline.");
                    Array(facility, "passTypes").Add(data.DeepClone());
                    break;
                }
            case "create_resource":
                data["id"] ??= Guid.NewGuid().ToString();
                data["isActive"] = data["isActive"] ?? true;
                data["status"] = data["status"] ?? "AVAILABLE";
                {
                    var facility = Find(Array(snapshot, "facilities"), data["facilityId"]?.ToString() ?? "") ?? throw new InvalidOperationException("Pool facility not found offline.");
                    Array(facility, "resources").Add(data.DeepClone());
                    break;
                }
            case "update_facility":
                {
                    var facility = Find(Array(snapshot, "facilities"), data["facilityId"]?.ToString() ?? "") ?? throw new InvalidOperationException("Pool facility not found offline.");
                    foreach (var key in new[] { "name", "code", "capacity", "status" }) if (data[key] != null) facility[key] = data[key]!.DeepClone();
                    break;
                }
            default:
                throw new InvalidOperationException("Unsupported pool operation.");
        }

        metadata.PoolSnapshotJson = snapshot.ToJsonString();
        AppendSyncEvent("POOL_OPERATION", operationId, "POOL_OPERATION", new { Action = action, Data = data, PropertyId = propertyId, OperationId = operationId }, deviceId, null, sessionId, userId);
        await _dbContext.SaveChangesAsync();
        return snapshot;
    }

    public async Task<List<object>> SearchPoolGuestsAsync(string propertyId, string query)
    {
        var reservations = await _dbContext.Reservations
            .Include(item => item.Guest)
            .Include(item => item.Folio)
            .Include(item => item.Rooms).ThenInclude(room => room.Room)
            .Where(item => item.PropertyId == propertyId && item.Status == "CHECKED_IN")
            .OrderBy(item => item.Guest != null ? item.Guest.LastName : "")
            .ToListAsync();
        var normalized = (query ?? string.Empty).Trim().ToLowerInvariant();
        return reservations
            .Where(item => string.IsNullOrWhiteSpace(normalized)
                || (item.Guest != null && $"{item.Guest.FirstName} {item.Guest.LastName}".ToLowerInvariant().Contains(normalized))
                || item.Rooms.Any(room => room.Room != null && room.Room.Number.ToLowerInvariant().Contains(normalized)))
            .GroupBy(item => item.Guest?.Id ?? item.Id)
            .Select(group =>
            {
                var first = group.First();
                return (object)new
                {
                    id = first.Guest?.Id ?? first.Id,
                    firstName = first.Guest?.FirstName ?? "Guest",
                    lastName = first.Guest?.LastName ?? "",
                    phone = first.Guest?.Phone ?? "",
                    reservations = group.Select(item => new
                    {
                        id = item.Id,
                        confirmationNumber = item.ConfirmationNumber ?? "Reference pending",
                        status = item.Status,
                        folios = item.Folio == null ? Array.Empty<object>() : new[] { new { id = item.Folio.Id, folioNumber = item.Folio.Id, balance = item.Folio.OutstandingBalance } },
                    }).ToArray(),
                };
            })
            .Take(20)
            .ToList();
    }

    public async Task<LocalPoolEntry?> UpdatePoolEntryStatusAsync(string entryId, string status, string userId, string deviceId, string sessionId)
    {
        var entry = await _dbContext.PoolEntries.FirstOrDefaultAsync(item => item.Id == entryId);
        if (entry == null) return null;
        if (!new[] { "RESERVED", "ACTIVE", "COMPLETED", "CANCELLED" }.Contains(status))
            throw new InvalidOperationException("Invalid pool entry status.");
        if (status == "ACTIVE" && entry.Status != "ACTIVE") entry.AdmittedAt = DateTime.UtcNow;
        if (status == "COMPLETED") entry.ExitedAt = DateTime.UtcNow;
        entry.Status = status;
        entry.UpdatedAt = DateTime.UtcNow;
        AppendSyncEvent("POOL_ENTRY", entry.Id, "POOL_ENTRY_UPDATED", new { entry.Id, entry.Status, entry.AdmittedAt, entry.ExitedAt, entry.OperationId }, deviceId, null, sessionId, userId);
        await _dbContext.SaveChangesAsync();
        return entry;
    }

    public async Task<LocalPosOrder> CreatePoolSaleAsync(LocalPosOrder order, string userId, string deviceId)
    {
        order.OrderType = "WALK_IN";
        order.Status = "SUBMITTED";
        order.PaymentStatus = "UNPAID";
        return await CreatePosOrderAsync(order, userId, deviceId);
    }

    public async Task<LocalPosOrder> CreatePosOrderAsync(LocalPosOrder order, string userId, string deviceId)
    {
        // 1. Generate Deterministic Operation ID
        string operationId = $"op_{deviceId}_{DateTime.UtcNow.Ticks}_{Guid.NewGuid().ToString("N").Substring(0, 8)}";
        order.Id = Guid.NewGuid().ToString();
        var property = await _dbContext.Properties.FindAsync(order.PropertyId);
        if (property == null) throw new InvalidOperationException("Property is not available offline.");
        var outlet = await _dbContext.PosOutlets.AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.Id == order.OutletId && candidate.PropertyId == order.PropertyId);
        if (outlet == null) throw new InvalidOperationException("The selected POS outlet is not available offline.");
        // The local POS session is the source of truth for an order's
        // business date. Do not trust a stale date carried by an offline
        // payload; this is what keeps the order, payment, KOT and audit date
        // aligned when the property rolls over to a new business day.
        var session = string.IsNullOrWhiteSpace(order.SessionId)
            ? null
            : await _dbContext.PosSessions.FindAsync(order.SessionId);
        await AssertPosSessionOpenAsync(order.SessionId);
        order.BusinessDate = (session != null && session.BusinessDate > new DateTime(2000, 1, 1))
            ? session.BusinessDate.Date
            : ResolvePropertyBusinessDate(property);
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await NormalizeAndValidateOfflineModifiersAsync(order.Items);
        
        // Mark everything with the operation ID and device attribution
        foreach (var item in order.Items)
        {
            item.Id = Guid.NewGuid().ToString();
            item.OrderId = order.Id;
        }

        foreach (var payment in order.Payments)
        {
            payment.Id = Guid.NewGuid().ToString();
            payment.OrderId = order.Id;
            payment.Method = payment.Method == "CARD" ? "CARD_OFFLINE" : payment.Method;
            payment.Status = payment.Method == "CASH" ? "CONFIRMED" : "PENDING";
        }

        if (order.Items.Any())
        {
            var productIds = order.Items
                .Where(item => !string.IsNullOrWhiteSpace(item.ProductId))
                .Select(item => item.ProductId!)
                .Distinct()
                .ToList();
            var products = await _dbContext.PosProducts
                .Where(product => productIds.Contains(product.Id))
                .ToListAsync();
            var categoryIds = products.Select(product => product.CategoryId).Distinct().ToList();
            var categories = await _dbContext.ProductCategories
                .Where(category => categoryIds.Contains(category.Id))
                .ToDictionaryAsync(category => category.Id);
            var productMap = products.ToDictionary(product => product.Id);

            // Recalculate from the locally synced outlet/product policy. The
            // embedded client is not authoritative for tax, service charge,
            // or room-service convenience fees while offline.
            ApplyOfflinePosPricing(order, outlet, productMap);

            string ResolveStation(LocalPosOrderItem item)
            {
                if (item.ProductId != null && productMap.TryGetValue(item.ProductId, out var product))
                {
                    var station = product.ProductionStation;
                    if (string.IsNullOrWhiteSpace(station) && categories.TryGetValue(product.CategoryId, out var category))
                        station = category.ProductionStation;
                    if (!string.IsNullOrWhiteSpace(station)) return station.Trim().ToUpperInvariant();
                }
                return "KITCHEN";
            }

            var stationGroups = order.Items
                .GroupBy(ResolveStation)
                .ToList();

            foreach (var stationGroup in stationGroups)
            {
                var station = stationGroup.Key;
                var requiresProductionTicket = station is "KITCHEN" or "BAR";
                var firedAt = DateTime.UtcNow;

                if (!requiresProductionTicket)
                {
                    foreach (var item in stationGroup)
                    {
                        item.KitchenStatus = "DIRECT";
                        item.SentToKitchenAt = firedAt;
                    }
                    continue;
                }

                var kot = new LocalPosKot
                {
                    Id = Guid.NewGuid().ToString(),
                    OrderId = order.Id,
                    OutletId = order.OutletId,
                    DeviceId = deviceId,
                    CreatedBy = userId,
                    OrderNumber = order.OrderNumber,
                    KotNumber = $"{order.OrderNumber}-{station}-{Guid.NewGuid().ToString("N").Substring(0, 4)}",
                    Status = "PENDING",
                    ProductionStation = station,
                    PrintStatus = "QUEUED",
                    OperationId = operationId,
                    BusinessDate = order.BusinessDate,
                    TableNumber = order.TableNumber,
                    ServerName = userId,
                    FiredAt = firedAt,
                    CreatedAt = firedAt,
                    ItemIdsJson = JsonSerializer.Serialize(stationGroup.Select(item => item.Id))
                };

                foreach (var item in stationGroup)
                {
                    item.KotId = kot.Id;
                    item.KitchenStatus = "PENDING";
                    item.SentToKitchenAt = firedAt;
                }

                order.Kots.Add(kot);
            }
        }

        foreach (var kot in order.Kots)
        {
            if (string.IsNullOrWhiteSpace(kot.Id)) kot.Id = Guid.NewGuid().ToString();
            kot.OrderId = order.Id;
            kot.OperationId = operationId;
            kot.BusinessDate = order.BusinessDate;
            if (string.IsNullOrWhiteSpace(kot.ProductionStation)) kot.ProductionStation = "KITCHEN";
        }

        _dbContext.PosOrders.Add(order);
        
        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_CREATED", order, deviceId, order.OutletId, order.SessionId, userId);

        if (!string.IsNullOrEmpty(order.TableId))
        {
            var table = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.Id == order.TableId);
            if (table != null)
            {
                if (!string.IsNullOrEmpty(table.CurrentOrderId) && table.CurrentOrderId != order.Id)
                {
                    throw new Exception("Table is already occupied by another order");
                }
                table.CurrentOrderId = order.Id;
                table.UpdatedAt = DateTime.UtcNow;
                // Note: we don't need a separate sync event for table update since cloud ORDER_CREATED takes care of it
            }
        }

        
        // NOTE: Folio charges for ROOM_CHARGE payments are posted atomically inside
        // PayOrderAsync at settlement time — NOT here at order creation. This ensures
        // the charge always reflects the final order total (after FireItems) and is
        // never orphaned if the cashier abandons payment.
        
        await _dbContext.SaveChangesAsync();
        return order;
    }

    private static void ApplyOfflinePosPricing(
        LocalPosOrder order,
        LocalPosOutlet outlet,
        IReadOnlyDictionary<string, LocalPosProduct> products)
    {
        static decimal Round2(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

        var inclusive = !string.Equals(outlet.TaxMode, "EXCLUSIVE", StringComparison.OrdinalIgnoreCase);
        var serviceChargeRate = Math.Max(0m, outlet.ServiceChargeRate) / 100m;
        decimal subtotal = 0m;
        decimal tax = 0m;
        decimal serviceCharge = 0m;
        foreach (var item in order.Items)
        {
            products.TryGetValue(item.ProductId ?? string.Empty, out var product);
            var treatment = (product?.TaxTreatment ?? "STANDARD").ToUpperInvariant();
            var taxRate = treatment is "ZERO_RATED" or "EXEMPT"
                ? 0m
                : Math.Clamp(product?.TaxRate ?? item.TaxRate, 0m, 100m);
            var lineSubtotal = Round2(Math.Max(0m, item.Quantity) * Math.Max(0m, item.UnitPrice));
            var rate = taxRate / 100m;
            var embeddedBase = inclusive
                ? lineSubtotal / (1m + rate + serviceChargeRate)
                : lineSubtotal / (1m + serviceChargeRate);
            var lineTax = Round2(embeddedBase * rate);
            var lineServiceCharge = embeddedBase * serviceChargeRate;
            item.TaxRate = taxRate;
            item.TaxAmount = lineTax;
            item.Subtotal = lineSubtotal;
            item.Total = inclusive ? lineSubtotal : Round2(lineSubtotal + lineTax);
            subtotal += lineSubtotal;
            tax += lineTax;
            serviceCharge += lineServiceCharge;
        }

        order.Subtotal = Round2(subtotal);
        order.TaxAmount = Round2(tax);
        order.ServiceCharge = Round2(serviceCharge);
        order.RoomServiceFee = order.OrderType.Contains("ROOM_SERVICE", StringComparison.OrdinalIgnoreCase)
            ? Math.Max(0m, outlet.RoomServiceFee)
            : 0m;
        // Item prices are customer-facing gross prices: VAT and the outlet F&B
        // service charge are already embedded in them. Keep the extracted
        // service-charge value for reporting, but do not add it to the order
        // total a second time. Room-service delivery/convenience fee is the
        // only separate charge and is added once here.
        order.Total = Round2(order.Items.Sum(item => item.Total) + order.RoomServiceFee - Math.Max(0m, order.Discount));
    }

    // Tax and F&B service-charge policy is cloud-authoritative.  While offline,
    // payment guards must use the customer-facing item amounts already stored on
    // the order.  Recalculating tax locally here can make a valid offline sale
    // appear overpaid when the outlet policy has changed since the last sync.
    private static decimal GetOfflineGrossOrderTotal(LocalPosOrder order)
    {
        static decimal Round2(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

        var itemTotal = order.Items
            .Where(item => string.IsNullOrWhiteSpace(item.VoidReason))
            .Sum(item => item.Total != 0m
                ? item.Total
                : Math.Max(0m, item.Quantity) * Math.Max(0m, item.UnitPrice));
        var roomServiceFee = order.OrderType.Contains("ROOM_SERVICE", StringComparison.OrdinalIgnoreCase)
            ? Math.Max(0m, order.RoomServiceFee)
            : 0m;

        return Math.Max(0m, Round2(itemTotal + roomServiceFee - Math.Max(0m, order.Discount)));
    }

    public async Task<object> RequestItemModificationAsync(string payloadJson, string userId, string deviceId, string sessionId)
    {
        using var document = System.Text.Json.JsonDocument.Parse(payloadJson);
        var root = document.RootElement;

        var action = root.GetProperty("action").GetString(); // "VOID" or "REPLACE"
        var orderId = root.GetProperty("orderId").GetString();
        var originalOrderItemId = root.TryGetProperty("originalOrderItemId", out var originalIdEl)
            && originalIdEl.ValueKind != JsonValueKind.Null
            ? originalIdEl.GetString()
            : null;
        var reason = root.TryGetProperty("reason", out var rsn) ? rsn.GetString() : "Customer changed mind";
        var inventoryAction = root.TryGetProperty("inventoryAction", out var inv) ? inv.GetString() : "RESTOCK";
        var managerPin = root.TryGetProperty("managerPin", out var pin) ? pin.GetString() : "";

        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Payments)
            .Include(o => o.Checks)
            .FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new Exception("Order not found");

        var originalItem = order.Items.FirstOrDefault(i => i.Id == originalOrderItemId);
        if (originalItem == null)
        {
            // A resumed split/check order can contain a line item whose UI
            // projection has an outdated ID. Recover only when the business
            // identity identifies exactly one unvoided line item; never guess
            // between duplicate products.
            var productId = root.TryGetProperty("productId", out var productEl) && productEl.ValueKind != JsonValueKind.Null
                ? productEl.GetString()
                : null;
            var productName = root.TryGetProperty("productName", out var nameEl) && nameEl.ValueKind != JsonValueKind.Null
                ? nameEl.GetString()
                : null;
            var quantity = root.TryGetProperty("quantity", out var quantityEl) && quantityEl.TryGetDecimal(out var parsedQuantity)
                ? parsedQuantity
                : (decimal?)null;
            var unitPrice = root.TryGetProperty("unitPrice", out var priceEl) && priceEl.TryGetDecimal(out var parsedPrice)
                ? parsedPrice
                : (decimal?)null;

            var candidates = order.Items.Where(i => string.IsNullOrWhiteSpace(i.VoidReason)
                && (string.IsNullOrWhiteSpace(productId) || i.ProductId == productId)
                && (string.IsNullOrWhiteSpace(productName) || string.Equals(i.ProductName, productName, StringComparison.OrdinalIgnoreCase))
                && (!quantity.HasValue || i.Quantity == quantity.Value)
                && (!unitPrice.HasValue || i.UnitPrice == unitPrice.Value))
                .ToList();

            if (candidates.Count == 1)
            {
                originalItem = candidates[0];
                originalOrderItemId = originalItem.Id;
            }
        }
        if (originalItem == null) throw new Exception("Original item not found");

        // Item voids remain operationally available for unpaid items, including
        // items on an otherwise partially paid split order. Once the item's
        // check has money against it, changing the item would rewrite a paid
        // financial record; use refund/payment correction instead.
        var activePayments = order.Payments
            .Where(p => p.Amount > 0m && !new[] { "REFUNDED", "CANCELLED", "VOIDED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant()))
            .ToList();
        var itemPayments = string.IsNullOrWhiteSpace(originalItem.CheckId)
            ? activePayments
            : activePayments.Where(p => p.CheckId == originalItem.CheckId).ToList();
        if (itemPayments.Any(p => new[] { "CONFIRMED", "PAID", "COMPLETED", "SETTLED", "PENDING", "PENDING_APPROVAL", "PENDING_NIGHT_AUDIT" }
            .Contains((p.Status ?? string.Empty).ToUpperInvariant())))
            throw new InvalidOperationException("This item belongs to a paid or pending-payment check. Use refund or payment correction instead.");

        var propertyId = order.PropertyId;
        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == propertyId);
        double autoApproveLimit = 1000;

        // BAR items can be self-voided by the waiter; all other stations
        // (KITCHEN, etc.) require a manager override.
        // The station is sent by the frontend in the payload; fall back to the
        // item's linked KOT if the frontend didn't include it.
        string itemStation = "KITCHEN";
        if (root.TryGetProperty("station", out var stationEl) && !string.IsNullOrWhiteSpace(stationEl.GetString()))
        {
            itemStation = stationEl.GetString()!.Trim().ToUpperInvariant();
        }
        else if (!string.IsNullOrWhiteSpace(originalItem.KotId))
        {
            var kot = await _dbContext.PosKots.FindAsync(originalItem.KotId);
            if (kot != null && !string.IsNullOrWhiteSpace(kot.ProductionStation))
                itemStation = kot.ProductionStation.Trim().ToUpperInvariant();
        }
        bool requiresApproval = action == "VOID" && itemStation != "BAR";


        System.Text.Json.JsonElement replacementItemEl = default;
        decimal originalPrice = originalItem.UnitPrice * originalItem.Quantity;
        decimal replacementPrice = 0;

        if (action == "REPLACE")
        {
            replacementItemEl = root.GetProperty("replacementItem");
            replacementPrice = replacementItemEl.GetProperty("unitPrice").GetDecimal() * replacementItemEl.GetProperty("quantity").GetDecimal();
            var priceReduction = originalPrice - replacementPrice;

            if (replacementPrice == 0) requiresApproval = true; // Free replacement
            else if (priceReduction > (decimal)autoApproveLimit) requiresApproval = true;
        }

        string? approverId = null;
        if (requiresApproval)
        {
            var managerId = root.TryGetProperty("managerId", out var mid) ? mid.GetString() : "";
            if (string.IsNullOrEmpty(managerPin) || string.IsNullOrEmpty(managerId)) return new { requiresApproval = true };
            
            var approver = await AuthorizeManagerOverrideAsync(managerId, managerPin, propertyId);
            if (approver == null)
                throw new Exception("Invalid manager PIN or insufficient permissions");
            approverId = approver.Id;
            
            LogOverrideAudit(
                propertyId: propertyId,
                operatorStaffId: userId,
                managerStaffId: approver.Id,
                action: action == "VOID" ? "POS_KITCHEN_ITEM_VOID" : "POS_ITEM_REPLACE",
                entityType: "PosOrderItem",
                entityId: originalOrderItemId ?? "UNKNOWN",
                reason: reason,
                amount: action == "VOID" ? originalPrice : (originalPrice - replacementPrice)
            );
        }

        using var transaction = await _dbContext.Database.BeginTransactionAsync();
        try
        {
            var voidId = Guid.NewGuid().ToString();
            var operationId = Guid.NewGuid().ToString();

            // Process Inventory for the original item if it was RESTOCKED
            if (inventoryAction == "RESTOCK")
            {
                var product = await _dbContext.PosProducts.FirstOrDefaultAsync(p => p.Id == originalItem.ProductId);
                if (product != null && product.InventoryMode == "STOCK")
                {
                    var stockTx = new LocalStockTransaction
                    {
                        Id = Guid.NewGuid().ToString(),
                        PropertyId = propertyId,
                        StockItemId = originalItem.ProductId ?? "",
                        TransactionType = "ADJUSTMENT_ADD",
                        Quantity = originalItem.Quantity,
                        UnitCost = 0,
                        TotalValue = 0,
                        Source = "POS_VOID_RESTOCK",
                        ReferenceId = orderId,
                        OperationId = operationId,
                        UserId = userId,
                        Notes = "Restocked from Void",
                        BusinessDate = order.BusinessDate
                    };
                    _dbContext.StockTransactions.Add(stockTx);
                }
            }

            string? newOrderItemId = null;
            if (action == "REPLACE")
            {
                newOrderItemId = replacementItemEl.GetProperty("id").GetString();
                var newItem = new LocalPosOrderItem
                {
                    Id = newOrderItemId ?? Guid.NewGuid().ToString(),
                    OrderId = order.Id,
                    ProductId = replacementItemEl.GetProperty("productId").GetString(),
                    ProductName = replacementItemEl.GetProperty("productName").GetString() ?? "Unknown",
                    Quantity = replacementItemEl.GetProperty("quantity").GetDecimal(),
                    UnitPrice = replacementItemEl.GetProperty("unitPrice").GetDecimal(),
                    TaxRate = replacementItemEl.TryGetProperty("taxRate", out var taxEl) ? taxEl.GetDecimal() : 0,
                    TaxAmount = replacementItemEl.TryGetProperty("taxAmount", out var taxAmtEl) ? taxAmtEl.GetDecimal() : 0,
                    Total = replacementItemEl.GetProperty("unitPrice").GetDecimal() * replacementItemEl.GetProperty("quantity").GetDecimal(),
                    CreatedAt = DateTime.UtcNow,
                    Subtotal = replacementItemEl.GetProperty("unitPrice").GetDecimal() * replacementItemEl.GetProperty("quantity").GetDecimal(),
                    Discount = 0
                };
                _dbContext.PosOrderItems.Add(newItem);
            }

            var posVoid = new LocalPosVoid
            {
                Id = voidId,
                OrderId = order.Id,
                OrderItemId = originalItem.Id,
                ReplacedByItemId = newOrderItemId,
                Reason = reason ?? "",
                AuthorizerId = approverId,
                OperationId = operationId,
                BusinessDate = order.BusinessDate,
                DeviceId = deviceId,
                CreatedAt = DateTime.UtcNow
            };
            _dbContext.PosVoids.Add(posVoid);

            if (action == "VOID")
            {
                await QueueVoidPrintJobsAsync(order, new[] { originalItem }, operationId,
                    reason ?? "Item voided", approverId ?? userId);
            }

            originalItem.VoidReason = reason;
            originalItem.Total = 0;
            originalItem.Subtotal = 0;
            originalItem.TaxAmount = 0;
            originalItem.UnitPrice = 0;
            
            // Recalculate Order Totals
            order.Subtotal = order.Items.Sum(i => i.Subtotal);
            order.TaxAmount = order.Items.Sum(i => i.TaxAmount);
            order.Total = order.Items.Sum(i => i.Total) + order.RoomServiceFee;
            order.UpdatedAt = DateTime.UtcNow;

            // Auto-void the whole order if every item is now voided
            if (action == "VOID")
            {
                bool allItemsVoided = order.Items.All(i => !string.IsNullOrEmpty(i.VoidReason));
                if (allItemsVoided && order.Status != "VOIDED" && order.Status != "CANCELLED")
                {
                    order.Status = "VOIDED";
                    order.Subtotal = 0;
                    order.TaxAmount = 0;
                    order.Total = 0;
                    order.Notes = string.IsNullOrEmpty(order.Notes)
                        ? "Auto-voided: all items voided"
                        : $"{order.Notes}\nAuto-voided: all items voided";

                    // Release table lock
                    var table = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == order.Id);
                    if (table != null)
                    {
                        table.CurrentOrderId = null;
                        table.UpdatedAt = DateTime.UtcNow;
                    }

                    // Emit order-level sync event
                    AppendSyncEvent("POS_ORDER", order.Id, "ORDER_UPDATED",
                        new { status = "VOIDED", notes = order.Notes, updatedAt = order.UpdatedAt },
                        deviceId, order.OutletId, order.SessionId, userId);
                }
            }

            var eventVersion = order.Version;
            order.Version++;

            var evt = new LocalOutboxEvent
            {
                Id = operationId,
                PropertyId = propertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = action == "REPLACE" ? "POS_ORDER" : "POS_VOID",
                AggregateId = order.Id,
                AggregateVersion = eventVersion,
                EventType = action == "REPLACE" ? "ITEM_REPLACED" : "CREATE",
                Sequence = 1,
                PayloadJson = System.Text.Json.JsonSerializer.Serialize(new {
                    id = voidId,
                    operationId,
                    orderId = order.Id,
                    orderItemId = originalItem.Id,
                    action,
                    originalOrderItemId = originalItem.Id,
                    replacedByItemId = newOrderItemId,
                    reason,
                    inventoryAction,
                    approverId,
                    deviceId
                })
            };
            _dbContext.OutboxEvents.Add(evt);

            await _dbContext.SaveChangesAsync();
            await transaction.CommitAsync();
            return new { success = true, requiresApproval = false, order };
        }
        catch (Exception ex)
        {
            await transaction.RollbackAsync();
            throw new Exception($"Failed to modify item: {ex.Message}", ex);
        }
    }

    public async Task<object> RequestDiscountAsync(string payloadJson, string userId, string deviceId, string sessionId)
    {
        using var document = JsonDocument.Parse(payloadJson);
        var root = document.RootElement;
        
        var targetType = root.TryGetProperty("targetType", out var tt) ? tt.GetString() : "POS_ORDER";
        if (string.Equals(targetType, "POS_ORDER", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("POS discounts are disabled. Use Front Desk for room or folio discounts.");
        var discountType = root.TryGetProperty("discountType", out var dt) ? dt.GetString() : "PERCENTAGE";
        var amount = root.TryGetProperty("discountAmount", out var amt) ? amt.GetDouble() : 0.0;
        var percentage = root.TryGetProperty("discountPercent", out var pct) ? pct.GetDouble() : (root.TryGetProperty("percentage", out var oldPct) ? oldPct.GetDouble() : 0.0);
        var reason = root.TryGetProperty("reason", out var rsn) ? rsn.GetString() : "";
        var beneficiaryType = root.TryGetProperty("beneficiaryType", out var bt) ? bt.GetString() : "GUEST";
        var beneficiaryStaffId = root.TryGetProperty("beneficiaryStaffId", out var bsid) ? bsid.GetString() : null;
        var acknowledgedByStaffId = root.TryGetProperty("acknowledgedByStaffId", out var ack) ? ack.GetString() : null;
        if (string.IsNullOrWhiteSpace(acknowledgedByStaffId))
            throw new InvalidOperationException("An acknowledging staff member is required.");
        beneficiaryType = string.Equals(beneficiaryType, "STAFF", StringComparison.OrdinalIgnoreCase) ? "STAFF" : "GUEST";
        if (beneficiaryType == "STAFF" && string.IsNullOrWhiteSpace(beneficiaryStaffId))
            throw new InvalidOperationException("A staff beneficiary is required for staff discounts.");
        if (beneficiaryType == "GUEST" && !string.IsNullOrWhiteSpace(beneficiaryStaffId))
            throw new InvalidOperationException("A guest discount cannot include a staff beneficiary.");
        string propertyId = "";
        string aggregateId = "";
        var aggregateVersion = 1;
        LocalReservationRoom? reservationRoom = null;
        if (targetType == "POS_ORDER" && root.TryGetProperty("orderId", out var orderIdProp)) {
            var order = await _dbContext.PosOrders.FirstOrDefaultAsync(o => o.Id == orderIdProp.GetString());
            if (order == null) throw new Exception("Order not found");
            propertyId = order.PropertyId;
            aggregateId = order.Id;
        } else if (targetType == "RESERVATION_ROOM" && root.TryGetProperty("reservationRoomId", out var roomIdProp)) {
            reservationRoom = await _dbContext.ReservationRooms
                .Include(r => r.Reservation)
                    .ThenInclude(r => r!.Guest)
                .Include(r => r.Reservation)
                    .ThenInclude(r => r!.CorporateAccount)
                .Include(r => r.Room)
                .FirstOrDefaultAsync(r => r.Id == roomIdProp.GetString());
            if (reservationRoom == null) throw new Exception("Reservation Room not found");
            propertyId = reservationRoom.Reservation?.PropertyId ?? "";
            aggregateId = reservationRoom.Id;
        } else if (targetType == "FOLIO_ITEM" && root.TryGetProperty("folioId", out var folioIdProp)) {
            var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == folioIdProp.GetString());
            if (folio == null) throw new Exception("Folio not found");
            propertyId = folio.PropertyId;
            aggregateId = folio.Id;
            aggregateVersion = folio.Version;
        }

        if (string.IsNullOrEmpty(propertyId)) throw new Exception("Property context not found");
        var existingApprovalId = reservationRoom?.DiscountApprovalId?.StartsWith("PENDING:", StringComparison.OrdinalIgnoreCase) == true
            ? reservationRoom.DiscountApprovalId.Substring("PENDING:".Length)
            : reservationRoom?.DiscountApprovalId;
        var existingDiscountIsPending = reservationRoom?.DiscountApprovalId?.StartsWith("PENDING:", StringComparison.OrdinalIgnoreCase) == true;
        var hasExistingDiscount = (string.Equals(reservationRoom?.DiscountType, "PERCENTAGE", StringComparison.OrdinalIgnoreCase)
                || string.Equals(reservationRoom?.DiscountType, "FIXED_AMOUNT", StringComparison.OrdinalIgnoreCase))
            && (!string.IsNullOrWhiteSpace(existingApprovalId)
                || reservationRoom?.DiscountAmount > 0
                || reservationRoom?.DiscountPercent > 0);
        var replaceExistingDiscount = root.TryGetProperty("replaceExistingDiscount", out var replaceProp)
            && replaceProp.ValueKind == JsonValueKind.True;
        if (hasExistingDiscount && !replaceExistingDiscount)
            throw new InvalidOperationException("An approved or pending discount already exists. Confirm replacement before requesting a new discount.");
        if (await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == acknowledgedByStaffId && s.PropertyId == propertyId && s.IsActive) == null)
            throw new InvalidOperationException("The acknowledging staff member is not active for this property.");
        if (beneficiaryType == "STAFF" && await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == beneficiaryStaffId && s.PropertyId == propertyId && s.IsActive) == null)
            throw new InvalidOperationException("The selected staff beneficiary is not active for this property.");
        var approvalId = Guid.NewGuid().ToString();

        // Keep the request visible offline immediately, but mark it explicitly
        // as pending so the reservation detail never reduces the effective rate
        // before the night auditor approves it.
        if (reservationRoom != null && (!hasExistingDiscount || existingDiscountIsPending))
        {
            reservationRoom.DiscountType = discountType;
            reservationRoom.DiscountAmount = (decimal)amount;
            reservationRoom.DiscountPercent = (decimal)percentage;
            reservationRoom.DiscountReason = reason;
            reservationRoom.DiscountApprovalId = "PENDING:" + approvalId;
        }

        // The queued event is a complete replay package. The server still
        // validates the stable reservation-room ID before applying anything,
        // but these details make the request auditable while the desktop is
        // offline and allow operators to diagnose an out-of-order sync.
        var reservationSnapshot = reservationRoom == null ? null : new
        {
            id = reservationRoom.Id,
            reservationId = reservationRoom.ReservationId,
            propertyId = reservationRoom.Reservation?.PropertyId,
            confirmationNumber = reservationRoom.Reservation?.ConfirmationNumber,
            checkIn = reservationRoom.CheckInDate,
            checkOut = reservationRoom.CheckOutDate,
            roomId = reservationRoom.RoomId,
            roomNumber = reservationRoom.Room?.Number,
            roomTypeId = reservationRoom.RoomTypeId,
            ratePlanSnapshot = reservationRoom.Reservation?.RatePlanSnapshotJson,
            currency = reservationRoom.Reservation?.Currency,
            discountType,
            discountAmount = amount,
            discountPercent = percentage,
            discountReason = reason,
            guest = reservationRoom.Reservation?.Guest == null ? null : new
            {
                id = reservationRoom.Reservation.Guest.Id,
                firstName = reservationRoom.Reservation.Guest.FirstName,
                lastName = reservationRoom.Reservation.Guest.LastName,
                email = reservationRoom.Reservation.Guest.Email,
                phone = reservationRoom.Reservation.Guest.Phone,
            },
            corporateAccountId = reservationRoom.Reservation?.CorporateAccountId,
            corporateAccount = reservationRoom.Reservation?.CorporateAccount == null ? null : new
            {
                id = reservationRoom.Reservation.CorporateAccount.Id,
                name = reservationRoom.Reservation.CorporateAccount.Name,
                code = reservationRoom.Reservation.CorporateAccount.Code,
            },
        };

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = approvalId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = targetType == "FOLIO_ITEM" ? "FOLIO" : targetType,
            AggregateId = aggregateId,
            AggregateVersion = aggregateVersion,
            EventType = "DISCOUNT_REQUESTED",
            Sequence = 1,
            PayloadJson = JsonSerializer.Serialize(new {
                targetType, reservationRoomId = root.TryGetProperty("reservationRoomId", out var rr) ? rr.GetString() : null,
                folioId = root.TryGetProperty("folioId", out var fi) ? fi.GetString() : null,
                targetFolioItemId = root.TryGetProperty("targetFolioItemId", out var tf) ? tf.GetString() : null,
                orderId = root.TryGetProperty("orderId", out var oi) ? oi.GetString() : null,
                discountType,
                discountAmount = amount,
                discountPercent = percentage,
                reason,
                beneficiaryType,
                beneficiaryStaffId = beneficiaryType == "STAFF" ? beneficiaryStaffId : null,
                beneficiaryGuestId = beneficiaryType == "GUEST" ? reservationSnapshot?.guest?.id : null,
                acknowledgedByStaffId,
                replaceExistingDiscount,
                replacementOfApprovalId = hasExistingDiscount ? existingApprovalId : null,
                reservation = reservationSnapshot
            })
        });
        await _dbContext.SaveChangesAsync();
        return new { success = true, approvalId, status = "PENDING_NIGHT_AUDIT_APPROVAL" };
    }

    public async Task<object> RequestComplimentaryAsync(string payloadJson, string userId, string deviceId, string sessionId)
    {
        using var document = JsonDocument.Parse(payloadJson);
        var root = document.RootElement;
        
        var targetType = root.TryGetProperty("targetType", out var tt) ? tt.GetString() : "POS_ORDER";
        var compType = root.TryGetProperty("compType", out var ct) ? ct.GetString() : "FULL";
        var compAmount = root.TryGetProperty("compAmount", out var ca) ? ca.GetDouble() : 0.0;
        var reason = root.TryGetProperty("reason", out var rsn) ? rsn.GetString() : "";
        
        var beneficiaryType = root.TryGetProperty("beneficiaryType", out var bt) ? bt.GetString() : "GUEST";
        var beneficiaryStaffId = root.TryGetProperty("beneficiaryStaffId", out var bsid) ? bsid.GetString() : null;
        var acknowledgedByStaffId = root.TryGetProperty("acknowledgedByStaffId", out var ack) ? ack.GetString() : null;
        if (string.IsNullOrWhiteSpace(acknowledgedByStaffId))
            throw new InvalidOperationException("An acknowledging staff member is required.");
        var settlementType = root.TryGetProperty("settlementType", out var st) ? st.GetString() : "PAY_NOW";

        beneficiaryType = string.Equals(beneficiaryType, "STAFF", StringComparison.OrdinalIgnoreCase) ? "STAFF" : "GUEST";
        if (beneficiaryType == "STAFF" && string.IsNullOrWhiteSpace(beneficiaryStaffId))
            throw new InvalidOperationException("A staff beneficiary is required for staff complimentary benefits.");
        if (beneficiaryType == "GUEST" && !string.IsNullOrWhiteSpace(beneficiaryStaffId))
            throw new InvalidOperationException("A guest complimentary benefit cannot include a staff beneficiary.");

        string propertyId = "";
        LocalPosOrder? posOrder = null;
        LocalReservationRoom? resRoom = null;
        var aggregateVersion = 1;

        if (targetType == "POS_ORDER" && root.TryGetProperty("orderId", out var orderIdProp)) {
            posOrder = await _dbContext.PosOrders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == orderIdProp.GetString());
            if (posOrder == null) throw new Exception("Order not found");
            propertyId = posOrder.PropertyId;
            aggregateVersion = posOrder.Version;
        } else if (targetType == "RESERVATION_ROOM" && root.TryGetProperty("reservationRoomId", out var rrIdProp)) {
            resRoom = await _dbContext.ReservationRooms
                .Include(r => r.Reservation)
                    .ThenInclude(r => r!.Guest)
                .Include(r => r.Reservation)
                    .ThenInclude(r => r!.CorporateAccount)
                .Include(r => r.Room)
                .FirstOrDefaultAsync(r => r.Id == rrIdProp.GetString());
            if (resRoom == null) throw new Exception("Reservation room not found");
            propertyId = resRoom.Reservation?.PropertyId ?? "";
        }

        if (string.IsNullOrEmpty(propertyId)) throw new Exception("Property context not found");
        if (await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == acknowledgedByStaffId && s.PropertyId == propertyId && s.IsActive) == null)
            throw new InvalidOperationException("The acknowledging staff member is not active for this property.");

        if (beneficiaryType == "STAFF")
        {
            var beneficiaryStaff = await _dbContext.Staff.FirstOrDefaultAsync(s =>
                s.Id == beneficiaryStaffId && s.PropertyId == propertyId && s.IsActive);
            if (beneficiaryStaff == null)
                throw new InvalidOperationException("The selected staff beneficiary is not active for this property.");
        }

        var approvalId = Guid.NewGuid().ToString();
        if (resRoom != null)
        {
            // Persist the pending state locally as well as in the outbox. A
            // desktop can remain offline until after audit preparation.
            resRoom.DiscountType = "COMPLIMENTARY";
            // FULL covers the entire stay; PARTIAL retains its requested
            // amount for the normal deposit guard.
            resRoom.DiscountAmount = string.Equals(compType, "FULL", StringComparison.OrdinalIgnoreCase)
                ? 0m
                : (decimal)compAmount;
            resRoom.DiscountReason = reason;
            resRoom.DiscountApprovalId = "PENDING:" + approvalId;
        }
        var reservationSnapshot = resRoom == null ? null : new
        {
            id = resRoom.Id,
            reservationId = resRoom.ReservationId,
            propertyId = resRoom.Reservation?.PropertyId,
            confirmationNumber = resRoom.Reservation?.ConfirmationNumber,
            checkIn = resRoom.CheckInDate,
            checkOut = resRoom.CheckOutDate,
            roomId = resRoom.RoomId,
            roomNumber = resRoom.Room?.Number,
            roomTypeId = resRoom.RoomTypeId,
            currency = resRoom.Reservation?.Currency,
            guest = resRoom.Reservation?.Guest == null ? null : new
            {
                id = resRoom.Reservation.Guest.Id,
                firstName = resRoom.Reservation.Guest.FirstName,
                lastName = resRoom.Reservation.Guest.LastName,
                email = resRoom.Reservation.Guest.Email,
                phone = resRoom.Reservation.Guest.Phone,
            },
            corporateAccountId = resRoom.Reservation?.CorporateAccountId,
            corporateAccount = resRoom.Reservation?.CorporateAccount == null ? null : new
            {
                id = resRoom.Reservation.CorporateAccount.Id,
                name = resRoom.Reservation.CorporateAccount.Name,
                code = resRoom.Reservation.CorporateAccount.Code,
            },
        };
        var evt = new LocalOutboxEvent
        {
            Id = approvalId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = targetType,
            AggregateId = targetType == "POS_ORDER" ? posOrder!.Id : resRoom!.Id,
            AggregateVersion = aggregateVersion,
            EventType = targetType == "POS_ORDER" ? "POS_COMPLIMENTARY_REQUESTED" : "COMPLIMENTARY_REQUESTED",
            Sequence = 1,
            PayloadJson = JsonSerializer.Serialize(new {
                targetType,
                orderId = posOrder?.Id,
                reservationRoomId = resRoom?.Id,
                compType,
                compAmount,
                reason,
                beneficiaryType,
                beneficiaryStaffId = beneficiaryType == "STAFF" ? beneficiaryStaffId : null,
                settlementType = beneficiaryType == "STAFF" ? settlementType : "PAY_NOW",
                acknowledgedByStaffId,
                reservation = reservationSnapshot
            })
        };

        _dbContext.OutboxEvents.Add(evt);
        await _dbContext.SaveChangesAsync();

        return new { success = true, approvalId, status = "PENDING_NIGHT_AUDIT_VERIFICATION" };
    }

    public async Task<LocalPosOrder> UpdateOrderStatusAsync(string orderId, string status, string reason, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new Exception("Order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(order.SessionId);

        var requestedStatus = status.Trim().ToUpperInvariant();
        if (order.OrderType == "ONLINE_WEB" && (requestedStatus is "CANCELLED" or "VOIDED"))
        {
            throw new InvalidOperationException(
                "Commerce order cancellation is managed by the F&B manager and is not available from the offline terminal.");
        }
        var commerceStatus = order.OrderType == "ONLINE_WEB"
            ? requestedStatus switch
            {
                "READY_FOR_PICKUP" => "READY_FOR_PICKUP",
                "OUT_FOR_DELIVERY" => "OUT_FOR_DELIVERY",
                "DELIVERED" or "COMPLETED" => "DELIVERED",
                _ => null,
            }
            : null;
        var localStatus = commerceStatus switch
        {
            "READY_FOR_PICKUP" or "OUT_FOR_DELIVERY" => "READY",
            "DELIVERED" => "CLOSED",
            _ => requestedStatus,
        };

        if ((localStatus == "CANCELLED" || localStatus == "VOIDED") && order.Status != "CANCELLED" && order.Status != "VOIDED")
        {
            await RestoreLocalSaleAsync(order, userId, deviceId, $"op_restore_{localStatus.ToLowerInvariant()}_{order.Id}");
        }
        order.Status = localStatus;
        if (commerceStatus != null) order.FulfillmentStatus = commerceStatus;
        else if (localStatus is "CANCELLED" or "VOIDED") order.FulfillmentStatus = "CANCELLED";
        if (!string.IsNullOrEmpty(reason))
        {
            order.Notes = string.IsNullOrEmpty(order.Notes) ? $"Status Reason: {reason}" : $"{order.Notes}\nStatus Reason: {reason}";
        }
        order.UpdatedAt = DateTime.UtcNow;

        AppendSyncEvent("POS_ORDER", order.Id, localStatus == "CLOSED" ? "ORDER_CLOSED" : "ORDER_UPDATED", new { status = order.Status, fulfillmentStatus = order.FulfillmentStatus, notes = order.Notes, updatedAt = order.UpdatedAt }, deviceId, order.OutletId, order.SessionId, userId);

        if (localStatus == "CLOSED" || localStatus == "CANCELLED" || localStatus == "VOIDED")
        {
            var table = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == order.Id);
            if (table != null)
            {
                table.CurrentOrderId = null;
                table.UpdatedAt = DateTime.UtcNow;
            }
        }

        await _dbContext.SaveChangesAsync();

        return order;
    }

    public async Task<LocalPosOrder> AcknowledgeRoomServiceOrderAsync(string orderId, string sessionId, string staffId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new Exception("Order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(sessionId);

        order.SessionId = sessionId;
        order.ServerStaffId = staffId;
        order.Status = "IN_SERVICE";
        order.UpdatedAt = DateTime.UtcNow;

        // ── Idempotent KOT creation — only if no KOTs exist yet for this order ──
        var existingKotCount = await _dbContext.PosKots.CountAsync(k => k.OrderId == order.Id);
        if (existingKotCount == 0 && order.Items.Any())
        {
            // Resolve production station for each item via product → category fallback,
            // identical to FireItemsAsync so the same printer routing rules apply.
            var productIds = order.Items
                .Where(i => !string.IsNullOrWhiteSpace(i.ProductId))
                .Select(i => i.ProductId!)
                .Distinct()
                .ToList();

            var products = productIds.Count > 0
                ? await _dbContext.PosProducts.Where(p => productIds.Contains(p.Id)).ToListAsync()
                : new List<LocalPosProduct>();

            var categoryIds = products.Select(p => p.CategoryId).Distinct().ToList();
            var categories = categoryIds.Count > 0
                ? await _dbContext.ProductCategories
                    .Where(c => categoryIds.Contains(c.Id))
                    .ToDictionaryAsync(c => c.Id)
                : new Dictionary<string, LocalProductCategory>();

            var productMap = products.ToDictionary(p => p.Id);

            string ResolveStation(LocalPosOrderItem item)
            {
                if (item.ProductId != null && productMap.TryGetValue(item.ProductId, out var product))
                {
                    var st = product.ProductionStation;
                    if (string.IsNullOrWhiteSpace(st) && categories.TryGetValue(product.CategoryId, out var cat))
                        st = cat.ProductionStation;
                    if (!string.IsNullOrWhiteSpace(st)) return st.Trim().ToUpperInvariant();
                }
                return "KITCHEN";
            }

            var firedAt = DateTime.UtcNow;
            var newKots = new List<LocalPosKot>();

            foreach (var stationGroup in order.Items.GroupBy(ResolveStation))
            {
                var station = stationGroup.Key;

                // DIRECT / NONE items need no ticket — mark them sent and move on
                if (station is "DIRECT" or "NONE")
                {
                    foreach (var item in stationGroup)
                    {
                        item.KitchenStatus = "DIRECT";
                        item.SentToKitchenAt = firedAt;
                    }
                    continue;
                }

                var kot = new LocalPosKot
                {
                    Id            = Guid.NewGuid().ToString(),
                    OrderId       = order.Id,
                    OutletId      = order.OutletId,
                    DeviceId      = deviceId,
                    CreatedBy     = staffId,
                    OrderNumber   = order.OrderNumber,
                    KotNumber     = $"{order.OrderNumber}-{station}-{Guid.NewGuid().ToString("N").Substring(0, 4)}",
                    TableNumber   = order.TableNumber,       // e.g. "Room 101"
                    ServerName    = staffId,
                    Status        = "PENDING",
                    ProductionStation = station,
                    PrintStatus   = "QUEUED",               // KotPrintService picks this up within 5 s
                    OperationId   = order.OrderType == "ROOM_SERVICE"
                        ? $"kot_{order.Id}_{station}"
                        : null,
                    BusinessDate  = order.BusinessDate == default ? DateTime.UtcNow.Date : order.BusinessDate,
                    FiredAt       = firedAt,
                    CreatedAt     = firedAt,
                    ItemIdsJson   = System.Text.Json.JsonSerializer.Serialize(stationGroup.Select(i => i.Id)),
                };

                foreach (var item in stationGroup)
                {
                    item.KotId          = kot.Id;
                    item.KitchenStatus  = "PENDING";
                    item.SentToKitchenAt = firedAt;
                }

                _dbContext.PosKots.Add(kot);
                newKots.Add(kot);
                AppendSyncEvent("POS_KOT", kot.Id, "KOT_CREATED", kot, deviceId, order.OutletId, sessionId, staffId);
            }
        }

        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_UPDATED", new {
            status       = order.Status,
            sessionId    = order.SessionId,
            serverStaffId = order.ServerStaffId,
            updatedAt    = order.UpdatedAt
        }, deviceId, order.OutletId, sessionId, staffId);

        await _dbContext.SaveChangesAsync();
        return order;
    }

    /// <summary>
    /// Rejects (cancels) a SUBMITTED room service order that has not yet been
    /// acknowledged by any POS session.
    ///
    /// Offline safety:
    ///   • Writes CANCELLED status to local SQLite immediately — no network needed.
    ///   • Appends an ORDER_CANCELLED outbox event so the Sync Engine pushes the
    ///     change to the cloud the next time connectivity is available.
    ///   • The guest tracker polls the cloud status endpoint; once the outbox flushes
    ///     the guest will see the rejection reason within one poll cycle (≤15 s).
    ///
    /// Guards:
    ///   • Only SUBMITTED orders may be rejected — an IN_SERVICE or CLOSED order
    ///     has already entered the kitchen and cannot be undone here.
    ///   • Night-audit lock is respected.
    /// </summary>
    public async Task<LocalPosOrder> RejectRoomServiceOrderAsync(
        string orderId, string reason, string staffId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order == null) throw new Exception("Order not found.");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);

        if (order.Status != "SUBMITTED")
            throw new Exception(
                $"Cannot reject an order that is already '{order.Status}'. " +
                "Only SUBMITTED orders may be declined.");

        // Stamp cancellation — embed the reason in Notes so the cloud API
        // can surface it to the guest tracker without a separate column.
        order.Status    = "CANCELLED";
        order.Notes     = $"[REJECTED by staff {staffId}]: {reason}";
        order.UpdatedAt = DateTime.UtcNow;

        // Queue the change for cloud sync (outbox pattern — works 100% offline)
        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_CANCELLED", new {
            status    = order.Status,
            notes     = order.Notes,
            updatedAt = order.UpdatedAt,
        }, deviceId, order.OutletId, null, staffId);

        await _dbContext.SaveChangesAsync();
        return order;
    }

    public async Task<LocalPosKot> FireKotAsync(string orderId, List<string> itemIds, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order == null) throw new Exception("Order not found");

        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(order.SessionId);

        var itemsToFire = order.Items.Where(i => itemIds.Contains(i.Id)).ToList();
        if (!itemsToFire.Any()) throw new Exception("No valid items selected for KOT");

        var productIds = itemsToFire.Where(i => !string.IsNullOrWhiteSpace(i.ProductId)).Select(i => i.ProductId!).Distinct().ToList();
        var products = await _dbContext.PosProducts.Where(p => productIds.Contains(p.Id)).ToListAsync();
        var categoryIds = products.Select(p => p.CategoryId).Distinct().ToList();
        var categories = await _dbContext.ProductCategories.Where(c => categoryIds.Contains(c.Id)).ToDictionaryAsync(c => c.Id);
        var productMap = products.ToDictionary(p => p.Id);
        string ResolveStation(LocalPosOrderItem item)
        {
            if (item.ProductId != null && productMap.TryGetValue(item.ProductId, out var product))
            {
                var station = product.ProductionStation;
                if (string.IsNullOrWhiteSpace(station) && categories.TryGetValue(product.CategoryId, out var category))
                    station = category.ProductionStation;
                if (!string.IsNullOrWhiteSpace(station)) return station.Trim().ToUpperInvariant();
            }
            return "KITCHEN";
        }
        var stations = itemsToFire.Select(ResolveStation).Distinct().ToList();
        if (stations.Count > 1)
            throw new InvalidOperationException("Select Kitchen or Bar items separately when firing a manual KOT.");
        var station = stations[0];
        if (station is not ("KITCHEN" or "BAR"))
            throw new InvalidOperationException("The selected items do not require a production ticket.");

        string operationId = $"op_kot_{deviceId}_{DateTime.UtcNow.Ticks}_{Guid.NewGuid().ToString("N").Substring(0, 8)}";
        
        var kot = new LocalPosKot
        {
            Id = Guid.NewGuid().ToString(),
            OrderId = orderId,
            OutletId = order.OutletId,
            DeviceId = deviceId,
            CreatedBy = userId,
            KotNumber = $"{order.OrderNumber}-{station}-{Guid.NewGuid().ToString("N").Substring(0, 4)}",
            Status = "PENDING",
            ProductionStation = station,
            PrintStatus = "QUEUED",
            OperationId = operationId,
            BusinessDate = order.BusinessDate,
            CreatedAt = DateTime.UtcNow,
            ItemIdsJson = JsonSerializer.Serialize(itemsToFire.Select(i => i.Id))
        };

        _dbContext.PosKots.Add(kot);

        foreach (var item in itemsToFire)
        {
            item.KotId = kot.Id;
            item.KitchenStatus = "PENDING";
            item.SentToKitchenAt = DateTime.UtcNow;
        }

        AppendSyncEvent("POS_KOT", kot.Id, "KOT_CREATED", new { kot, itemIds }, deviceId, order.OutletId, order.SessionId, userId);
        await _dbContext.SaveChangesAsync();

        return kot;
    }

    public async Task<LocalPosCheck> SplitCheckAsync(string orderId, List<string> orderItemIds, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);
        
        if (order != null) await AssertNightAuditAllowsAsync(order.PropertyId);

        if (order == null) throw new Exception("Order not found");
        await AssertPosSessionOpenAsync(order.SessionId);

        var itemsToSplit = order.Items.Where(i => orderItemIds.Contains(i.Id)).ToList();
        if (!itemsToSplit.Any()) throw new Exception("No valid items selected for split");

        var activePayments = order.Payments
            .Where(p => p.Amount > 0m && !new[] { "REFUNDED", "CANCELLED", "VOIDED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant()))
            .ToList();
        if (activePayments.Any(p => new[] { "PENDING", "PENDING_APPROVAL", "PENDING_NIGHT_AUDIT" }
            .Contains((p.Status ?? string.Empty).ToUpperInvariant())))
            throw new InvalidOperationException("The order has a payment awaiting confirmation. Resolve it before changing bills.");

        foreach (var item in itemsToSplit)
        {
            var itemCheck = order.Checks.FirstOrDefault(c => c.Id == item.CheckId);
            if (itemCheck != null && string.Equals(itemCheck.Status, "PAID", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Paid-check items cannot be moved to another bill.");

            if (activePayments.Any(p => p.CheckId == item.CheckId && new[] { "CONFIRMED", "PAID", "COMPLETED", "SETTLED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant())))
                throw new InvalidOperationException("An item with a recorded payment cannot be moved to another bill.");
        }

        string operationId = $"op_split_{deviceId}_{DateTime.UtcNow.Ticks}";

        var newCheck = new LocalPosCheck
        {
            Id = Guid.NewGuid().ToString(),
            OrderId = orderId,
            CheckNumber = $"{order.OrderNumber}-{order.Checks.Count + 1}",
            Status = "OPEN",
            Total = itemsToSplit.Sum(i => i.Total),
            OperationId = operationId,
            BusinessDate = order.BusinessDate,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };

        _dbContext.PosChecks.Add(newCheck);

        foreach (var item in itemsToSplit)
        {
            item.CheckId = newCheck.Id;
        }

        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_CHECK_SPLIT", new
        {
            orderId = order.Id,
            check = newCheck,
            itemIds = itemsToSplit.Select(i => i.Id).ToList(),
        }, deviceId, order.OutletId, order.SessionId, userId);

        await _dbContext.SaveChangesAsync();
        return newCheck;
    }

    public async Task<object> UndoSplitCheckAsync(string orderId, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order == null) throw new Exception("Order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId);
        await AssertPosSessionOpenAsync(order.SessionId);

        var activePayments = order.Payments
            .Where(p => p.Amount > 0m && !new[] { "REFUNDED", "CANCELLED", "VOIDED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant()))
            .ToList();
        if (activePayments.Any(p => new[] { "PENDING", "PENDING_APPROVAL", "PENDING_NIGHT_AUDIT", "PENDING_GATEWAY" }
            .Contains((p.Status ?? string.Empty).ToUpperInvariant())))
            throw new InvalidOperationException("A payment is awaiting confirmation. Resolve it before recombining bills.");

        var openChecks = order.Checks.Where(c => string.Equals(c.Status, "OPEN", StringComparison.OrdinalIgnoreCase)).ToList();
        if (order.Checks.Any(c => string.Equals(c.Status, "PAID", StringComparison.OrdinalIgnoreCase)) ||
            activePayments.Any(p => new[] { "CONFIRMED", "PAID", "COMPLETED", "SETTLED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant())))
            throw new InvalidOperationException("Paid bills cannot be recombined. Use payment correction or refund controls.");

        if (openChecks.Count == 0)
            return new { orderId, mergedChecks = 0, itemCount = order.Items.Count };

        foreach (var item in order.Items) item.CheckId = null;
        var mergedAt = DateTime.UtcNow;
        foreach (var check in openChecks)
        {
            check.Status = "MERGED";
            check.UpdatedAt = mergedAt;
        }

        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_CHECKS_MERGED", new
        {
            orderId = order.Id,
            checkIds = openChecks.Select(c => c.Id).ToList(),
            mergedAt,
        }, deviceId, order.OutletId, order.SessionId, userId);

        await _dbContext.SaveChangesAsync();
        return new { orderId, mergedChecks = openChecks.Count, itemCount = order.Items.Count };
    }

    private static bool IsDiscreteUnit(string unit)
        => new[] { "UNIT", "EACH", "PIECE" }.Contains(unit);

    private static decimal ConvertToBaseQuantity(LocalStockItem item, decimal quantity, string? issueUnit, out string? error)
    {
        error = null;
        if (quantity <= 0m) return quantity;
        var requestedUnit = (issueUnit ?? string.Empty).Trim().ToUpperInvariant();
        var baseUnit = (item.BaseUnit ?? string.Empty).Trim().ToUpperInvariant();
        if (string.IsNullOrWhiteSpace(requestedUnit) || string.IsNullOrWhiteSpace(baseUnit) || requestedUnit == baseUnit || IsDiscreteUnit(requestedUnit) && IsDiscreteUnit(baseUnit)) return quantity;
        if (string.IsNullOrWhiteSpace(item.StockUnitsJson))
        {
            error = $"Missing conversion from {requestedUnit} to {baseUnit}";
            return 0m;
        }
        List<LocalStockUnit>? units;
        try { units = JsonSerializer.Deserialize<List<LocalStockUnit>>(item.StockUnitsJson, new JsonSerializerOptions { PropertyNameCaseInsensitive = true }); }
        catch (JsonException) { units = null; }
        var conversion = units?.FirstOrDefault(u => string.Equals((u.Unit ?? string.Empty).Trim(), requestedUnit, StringComparison.OrdinalIgnoreCase));
        var multiplier = 0m;
        if (conversion != null)
        {
            if (conversion.UnitsInBase.ValueKind == JsonValueKind.Number) conversion.UnitsInBase.TryGetDecimal(out multiplier);
            else if (conversion.UnitsInBase.ValueKind == JsonValueKind.String) decimal.TryParse(conversion.UnitsInBase.GetString(), out multiplier);
        }
        if (conversion == null || multiplier <= 0m)
        {
            error = $"Missing conversion from {requestedUnit} to {baseUnit}";
            return 0m;
        }
        return quantity * multiplier;
    }

    private static LocalStockItem? FindMatchingStock(IEnumerable<LocalStockItem> items, LocalStockItem template, string? warehouseId)
        => items.FirstOrDefault(item => item.WarehouseId == warehouseId &&
            ((!string.IsNullOrWhiteSpace(template.Barcode) && item.Barcode == template.Barcode) ||
             (!string.IsNullOrWhiteSpace(template.Sku) && item.Sku == template.Sku) ||
             string.Equals(item.Name.Trim(), template.Name.Trim(), StringComparison.OrdinalIgnoreCase)));

    public async Task<List<LocalPosProduct>> GetPosProductsAsync(string propertyId, string outletId = "")
    {
        var query = _dbContext.PosProducts
            .Where(p => p.PropertyId == propertyId && p.IsActive);

        // If outletId given, filter products to only those in categories belonging to that outlet
        if (!string.IsNullOrWhiteSpace(outletId))
        {
            var outletCategoryIds = await _dbContext.ProductCategories
                .Where(c => c.IsActive && c.OutletId == outletId)
                .Select(c => c.Id)
                .ToListAsync();
            query = query.Where(p => outletCategoryIds.Contains(p.CategoryId));
        }

        var products = await query
            .OrderBy(product => product.Name)
            .ThenBy(product => product.Id)
            .ToListAsync();
        var categoryIds = products.Select(p => p.CategoryId).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct().ToList();
        var categories = await _dbContext.ProductCategories
            .Where(c => categoryIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id);

        foreach (var product in products)
        {
            product.ResolvedStation = (string.IsNullOrWhiteSpace(product.ProductionStation)
                    ? (categories.TryGetValue(product.CategoryId, out var category) ? category.ProductionStation : null)
                    : product.ProductionStation)
                ?.Trim().ToUpperInvariant() ?? "KITCHEN";

            if (!string.Equals(product.InventoryMode, "STOCK", StringComparison.OrdinalIgnoreCase))
            {
                product.StockStatus = "NON_STOCK";
                continue;
            }

            var ingredients = await _dbContext.RecipeIngredients
                .Where(i => i.ProductId == product.Id)
                .ToListAsync();
            product.HasInventoryMapping = ingredients.Count > 0;
            if (!product.HasInventoryMapping)
            {
                product.StockStatus = "UNMAPPED";
                product.AvailableStock = 0;
                continue;
            }

            var stockIds = ingredients.Select(i => i.StockItemId).Distinct().ToList();
            var stock = await _dbContext.StockItems
                .Where(s => stockIds.Contains(s.Id))
                .ToDictionaryAsync(s => s.Id);
            var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == product.PropertyId);
            var kitchenWarehouseId = !string.IsNullOrWhiteSpace(property?.KitchenServiceOutletId)
                ? await _dbContext.PosOutlets.Where(o => o.Id == property.KitchenServiceOutletId).Select(o => o.WarehouseId).FirstOrDefaultAsync()
                : null;
            var currentOutletWarehouseId = await _dbContext.PosOutlets.Where(o => o.Id == outletId).Select(o => o.WarehouseId).FirstOrDefaultAsync();
            var targetWarehouseIds = new[] { currentOutletWarehouseId, kitchenWarehouseId }.Where(id => !string.IsNullOrWhiteSpace(id)).Distinct().ToList();
            var targetStock = await _dbContext.StockItems
                .Where(s => s.PropertyId == product.PropertyId && s.WarehouseId != null && targetWarehouseIds.Contains(s.WarehouseId) && s.IsActive)
                .ToListAsync();
            product.AvailabilityIssues = new();
            var availabilityValues = new List<decimal>();
            var targetWarehouseId = string.Equals(product.ResolvedStation, "KITCHEN", StringComparison.OrdinalIgnoreCase)
                ? kitchenWarehouseId
                : currentOutletWarehouseId;
            foreach (var ingredient in ingredients)
            {
                if (!stock.TryGetValue(ingredient.StockItemId, out var template))
                {
                    product.AvailabilityIssues.Add(new Dictionary<string, object?> { ["code"] = "MISSING_STOCK_DEFINITION", ["name"] = ingredient.StockItemId });
                    availabilityValues.Add(0m);
                    continue;
                }
                if (!template.IsActive)
                {
                    product.AvailabilityIssues.Add(new Dictionary<string, object?> { ["code"] = "INACTIVE_STOCK_DEFINITION", ["name"] = template.Name });
                    availabilityValues.Add(0m);
                    continue;
                }
                var conversion = ConvertToBaseQuantity(template, 1m, ingredient.UnitOfMeasure, out var conversionError);
                if (conversionError != null)
                {
                    product.AvailabilityIssues.Add(new Dictionary<string, object?> { ["code"] = "MISSING_CONVERSION", ["name"] = template.Name, ["fromUnit"] = ingredient.UnitOfMeasure, ["toUnit"] = template.BaseUnit });
                    availabilityValues.Add(0m);
                    continue;
                }
                var target = FindMatchingStock(targetStock, template, targetWarehouseId);
                if (target == null)
                {
                    product.AvailabilityIssues.Add(new Dictionary<string, object?> { ["code"] = "MISSING_TARGET_STOCK", ["name"] = template.Name, ["warehouseId"] = targetWarehouseId });
                    availabilityValues.Add(0m);
                    continue;
                }
                var required = ingredient.Quantity * conversion;
                var availableForIngredient = required > 0m ? target.QuantityOnHand / required : 0m;
                if (target.QuantityOnHand <= 0m)
                    product.AvailabilityIssues.Add(new Dictionary<string, object?> { ["code"] = "ZERO_STOCK", ["name"] = template.Name, ["warehouseId"] = targetWarehouseId });
                else if (availableForIngredient < 1m)
                    product.AvailabilityIssues.Add(new Dictionary<string, object?> { ["code"] = "INSUFFICIENT_STOCK", ["name"] = template.Name, ["warehouseId"] = targetWarehouseId, ["availableServings"] = Math.Max(0m, Math.Floor(availableForIngredient)) });
                availabilityValues.Add(availableForIngredient);
            }
            var available = availabilityValues.DefaultIfEmpty(0m).Min();
            product.AvailableStock = Math.Max(0m, available);
            var mappingIssue = product.AvailabilityIssues.Any(issue => new[] { "MISSING_STOCK_DEFINITION", "INACTIVE_STOCK_DEFINITION", "MISSING_TARGET_STOCK", "MISSING_CONVERSION" }.Contains(issue["code"]?.ToString()));
            product.StockStatus = mappingIssue ? "UNMAPPED" : available <= 0m ? "OUT_OF_STOCK" :
                available <= 5m ? "LOW_STOCK" : "IN_STOCK";
        }

        return products;
    }

    public async Task<LocalPosSession> OpenPosSessionAsync(string propertyId, string outletId, string bankType, string bankingModel, decimal openingBalance, string userId, string deviceId)
    {
        await PosShiftOpenLock.WaitAsync();
        try
        {
        await AssertCanOpenShiftAsync(propertyId);
        var pendingStatus = await GetPendingPosShiftStatusAsync(propertyId, outletId, bankType, userId, deviceId);
        if (!string.IsNullOrWhiteSpace(pendingStatus))
            throw new InvalidOperationException("The previous shift must be approved before a new shift can be opened.");

        // 1. Idempotency check: if there is already an active session for this specific context, return it.
        if (bankType == "SERVER")
        {
            var existingServerBank = await GetActiveServerBankAsync(userId, propertyId, outletId);
            if (existingServerBank != null) return existingServerBank;
        }
        else if (bankType == "STATION")
        {
            var existingStationBank = await GetActiveStationBankAsync(propertyId, outletId, deviceId);
            if (existingStationBank != null) return existingStationBank;
        }
        else
        {
            var existingCentralBank = await GetActiveCentralBankAsync(propertyId, outletId);
            if (existingCentralBank != null) return existingCentralBank;
        }

        var session = new LocalPosSession
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            OutletId = outletId,
            DeviceId = deviceId,
            UserId = userId,
            PrimaryOperatorId = userId,
            BankType = bankType,
            BankingModel = bankingModel,
            Status = "OPEN",
            ControlStatus = "OPEN",
            OpenedAt = DateTime.UtcNow,
            OpeningCash = openingBalance,
            BusinessDate = ResolvePropertyBusinessDate(await _dbContext.Properties.FindAsync(propertyId)),
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };

        _dbContext.PosSessions.Add(session);

        AppendSyncEvent("POS_SESSION", session.Id, "POS_SESSION_STARTED", session, deviceId, "", session.Id, userId);

        await _dbContext.SaveChangesAsync();
        return session;
        }
        finally
        {
            PosShiftOpenLock.Release();
        }
    }

    public async Task<string?> GetPendingPosShiftStatusAsync(string propertyId, string outletId, string bankType, string userId, string? deviceId = null)
    {
        var property = await _dbContext.Properties.FindAsync(propertyId);
        var businessDate = ResolvePropertyBusinessDate(property);
        var nextBusinessDate = businessDate.AddDays(1);

        var query = _dbContext.PosSessions
            .Where(s => s.PropertyId == propertyId
                && s.OutletId == outletId
                && s.BusinessDate >= businessDate
                && s.BusinessDate < nextBusinessDate);

        if (bankType == "SERVER")
        {
            query = query.Where(s => s.BankType == "SERVER"
                && (s.PrimaryOperatorId == userId || s.StaffId == userId || s.UserId == userId));
        }
        else if (bankType == "STATION")
        {
            query = query.Where(s => s.BankType == "STATION" && s.DeviceId == deviceId);
        }
        else
        {
            query = query.Where(s => s.BankType == "CENTRAL" && s.BankingModel == "CENTRAL_CASHIER");
        }

        // Evaluate the current local view before looking for a blocking row.
        // A stale historical SUBMITTED row must not block a terminal after the
        // cloud has approved the current shift or moved it to deposit pending.
        var sessions = await query
            .OrderByDescending(s => s.UpdatedAt)
            .ThenByDescending(s => s.OpenedAt)
            .ToListAsync();

        if (sessions.Count == 0)
            return null;

        // An already-open current session is resumable and must take priority
        // over old submitted/review rows in the same local database.
        if (sessions.Any(IsOpenPosSession))
            return null;

        var current = sessions[0];

        // ApprovalDecision is authoritative when present. ControlStatus is
        // also accepted because cloud control-state sync may arrive before all
        // approval metadata is persisted locally.
        if (IsAuthoritativeFinalPosSession(current))
            return null;

        var pending = sessions.FirstOrDefault(IsPendingPosShift);

        return pending == null ? null : (pending.ControlStatus ?? pending.Status);
    }

    public async Task<LodgeCore.Desktop.Data.Entities.LocalPosSession?> GetActiveStationBankAsync(string propertyId, string outletId, string deviceId)
    {
        var property = await _dbContext.Properties.FindAsync(propertyId);
        var businessDate = ResolvePropertyBusinessDate(property);
        var sessions = await _dbContext.PosSessions
            .Where(s => s.PropertyId == propertyId && s.OutletId == outletId && s.DeviceId == deviceId
                && s.BankType == "STATION" && s.BankingModel == "STATION_BANKING"
                && s.BusinessDate >= businessDate && s.BusinessDate < businessDate.AddDays(1))
            .OrderByDescending(s => s.OpenedAt)
            .ToListAsync();
        return sessions.FirstOrDefault(IsOpenPosSession);
    }


    public async Task<LocalPosOrder?> GetOrderAsync(string orderId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .ThenInclude(i => i.Modifiers)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .Include(o => o.Voids)
            .Include(o => o.Kots)
            .FirstOrDefaultAsync(o => o.Id == orderId);
            
        if (order != null && order.Checks != null)
        {
            foreach (var check in order.Checks)
            {
                check.Items = order.Items.Where(i => i.CheckId == check.Id).ToList();
            }
        }
        
        return order;
    }

    public async Task<(List<object> Orders, bool HasMore, int Total)> GetActiveOrdersAsync(string sessionId, string filter = "my_orders", string? staffId = null, int page = 1, int pageSize = 50)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 10, 100);
        var session = !string.IsNullOrWhiteSpace(sessionId)
            ? await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == sessionId)
            : null;
        var outletId = session?.OutletId;

        // When there is no session yet (e.g. waiter has authenticated but not
        // yet opened a shift), resolve the outlet from the provisioned terminal
        // so the query always returns the correct outlet's orders rather than
        // silently returning zero rows.
        if (string.IsNullOrWhiteSpace(outletId))
        {
            var terminal = await _dbContext.PosTerminals.FirstOrDefaultAsync();
            outletId = terminal?.OutletId;
        }

        // Build this predicate in separate steps. SQLite's EF provider can
        // attempt to evaluate the captured ternary/array expressions as query
        // parameters, which crashes the desktop modal before it can render.
        var query = _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(outletId))
            query = query.Where(o => o.OutletId == outletId);
        else if (!string.IsNullOrWhiteSpace(sessionId))
            // Last-resort: scope by session so we never return the entire DB
            query = query.Where(o => o.SessionId == sessionId);
        // else: no terminal outlet and no session — return nothing safely

        var onlineCommerceOrders = string.Equals(filter, "online_orders", StringComparison.OrdinalIgnoreCase);

        query = query.Where(o => o.Status != "CLOSED"
            && o.Status != "COMPLETED"
            && o.Status != "VOIDED"
            && o.Status != "CANCELLED");

        // Online Commerce orders are paid before they arrive at the terminal.
        // They need their own queue and must not be removed by the normal
        // unpaid/resumable-order filter used by the cashier workspace.
        if (onlineCommerceOrders)
        {
            query = query.Where(o => o.OrderType == "ONLINE_WEB");
        }
        else
        {
            query = query.Where(o => o.PaymentStatus != "PAID"
                && o.PaymentStatus != "REFUNDED");
        }

        if (filter == "my_orders" && !string.IsNullOrEmpty(staffId))
        {
            query = query.Where(o => o.ServerStaffId == staffId || (o.OrderType == "ROOM_SERVICE" && string.IsNullOrEmpty(o.ServerStaffId)));
        }
        else if (filter == "room_service")
        {
            query = query.Where(o => o.OrderType == "ROOM_SERVICE");
        }

        var total = await query.CountAsync();
        var orders = await query
            .OrderByDescending(o => o.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();
        var staffIds = orders.Select(o => o.ServerStaffId)
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Distinct()
            .ToList();
        var staffDict = staffIds.Count == 0
            ? new Dictionary<string, string>()
            : await _dbContext.Staff
                .Where(s => staffIds.Contains(s.Id))
                .ToDictionaryAsync(s => s.Id, s => s.FirstName + " " + s.LastName);
        var productIds = orders
            .SelectMany(o => o.Items ?? new List<LocalPosOrderItem>())
            .Where(i => !string.IsNullOrWhiteSpace(i.ProductId))
            .Select(i => i.ProductId!)
            .Distinct()
            .ToList();
        var productMap = productIds.Count == 0
            ? new Dictionary<string, LocalPosProduct>()
            : await _dbContext.PosProducts
                .Where(p => productIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id);
        var categoryIds = productMap.Values.Select(p => p.CategoryId).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct().ToList();
        var categoryStations = categoryIds.Count == 0
            ? new Dictionary<string, string?>()
            : await _dbContext.ProductCategories
                .Where(c => categoryIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => c.ProductionStation);

        string ResolveStation(LocalPosOrderItem item)
        {
            if (!string.IsNullOrWhiteSpace(item.ProductId) && productMap.TryGetValue(item.ProductId, out var product))
            {
                if (!string.IsNullOrWhiteSpace(product.ProductionStation)) return product.ProductionStation.Trim().ToUpperInvariant();
                if (categoryStations.TryGetValue(product.CategoryId, out var categoryStation) && !string.IsNullOrWhiteSpace(categoryStation))
                    return categoryStation.Trim().ToUpperInvariant();
            }
            return "KITCHEN";
        }

        var result = new List<object>();
        foreach (var o in orders)
        {
            var itemCount = o.Items?.Sum(i => i.Quantity) ?? 0m;
            var calculatedTotal = o.Items?.Sum(i => i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity) ?? 0m;
            result.Add(new {
                id = o.Id,
                orderNumber = o.OrderNumber,
                orderType = o.OrderType,
                tableName = o.TableNumber,
                tableNumber = o.TableNumber,
                displayName = o.DisplayName,
                folioId = o.FolioId,
                notes = o.Notes,
                status = o.Status,
                fulfillmentStatus = o.FulfillmentStatus,
                paymentStatus = o.PaymentStatus,
                itemCount,
                // Item prices already include VAT and F&B service charge.
                // Only the separate room-service fee belongs on top.
                total = calculatedTotal + o.RoomServiceFee,
                waiterName = !string.IsNullOrEmpty(o.ServerStaffId) && staffDict.ContainsKey(o.ServerStaffId) ? staffDict[o.ServerStaffId] : "Unknown",
                createdAt = o.CreatedAt == default ? o.UpdatedAt : o.CreatedAt,
                items = (o.Items ?? new List<LocalPosOrderItem>()).Select(item => new {
                    id = item.Id,
                    productName = item.ProductName,
                    quantity = item.Quantity,
                    unitPrice = item.UnitPrice,
                    total = item.Total,
                    productionStation = ResolveStation(item),
                    modifiers = (item.Modifiers ?? new List<LocalPosOrderItemModifier>()).Select(modifier => new {
                        name = modifier.Name,
                        price = modifier.Price,
                    }).ToList(),
                }).ToList(),
            });
        }
        
        return (result, page * pageSize < total, total);
    }

    /// <summary>
    /// Returns only a non-sensitive pending room-service count for the
    /// provisioned terminal. This is intentionally available before operator
    /// login so the terminal can request authentication without exposing guest
    /// or order details.
    /// </summary>
    public async Task<object> GetPendingRoomServiceOrderSummaryAsync(string propertyId)
    {
        var terminal = await _dbContext.PosTerminals.AsNoTracking().FirstOrDefaultAsync();
        if (terminal == null || !string.Equals(terminal.PropertyId, propertyId, StringComparison.OrdinalIgnoreCase))
            return new { count = 0 };

        var query = _dbContext.PosOrders.AsNoTracking().Where(o =>
            o.PropertyId == propertyId &&
            o.OutletId == terminal.OutletId &&
            o.OrderType == "ROOM_SERVICE" &&
            o.Status == "SUBMITTED");

        return new { count = await query.CountAsync() };
    }

    public async Task<List<object>> GetPendingOrdersForSessionAsync(string sessionId)
    {
        var orders = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Where(o => o.SessionId == sessionId
                && o.Status != "VOIDED"
                && o.Status != "CANCELLED"
                && o.Status != "CLOSED"
                && o.PaymentStatus != "PAID")
            .OrderBy(o => o.CreatedAt)
            .ToListAsync();

        var staffIds = orders.Select(o => o.ServerStaffId).Distinct().ToList();
        var staffDict = await _dbContext.Staff
            .Where(s => staffIds.Contains(s.Id))
            .ToDictionaryAsync(s => s.Id!, s => s.FirstName + " " + s.LastName);

        return orders.Select(o => (object)new {
            id = o.Id,
            orderNumber = o.OrderNumber,
            displayName = o.DisplayName,
            tableNumber = o.TableNumber,
            orderType = o.OrderType,
            status = o.Status,
            paymentStatus = o.PaymentStatus,
            total = o.Total,
            itemCount = o.Items?.Sum(i => i.Quantity) ?? 0m,
            waiterName = (!string.IsNullOrEmpty(o.ServerStaffId) && staffDict.ContainsKey(o.ServerStaffId!))
                ? staffDict[o.ServerStaffId!] : "Unknown",
            createdAt = o.CreatedAt
        }).ToList();
    }

    public async Task<List<object>> GetWaiterTicketsAsync(string outletId, string staffId, string sessionId)
    {
        // Start with the staff filter; only add outletId constraint when we actually have one
        // so a missing/empty outletId never silently hides all KOTs.
        var query = _dbContext.PosKots
            .Where(k => k.CreatedBy == staffId
                && k.ProductionStation == "KITCHEN");

        if (!string.IsNullOrWhiteSpace(outletId))
        {
            query = query.Where(k => k.OutletId == outletId);
        }

        // Session ownership is authoritative. Date-only matching is unreliable
        // around timezone boundaries and when local/cloud records are merged.
        if (!string.IsNullOrWhiteSpace(sessionId))
        {
            query = query.Where(k => _dbContext.PosOrders.Any(o => o.Id == k.OrderId && o.SessionId == sessionId));
        }

        var kots = await query
            .OrderByDescending(k => k.CreatedAt)
            .ToListAsync();

        var result = new List<object>();
        foreach (var kot in kots)
        {
            var itemIds = System.Text.Json.JsonSerializer.Deserialize<List<string>>(kot.ItemIdsJson) ?? new List<string>();
            var items = await _dbContext.PosOrderItems
                .Include(i => i.Modifiers)
                .Where(i => itemIds.Contains(i.Id))
                .ToListAsync();
            var order = await _dbContext.PosOrders
                .AsNoTracking()
                .Include(o => o.Items)
                .FirstOrDefaultAsync(o => o.Id == kot.OrderId);
            var ticketTotal = items.Sum(i => i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity);
            var orderTotal = order != null && order.Total != 0m
                ? order.Total
                : order?.Items.Sum(i => i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity) ?? 0m;

            result.Add(new {
                id = kot.Id,
                station = kot.ProductionStation,
                kotNumber = kot.KotNumber,
                status = kot.Status,
                createdAt = kot.CreatedAt,
                order = new {
                    tableNumber = kot.TableNumber,
                    orderNumber = kot.OrderNumber,
                    orderType = order?.OrderType ?? "DINE_IN",
                    total = ticketTotal,
                    orderTotal
                },
                items = items.Select(i => new {
                    id = i.Id,
                    productName = i.ProductName,
                    quantity = i.Quantity,
                    unitPrice = i.UnitPrice,
                    total = i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity,
                    modifiers = i.Modifiers.Select(m => new { name = m.Name })
                })
            });
        }
        return result;
    }

    public async Task<(LocalPosOrder Order, List<LocalPosKot> Kots)> FireItemsAsync(string orderId, List<LocalPosOrderItem> itemsToFire, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order == null) throw new Exception("Order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(order.SessionId);
        await NormalizeAndValidateOfflineModifiersAsync(itemsToFire);

        var newItems = new List<LocalPosOrderItem>();

        foreach (var item in itemsToFire)
        {
            item.Id = Guid.NewGuid().ToString();
            item.OrderId = order.Id;
            item.CheckId = order.Checks?.FirstOrDefault(c => c.Status == "OPEN")?.Id;
            item.KitchenStatus = "DIRECT";
            item.CreatedAt = DateTime.UtcNow;
            
            _dbContext.PosOrderItems.Add(item);
            newItems.Add(item);
            // The item is already tracked by the context. Adding it to the
            // navigation collection as well duplicates it in the serialized
            // order snapshot and makes cloud sync insert the same UUID twice.

            if (item.Modifiers != null)
            {
                foreach (var mod in item.Modifiers)
                {
                    mod.Id = Guid.NewGuid().ToString();
                    mod.OrderItemId = item.Id;
                    _dbContext.PosOrderItemModifiers.Add(mod);
                }
            }
        }

        order.Subtotal += newItems.Sum(i => i.UnitPrice * i.Quantity);
        order.TaxAmount += newItems.Sum(i => i.TaxAmount);
        order.Total += newItems.Sum(i => i.Total);
        // Keep the offline flow aligned with the online fire endpoint: once
        // additional items are fired, a submitted order is in service.
        if (order.Status == "SUBMITTED")
        {
            order.Status = "IN_SERVICE";
        }
        order.UpdatedAt = DateTime.UtcNow;

        var productIds = order.Items.Where(i => !string.IsNullOrWhiteSpace(i.ProductId)).Select(i => i.ProductId!)
            .Concat(newItems.Where(i => !string.IsNullOrWhiteSpace(i.ProductId)).Select(i => i.ProductId!))
            .Distinct().ToList();
        var products = await _dbContext.PosProducts.Where(p => productIds.Contains(p.Id)).ToListAsync();
        var categoryIds = products.Select(p => p.CategoryId).Distinct().ToList();
        var categories = await _dbContext.ProductCategories.Where(c => categoryIds.Contains(c.Id)).ToDictionaryAsync(c => c.Id);
        var productMap = products.ToDictionary(p => p.Id);
        var outlet = await _dbContext.PosOutlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == order.OutletId && o.PropertyId == order.PropertyId);
        if (outlet != null) ApplyOfflinePosPricing(order, outlet, productMap);

        string ResolveStation(LocalPosOrderItem item)
        {
            if (item.ProductId != null && productMap.TryGetValue(item.ProductId, out var product))
            {
                var station = product.ProductionStation;
                if (string.IsNullOrWhiteSpace(station) && categories.TryGetValue(product.CategoryId, out var category))
                    station = category.ProductionStation;
                if (!string.IsNullOrWhiteSpace(station)) return station.Trim().ToUpperInvariant();
            }
            return "KITCHEN";
        }

        var kots = new List<LocalPosKot>();
        foreach (var stationGroup in newItems.GroupBy(ResolveStation))
        {
            var station = stationGroup.Key;
            var firedAt = DateTime.UtcNow;
            if (station is not ("KITCHEN" or "BAR"))
            {
                foreach (var item in stationGroup)
                {
                    item.KitchenStatus = "DIRECT";
                    item.SentToKitchenAt = firedAt;
                }
                continue;
            }

            var kot = new LocalPosKot
            {
                Id = Guid.NewGuid().ToString(), OrderId = order.Id, OutletId = order.OutletId,
                DeviceId = deviceId, CreatedBy = userId, OrderNumber = order.OrderNumber,
                KotNumber = $"{order.OrderNumber}-{station}-{Guid.NewGuid().ToString("N").Substring(0, 4)}",
                TableNumber = order.TableNumber, ServerName = "Server", Status = "PENDING",
                ProductionStation = station, PrintStatus = "QUEUED",
                OperationId = $"op_fire_{deviceId}_{Guid.NewGuid():N}",
                BusinessDate = order.BusinessDate == default ? DateTime.UtcNow.Date : order.BusinessDate,
                FiredAt = firedAt, CreatedAt = firedAt,
                ItemIdsJson = JsonSerializer.Serialize(stationGroup.Select(i => i.Id))
            };
            foreach (var item in stationGroup)
            {
                item.KotId = kot.Id;
                item.KitchenStatus = "PENDING";
                item.SentToKitchenAt = firedAt;
            }
            _dbContext.PosKots.Add(kot);
            kots.Add(kot);
        }

        // Fire More adds the new lines directly to the DbSet, so EF's loaded
        // order navigation still contains only the original lines. The
        // incremental sync contract deliberately sends a complete snapshot;
        // build that snapshot explicitly so the cloud and All Orders view see
        // the original items plus every newly fired item exactly once.
        var syncOrder = JsonSerializer.SerializeToNode(order)?.AsObject() ?? new JsonObject();
        syncOrder["Items"] = JsonSerializer.SerializeToNode(order.Items.Concat(newItems).ToList());
        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_ITEMS_ADDED", new { order = syncOrder, kots }, deviceId, order.OutletId, order.SessionId, userId);

        await _dbContext.SaveChangesAsync();
        return (order, kots);
    }

    /// <summary>
    /// Reconstructs the full receipt audit chain from SQLite — works 100% offline.
    /// Produces a rich receipt document with server identity, payment trail, KOT history, and
    /// a deterministic verification token that matches what the cloud would generate.
    /// </summary>
    public async Task<object> GetReceiptAsync(string orderId)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .ThenInclude(i => i.Modifiers)
            .Include(o => o.Payments)
            .Include(o => o.Voids)
            .Include(o => o.Kots)
            .Include(o => o.Checks)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order == null) throw new Exception($"Order {orderId} not found in local database.");

        // Resolve staff names locally
        var serverStaff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == order.ServerStaffId);
        
        // Resolve outlet name
        var outlet = await _dbContext.PosOutlets.FirstOrDefaultAsync(o => o.Id == order.OutletId);
        
        // Resolve session ownership
        var session = await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == order.SessionId);
        var sessionOwner = session != null 
            ? await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == session.StaffId)
            : null;

        // Build the verification token deterministically from immutable order data
        // This must match the algorithm used by the cloud for cross-verification
        var receiptTotal = order.Items.Sum(i => i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity)
            + order.RoomServiceFee - order.Discount;
        var rawToken = $"{order.Id}:{order.OrderNumber}:{receiptTotal}:{order.BusinessDate:yyyyMMdd}:{order.PropertyId}:{order.SessionId}";
        var tokenBytes = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(rawToken));
        var verificationToken = $"LOC-{BitConverter.ToString(tokenBytes).Replace("-", "")[..24]}";

        var receipt = new
        {
            orderId = order.Id,
            orderNumber = order.OrderNumber,
            status = order.Status,
            businessDate = order.BusinessDate,
            createdAt = order.CreatedAt == default ? order.UpdatedAt : order.CreatedAt,
            tableNumber = order.TableNumber,
            displayName = order.DisplayName,
            guestCount = order.GuestCount,
            notes = order.Notes,

            // Financials — compute from items as fallback when order-level totals were not persisted
            subtotal = order.Items.Sum(i => i.UnitPrice * i.Quantity),
            taxAmount = order.TaxAmount != 0m ? order.TaxAmount
                : order.Items.Sum(i => i.TaxAmount),
            serviceCharge = order.ServiceCharge,
            roomServiceFee = order.RoomServiceFee,
            tipAmount = order.TipAmount,
            discount = order.Discount,
            // Item prices are gross; do not add extracted tax/service charge
            // again. Room-service fee is the only separate charge.
            total = order.Items.Sum(i => i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity)
                + order.RoomServiceFee,

            // Server / session identity — flat fields for ReceiptVerificationModal
            serverStaff = serverStaff == null ? null : new
            {
                id = serverStaff.Id,
                firstName = serverStaff.FirstName,
                lastName = serverStaff.LastName,
                role = serverStaff.Role
            },
            sessionOwnerName = sessionOwner != null ? $"{sessionOwner.FirstName} {sessionOwner.LastName}" : "Unknown",

            // Items with modifiers
            items = order.Items.Select(i => new
            {
                id = i.Id,
                productName = i.ProductName,
                quantity = i.Quantity,
                unitPrice = i.UnitPrice,
                taxAmount = i.TaxAmount,
                total = i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity,
                kitchenStatus = i.KitchenStatus,
                course = i.Course,
                voidReason = i.VoidReason,
                checkId = i.CheckId,
                modifiers = i.Modifiers.Select(m => new { m.Name, m.Price })
            }),

            // Payments trail
            payments = order.Payments.Select(p => new
            {
                p.Id,
                p.Method,
                p.Amount,
                p.Currency,
                p.Status,
                p.BusinessDate,
                receiptNumber = $"RCP-{p.OperationId?.Split('_').LastOrDefault() ?? p.Id[..8].ToUpper()}"
            }),

            // Voids (audit trail)
            voids = order.Voids.Select(v => new
            {
                v.Id,
                v.OrderItemId,
                v.Reason,
                v.AuthorizerId,
                v.BusinessDate
            }),

            // KOT history
            kots = order.Kots.Select(k => new
            {
                k.KotNumber,
                k.Status,
                k.PrintStatus,
                k.PrintedAt,
                k.BusinessDate
            }),

            // Audit chain — the forensic trail
            auditChain = new
            {
                serverName = serverStaff != null ? $"{serverStaff.FirstName} {serverStaff.LastName}" : "Unknown",
                serverStaffId = order.ServerStaffId,
                sessionId = order.SessionId,
                sessionOwnerName = sessionOwner != null ? $"{sessionOwner.FirstName} {sessionOwner.LastName}" : "Unknown",
                outletName = outlet?.Name ?? "Unknown Outlet",
                deviceId = order.DeviceId,
                operationId = order.OperationId
            },

            // Verification
            verificationToken,
            verificationMode = "OFFLINE_LOCAL_SHA256",
            outlet = outlet == null ? null : new { outlet.Id, outlet.Name }
        };

        return receipt;
    }

    /// <summary>Returns a single staff member by Id.</summary>
    public async Task<LocalStaff?> GetStaffByIdAsync(string staffId)
    {
        return await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == staffId);
    }

    public async Task<LocalPosPayment> PayOrderAsync(string orderId, string method, decimal amount, string currency, string checkId, string userId, string deviceId, string? authorizerId = null, string? folioId = null, string? reservationId = null, string? reference = null, int covers = 1, string? complimentaryJson = null)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order != null) await AssertNightAuditAllowsAsync(order.PropertyId);
        
        // Restore context state for the query so it matches the original shape
        order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Checks)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new Exception("Order not found");
        await AssertPosSessionOpenAsync(order.SessionId);

        // Do not recalculate tax or service charge at the offline payment gate.
        // Those values are policy data and the cloud is authoritative. Use the
        // gross amounts already visible to the cashier, plus only the separate
        // room-service fee, so stale tax policy cannot block a sale.
        var offlineGrossTotal = GetOfflineGrossOrderTotal(order);
        if (Math.Abs(order.Total - offlineGrossTotal) > 0.01m)
        {
            order.Total = offlineGrossTotal;
            order.PaymentStatus = order.Payments.Any(p => p.Amount > 0m) ? "PARTIALLY_PAID" : "UNPAID";
        }
        if (amount <= 0m) throw new InvalidOperationException("Payment amount must be greater than zero.");
        var activePayments = order.Payments
            .Where(p => p.Amount > 0m && !new[] { "REFUNDED", "CANCELLED", "VOIDED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant()))
            .ToList();
        var confirmedOrderPaid = activePayments
            .Where(p => new[] { "CONFIRMED", "PAID", "COMPLETED", "SETTLED" }
                .Contains((p.Status ?? string.Empty).ToUpperInvariant()))
            .Sum(p => p.Amount);
        if (confirmedOrderPaid + amount > offlineGrossTotal + 0.01m)
            throw new InvalidOperationException("Payment cannot exceed the outstanding order balance.");
        if (activePayments.Any(p => new[] { "PENDING", "PENDING_APPROVAL", "PENDING_NIGHT_AUDIT" }
            .Contains((p.Status ?? string.Empty).ToUpperInvariant())))
            throw new InvalidOperationException("A payment is awaiting confirmation. Complete or resolve it before taking another payment.");

        LocalPosCheck? paymentCheck = null;
        if (!string.IsNullOrWhiteSpace(checkId))
        {
            paymentCheck = order.Checks.FirstOrDefault(c => c.Id == checkId);
            if (paymentCheck == null || !string.Equals(paymentCheck.Status, "OPEN", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Select an open split check before taking this payment.");

            var checkPaid = activePayments
                .Where(p => p.CheckId == checkId && new[] { "CONFIRMED", "PAID", "COMPLETED", "SETTLED" }
                    .Contains((p.Status ?? string.Empty).ToUpperInvariant()))
                .Sum(p => p.Amount);
            if (checkPaid + amount > paymentCheck.Total + 0.01m)
                throw new InvalidOperationException("Payment exceeds the outstanding balance of this split check.");
        }

        // A payment below the full order total is valid only against an open
        // split check. This keeps partial settlement intentional and prevents
        // an accidental underpayment from closing or corrupting the order.
        var leavesOrderPartiallyPaid = confirmedOrderPaid + amount < offlineGrossTotal - 0.01m;
        if (leavesOrderPartiallyPaid)
        {
            if (string.IsNullOrWhiteSpace(checkId))
                throw new InvalidOperationException("Partial payment is available only through an open split check.");
        }
        var isBreakfastRedemption = reference != null && reference.StartsWith("BREAKFAST_ENTITLEMENT", StringComparison.OrdinalIgnoreCase);
        if (string.Equals(method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase) && !isBreakfastRedemption && Math.Abs(amount - offlineGrossTotal) > 0.01m)
            throw new InvalidOperationException("POS complimentary settlement must cover the full order total.");

        // Validate the complete complimentary accountability package locally
        // before creating the payment. The terminal must remain authoritative
        // while offline; cloud validation happens again during sync.
        string? complimentaryGuestId = null;
        string? complimentaryGuestFolioId = null;
        string? complimentaryGuestReservationId = null;
        bool requiresStaffPayLaterApproval = false;
        if (string.Equals(method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase)
            && !isBreakfastRedemption)
        {
            if (string.IsNullOrWhiteSpace(complimentaryJson))
                throw new InvalidOperationException("Complimentary beneficiary, acknowledgement, and reason are required.");

            using var complimentaryDocument = JsonDocument.Parse(complimentaryJson);
            var complimentaryRoot = complimentaryDocument.RootElement;
            var beneficiaryType = complimentaryRoot.TryGetProperty("beneficiaryType", out var typeElement)
                ? typeElement.GetString() : null;
            var acknowledgedByStaffId = complimentaryRoot.TryGetProperty("acknowledgedByStaffId", out var ackElement)
                ? ackElement.GetString() : null;
            var reason = complimentaryRoot.TryGetProperty("reason", out var reasonElement)
                ? reasonElement.GetString() : null;
            var settlementType = complimentaryRoot.TryGetProperty("settlementType", out var settlementElement)
                ? settlementElement.GetString() : null;
            requiresStaffPayLaterApproval = string.Equals(beneficiaryType, "STAFF", StringComparison.OrdinalIgnoreCase)
                && string.Equals(settlementType, "STAFF_PAY_LATER", StringComparison.OrdinalIgnoreCase);

            if (!string.Equals(beneficiaryType, "GUEST", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(beneficiaryType, "STAFF", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("A guest or staff beneficiary is required.");
            if (string.IsNullOrWhiteSpace(acknowledgedByStaffId) || string.IsNullOrWhiteSpace(reason))
                throw new InvalidOperationException("Acknowledging staff and a reason are required.");

            var acknowledger = await _dbContext.Staff.FirstOrDefaultAsync(s =>
                s.Id == acknowledgedByStaffId && s.PropertyId == order.PropertyId && s.IsActive);
            if (acknowledger == null || !IsAuthorizerRole(acknowledger.Role, null))
                throw new InvalidOperationException("The acknowledging staff member must be active management staff for this property.");

            if (string.Equals(beneficiaryType, "STAFF", StringComparison.OrdinalIgnoreCase))
            {
                var beneficiaryStaffId = complimentaryRoot.TryGetProperty("beneficiaryStaffId", out var staffElement)
                    ? staffElement.GetString() : null;
                var beneficiaryStaff = await _dbContext.Staff.FirstOrDefaultAsync(s =>
                    s.Id == beneficiaryStaffId && s.PropertyId == order.PropertyId && s.IsActive);
                if (beneficiaryStaff == null)
                    throw new InvalidOperationException("The staff beneficiary is not active for this property.");
            }
            else
            {
                var beneficiaryGuestId = complimentaryRoot.TryGetProperty("beneficiaryGuestId", out var guestElement)
                    ? guestElement.GetString() : null;
                var beneficiaryGuest = await _dbContext.Reservations.Include(r => r.Folio).FirstOrDefaultAsync(r =>
                    r.PropertyId == order.PropertyId && r.GuestId == beneficiaryGuestId && r.Status == "CHECKED_IN");
                if (beneficiaryGuest == null)
                    throw new InvalidOperationException("The guest beneficiary must be an active checked-in guest.");
                complimentaryGuestId = beneficiaryGuest.GuestId;
                complimentaryGuestFolioId = beneficiaryGuest.Folio?.Id;
                complimentaryGuestReservationId = beneficiaryGuest.Id;
                if (string.IsNullOrWhiteSpace(complimentaryGuestFolioId))
                    throw new InvalidOperationException("The checked-in guest does not have an active folio.");
            }
        }

        var payment = new LocalPosPayment
        {
            Id = Guid.NewGuid().ToString(),
            OrderId = orderId,
            CheckId = checkId,
            SessionId = order.SessionId,
            Method = method,
            Amount = amount,
            Currency = currency,
            Status = requiresStaffPayLaterApproval ? "PENDING" : "CONFIRMED",
            OperationId = $"op_pay_{deviceId}_{DateTime.UtcNow.Ticks}",
            BusinessDate = order.BusinessDate,
            Reference = reference,
            ProcessedById = userId,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosPayments.Add(payment);

        // Keep the guest's local folio visibly complete while offline. This is
        // an audit-only complimentary line: it records the full benefit value
        // without increasing the guest's collectible balance. The payment
        // outbox carries the same link so cloud sync creates the FolioItem.
        if (string.Equals(method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase)
            && !isBreakfastRedemption && !string.IsNullOrWhiteSpace(complimentaryGuestFolioId))
        {
            var guestFolio = await _dbContext.Folios.FindAsync(complimentaryGuestFolioId);
            if (guestFolio != null)
            {
                UpdateFolioTransactionsJson(guestFolio, "items", new
                {
                    id = Guid.NewGuid().ToString(),
                    amount,
                    baseAmount = amount,
                    description = $"POS Complimentary · Order #{order.OrderNumber}",
                    type = "COMPLIMENTARY",
                    source = "POS",
                    revenueClass = "COMPLIMENTARY_ALLOWANCE",
                    guestId = complimentaryGuestId,
                    reservationId = complimentaryGuestReservationId,
                    posTransactionId = payment.Id,
                    operationId = $"COMP_POS_FOLIO_{payment.Id}",
                    createdAt = DateTime.UtcNow,
                });
                guestFolio.IsDirty = true;
                guestFolio.UpdatedAt = DateTime.UtcNow;
                order.FolioId = guestFolio.Id;
                order.ReservationId = complimentaryGuestReservationId;
            }
        }

        // ── ROOM CHARGE: atomically post the charge to the guest folio ────────────────
        if (string.Equals(method, "ROOM_CHARGE", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrEmpty(folioId))
                throw new InvalidOperationException(
                    "A guest folio must be selected before posting a room charge.");

            // Validate folio — do NOT trust client-supplied data blindly
            await AssertFolioValidForPosChargeAsync(folioId, order.PropertyId);

            // Stamp the folio/reservation link on the order (same DB transaction)
            order.FolioId = folioId;
            if (!string.IsNullOrEmpty(reservationId))
                order.ReservationId = reservationId;

            // Idempotency key prevents a duplicate folio charge if the device retries
            var idempotencyKey = $"POS_PAY:{payment.Id}:FOLIO_CHARGE";

                await RecordChargeAsync(
                    folioId,
                    amount,
                $"POS Charge – Order #{order.OrderNumber}",
                userId,
                deviceId,
                    idempotencyKey,
                    requireFrontdeskSession: false,
                    posTransactionId: payment.Id,
                    source: "POS",
                    reservationId: order.ReservationId);  // audit link: cloud FolioItem → PosPayment
        }
        else if (string.Equals(method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase))
        {
            bool isBreakfast = isBreakfastRedemption;

            if (isBreakfast && !string.IsNullOrEmpty(reservationId))
            {
                var reservation = await _dbContext.Reservations
                    .Include(r => r.Rooms)
                    .FirstOrDefaultAsync(r => r.Id == reservationId);

                if (reservation == null || !string.Equals(reservation.Status, "CHECKED_IN", StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException(
                        "Cannot redeem complimentary breakfast. No active checked-in reservation found for this room.");
                }

                // 1. Corporate Rate Contract Override: Check if rate plan explicitly excludes food
                string? ratePlanId = reservation.RatePlanId;
                if (string.IsNullOrEmpty(ratePlanId) && !string.IsNullOrEmpty(reservation.CorporateAccountId))
                {
                    var corpAccount = await _dbContext.CorporateAccounts
                        .FirstOrDefaultAsync(c => c.Id == reservation.CorporateAccountId);
                    ratePlanId = corpAccount?.RatePlanId;
                }

                if (!string.IsNullOrEmpty(ratePlanId))
                {
                    var ratePlan = await _dbContext.RatePlans
                        .FirstOrDefaultAsync(rp => rp.Id == ratePlanId);
                    // A rate plan labelled CORPORATE is not sufficient to
                    // identify a corporate stay. Corporate reservations have
                    // a linked account and use the shared CITY_LEDGER folio.
                    if (ratePlan != null && !string.IsNullOrEmpty(reservation.CorporateAccountId))
                    {
                        if (!ratePlan.IncludeFoodAllocation)
                        {
                            throw new InvalidOperationException(
                                $"Complimentary breakfast is excluded under this corporate rate agreement for room {reservation.RoomNumber}.");
                        }
                    }
                }

                // 2. Room Discount Suppression: Check if stay is discounted and property policy suppresses food
                var activeRoom = reservation.Rooms.FirstOrDefault(r => r.Status == "ACTIVE") ?? reservation.Rooms.FirstOrDefault();
                bool isDiscountedStay = activeRoom != null && (
                    !string.IsNullOrEmpty(activeRoom.DiscountType) ||
                    (activeRoom.DiscountAmount.HasValue && activeRoom.DiscountAmount.Value > 0) ||
                    (activeRoom.DiscountPercent.HasValue && activeRoom.DiscountPercent.Value > 0)
                );

                if (isDiscountedStay)
                {
                    var localProp = await _dbContext.Properties
                        .FirstOrDefaultAsync(p => p.Id == order.PropertyId);
                    bool allowComplimentaryFoodOnDiscountedRooms = false;
                    if (!string.IsNullOrEmpty(localProp?.RateBreakdownJson))
                    {
                        try
                        {
                            using var doc = System.Text.Json.JsonDocument.Parse(localProp.RateBreakdownJson);
                            if (doc.RootElement.TryGetProperty("allowComplimentaryFoodOnDiscountedRooms", out var allowEl))
                            {
                                allowComplimentaryFoodOnDiscountedRooms = allowEl.GetBoolean();
                            }
                        }
                        catch (JsonException ex)
                        {
                            throw new InvalidOperationException(
                                "The synced room-rate breakdown configuration is malformed. Sync again before redeeming breakfast.",
                                ex);
                        }
                    }

                    if (!allowComplimentaryFoodOnDiscountedRooms)
                    {
                        throw new InvalidOperationException(
                            $"Complimentary breakfast is suppressed on discounted room rates for room {reservation.RoomNumber}.");
                    }
                }

                var busDate = order.BusinessDate.Date;
                var localProperty = await _dbContext.Properties
                    .AsNoTracking()
                    .FirstOrDefaultAsync(p => p.Id == order.PropertyId);
                var auditedBreakfast = localProperty?.BreakfastEligibilitySnapshotDate?.Date == busDate
                    ? await _dbContext.BreakfastEligibilitySnapshots
                        .AsNoTracking()
                        .FirstOrDefaultAsync(s => s.PropertyId == order.PropertyId
                            && s.ReservationId == reservationId
                            && s.RedeemableBusinessDate.Date == busDate
                            && s.Status == "ELIGIBLE")
                    : null;

                if (auditedBreakfast == null)
                {
                    throw new InvalidOperationException(
                        "Cannot redeem complimentary breakfast until Night Audit publishes the entitlement list for this business date.");
                }

                var todayRedemptions = await _dbContext.BreakfastRedemptions
                    .Where(r => r.ReservationId == reservationId && r.BusinessDate.Date == busDate)
                    .ToListAsync();

                int alreadyClaimed = todayRedemptions.Sum(r => r.CoversRedeemed);
                // Night Audit is authoritative. Do not recalculate eligibility
                // from mutable reservation adults/discount/rate data after the
                // snapshot has been published.
                int maxDailyCovers = Math.Max(1, auditedBreakfast.MaxCoversAllowed);
                int remaining = Math.Max(0, maxDailyCovers - alreadyClaimed);

                if (covers > remaining)
                {
                    throw new InvalidOperationException(
                        $"Cannot redeem {covers} breakfast cover(s). Only {remaining} remaining today for room {reservation.RoomNumber}.");
                }

                var opId = $"redempt_{reservationId}_{busDate:yyyyMMdd}_{order.Id}";
                var existingRedemption = await _dbContext.BreakfastRedemptions
                    .FirstOrDefaultAsync(r => r.PosOrderId == order.Id || r.OperationId == opId);

                if (existingRedemption == null)
                {
                    var redemption = new LocalBreakfastRedemption
                    {
                        Id = Guid.NewGuid().ToString(),
                        PropertyId = order.PropertyId,
                        ReservationId = reservationId,
                        RoomNumber = reservation.RoomNumber ?? "",
                        BusinessDate = busDate,
                        CoversRedeemed = covers,
                        PosOrderId = order.Id,
                        Method = "POS_TICKET",
                        ServerStaffId = userId,
                        OperationId = opId,
                        CreatedAt = DateTime.UtcNow
                    };

                    _dbContext.BreakfastRedemptions.Add(redemption);
                    order.FolioId = folioId ?? reservation.Folio?.Id;
                    order.ReservationId = reservationId;

                    AppendSyncEvent("BREAKFAST_REDEMPTION", redemption.Id, "BREAKFAST_REDEEMED", redemption, deviceId, order.OutletId, order.SessionId, userId);
                }
                else
                {
                    order.FolioId = folioId ?? reservation.Folio?.Id;
                    order.ReservationId = reservationId;
                }
            }
        }
        // ─────────────────────────────────────────────────────────────────────────────

        object paymentEvent = payment;
        if (string.Equals(method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(complimentaryJson) && !(reference?.StartsWith("BREAKFAST_ENTITLEMENT", StringComparison.OrdinalIgnoreCase) ?? false))
        {
            var paymentPayload = JsonSerializer.Deserialize<Dictionary<string, object?>>(JsonSerializer.Serialize(payment)) ?? new Dictionary<string, object?>();
            paymentPayload["complimentary"] = JsonSerializer.Deserialize<JsonElement>(complimentaryJson);
            paymentEvent = paymentPayload;
        }
        AppendSyncEvent("POS_PAYMENT", payment.Id, requiresStaffPayLaterApproval ? "PAYMENT_PENDING_APPROVAL" : "PAYMENT_RECORDED", paymentEvent, deviceId, order.OutletId, order.SessionId, userId);

        // A staff pay-later complimentary payment is only a pending request;
        // it must not close the check until an authorized reviewer approves it.
        if (!requiresStaffPayLaterApproval && !string.IsNullOrEmpty(checkId))
        {
            var check = await _dbContext.PosChecks.FirstOrDefaultAsync(c => c.Id == checkId);
            if (check != null)
            {
                var checkPaymentAmounts = await _dbContext.PosPayments
                    .Where(p => p.CheckId == checkId && p.Status == "CONFIRMED")
                    .Select(p => p.Amount)
                    .ToListAsync();
                var checkPayments = checkPaymentAmounts.Sum();
                if (checkPayments + amount >= check.Total)
                {
                    check.Status = "PAID";
                    AppendSyncEvent("POS_CHECK", check.Id, "CHECK_PAID", new { status = "PAID" }, deviceId, order.OutletId, order.SessionId, userId);
                }
            }
        }

        var orderPaymentAmounts = await _dbContext.PosPayments
            .Where(p => p.OrderId == orderId && p.Status == "CONFIRMED")
            .Select(p => p.Amount)
            .ToListAsync();
        var orderPayments = orderPaymentAmounts.Sum();
        if (!requiresStaffPayLaterApproval && orderPayments >= order.Total)
        {
            await CommitLocalSaleAsync(order, userId, deviceId, authorizerId);
            order.Status = "COMPLETED";
            order.PaymentStatus = "PAID";
            order.UpdatedAt = DateTime.UtcNow;
            AppendSyncEvent("POS_ORDER", order.Id, "ORDER_COMPLETED", new { status = "COMPLETED" }, deviceId, order.OutletId, order.SessionId, userId);
        }

        await _dbContext.SaveChangesAsync();
        return payment;
    }

    private async Task CommitLocalSaleAsync(LocalPosOrder order, string userId, string deviceId, string? authorizerId)
    {
        if (await _dbContext.StockTransactions.AnyAsync(t => t.ReferenceId == order.Id && t.Source == "SALE")) return;
        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == order.PropertyId);
        if (string.Equals(property?.FnbInventoryControlMode, "SALE_ONLY", StringComparison.OrdinalIgnoreCase)) return;
        var outletWarehouseId = await _dbContext.PosOutlets
            .Where(o => o.Id == order.OutletId)
            .Select(o => o.WarehouseId)
            .FirstOrDefaultAsync();
        if (string.IsNullOrWhiteSpace(outletWarehouseId))
            throw new Exception("POS outlet has no stock warehouse configured. Sync the outlet setup before completing this sale.");

        var productIds = order.Items.Where(i => !string.IsNullOrWhiteSpace(i.ProductId)).Select(i => i.ProductId!).Distinct().ToList();
        var products = await _dbContext.PosProducts.Where(p => productIds.Contains(p.Id)).ToListAsync();
        var categoryIds = products.Select(p => p.CategoryId).Where(id => !string.IsNullOrWhiteSpace(id)).Distinct().ToList();
        var categoryStations = await _dbContext.ProductCategories
            .Where(c => categoryIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, c => c.ProductionStation);
        var requirements = new Dictionary<string, (decimal Quantity, bool CentralKitchen)>();
        void AddRequirement(string stockItemId, decimal quantity, bool centralKitchen)
        {
            requirements.TryGetValue(stockItemId, out var current);
            requirements[stockItemId] = (current.Quantity + quantity, current.CentralKitchen || centralKitchen);
        }
        bool ProductUsesKitchen(LocalPosProduct? product)
        {
            var station = product?.ProductionStation;
            if (string.IsNullOrWhiteSpace(station) && product != null && categoryStations.TryGetValue(product.CategoryId, out var categoryStation))
                station = categoryStation;
            return string.Equals(station ?? "KITCHEN", "KITCHEN", StringComparison.OrdinalIgnoreCase);
        }

        var stockItemCache = new Dictionary<string, LocalStockItem>();
        async Task<LocalStockItem> GetStockItemForConversionAsync(string stockItemId)
        {
            if (stockItemCache.TryGetValue(stockItemId, out var cached)) return cached;
            var item = await _dbContext.StockItems.FirstOrDefaultAsync(s => s.Id == stockItemId && s.PropertyId == order.PropertyId)
                ?? throw new Exception($"Inventory mapping is missing for stock item {stockItemId}");
            stockItemCache[stockItemId] = item;
            return item;
        }
        async Task<decimal> ConvertToBaseQuantityAsync(string stockItemId, decimal quantity, string? issueUnit)
        {
            if (quantity <= 0) return quantity;
            var item = await GetStockItemForConversionAsync(stockItemId);
            var requestedUnit = (issueUnit ?? string.Empty).Trim().ToUpperInvariant();
            var baseUnit = (item.BaseUnit ?? string.Empty).Trim().ToUpperInvariant();
            if (string.IsNullOrWhiteSpace(requestedUnit) || string.IsNullOrWhiteSpace(baseUnit) || requestedUnit == baseUnit)
                return quantity;
            if (new[] { "UNIT", "EACH", "PIECE" }.Contains(requestedUnit) && new[] { "UNIT", "EACH", "PIECE" }.Contains(baseUnit))
                return quantity;

            List<LocalStockUnit>? units = null;
            if (!string.IsNullOrWhiteSpace(item.StockUnitsJson))
            {
                try
                {
                    units = JsonSerializer.Deserialize<List<LocalStockUnit>>(
                        item.StockUnitsJson,
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                }
                catch (JsonException) { units = null; }
            }
            var conversion = units?.FirstOrDefault(u => string.Equals((u.Unit ?? string.Empty).Trim(), requestedUnit, StringComparison.OrdinalIgnoreCase));
            var multiplier = 0m;
            if (conversion != null)
            {
                if (conversion.UnitsInBase.ValueKind == JsonValueKind.Number)
                    conversion.UnitsInBase.TryGetDecimal(out multiplier);
                else if (conversion.UnitsInBase.ValueKind == JsonValueKind.String)
                    decimal.TryParse(conversion.UnitsInBase.GetString(), out multiplier);
            }
            if (conversion == null || multiplier <= 0)
                throw new Exception($"Offline unit conversion is missing for {item.Name}: {requestedUnit} to {baseUnit}. Sync inventory setup before completing this sale.");
            return quantity * multiplier;
        }
        foreach (var orderItem in order.Items)
        {
            var product = products.FirstOrDefault(p => p.Id == orderItem.ProductId);
            if (product?.InventoryMode == "STOCK")
            {
                var ingredients = await _dbContext.RecipeIngredients.Where(i => i.ProductId == product.Id).ToListAsync();
                if (ingredients.Count == 0)
                {
                    throw new Exception($"Item {product.Name} has inventory mode STOCK but no active recipe.");
                }
                else
                {
                    foreach (var ingredient in ingredients)
                    {
                        var baseQuantity = await ConvertToBaseQuantityAsync(ingredient.StockItemId, ingredient.Quantity, ingredient.UnitOfMeasure);
                        AddRequirement(ingredient.StockItemId, baseQuantity * orderItem.Quantity, ProductUsesKitchen(product));
                    }
                }
            }
            foreach (var modifier in orderItem.Modifiers)
            {
                if (!string.IsNullOrWhiteSpace(modifier.StockItemId) && modifier.Quantity > 0)
                {
                    var baseQuantity = await ConvertToBaseQuantityAsync(modifier.StockItemId, modifier.Quantity, modifier.UnitOfMeasure);
                    AddRequirement(modifier.StockItemId, baseQuantity * orderItem.Quantity, ProductUsesKitchen(product));
                }
            }
        }

        var templateItems = await _dbContext.StockItems
            .Where(s => requirements.Keys.Contains(s.Id) && s.PropertyId == order.PropertyId)
            .ToListAsync();
        var kitchenWarehouseId = !string.IsNullOrWhiteSpace(property?.KitchenServiceOutletId)
            ? await _dbContext.PosOutlets.Where(o => o.Id == property.KitchenServiceOutletId).Select(o => o.WarehouseId).FirstOrDefaultAsync()
            : null;
        if (requirements.Values.Any(entry => entry.CentralKitchen) && string.IsNullOrWhiteSpace(kitchenWarehouseId))
            throw new Exception("Kitchen-serving outlet is not configured for this property. POS kitchen stock cannot be consumed safely.");
        var targetWarehouseIds = new[] { outletWarehouseId, kitchenWarehouseId }.Where(id => !string.IsNullOrWhiteSpace(id)).Distinct().ToList();
        var outletItems = await _dbContext.StockItems
            .Where(s => s.PropertyId == order.PropertyId && s.WarehouseId != null && targetWarehouseIds.Contains(s.WarehouseId) && s.IsActive)
            .ToListAsync();
        var resolvedRequirements = new Dictionary<string, decimal>();
        foreach (var entry in requirements)
        {
            var template = templateItems.FirstOrDefault(item => item.Id == entry.Key);
            if (template == null) throw new Exception($"Inventory mapping is missing for stock item {entry.Key}");
            var targetWarehouseId = entry.Value.CentralKitchen ? kitchenWarehouseId : outletWarehouseId;
            var target = outletItems.FirstOrDefault(item =>
                item.WarehouseId == targetWarehouseId &&
                ((!string.IsNullOrWhiteSpace(template.Barcode) && item.Barcode == template.Barcode)
                || (!string.IsNullOrWhiteSpace(template.Sku) && item.Sku == template.Sku)
                || string.Equals(item.Name.Trim(), template.Name.Trim(), StringComparison.OrdinalIgnoreCase)));
            if (target == null)
                throw new Exception($"{template.Name} is not provisioned in the {(entry.Value.CentralKitchen ? "kitchen-serving" : "outlet")} stock warehouse.");
            resolvedRequirements[target.Id] = resolvedRequirements.GetValueOrDefault(target.Id) + entry.Value.Quantity;
        }
        foreach (var entry in resolvedRequirements)
        {
            var stock = await _dbContext.StockItems.FindAsync(entry.Key);
            if (stock == null || !stock.IsActive) throw new Exception("Inventory item is unavailable");
            if (stock.QuantityOnHand < entry.Value && string.IsNullOrWhiteSpace(authorizerId))
                throw new Exception($"Insufficient stock for {stock.Name}. Manager approval is required to continue.");
            var before = stock.QuantityOnHand;
            stock.QuantityOnHand -= entry.Value;
            _dbContext.StockTransactions.Add(new LocalStockTransaction
            {
                Id = Guid.NewGuid().ToString(), PropertyId = order.PropertyId, StockItemId = stock.Id,
                TransactionType = "SALE", Source = "SALE", Quantity = -entry.Value, UnitCost = stock.CostPrice,
                TotalValue = -entry.Value * stock.CostPrice, ReferenceId = order.Id,
                OperationId = $"op_sale_{deviceId}_{order.Id}_{stock.Id}", UserId = userId,
                Notes = before < entry.Value ? $"NEGATIVE STOCK AUTHORIZED BY {authorizerId}" : null,
                BusinessDate = order.BusinessDate
            });
        }
    }

    private async Task RestoreLocalSaleAsync(LocalPosOrder order, string userId, string deviceId, string operationId)
    {
        var sales = await _dbContext.StockTransactions.Where(t => t.ReferenceId == order.Id && t.Source == "SALE").ToListAsync();
        foreach (var sale in sales)
        {
            var reversalId = $"{operationId}_{sale.StockItemId}";
            if (await _dbContext.StockTransactions.AnyAsync(t => t.OperationId == reversalId)) continue;
            var stock = await _dbContext.StockItems.FindAsync(sale.StockItemId);
            if (stock == null) continue;
            var quantity = Math.Abs(sale.Quantity);
            var before = stock.QuantityOnHand;
            stock.QuantityOnHand += quantity;
            _dbContext.StockTransactions.Add(new LocalStockTransaction
            {
                Id = Guid.NewGuid().ToString(), PropertyId = order.PropertyId, StockItemId = stock.Id,
                TransactionType = "RESTORE", Source = "POS_VOID", Quantity = quantity, UnitCost = stock.CostPrice,
                TotalValue = quantity * stock.CostPrice, ReferenceId = order.Id, OperationId = reversalId,
                UserId = userId, Notes = "Stock restored for cancelled or voided order", BusinessDate = order.BusinessDate
            });
        }
    }

    public async Task<LocalPosSettlement> SettleSessionAsync(string sessionId, decimal actualCash, string operatorId, string? authorizerId, string deviceId)
    {
        var session = await _dbContext.PosSessions.FindAsync(sessionId);
        if (session == null) throw new Exception("Session not found");
        await AssertNightAuditAllowsAsync(session.PropertyId, session.BusinessDate);
        if (session.Status == "CLOSED" || session.Status == "SETTLED") throw new Exception("Session is already closed or settled");

        // BLOCKER: all orders on this session must be settled or voided first
        var pendingOrders = await GetPendingOrdersForSessionAsync(sessionId);
        if (pendingOrders.Count > 0)
            throw new InvalidOperationException(
                $"You have {pendingOrders.Count} open order(s) that must be settled or voided before your shift can be closed.");

        // Pending, failed, or conflicted sync events must not prevent a
        // cashier from declaring and submitting a locally complete shift.
        // The local ledger and cash declaration are preserved; cloud sync
        // reconciles the events and Night Audit reviews any exception.

        var operatorStaff = await _dbContext.Staff.FirstOrDefaultAsync(staff => staff.Id == operatorId);
        var operatorRole = operatorStaff?.Role ?? string.Empty;
        var isNightAuditor = operatorRole.Contains("NIGHT_AUDITOR", StringComparison.OrdinalIgnoreCase)
            || operatorRole.Contains("NIGHT AUDITOR", StringComparison.OrdinalIgnoreCase)
            || operatorRole.Contains("NIGHT AUDIT", StringComparison.OrdinalIgnoreCase);
        if (isNightAuditor)
        {
            throw new UnauthorizedAccessException(
                "Night Auditors cannot close POS shifts. The cashier must submit the shift; Night Audit can review and approve it.");
        }
        var privileged = operatorRole.Contains("MANAGER", StringComparison.OrdinalIgnoreCase)
            || operatorRole.Contains("FINANCE", StringComparison.OrdinalIgnoreCase)
            || operatorRole.Contains("ADMIN", StringComparison.OrdinalIgnoreCase);
        if (!privileged && !string.Equals(session.UserId, operatorId, StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("Only the POS cashier who opened this shift can close and submit it.");
        }

        var details = await GetSessionSettlementDetailsAsync(sessionId);

        // A cashier may submit a declared variance. Independent review and
        // approval belong to the General Cashier/Night Audit workflow after
        // submission; do not require the reviewer to be present at the POS.

        string operationId = $"op_settle_{deviceId}_{DateTime.UtcNow.Ticks}";

        var settlement = new LocalPosSettlement
        {
            Id = Guid.NewGuid().ToString(),
            SessionId = sessionId,
            PropertyId = session.PropertyId,
            OutletId = session.OutletId,
            DeviceId = deviceId,
            OperatorId = operatorId,
            SessionOwnerId = session.UserId,
            BusinessDate = session.OpenedAt.Date, // Binds business date to the session's exact open date for local audit accuracy
            ExpectedCash = details.ExpectedCash,
            ActualCash = actualCash,
            Variance = actualCash - details.ExpectedCash,
            AuthorizerId = authorizerId,
            SettledAt = DateTime.UtcNow,
            Status = session.BankType == "SERVER" ? "PENDING_HANDOVER" : "SETTLED",
            OperationId = operationId
        };

        _dbContext.PosSettlements.Add(settlement);

        // Record the actual settlement as a movement for immutable ledger
        var prop = await _dbContext.Properties.FindAsync(session.PropertyId);
        string currency = prop?.Currency ?? "NGN";

        var movement = new LocalPosCashMovement
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = session.PropertyId,
            PosSessionId = sessionId,
            DeviceId = deviceId,
            UserId = operatorId,
            Amount = actualCash,
            Currency = currency,
            Type = "SETTLED_ACTUAL",
            ReasonCode = "SETTLEMENT",
            OperationId = $"op_cashmvt_settle_{deviceId}_{DateTime.UtcNow.Ticks}",
            AuthorizedBy = authorizerId,
            CreatedAt = DateTime.UtcNow,
            BusinessDate = session.OpenedAt.Date
        };
        _dbContext.PosCashMovements.Add(movement);

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = movement.OperationId,
            EntityType = "POS_CASH_MOVEMENT",
            EntityId = movement.Id,
            OperationType = "POS_CASH_MOVEMENT",
            PayloadJson = JsonSerializer.Serialize(movement),
            UserId = operatorId,
            DeviceId = deviceId,
            SessionId = sessionId,
            OperatorId = operatorId,
            OutletId = session.OutletId,
            TerminalId = deviceId
        });

        if (settlement.Variance != 0)
        {
            var varMovement = new LocalPosCashMovement
            {
                Id = Guid.NewGuid().ToString(),
                PropertyId = session.PropertyId,
                PosSessionId = sessionId,
                DeviceId = deviceId,
                UserId = operatorId,
                Amount = settlement.Variance,
                Currency = currency,
                Type = "VARIANCE",
                ReasonCode = "SETTLEMENT_VARIANCE",
                OperationId = $"op_cashmvt_var_{deviceId}_{DateTime.UtcNow.Ticks}",
                AuthorizedBy = authorizerId,
                CreatedAt = DateTime.UtcNow,
                BusinessDate = session.OpenedAt.Date
            };
            _dbContext.PosCashMovements.Add(varMovement);

            _dbContext.SyncEvents.Add(new LocalSyncEvent
            {
                OperationId = varMovement.OperationId,
                EntityType = "POS_CASH_MOVEMENT",
                EntityId = varMovement.Id,
                OperationType = "POS_CASH_MOVEMENT",
                PayloadJson = JsonSerializer.Serialize(varMovement),
                UserId = operatorId,
                DeviceId = deviceId,
                SessionId = sessionId,
                OperatorId = operatorId,
                OutletId = session.OutletId,
                TerminalId = deviceId
            });
        }

        session.Status = "CLOSED";
        session.ControlStatus = "SUBMITTED";
        session.VarianceStatus = settlement.Variance != 0 ? "OPEN" : null;
        var closedAt = DateTime.UtcNow;
        session.SubmittedAt = closedAt;
        session.SubmittedBy = operatorId;
        session.ClosedAt = closedAt;
        session.UpdatedAt = session.ClosedAt.Value;
        session.Version++;

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = operationId,
            EntityType = "POS_SETTLEMENT",
            EntityId = settlement.Id,
            OperationType = "POS_SETTLEMENT",
            PayloadJson = JsonSerializer.Serialize(settlement),
            UserId = operatorId,
            DeviceId = deviceId,
            SessionId = sessionId,
            OperatorId = operatorId,
            OutletId = session.OutletId,
            TerminalId = deviceId
        });

        // Also sync the session close
        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = $"op_session_close_{sessionId}_{DateTime.UtcNow.Ticks}",
            EntityType = "POS_SESSION",
            EntityId = session.Id,
            OperationType = "POS_SESSION_UPDATED",
            // Carry the settlement evidence on the lifecycle event as well as
            // the dedicated POS_SETTLEMENT event. Offline events can arrive
            // independently; the server must never accept a submitted shift
            // without enough evidence to persist the cashier declaration.
            PayloadJson = JsonSerializer.Serialize(new
            {
                Status = session.Status,
                ControlStatus = session.ControlStatus,
                VarianceStatus = session.VarianceStatus,
                SubmittedAt = session.SubmittedAt,
                SubmittedBy = session.SubmittedBy,
                ClosedAt = session.ClosedAt,
                SettlementId = settlement.Id,
                SettlementOperationId = settlement.OperationId,
                ExpectedCash = settlement.ExpectedCash,
                ActualCash = settlement.ActualCash,
                Variance = settlement.Variance,
                SettledAt = settlement.SettledAt,
                SettlementStatus = settlement.Status,
                AuthorizerId = settlement.AuthorizerId,
                SessionOwnerId = settlement.SessionOwnerId
            }),
            UserId = operatorId,
            DeviceId = deviceId,
            SessionId = sessionId,
            OperatorId = operatorId,
            OutletId = session.OutletId,
            TerminalId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return settlement;
    }

    public async Task<LocalCashAccount> EnsureCashAccountAsync(string propertyId, string accountType, string name, string? referenceId = null)
    {
        string accountId = referenceId != null ? $"{accountType}_{referenceId}" : $"{accountType}_MAIN";
        var account = await _dbContext.CashAccounts.FindAsync(accountId);
        
        if (account == null)
        {
            account = new LocalCashAccount
            {
                Id = accountId,
                PropertyId = propertyId,
                Name = name,
                Type = accountType,
                OwnerId = referenceId,
                Balance = 0,
                IsActive = true
            };
            _dbContext.CashAccounts.Add(account);
            AppendSyncEvent(
                entityType: "CASH_ACCOUNT",
                entityId: accountId,
                operationType: "CREATE",
                payload: account,
                terminalId: null, // Global to property usually
                sessionId: null,
                outletId: null,
                operatorId: null
            );
            await _dbContext.SaveChangesAsync();
        }
        return account;
    }



    public async Task<(decimal ExpectedCash, decimal Variance, decimal OpeningFloat, decimal CashSales, decimal CardSales, decimal BankTransferSales, decimal RoomChargeSales, decimal OtherSales, decimal TotalSales, decimal CashIn, decimal CashDrops, decimal PaidOuts, decimal TransfersOut, decimal CashRefunds)> GetSessionSettlementDetailsAsync(string sessionId)
    {
        var session = await _dbContext.PosSessions.FindAsync(sessionId);
        if (session == null) throw new Exception("Session not found");

        var movements = await _dbContext.PosCashMovements
            .Where(m => m.PosSessionId == sessionId)
            .ToListAsync();

        // Do not embed a correlated PosOrders.Any() inside the payment
        // predicate. The SQLite provider used by the offline terminal can
        // attempt to evaluate that expression as a LINQ parameter and fail
        // when the cashier submits the shift. Resolve the small order-id set
        // first, then filter the materialized payment rows locally.
        var sessionOrderIds = (await _dbContext.PosOrders
            .Where(o => o.SessionId == sessionId)
            .Select(o => o.Id)
            .ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var payments = (await _dbContext.PosPayments
            .Where(p => p.Status == "COMPLETED" || p.Status == "CONFIRMED")
            .ToListAsync())
            .Where(p => sessionOrderIds.Contains(p.OrderId))
            .ToList();

        decimal openingFloat = movements.Where(m => m.Type == "OPENING_FLOAT").Sum(m => m.Amount);
        
        // Sales breakdown
        decimal cashSales = payments.Where(p => p.Method == PosConstants.PaymentMethods.Cash).Sum(p => p.Amount);
        decimal cardSales = payments.Where(p => p.Method == PosConstants.PaymentMethods.Card || p.Method == "CARD_OFFLINE").Sum(p => p.Amount);
        decimal bankTransferSales = payments.Where(p => p.Method == PosConstants.PaymentMethods.BankTransfer).Sum(p => p.Amount);
        decimal roomChargeSales = payments.Where(p => p.Method == PosConstants.PaymentMethods.RoomCharge).Sum(p => p.Amount);
        decimal complimentarySales = payments.Where(p => string.Equals(p.Method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount);
        decimal otherSales = payments.Where(p => p.Method != PosConstants.PaymentMethods.Cash && p.Method != PosConstants.PaymentMethods.Card && p.Method != "CARD_OFFLINE" && p.Method != PosConstants.PaymentMethods.BankTransfer && p.Method != PosConstants.PaymentMethods.RoomCharge && !string.Equals(p.Method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount);
        decimal totalSales = payments.Where(p => !string.Equals(p.Method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount);

        decimal cashIn = movements.Where(m => m.Type == "CASH_IN" || m.Type == "CASH_TRANSFER_IN").Sum(m => m.Amount);
        decimal cashDrops = movements.Where(m => m.Type == "CASH_DROP").Sum(m => m.Amount);
        decimal paidOuts = movements.Where(m => m.Type == "PAID_OUT").Sum(m => m.Amount);
        decimal transfersOut = movements.Where(m => m.Type == "CASH_TRANSFER_OUT").Sum(m => m.Amount);
        decimal refunds = movements.Where(m => m.Type == "REFUND_CASH").Sum(m => m.Amount);

        decimal expectedCash = openingFloat + cashSales + cashIn - cashDrops - paidOuts - transfersOut - refunds;

        return (
            expectedCash,
            0,
            openingFloat,
            cashSales,
            cardSales,
            bankTransferSales,
            roomChargeSales,
            otherSales,
            totalSales,
            cashIn,
            cashDrops,
            paidOuts,
            transfersOut,
            refunds
        );
    }

    public async Task<List<LocalPosCashMovement>> GetCashMovementsAsync(string sessionId)
    {
        return await _dbContext.PosCashMovements
            .Where(m => m.PosSessionId == sessionId)
            .OrderByDescending(m => m.CreatedAt)
            .ToListAsync();
    }

    /// <summary>
    /// Voids every item on the order and closes it as VOIDED.
    /// <paramref name="requiresAuthorizer"/> — pass <c>true</c> for kitchen orders (authorizerId must be a supervisor);
    /// pass <c>false</c> for all-bar orders where the waiter can self-authorise.
    /// </summary>
    public async Task<LocalPosOrder> VoidWholeOrderAsync(
        string orderId, string reason, string authorizerId,
        string userId, string deviceId, bool requiresAuthorizer = true)
    {
        var order = await _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new Exception("Order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(order.SessionId);

        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 5)
            throw new InvalidOperationException("A descriptive void reason is required.");

        if (order.Status == "VOIDED" || order.Status == "CANCELLED")
            throw new Exception("Order is already voided or cancelled.");

        if (order.Status == "COMPLETED" || order.Status == "CLOSED")
            throw new InvalidOperationException("A completed order cannot be voided. Use the refund or payment-correction flow.");

        var unsettledPayments = order.Payments
            .Where(payment => payment.Amount > 0
                && !new[] { "REFUNDED", "CANCELLED", "VOIDED" }.Contains(payment.Status.Trim().ToUpperInvariant()))
            .ToList();
        if (unsettledPayments.Count > 0)
            throw new InvalidOperationException("This order has a recorded or pending payment. Process the refund or payment correction before voiding the order.");

        // Keep the local inventory ledger correct immediately. The same
        // operation ID makes this reversal safe if the terminal retries or
        // the cloud later replays the corresponding void events.
        await RestoreLocalSaleAsync(order, userId, deviceId, $"op_restore_void_{deviceId}_{order.Id}");

        var noticeBatchId = $"VOID_NOTICE:{order.Id}:{Guid.NewGuid():N}";

        // Capture only the lines changed by this operation. Existing voided
        // lines must not be printed again when a partially voided order is
        // later voided in full.
        var newlyVoidedItems = order.Items.Where(i => string.IsNullOrEmpty(i.VoidReason)).ToList();
        foreach (var item in newlyVoidedItems)
        {
            string operationId = $"op_void_{deviceId}_{Guid.NewGuid():N}";
            var posVoid = new LocalPosVoid
            {
                Id = Guid.NewGuid().ToString(),
                OrderId = orderId,
                OrderItemId = item.Id,
                Reason = reason,
                AuthorizerId = authorizerId,
                OperationId = operationId,
                BusinessDate = order.BusinessDate,
                DeviceId = deviceId,
                CreatedAt = DateTime.UtcNow
            };
            _dbContext.PosVoids.Add(posVoid);

            item.VoidReason = reason;
            item.Subtotal = 0;
            item.Total = 0;
            item.TaxAmount = 0;
            item.UnitPrice = 0;

            AppendSyncEvent("POS_VOID", posVoid.Id, "CREATE", posVoid,
                deviceId, order.OutletId, order.SessionId, userId);
        }

        await QueueVoidPrintJobsAsync(order, newlyVoidedItems,
            noticeBatchId, reason, authorizerId);

        // Zero the order totals
        order.Subtotal = 0;
        order.TaxAmount = 0;
        order.Total = 0;
        order.Status = "VOIDED";
        order.Notes = string.IsNullOrEmpty(order.Notes)
            ? $"Voided: {reason}"
            : $"{order.Notes}\nVoided: {reason}";
        order.UpdatedAt = DateTime.UtcNow;

        // Append order status sync event
        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_UPDATED",
            new { status = "VOIDED", notes = order.Notes, updatedAt = order.UpdatedAt },
            deviceId, order.OutletId, order.SessionId, userId);

        // Release table lock if applicable
        var table = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == order.Id);
        if (table != null)
        {
            table.CurrentOrderId = null;
            table.UpdatedAt = DateTime.UtcNow;
        }

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return order;
    }

    private async Task QueueVoidPrintJobsAsync(
        LocalPosOrder order,
        IEnumerable<LocalPosOrderItem> voidedItems,
        string noticeBatchId,
        string reason,
        string? authorizerId)
    {
        var items = voidedItems
            // Only items attached to a KOT reached a production station. A
            // direct/non-production item may have a sent timestamp but must
            // not generate a misleading kitchen notice.
            .Where(item => !string.IsNullOrWhiteSpace(item.KotId))
            .ToList();
        if (items.Count == 0) return;

        var kotIds = items.Where(item => !string.IsNullOrWhiteSpace(item.KotId))
            .Select(item => item.KotId!).Distinct().ToList();
        var kots = await _dbContext.PosKots.Where(kot => kotIds.Contains(kot.Id))
            .ToDictionaryAsync(kot => kot.Id);

        foreach (var group in items.GroupBy(item =>
            !string.IsNullOrWhiteSpace(item.KotId) && kots.TryGetValue(item.KotId!, out var kot)
                && !string.IsNullOrWhiteSpace(kot.ProductionStation)
                    ? kot.ProductionStation.Trim().ToUpperInvariant() : "KITCHEN"))
        {
            var station = group.Key == "BAR" ? "BAR" : "KITCHEN";
            if (await _dbContext.PosVoidPrintJobs.AnyAsync(job =>
                job.NoticeBatchId == noticeBatchId && job.Station == station)) continue;

            _dbContext.PosVoidPrintJobs.Add(new LocalPosVoidPrintJob
            {
                Id = Guid.NewGuid().ToString(),
                OrderId = order.Id,
                NoticeBatchId = noticeBatchId,
                Station = station,
                OrderNumber = order.OrderNumber,
                TableNumber = order.TableNumber,
                ServerName = order.ServerStaffId,
                Reason = reason,
                AuthorizerId = authorizerId,
                ItemsJson = JsonSerializer.Serialize(group.Select(item =>
                    new VoidNoticeItem(item.ProductName, item.Quantity)).ToList()),
                BusinessDate = order.BusinessDate,
                PrintStatus = "QUEUED",
                CreatedAt = DateTime.UtcNow
            });
        }
    }

    public async Task<LocalPosVoid> AuthorizeVoidAsync(string orderId, string orderItemId, string reason, string authorizerId, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new Exception("Order not found");
        if (order != null) await AssertNightAuditAllowsAsync(order.PropertyId);
        var item = order.Items.FirstOrDefault(i => i.Id == orderItemId);
        if (item == null) throw new Exception("Order item not found");
        if (!string.IsNullOrWhiteSpace(item.VoidReason)) throw new Exception("Order item is already voided");

        string operationId = $"op_void_{deviceId}_{Guid.NewGuid():N}";
        
        var posVoid = new LocalPosVoid
        {
            Id = Guid.NewGuid().ToString(),
            OrderId = orderId,
            OrderItemId = orderItemId,
            Reason = reason,
            AuthorizerId = authorizerId,
            OperationId = operationId,
            BusinessDate = order.BusinessDate,
            DeviceId = deviceId,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosVoids.Add(posVoid);

        item.VoidReason = reason;
        item.Subtotal = 0;
        item.Total = 0;
        item.TaxAmount = 0;
        item.UnitPrice = 0;
        order.Subtotal = order.Items.Sum(i => i.Subtotal);
        order.TaxAmount = order.Items.Sum(i => i.TaxAmount);
        order.Total = order.Items.Sum(i => i.Total) + order.RoomServiceFee;
        order.UpdatedAt = DateTime.UtcNow;

        // Auto-void the whole order if every item is now voided
        bool allItemsVoided = order.Items.All(i => !string.IsNullOrEmpty(i.VoidReason));
        if (allItemsVoided && order.Status != "VOIDED" && order.Status != "CANCELLED")
        {
            order.Status = "VOIDED";
            order.Subtotal = 0;
            order.TaxAmount = 0;
            order.Total = 0;
            order.Notes = string.IsNullOrEmpty(order.Notes)
                ? $"Auto-voided: all items voided"
                : $"{order.Notes}\nAuto-voided: all items voided";

            // Release table lock
            var table = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == order.Id);
            if (table != null)
            {
                table.CurrentOrderId = null;
                table.UpdatedAt = DateTime.UtcNow;
            }

            // Emit order-level sync event
            AppendSyncEvent("POS_ORDER", order.Id, "ORDER_UPDATED",
                new { status = "VOIDED", notes = order.Notes, updatedAt = order.UpdatedAt },
                deviceId, order.OutletId, order.SessionId, userId);
        }

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = operationId,
            EntityType = "POS_VOID",
            EntityId = posVoid.Id,
            OperationType = "CREATE",
            PayloadJson = JsonSerializer.Serialize(posVoid),
            UserId = userId,
            DeviceId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return posVoid;
    }

    public async Task<LocalPosPayment> RecordRefundAsync(string orderId, decimal amount, string method, string authorizerId, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders.FindAsync(orderId);
        if (order == null) throw new Exception("Order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(order.SessionId);
        string operationId = $"op_refund_{deviceId}_{DateTime.UtcNow.Ticks}";
        
        var payment = new LocalPosPayment
        {
            Id = Guid.NewGuid().ToString(),
            OrderId = orderId,
            Method = method,
            Status = "PENDING_APPROVAL",
            Amount = -amount, // Negative for refund
            OperationId = operationId,
            BusinessDate = order.BusinessDate,
            DeviceId = deviceId,
            PaidAt = DateTime.UtcNow
        };

        _dbContext.PosPayments.Add(payment);

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = operationId,
            EntityType = "POS_PAYMENT",
            EntityId = payment.Id,
            OperationType = "REFUND_REQUESTED",
            PayloadJson = JsonSerializer.Serialize(payment),
            UserId = userId,
            DeviceId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return payment;
    }

    public async Task<LocalPosCashMovement> RecordCashMovementAsync(string propertyId, string sessionId, decimal amount, string type, string reasonCode, string? notes, string? receiptReference, string? managerId, string? managerPin, string userId, string deviceId, string sourceAccountId = "", string destinationAccountId = "")
    {
        string operationId = $"op_cashmvt_{deviceId}_{DateTime.UtcNow.Ticks}";
        
        var prop = await _dbContext.Properties.FindAsync(propertyId);
        await AssertPosSessionOpenAsync(sessionId);
        await AssertNightAuditAllowsAsync(propertyId);
        string currency = prop?.Currency ?? "NGN";

        // Optional Manager Override if explicitly requested
        string? authorizerId = null;
        if (!string.IsNullOrEmpty(managerPin) && !string.IsNullOrEmpty(managerId))
        {
            var manager = await AuthorizeManagerOverrideAsync(managerId, managerPin, propertyId);
            if (manager == null) throw new UnauthorizedAccessException("Invalid manager PIN or insufficient permissions");
            authorizerId = manager.Id;
        }
        else if (type == PosConstants.CashMovementTypes.Payout || type == PosConstants.CashMovementTypes.Drop)
        {
            // Cash payouts/drops require manager authorization
            throw new UnauthorizedAccessException("Manager authorization is required for this cash movement.");
        }

        var movement = new LocalPosCashMovement
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            PosSessionId = sessionId,
            DeviceId = deviceId,
            UserId = userId,
            Amount = amount,
            Currency = currency,
            Type = type,
            SourceAccountId = sourceAccountId,
            DestinationAccountId = destinationAccountId,
            ReasonCode = reasonCode,
            Notes = notes,
            ReceiptReference = receiptReference,
            OperationId = operationId,
            AuthorizedBy = authorizerId,
            BusinessDate = prop?.BusinessDate.Date ?? DateTime.UtcNow.Date,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosCashMovements.Add(movement);
        
        if (authorizerId != null)
        {
            LogOverrideAudit(
                propertyId: propertyId,
                operatorStaffId: userId,
                managerStaffId: authorizerId,
                action: $"CASH_MOVEMENT_{type.ToUpper()}",
                entityType: "PosCashMovement",
                entityId: movement.Id,
                reason: notes ?? reasonCode,
                amount: amount,
                metadata: receiptReference
            );
        }

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = operationId,
            EntityType = "POS_CASH_MOVEMENT",
            EntityId = movement.Id,
            OperationType = "POS_CASH_MOVEMENT",
            PayloadJson = JsonSerializer.Serialize(movement),
            UserId = userId,
            DeviceId = deviceId,
            SessionId = sessionId,
            OperatorId = userId,
            TerminalId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return movement;
    }

    public async Task<List<object>> GetPendingHandoversAsync(string propertyId)
    {
        var pendingSessions = await _dbContext.PosSessions
            .Where(s => s.PropertyId == propertyId && s.Status == "PENDING_HANDOVER")
            .ToListAsync();
            
        var settlements = await _dbContext.PosSettlements
            .Where(s => s.PropertyId == propertyId && pendingSessions.Select(p => p.Id).Contains(s.SessionId))
            .ToListAsync();

        return pendingSessions.Select(session => {
            var stl = settlements.FirstOrDefault(s => s.SessionId == session.Id);
            return (object)new {
                Session = session,
                Settlement = stl
            };
        }).ToList();
    }

    public async Task<object> GetCashOfficeOverviewAsync(string propertyId)
    {
        var safeAccount = await EnsureCashAccountAsync(propertyId, PosConstants.CashAccountTypes.Safe, "Central Safe");
        
        var pendingHandoversCount = await _dbContext.PosSessions
            .CountAsync(s => s.PropertyId == propertyId && s.Status == "PENDING_HANDOVER");

        var pendingSessions = await _dbContext.PosSessions
            .Where(s => s.PropertyId == propertyId && s.Status == "PENDING_HANDOVER")
            .Select(s => s.Id)
            .ToListAsync();
            
        var pendingCashAmount = (await _dbContext.PosSettlements
            .Where(s => pendingSessions.Contains(s.SessionId))
            .Select(s => s.ActualCash)
            .ToListAsync()).Sum();

        var today = DateTime.UtcNow.Date;
        
        var safeMovements = await _dbContext.PosCashMovements
            .Where(m => m.PropertyId == propertyId && (m.SourceAccountId == safeAccount.Id || m.DestinationAccountId == safeAccount.Id))
            .ToListAsync();
            
        decimal safeBalance = safeMovements.Where(m => m.DestinationAccountId == safeAccount.Id).Sum(m => m.Amount)
                            - safeMovements.Where(m => m.SourceAccountId == safeAccount.Id).Sum(m => m.Amount);

        decimal todayDeposits = safeMovements
            .Where(m => m.SourceAccountId == safeAccount.Id && m.Type == PosConstants.CashMovementTypes.BankDeposit && m.CreatedAt >= today)
            .Sum(m => m.Amount);

        decimal todayVariances = (await _dbContext.PosSettlements
            .Where(s => s.PropertyId == propertyId && s.SettledAt >= today)
            .Select(s => s.Variance)
            .ToListAsync()).Sum();

        return new {
            PendingHandoversCount = pendingHandoversCount,
            PendingCashAmount = pendingCashAmount,
            SafeBalance = safeBalance,
            TodayDeposits = todayDeposits,
            TodayVariances = todayVariances
        };
    }

    public async Task<LocalPosCashMovement> OpenSafeAsync(string propertyId, decimal amount, string managerId, string managerPin, string deviceId, string reason)
    {
        await AssertNightAuditAllowsAsync(propertyId);
        var authorizer = await AuthorizeManagerOverrideAsync(managerId, managerPin, propertyId);
        if (authorizer == null) throw new UnauthorizedAccessException("Invalid manager PIN or insufficient permissions");

        var safeAccount = await EnsureCashAccountAsync(propertyId, PosConstants.CashAccountTypes.Safe, "Central Safe");
        var externalAccount = await EnsureCashAccountAsync(propertyId, PosConstants.CashAccountTypes.External, "External Funds");

        // Check if already opened (idempotency check for opening float)
        var exists = await _dbContext.PosCashMovements.AnyAsync(m => m.DestinationAccountId == safeAccount.Id && m.Type == PosConstants.CashMovementTypes.SafeOpeningBalance);
        if (exists) throw new Exception("The safe has already been initialized with an opening balance.");

        var prop = await _dbContext.Properties.FindAsync(propertyId);
        string currency = prop?.Currency ?? "NGN";

        var movement = new LocalPosCashMovement
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            DeviceId = deviceId,
            UserId = authorizer.Id,
            Amount = amount,
            Currency = currency,
            Type = PosConstants.CashMovementTypes.SafeOpeningBalance,
            SourceAccountId = externalAccount.Id,
            DestinationAccountId = safeAccount.Id,
            ReasonCode = "INITIALIZATION",
            Notes = "Initial safe float",
            OperationId = $"op_safe_open_{deviceId}_{DateTime.UtcNow.Ticks}",
            AuthorizedBy = authorizer.Id,
            BusinessDate = prop?.BusinessDate.Date ?? DateTime.UtcNow.Date,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosCashMovements.Add(movement);

        LogOverrideAudit(
            propertyId: propertyId,
            operatorStaffId: authorizer.Id,
            managerStaffId: authorizer.Id,
            action: "SAFE_OPENING_FLOAT",
            entityType: "PosCashMovement",
            entityId: movement.Id,
            reason: reason,
            amount: amount
        );

        await _dbContext.SaveChangesAsync();
        return movement;
    }

    public async Task<List<LocalPosCashMovement>> GetSafeLedgerAsync(string propertyId)
    {
        var safeAccount = await EnsureCashAccountAsync(propertyId, PosConstants.CashAccountTypes.Safe, "Central Safe");
        return await _dbContext.PosCashMovements
            .Where(m => m.PropertyId == propertyId && (m.SourceAccountId == safeAccount.Id || m.DestinationAccountId == safeAccount.Id))
            .OrderByDescending(m => m.CreatedAt)
            .ToListAsync();
    }

    public async Task<LocalPosCashMovement> RecordBankDepositAsync(string propertyId, decimal amount, string reference, string managerId, string managerPin, string deviceId, string reason)
    {
        await AssertNightAuditAllowsAsync(propertyId);
        var authorizer = await AuthorizeManagerOverrideAsync(managerId, managerPin, propertyId);
        if (authorizer == null) throw new UnauthorizedAccessException("Invalid manager PIN or insufficient permissions");

        var safeAccount = await EnsureCashAccountAsync(propertyId, PosConstants.CashAccountTypes.Safe, "Central Safe");
        var bankAccount = await EnsureCashAccountAsync(propertyId, PosConstants.CashAccountTypes.BankAccount, "Main Bank Account");

        var safeMovements = await _dbContext.PosCashMovements
            .Where(m => m.PropertyId == propertyId && (m.SourceAccountId == safeAccount.Id || m.DestinationAccountId == safeAccount.Id))
            .ToListAsync();
            
        decimal currentBalance = safeMovements.Where(m => m.DestinationAccountId == safeAccount.Id).Sum(m => m.Amount)
                               - safeMovements.Where(m => m.SourceAccountId == safeAccount.Id).Sum(m => m.Amount);

        if (amount > currentBalance) throw new Exception("Insufficient funds in Central Safe.");

        var prop = await _dbContext.Properties.FindAsync(propertyId);
        string currency = prop?.Currency ?? "NGN";

        var movement = new LocalPosCashMovement
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            DeviceId = deviceId,
            UserId = authorizer.Id,
            Amount = amount,
            Currency = currency,
            Type = PosConstants.CashMovementTypes.BankDeposit,
            SourceAccountId = safeAccount.Id,
            DestinationAccountId = bankAccount.Id,
            ReasonCode = PosConstants.CashMovementTypes.BankDeposit,
            ReceiptReference = reference,
            OperationId = $"op_bank_dep_{deviceId}_{DateTime.UtcNow.Ticks}",
            AuthorizedBy = authorizer.Id,
            BusinessDate = prop?.BusinessDate.Date ?? DateTime.UtcNow.Date,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosCashMovements.Add(movement);

        LogOverrideAudit(
            propertyId: propertyId,
            operatorStaffId: authorizer.Id,
            managerStaffId: authorizer.Id,
            action: "SAFE_BANK_DEPOSIT",
            entityType: "PosCashMovement",
            entityId: movement.Id,
            reason: reason,
            amount: amount,
            metadata: reference
        );

        await _dbContext.SaveChangesAsync();
        return movement;
    }

    public async Task<LocalPosReceiptAudit> RecordReceiptPrintAsync(string propertyId, string? orderId, string? sessionId, string type, string? reason, int printCount, string userId, string deviceId)
    {
        string operationId = $"op_receipt_{deviceId}_{DateTime.UtcNow.Ticks}_{Guid.NewGuid().ToString("N").Substring(0, 8)}";
        
        var audit = new LocalPosReceiptAudit
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            OrderId = orderId,
            DeviceId = deviceId,
            PosSessionId = sessionId,
            UserId = userId,
            Type = type,
            Reason = reason,
            PrintCount = printCount,
            OperationId = operationId,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosReceiptAudits.Add(audit);

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = operationId,
            EntityType = "POS_RECEIPT_AUDIT",
            EntityId = audit.Id,
            OperationType = "CREATE",
            PayloadJson = JsonSerializer.Serialize(audit),
            UserId = userId,
            DeviceId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return audit;
    }

    public async Task<List<LocalStaff>> GetActiveStaffAsync(string propertyId, string? roleScope = null, string? outletId = null, bool isPosContext = false)
    {
        // If no outletId supplied, fall back to the terminal's own registered outlet ONLY in POS context
        if (isPosContext && string.IsNullOrWhiteSpace(outletId))
        {
            var terminal = await _dbContext.PosTerminals.FirstOrDefaultAsync();
            outletId = terminal?.OutletId;
        }

        var allStaffQuery = _dbContext.Staff.Where(s => s.PropertyId == propertyId && s.IsActive);
        
        if (isPosContext)
        {
            allStaffQuery = allStaffQuery.Where(s => s.HasPosAccess);
        }

        var allStaff = await allStaffQuery.ToListAsync();

        // Filter by outlet: if staff has explicit outlet assignments, only show them
        // for their allowed outlets. An empty AllowedOutletIds means unrestricted
        // (e.g. managers, admins who can operate anywhere).
        if (isPosContext && !string.IsNullOrWhiteSpace(outletId))
        {
            allStaff = allStaff.Where(s =>
            {
                if (string.IsNullOrWhiteSpace(s.AllowedOutletIds) || s.AllowedOutletIds == "[]")
                    return true; // unrestricted staff always visible
                try
                {
                    var ids = System.Text.Json.JsonSerializer.Deserialize<List<string>>(s.AllowedOutletIds) ?? new List<string>();
                    return ids.Count == 0 || ids.Contains(outletId, StringComparer.OrdinalIgnoreCase);
                }
                catch { return true; }
            }).ToList();
        }

        if (string.IsNullOrWhiteSpace(roleScope)) return allStaff;
        static string NormalizeRole(string? role) => (role ?? string.Empty)
            .Trim()
            .ToUpperInvariant()
            .Replace(" ", "_")
            .Replace("-", "_");
        var roles = roleScope.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(NormalizeRole)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        return allStaff.Where(s => roles.Contains(NormalizeRole(s.Role))).ToList();
    }

    public async Task<LocalStaff?> AuthenticateOperatorAsync(string staffId, string pin, string propertyId)
    {
        var staff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == staffId && s.PropertyId == propertyId);
        if (staff == null || !staff.IsActive || !staff.HasPosAccess || string.IsNullOrEmpty(staff.PosPinHash)) return null;

        // Verify PIN hash using BCrypt
        if (!BCrypt.Net.BCrypt.Verify(pin, staff.PosPinHash)) return null; 

        return staff;
    }

    public async Task<LocalStaff?> AuthenticateDesktopUserAsync(string staffId, string pin)
    {
        // 1. Find active staff with POS access regardless of property (since this is device-level login)
        var staff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == staffId);
        if (staff == null || !staff.IsActive || !staff.HasPosAccess) 
        {
            return null;
        }

        // 2. Enforce Rate Limiting
        var attempt = await _dbContext.LoginAttempts.FirstOrDefaultAsync(a => a.StaffId == staffId);
        if (attempt != null && attempt.LockedUntil.HasValue && attempt.LockedUntil.Value > DateTime.UtcNow)
        {
            throw new Exception($"Account locked due to too many failed attempts. Try again in {(int)(attempt.LockedUntil.Value - DateTime.UtcNow).TotalMinutes} minutes.");
        }

        // 3. Verify PIN Hash using BCrypt
        if (string.IsNullOrEmpty(staff.PosPinHash) || !BCrypt.Net.BCrypt.Verify(pin, staff.PosPinHash))
        {
            if (attempt == null)
            {
                attempt = new LocalLoginAttempt { StaffId = staffId, FailedAttempts = 1, LastAttemptAt = DateTime.UtcNow };
                _dbContext.LoginAttempts.Add(attempt);
            }
            else
            {
                attempt.FailedAttempts++;
                attempt.LastAttemptAt = DateTime.UtcNow;
                if (attempt.FailedAttempts >= 5) // Lock out after 5 failures
                {
                    attempt.LockedUntil = DateTime.UtcNow.AddMinutes(15); // Lock for 15 minutes
                }
            }
            await _dbContext.SaveChangesAsync();
            return null; // Invalid credentials
        }

        // 4. Success -> Clear failed attempts
        if (attempt != null)
        {
            _dbContext.LoginAttempts.Remove(attempt);
            await _dbContext.SaveChangesAsync();
        }

        return staff;
    }

    public async Task<LocalStaff?> ValidateSupervisorPinAsync(string pin, string propertyId)
    {
        // Locate an active supervisor matching this PIN in this property.
        // We have to iterate since we need to verify BCrypt hashes.
        // Get all active supervisors for the property first.
        var supervisors = await _dbContext.Staff
            .Where(s => s.IsActive && s.PropertyId == propertyId)
            .ToListAsync();

        foreach (var s in supervisors)
        {
            if (IsAuthorizerRole(s.Role, null) && !string.IsNullOrEmpty(s.PosPinHash) && BCrypt.Net.BCrypt.Verify(pin, s.PosPinHash))
            {
                return s;
            }
        }

        return null;
    }

    public async Task<LocalStaff?> AuthorizeManagerOverrideAsync(string managerStaffId, string pin, string propertyId)
    {
        var manager = await _dbContext.Staff
            .FirstOrDefaultAsync(s => s.Id == managerStaffId && s.IsActive && s.PropertyId == propertyId);

        if (manager == null || !IsAuthorizerRole(manager.Role, null) || string.IsNullOrEmpty(manager.PosPinHash) || !BCrypt.Net.BCrypt.Verify(pin, manager.PosPinHash))
        {
            return null;
        }

        return manager;
    }

    private static bool IsAuthorizerRole(string? role, string? position)
    {
        var value = (role ?? position ?? string.Empty).Trim().ToUpperInvariant().Replace(" ", "_").Replace("-", "_");
        return value is "MANAGER" or "ADMIN" or "GENERAL_MANAGER" or "SUPER_ADMIN" or "OWNER"
            or "CEO" or "HOTEL_MANAGER" or "FNB_MANAGER" or "FRONT_DESK_MANAGER"
            or "FINANCE_MANAGER" or "GENERAL_CASHIER" or "NIGHT_AUDITOR"
            or "DEPARTMENT_HEAD" or "HOD";
    }

    public void LogOverrideAudit(
        string propertyId,
        string operatorStaffId,
        string managerStaffId,
        string action,
        string entityType,
        string entityId,
        string? reason,
        decimal? amount = null,
        string? metadata = null)
    {
        var audit = new LocalOverrideAudit
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            OperatorStaffId = operatorStaffId,
            ManagerStaffId = managerStaffId,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            Reason = reason,
            Amount = amount,
            Metadata = metadata,
            CreatedAt = DateTime.UtcNow,
            SyncStatus = "PENDING"
        };
        _dbContext.OverrideAudits.Add(audit);

        var outbox = new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            EventType = "OVERRIDE_AUDIT_CREATED",
            AggregateType = "OVERRIDE_AUDIT",
            AggregateId = audit.Id,
            PayloadJson = System.Text.Json.JsonSerializer.Serialize(audit),
            CreatedAt = DateTime.UtcNow,
            Status = "PENDING"
        };
        _dbContext.OutboxEvents.Add(outbox);
    }

    public async Task<LocalPosOperatorSession> SwitchOperatorAsync(string deviceId, string posSessionId, string staffId, string operationId)
    {
        // End current operator session if any
        var currentSession = await _dbContext.PosOperatorSessions
            .Where(s => s.DeviceId == deviceId && s.PosSessionId == posSessionId && s.EndedAt == null)
            .FirstOrDefaultAsync();

        if (currentSession != null)
        {
            currentSession.EndedAt = DateTime.UtcNow;
            
            _dbContext.SyncEvents.Add(new LocalSyncEvent
            {
                EntityType = "OPERATOR_SESSION",
                EntityId = currentSession.Id,
                OperationType = "SWITCH_OUT",
                PayloadJson = JsonSerializer.Serialize(new { endedAt = currentSession.EndedAt }),
                UserId = currentSession.StaffId,
                DeviceId = deviceId
            });
        }

        var newSession = new LocalPosOperatorSession
        {
            Id = Guid.NewGuid().ToString(),
            DeviceId = deviceId,
            PosSessionId = posSessionId,
            StaffId = staffId,
            StartedAt = DateTime.UtcNow,
            LastActivityAt = DateTime.UtcNow,
            OperationId = operationId
        };

        _dbContext.PosOperatorSessions.Add(newSession);
        
        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            EntityType = "OPERATOR_SESSION",
            EntityId = newSession.Id,
            OperationType = "SWITCH_IN",
            PayloadJson = JsonSerializer.Serialize(newSession),
            UserId = staffId,
            DeviceId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return newSession;
    }

    public async Task<object?> GetCurrentOperatorSessionAsync(string deviceId, string posSessionId)
    {
        var currentSession = await _dbContext.PosOperatorSessions
            .Where(s => s.DeviceId == deviceId && s.PosSessionId == posSessionId && s.EndedAt == null)
            .FirstOrDefaultAsync();

        if (currentSession == null) return null;

        var staff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == currentSession.StaffId);
        if (staff == null) return null;

        return new { operatorSession = currentSession, staff };
    }

    public async Task<LocalPosAuthorizationAudit> LogAuthorizationAsync(string propertyId, string? sessionId, string requestedBy, string authorizedBy, string action, string? reason, string operationId, string deviceId)
    {
        var audit = new LocalPosAuthorizationAudit
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            DeviceId = deviceId,
            SessionId = sessionId,
            RequestedBy = requestedBy,
            AuthorizedBy = authorizedBy,
            Action = action,
            Reason = reason,
            OperationId = operationId,
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.PosAuthorizationAudits.Add(audit);

        _dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = operationId,
            EntityType = "POS_AUTH_AUDIT",
            EntityId = audit.Id,
            OperationType = "CREATE",
            PayloadJson = JsonSerializer.Serialize(audit),
            UserId = requestedBy,
            DeviceId = deviceId
        });

        await _dbContext.SaveChangesAsync();
        SyncEngine.Instance?.TriggerManualSync();
        return audit;
    }

    public async Task<List<LocalProductCategory>> GetCategoriesAsync(string propertyId, string outletId = "")
    {
        if (!string.IsNullOrWhiteSpace(outletId))
        {
            return await _dbContext.ProductCategories
                .Where(c => c.IsActive && c.OutletId == outletId)
                .OrderBy(c => c.SortOrder)
                .ToListAsync();
        }

        // Fallback: all active categories for the property
        return await _dbContext.ProductCategories
            .Where(c => c.IsActive && _dbContext.PosOutlets.Any(o => o.Id == c.OutletId && o.PropertyId == propertyId))
            .OrderBy(c => c.SortOrder)
            .ToListAsync();
    }

    public async Task<List<LocalPosOutlet>> GetAuthorizedOutletsAsync(string propertyId, string deviceId)
    {
        return await _dbContext.PosOutlets
            .Where(o => o.PropertyId == propertyId && o.IsActive)
            .ToListAsync();
    }

    public async Task<LocalPosTerminal?> GetTerminalAsync(string deviceId)
    {
        return await _dbContext.PosTerminals.FirstOrDefaultAsync(t => t.Id == deviceId);
    }

    public async Task<LocalPosTerminal?> GetLocalTerminalAsync()
    {
        return await _dbContext.PosTerminals.FirstOrDefaultAsync();
    }

    public async Task<LocalPosOutlet?> GetOutletAsync(string outletId)
    {
        return await _dbContext.PosOutlets.FirstOrDefaultAsync(o => o.Id == outletId);
    }

    public async Task<LocalPosSession?> GetSessionContextAsync(string sessionId)
    {
        return await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == sessionId);
    }

    public async Task<List<LocalPosFloorPlan>> GetFloorPlansAsync(string outletId)
    {
        return await _dbContext.PosFloorPlans
            .Where(fp => fp.OutletId == outletId)
            .OrderBy(fp => fp.SortOrder)
            .ToListAsync();
    }

    public async Task<List<object>> GetTablesAsync(string floorPlanId)
    {
        var tables = await _dbContext.PosTables
            .Where(t => t.FloorPlanId == floorPlanId)
            .ToListAsync();
            
        var orderIds = tables.Where(t => !string.IsNullOrEmpty(t.CurrentOrderId)).Select(t => t.CurrentOrderId).Distinct().ToList();
        var activeOrders = new List<LocalPosOrder>();
        
        if (orderIds.Any())
        {
            activeOrders = await _dbContext.PosOrders
                .Where(o => orderIds.Contains(o.Id))
                .ToListAsync();
        }

        var result = new List<object>();
        foreach (var t in tables)
        {
            var o = activeOrders.FirstOrDefault(ord => ord.Id == t.CurrentOrderId);
            result.Add(new
            {
                id = t.Id,
                floorPlanId = t.FloorPlanId,
                name = t.Name,
                capacity = t.Capacity,
                positionX = t.PositionX,
                positionY = t.PositionY,
                currentOrderId = t.CurrentOrderId,
                isActive = t.IsActive,
                currentOrder = o == null ? null : new
                {
                    id = o.Id,
                    orderNumber = o.OrderNumber,
                    status = o.Status,
                    total = o.Total,
                    guestCount = o.GuestCount,
                    serverStaff = new { firstName = "Offline", lastName = "Operator" } // Ideally join with Staff, but this matches UI expectations
                }
            });
        }
        return result;
    }

    public async Task<LocalPosOrder> TransferOrderToTableAsync(string orderId, string targetTableId, string userId, string deviceId)
    {
        var order = await _dbContext.PosOrders.FirstOrDefaultAsync(o => o.Id == orderId);
        if (order == null) throw new InvalidOperationException("Order not found.");
        await AssertNightAuditAllowsAsync(order.PropertyId, order.BusinessDate);
        await AssertPosSessionOpenAsync(order.SessionId);
        if (new[] { "COMPLETED", "CLOSED", "VOIDED", "CANCELLED", "MERGED" }.Contains(order.Status.ToUpperInvariant()))
            throw new InvalidOperationException("Only an active order can be transferred.");

        var target = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.Id == targetTableId);
        if (target == null || !target.IsActive) throw new InvalidOperationException("Target table is not available.");
        if (target.CurrentOrderId != null && target.CurrentOrderId != order.Id)
            throw new InvalidOperationException("Target table is already occupied.");
        if (target.Id == order.TableId) return order;

        var source = string.IsNullOrWhiteSpace(order.TableId)
            ? await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == order.Id)
            : await _dbContext.PosTables.FirstOrDefaultAsync(t => t.Id == order.TableId);
        var sourceTableId = source?.Id;
        var sourceTableName = source?.Name ?? order.TableNumber;
        var targetTableName = target.Name;

        if (source != null) { source.CurrentOrderId = null; source.UpdatedAt = DateTime.UtcNow; }
        target.CurrentOrderId = order.Id;
        target.UpdatedAt = DateTime.UtcNow;
        order.TableId = target.Id;
        order.TableNumber = targetTableName;
        order.UpdatedAt = DateTime.UtcNow;

        AppendSyncEvent("POS_ORDER", order.Id, "ORDER_TABLE_TRANSFERRED", new
        {
            orderId = order.Id, sourceTableId, sourceTableName,
            targetTableId = target.Id, targetTableName, updatedAt = order.UpdatedAt
        }, deviceId, order.OutletId, order.SessionId, userId);

        await _dbContext.SaveChangesAsync();
        return order;
    }

    public async Task<object> MergeOpenOrdersAsync(string sourceOrderId, string targetOrderId, string userId, string deviceId)
    {
        if (sourceOrderId == targetOrderId) throw new InvalidOperationException("Select two different orders.");
        var orders = await _dbContext.PosOrders
            .Include(o => o.Items).Include(o => o.Payments).Include(o => o.Checks)
            .Where(o => o.Id == sourceOrderId || o.Id == targetOrderId).ToListAsync();
        var source = orders.FirstOrDefault(o => o.Id == sourceOrderId);
        var target = orders.FirstOrDefault(o => o.Id == targetOrderId);
        if (source == null || target == null) throw new InvalidOperationException("Both orders must exist.");
        await AssertNightAuditAllowsAsync(target.PropertyId, target.BusinessDate);
        await AssertPosSessionOpenAsync(target.SessionId);
        if (source.PropertyId != target.PropertyId || source.OutletId != target.OutletId || source.SessionId != target.SessionId)
            throw new InvalidOperationException("Orders must belong to the same outlet and open POS shift.");
        if (new[] { "COMPLETED", "CLOSED", "VOIDED", "CANCELLED", "MERGED" }.Any(status => source.Status.Equals(status, StringComparison.OrdinalIgnoreCase) || target.Status.Equals(status, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("Only active open orders can be merged.");

        var activeStatuses = new[] { "CONFIRMED", "PAID", "COMPLETED", "SETTLED", "PENDING", "PENDING_APPROVAL", "PENDING_NIGHT_AUDIT", "PENDING_GATEWAY" };
        if (source.Payments.Concat(target.Payments).Any(p => p.Amount > 0 && activeStatuses.Contains((p.Status ?? "").ToUpperInvariant())))
            throw new InvalidOperationException("Orders with paid or pending payments cannot be merged.");
        if (source.Checks.Concat(target.Checks).Any(c => !c.Status.Equals("MERGED", StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("Resolve split bills before merging orders.");

        var targetTable = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == target.Id);
        var sourceTable = await _dbContext.PosTables.FirstOrDefaultAsync(t => t.CurrentOrderId == source.Id);
        var sourceItemIds = source.Items.Select(item => item.Id).ToList();
        var sourceTotal = source.Total;
        foreach (var item in source.Items) item.OrderId = target.Id;
        if (sourceTable != null) { sourceTable.CurrentOrderId = null; sourceTable.UpdatedAt = DateTime.UtcNow; }
        target.Total += source.Total;
        target.Subtotal += source.Subtotal;
        target.TaxAmount += source.TaxAmount;
        target.ServiceCharge += source.ServiceCharge;
        target.TipAmount += source.TipAmount;
        target.UpdatedAt = DateTime.UtcNow;
        source.Total = 0; source.Subtotal = 0; source.TaxAmount = 0; source.ServiceCharge = 0; source.TipAmount = 0;
        source.Status = "MERGED";
        source.PaymentStatus = "UNPAID";
        source.Notes = string.IsNullOrWhiteSpace(source.Notes) ? $"Merged into {target.OrderNumber}" : $"{source.Notes}\nMerged into {target.OrderNumber}";
        source.UpdatedAt = DateTime.UtcNow;

        AppendSyncEvent("POS_ORDER", source.Id, "ORDER_MERGED", new
        {
            sourceOrderId = source.Id, targetOrderId = target.Id, sourceItemIds,
            sourceTotal, targetTotal = target.Total, targetSubtotal = target.Subtotal,
            targetTaxAmount = target.TaxAmount, targetServiceCharge = target.ServiceCharge,
            targetTipAmount = target.TipAmount, sourceTableId = sourceTable?.Id,
            targetTableId = targetTable?.Id, updatedAt = target.UpdatedAt
        }, deviceId, target.OutletId, target.SessionId, userId);

        await _dbContext.SaveChangesAsync();
        return new { sourceOrderId = source.Id, targetOrderId = target.Id, targetTotal = target.Total, status = "MERGED" };
    }

    /// <summary>
    /// Applies the same server-authoritative modifier rules while the terminal
    /// is offline. Cached modifier prices, stock mappings, and group rules are
    /// canonical; the order payload is never allowed to invent them.
    /// </summary>
    private async Task NormalizeAndValidateOfflineModifiersAsync(IEnumerable<LocalPosOrderItem> orderItems)
    {
        var items = orderItems.ToList();
        var productIds = items
            .Where(item => !string.IsNullOrWhiteSpace(item.ProductId))
            .Select(item => item.ProductId!)
            .Distinct()
            .ToList();
        if (productIds.Count == 0) return;

        var products = await _dbContext.PosProducts
            .Where(product => productIds.Contains(product.Id))
            .ToDictionaryAsync(product => product.Id);
        var modifiers = await _dbContext.PosProductModifiers
            .Where(modifier => productIds.Contains(modifier.ProductId) && modifier.IsActive)
            .ToListAsync();

        foreach (var item in items)
        {
            if (string.IsNullOrWhiteSpace(item.ProductId) || !products.ContainsKey(item.ProductId)) continue;

            var available = modifiers
                .Where(modifier => modifier.ProductId == item.ProductId && modifier.IsActive)
                .ToList();
            var requested = item.Modifiers ?? new List<LocalPosOrderItemModifier>();
            var selected = new List<LocalPosOrderItemModifier>();
            var selectedIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (var input in requested)
            {
                var inputName = input.Name.Trim();
                // Order-line modifiers have their own IDs, so an existing
                // offline order may carry an ID that is not the catalog
                // modifier ID. Prefer the catalog ID, then safely fall back
                // to the canonical catalog name.
                var modifier = available.FirstOrDefault(candidate =>
                    !string.IsNullOrWhiteSpace(input.Id) && candidate.Id.Equals(input.Id, StringComparison.OrdinalIgnoreCase))
                    ?? available.FirstOrDefault(candidate =>
                        !string.IsNullOrWhiteSpace(inputName) && candidate.Name.Equals(inputName, StringComparison.OrdinalIgnoreCase));
                if (modifier == null)
                    throw new InvalidOperationException($"INVALID_MODIFIER: {input.Name} is not active for {products[item.ProductId].Name}.");
                if (!selectedIds.Add(modifier.Id))
                    throw new InvalidOperationException($"DUPLICATE_MODIFIER: {modifier.Name}.");

                selected.Add(new LocalPosOrderItemModifier
                {
                    // The cached product-modifier ID is only a lookup key. An
                    // order modifier needs its own ID because the same option
                    // can be selected on multiple order lines.
                    Id = Guid.NewGuid().ToString(),
                    OrderItemId = item.Id,
                    Name = modifier.Name,
                    Price = modifier.Price,
                    StockItemId = modifier.StockItemId,
                    Quantity = modifier.Quantity,
                    UnitOfMeasure = modifier.UnitOfMeasure,
                    CreatedAt = input.CreatedAt == default ? DateTime.UtcNow : input.CreatedAt,
                });
            }

            foreach (var group in available.Where(modifier => !string.IsNullOrWhiteSpace(modifier.GroupName)).GroupBy(modifier => modifier.GroupName!, StringComparer.OrdinalIgnoreCase))
            {
                var chosen = selected.Count(modifier => group.Any(candidate => candidate.Name.Equals(modifier.Name, StringComparison.OrdinalIgnoreCase)));
                if (group.Any(modifier => modifier.GroupRequired) && chosen == 0)
                    throw new InvalidOperationException($"REQUIRED_MODIFIER_GROUP: Select an option in {group.Key}.");
                var maxSelect = group.Max(modifier => modifier.GroupMaxSelect ?? 0);
                if (maxSelect > 0 && chosen > maxSelect)
                    throw new InvalidOperationException($"MODIFIER_GROUP_LIMIT: Choose at most {maxSelect} option{(maxSelect == 1 ? string.Empty : "s")} in {group.Key}.");
            }

            item.Modifiers = selected;
        }
    }

    public async Task<List<LocalPosProductModifier>> GetProductModifiersAsync(string productId)
    {
        var modifiers = await _dbContext.PosProductModifiers
            .Where(m => m.ProductId == productId && m.IsActive)
            .OrderBy(m => m.Name)
            .ThenBy(m => m.Id)
            .ToListAsync();
        var product = await _dbContext.PosProducts.FirstOrDefaultAsync(p => p.Id == productId);
        if (product == null) return modifiers;
        var category = await _dbContext.ProductCategories.FirstOrDefaultAsync(c => c.Id == product.CategoryId);
        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == product.PropertyId);
        var station = string.IsNullOrWhiteSpace(product.ProductionStation) ? category?.ProductionStation : product.ProductionStation;
        var kitchenOutletId = property?.KitchenServiceOutletId;
        var targetOutletId = string.Equals(station ?? "KITCHEN", "KITCHEN", StringComparison.OrdinalIgnoreCase) ? kitchenOutletId : category?.OutletId;
        var targetWarehouseId = string.IsNullOrWhiteSpace(targetOutletId)
            ? null
            : await _dbContext.PosOutlets.Where(o => o.Id == targetOutletId).Select(o => o.WarehouseId).FirstOrDefaultAsync();
        var targetStock = string.IsNullOrWhiteSpace(targetWarehouseId)
            ? new List<LocalStockItem>()
            : await _dbContext.StockItems.Where(s => s.PropertyId == product.PropertyId && s.WarehouseId == targetWarehouseId && s.IsActive).ToListAsync();

        foreach (var modifier in modifiers)
        {
            modifier.StockStatus = "NON_STOCK";
            modifier.AvailableQuantity = null;
            modifier.AvailabilityIssue = null;
            if (string.IsNullOrWhiteSpace(modifier.StockItemId)) continue;
            var template = await _dbContext.StockItems.FirstOrDefaultAsync(s => s.Id == modifier.StockItemId && s.PropertyId == product.PropertyId);
            if (template == null || !template.IsActive)
            {
                modifier.StockStatus = "OUT_OF_STOCK";
                modifier.AvailableQuantity = 0m;
                modifier.AvailabilityIssue = template == null ? "MISSING_STOCK_DEFINITION" : "INACTIVE_STOCK_DEFINITION";
                continue;
            }
            var conversion = ConvertToBaseQuantity(template, 1m, modifier.UnitOfMeasure, out var conversionError);
            if (conversionError != null)
            {
                modifier.StockStatus = "OUT_OF_STOCK";
                modifier.AvailableQuantity = 0m;
                modifier.AvailabilityIssue = "MISSING_CONVERSION";
                continue;
            }
            var target = FindMatchingStock(targetStock, template, targetWarehouseId);
            if (target == null)
            {
                modifier.StockStatus = "OUT_OF_STOCK";
                modifier.AvailableQuantity = 0m;
                modifier.AvailabilityIssue = "MISSING_TARGET_STOCK";
                continue;
            }
            modifier.AvailableQuantity = target.QuantityOnHand;
            var available = modifier.Quantity * conversion > 0m ? target.QuantityOnHand / (modifier.Quantity * conversion) : 0m;
            if (available < 1m)
            {
                modifier.StockStatus = "OUT_OF_STOCK";
                modifier.AvailabilityIssue = target.QuantityOnHand <= 0m ? "ZERO_STOCK" : "INSUFFICIENT_STOCK";
            }
            else
            {
                modifier.StockStatus = "IN_STOCK";
            }
        }
        return modifiers;
    }

    /// <summary>
    /// Returns KOT records for a given outlet and station that are still PENDING or ACKNOWLEDGED.
    /// This matches the cloud PosProductionBatch shape consumed by the KDS screen.
    /// </summary>
    public async Task<List<object>> GetProductionBatchesAsync(string outletId, string station)
    {
        var kots = await _dbContext.PosKots
            .Where(k => k.OutletId == outletId
                && k.ProductionStation == station
                && (k.Status == "PENDING" || k.Status == "ACKNOWLEDGED" || k.Status == "PREPARING" || k.Status == "READY"))
            .OrderBy(k => k.FiredAt)
            .ToListAsync();

        // Parse ItemIdsJson for each KOT and build the response
        return kots.Select(k =>
        {
            List<string> itemIds;
            try { itemIds = System.Text.Json.JsonSerializer.Deserialize<List<string>>(k.ItemIdsJson) ?? new(); }
            catch { itemIds = new(); }

            var orderItems = _dbContext.PosOrderItems
                .Where(i => itemIds.Contains(i.Id))
                .ToDictionary(i => i.Id);

            return (object)new
            {
                id = k.Id,
                batchNumber = k.KotNumber,
                station = k.ProductionStation,
                status = k.Status,
                firedAt = k.FiredAt,
                order = new
                {
                    id = k.OrderId,
                    orderNumber = k.OrderNumber,
                    tableNumber = k.TableNumber,
                    tableName = k.TableNumber,
                    guestCount = 0,
                },
                items = itemIds.Select(id =>
                {
                    orderItems.TryGetValue(id, out var item);
                    return new
                    {
                        id,
                        productName = item?.ProductName,
                        quantity = item?.Quantity ?? 1
                    };
                }).ToList()
            };
        }).ToList();
    }

    /// <summary>
    /// Updates KOT/batch status: PENDING → ACKNOWLEDGED → COMPLETED.
    /// </summary>
    public async Task UpdateBatchStatusAsync(string batchId, string status)
    {
        var kot = await _dbContext.PosKots.FirstOrDefaultAsync(k => k.Id == batchId);
        if (kot == null) throw new KeyNotFoundException($"KOT {batchId} not found.");
        kot.Status = status;
        await _dbContext.SaveChangesAsync();
    }

    public async Task<List<object>> GetServerOrdersAsync(string staffId, string propertyId, string range, string statusFilter, string? sessionId = null)
    {
        var query = _dbContext.PosOrders
            .Include(o => o.Items)
            .Include(o => o.Payments)
            .Where(o => o.PropertyId == propertyId);

        if (!string.IsNullOrEmpty(sessionId))
        {
            query = query.Where(o => o.SessionId == sessionId);
        }
        else
        {
            query = query.Where(o => o.ServerStaffId == staffId);
        }

        if (statusFilter != "all" && !string.IsNullOrEmpty(statusFilter))
        {
            var statuses = statusFilter.ToLowerInvariant() switch
            {
                "open" => new[] { "SUBMITTED", "IN_SERVICE" },
                "paid" => new[] { "PAID", "COMPLETED", "CLOSED" },
                "voided" => new[] { "VOIDED", "CANCELLED" },
                _ => new[] { statusFilter.ToUpperInvariant() }
            };
            query = query.Where(o => statuses.Contains(o.Status));
        }

        var property = await _dbContext.Properties.FindAsync(propertyId);
        var businessDate = ResolvePropertyBusinessDate(property);

        var orders = FilterOrdersByBusinessDateRange(
            await query.OrderByDescending(o => o.BusinessDate).ToListAsync(),
            businessDate,
            range);
        
        var sessions = await _dbContext.PosSessions
            .Where(s => orders.Select(o => o.SessionId).Contains(s.Id))
            .ToDictionaryAsync(s => s.Id, s => s.OpenedBy);
            
        var staffIds = orders.Select(o => o.ServerStaffId).Distinct().ToList();
        var staffDict = await _dbContext.Staff.Where(s => staffIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.FirstName + " " + s.LastName);

        var result = new List<object>();
        foreach(var o in orders)
        {
            var sessionOwnerId = !string.IsNullOrEmpty(o.SessionId) && sessions.ContainsKey(o.SessionId) ? sessions[o.SessionId] : null;
            var sessionOwnerName = !string.IsNullOrEmpty(sessionOwnerId) && staffDict.ContainsKey(sessionOwnerId) ? staffDict[sessionOwnerId] : "Unknown";
            var itemCount = o.Items?.Sum(i => i.Quantity) ?? 0m;
            var calculatedTotal = o.Items?.Sum(i => i.Total != 0m ? i.Total : i.UnitPrice * i.Quantity) ?? 0m;
            var calculatedSubtotal = o.Items?.Sum(i => i.UnitPrice * i.Quantity) ?? 0m;
            var calculatedTax = o.Items?.Sum(i => i.TaxAmount) ?? 0m;

            result.Add(new {
                id = o.Id,
                propertyId = o.PropertyId,
                outletId = o.OutletId,
                sessionId = o.SessionId,
                orderNumber = o.OrderNumber,
                orderType = o.OrderType,
                tableNumber = o.TableNumber,
                serverStaffId = o.ServerStaffId,
                status = o.Status,
                paymentStatus = o.PaymentStatus,
                payments = o.Payments.Select(p => new {
                    id = p.Id,
                    method = p.Method,
                    status = p.Status,
                    amount = p.Amount,
                    currency = p.Currency,
                    paidAt = p.PaidAt,
                    reference = p.Reference
                }).ToList(),
                displayName = o.DisplayName,
                subtotal = o.Subtotal != 0m ? o.Subtotal : calculatedSubtotal,
                taxAmount = o.TaxAmount != 0m ? o.TaxAmount : calculatedTax,
                serviceCharge = o.ServiceCharge,
                discount = o.Discount,
                total = o.Total != 0m ? o.Total : calculatedTotal,
                itemCount,
                createdAt = o.CreatedAt == default ? o.UpdatedAt : o.CreatedAt,
                businessDate = o.BusinessDate,
                items = o.Items,
                sessionOwnerName = sessionOwnerName,
                verificationToken = $"{o.OrderNumber}-OFFLINE"
            });
        }
        
        return result;
    }

    public async Task<object> GetServerSalesAsync(string staffId, string propertyId, string range, string? sessionId = null)
    {
        var query = _dbContext.PosOrders
            .Where(o => o.PropertyId == propertyId && o.ServerStaffId == staffId);

        if (!string.IsNullOrEmpty(sessionId))
        {
            query = query.Where(o => o.SessionId == sessionId);
        }
        
        var property = await _dbContext.Properties.FindAsync(propertyId);
        var businessDate = ResolvePropertyBusinessDate(property);
        var orders = FilterOrdersByBusinessDateRange(await query.ToListAsync(), businessDate, range);

        var payments = await _dbContext.PosPayments
            .Where(p => orders.Select(o => o.Id).Contains(p.OrderId) && p.Status == "CONFIRMED")
            .ToListAsync();

        var paidOrderIds = payments.Select(p => p.OrderId).Distinct().ToHashSet();
        var activeOrders = orders.Where(o => o.Status != "VOIDED").ToDictionary(o => o.Id);
        var complimentaryPayments = payments
            .Where(p => string.Equals(p.Method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase))
            .ToList();
        var complimentarySales = complimentaryPayments.Sum(p => p.Amount);
        var complimentaryOrderIds = complimentaryPayments.Select(p => p.OrderId).Distinct().ToHashSet();
        var revenuePayments = payments.Where(p =>
            activeOrders.ContainsKey(p.OrderId)
            && !string.Equals(p.Method, "COMPLIMENTARY", StringComparison.OrdinalIgnoreCase));
        var grossSales = revenuePayments.Sum(p => p.Amount);
        
        return new
        {
            grossSales = grossSales,
            netSales = grossSales,
            ordersCount = paidOrderIds.Count(id => activeOrders.ContainsKey(id) && !complimentaryOrderIds.Contains(id)),
            complimentaryOrders = complimentaryOrderIds.Count(id => activeOrders.ContainsKey(id)),
            complimentarySales,
            cashSales = revenuePayments.Where(p => string.Equals(p.Method, "CASH", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount),
            cardSales = revenuePayments.Where(p => string.Equals(p.Method, "CARD", StringComparison.OrdinalIgnoreCase) || string.Equals(p.Method, "CARD_OFFLINE", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount),
            roomChargeSales = revenuePayments.Where(p => string.Equals(p.Method, "ROOM_CHARGE", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount),
            cityLedger = revenuePayments.Where(p => string.Equals(p.Method, "CITY_LEDGER", StringComparison.OrdinalIgnoreCase)).Sum(p => p.Amount)
        };
    }
    public async Task LogHardwareEventAsync(string userId, string deviceId, string eventType, string? payload)
    {
        _dbContext.HardwareAuditLogs.Add(new LodgeCore.Desktop.Data.Entities.LocalHardwareAuditLog
        {
            UserId    = userId,
            DeviceId  = deviceId,
            EventType = eventType,
            Payload   = payload,
            CreatedAt = DateTime.UtcNow
        });
        await _dbContext.SaveChangesAsync();
    }
    
    public async Task RecordKeycardAuditAsync(LodgeCore.Desktop.Data.Entities.LocalKeycardAudit audit)
    {
        _dbContext.KeycardAudits.Add(audit);
        
        var outboxEvent = new LocalOutboxEvent
        {
            PropertyId = audit.PropertyId,
            DeviceId = audit.DeviceId,
            OperatorId = audit.StaffId,
            AggregateType = "KEYCARD_AUDIT",
            AggregateId = audit.Id,
            AggregateVersion = 1,
            EventType = "CREATE",
            PayloadJson = JsonSerializer.Serialize(new
            {
                StaffId = audit.StaffId,
                DeviceId = audit.DeviceId,
                PropertyId = audit.PropertyId,
                OperationType = audit.OperationType,
                RoomId = audit.RoomId,
                ReservationId = audit.ReservationId,
                BusinessDate = audit.BusinessDate,
                Timestamp = audit.Timestamp,
                Success = audit.Success,
                StatusReason = audit.StatusReason,
                CardSnr = audit.CardSnr,
                OperationId = audit.OperationId
            })
        };
        
        _dbContext.OutboxEvents.Add(outboxEvent);
        await _dbContext.SaveChangesAsync();
    }

    public async Task<int> RetryDeadLetterEventsAsync()
    {
        var deadLetters = await _dbContext.OutboxEvents
            .Where(e => e.Status == "DEAD_LETTER" || e.Status == "RETRY_EXHAUSTED")
            .ToListAsync();
        var deadSyncEvents = await _dbContext.SyncEvents
            .Where(e => e.Status == "DEAD_LETTER")
            .ToListAsync();
            
        foreach (var evt in deadLetters)
        {
            evt.Status = "PENDING";
            evt.AttemptCount = 0;
            evt.NextAttemptAt = null;
            evt.LastError = null;
        }

        foreach (var evt in deadSyncEvents)
        {
            evt.Status = "PENDING";
            evt.AttemptCount = 0;
            evt.LastAttemptAt = null;
            evt.ErrorCode = null;
            evt.ErrorMessage = null;
        }
        
        await _dbContext.SaveChangesAsync();
        return deadLetters.Count + deadSyncEvents.Count;
    }

    public void AppendSyncEvent(string entityType, string entityId, string operationType, object payload, string? terminalId, string? outletId, string? sessionId, string? operatorId)
    {
        var payloadJson = System.Text.Json.JsonSerializer.Serialize(payload);
        var hashBytes = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(payloadJson));
        var payloadHash = BitConverter.ToString(hashBytes).Replace("-", "").ToLowerInvariant();

        long maxDbSeq = _dbContext.SyncEvents.Where(e => e.TerminalId == terminalId).Max(e => (long?)e.SequenceNumber) ?? 0;
        long maxLocalSeq = _dbContext.SyncEvents.Local.Where(e => e.TerminalId == terminalId).Max(e => (long?)e.SequenceNumber) ?? 0;
        long seq = Math.Max(maxDbSeq, maxLocalSeq) + 1;

        var syncEvent = new LodgeCore.Desktop.Data.Entities.LocalSyncEvent
        {
            OperationId = $"op_{terminalId}_{DateTime.UtcNow.Ticks}_{Guid.NewGuid().ToString("N").Substring(0, 8)}",
            SequenceNumber = seq,
            TerminalId = terminalId ?? string.Empty,
            OutletId = outletId ?? string.Empty,
            SessionId = sessionId ?? string.Empty,
            OperatorId = operatorId ?? string.Empty,
            EntityType = entityType,
            EntityId = entityId ?? string.Empty,
            OperationType = operationType,
            PayloadJson = payloadJson,
            PayloadHash = payloadHash,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow
        };

        _dbContext.SyncEvents.Add(syncEvent);

        // Wake the background worker as soon as a POS event is queued. The
        // event is still persisted by the caller's SaveChangesAsync; if the
        // worker races that write, the retained semaphore signal causes an
        // immediate second queue check.
        SyncEngine.Instance?.TriggerManualSync();
    }

    public async Task<LodgeCore.Desktop.Data.Entities.LocalPosSession?> GetActiveServerBankAsync(string staffId, string propertyId, string outletId)
    {
        var property = await _dbContext.Properties.FindAsync(propertyId);
        var businessDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;
        var sessions = await _dbContext.PosSessions
            .Where(s => s.PropertyId == propertyId
                && (s.PrimaryOperatorId == staffId || s.StaffId == staffId || s.UserId == staffId)
                && (string.IsNullOrEmpty(outletId) || s.OutletId == outletId)
                && s.BusinessDate >= businessDate
                && s.BusinessDate < businessDate.AddDays(1))
            .OrderByDescending(s => s.OpenedAt)
            .ToListAsync();

        return sessions.FirstOrDefault(s => IsOpenPosSession(s)
            && (string.IsNullOrWhiteSpace(s.BankType)
                || string.Equals(s.BankType, "SERVER", StringComparison.OrdinalIgnoreCase)));
    }

    /// <summary>
    /// Returns the single shared central POS bank for a property/outlet.
    /// Central banking is not terminal-scoped; roaming servers must attach to
    /// this session while retaining their own operator identity on orders.
    /// </summary>
    public async Task<LodgeCore.Desktop.Data.Entities.LocalPosSession?> GetActiveCentralBankAsync(string propertyId, string outletId)
    {
        var property = await _dbContext.Properties.FindAsync(propertyId);
        var businessDate = property?.BusinessDate.Date ?? DateTime.UtcNow.Date;
        var sessions = await _dbContext.PosSessions
            .Where(s => s.PropertyId == propertyId && s.OutletId == outletId
                && s.BusinessDate >= businessDate
                && s.BusinessDate < businessDate.AddDays(1))
            .OrderByDescending(s => s.OpenedAt)
            .ToListAsync();

        return sessions.FirstOrDefault(s => IsOpenPosSession(s)
            && (string.IsNullOrWhiteSpace(s.BankType)
                || string.Equals(s.BankType, "CENTRAL", StringComparison.OrdinalIgnoreCase))
            && (string.IsNullOrWhiteSpace(s.BankingModel)
                || string.Equals(s.BankingModel, "CENTRAL_CASHIER", StringComparison.OrdinalIgnoreCase)));
    }

    public async Task<LodgeCore.Desktop.Data.Entities.LocalPosSession?> GetActiveSessionForDeviceAsync(string deviceId)
    {
        var sessions = await _dbContext.PosSessions
            .Where(s => s.DeviceId == deviceId)
            .OrderByDescending(s => s.OpenedAt)
            .ToListAsync();
        return sessions.FirstOrDefault(IsOpenPosSession);
    }

    private static bool IsOpenPosSession(LodgeCore.Desktop.Data.Entities.LocalPosSession session)
    {
        return string.Equals(session.Status, "OPEN", StringComparison.OrdinalIgnoreCase)
            && (string.IsNullOrWhiteSpace(session.ControlStatus)
                || string.Equals(session.ControlStatus, "OPEN", StringComparison.OrdinalIgnoreCase));
    }

    private static bool IsPendingPosShift(LodgeCore.Desktop.Data.Entities.LocalPosSession session)
    {
        return string.Equals(session.ControlStatus, "SUBMITTED", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "UNDER_REVIEW", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "RETURNED", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "HANDOVER_PENDING", StringComparison.OrdinalIgnoreCase)
            || (string.IsNullOrWhiteSpace(session.ControlStatus)
                && (string.Equals(session.Status, "RECONCILIATION_REQUIRED", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(session.Status, "CLOSING", StringComparison.OrdinalIgnoreCase)));
    }

    private static bool IsAuthoritativeFinalPosSession(LodgeCore.Desktop.Data.Entities.LocalPosSession session)
    {
        return string.Equals(session.ApprovalDecision, "APPROVED", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ApprovalDecision, "APPROVED_WITH_VARIANCE", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "APPROVED", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "APPROVED_WITH_VARIANCE", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "DEPOSIT_PENDING", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "DEPOSITED", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "HANDED_OVER", StringComparison.OrdinalIgnoreCase)
            || string.Equals(session.ControlStatus, "RECONCILED", StringComparison.OrdinalIgnoreCase);
    }

    public async Task<string> EnsureActiveServerBankAsync(string staffId, string propertyId, string outletId, string deviceId, string bankingModel = "SERVER_BANKING", string bankType = "SERVER")
    {
        var pendingStatus = await GetPendingPosShiftStatusAsync(propertyId, outletId, bankType, staffId, deviceId);
        if (!string.IsNullOrWhiteSpace(pendingStatus))
            throw new InvalidOperationException("The previous shift must be approved before a new shift can be opened.");

        var activeSession = await GetActiveServerBankAsync(staffId, propertyId, outletId);
        if (activeSession != null)
        {
            return activeSession.Id;
        }

        var newSession = new LodgeCore.Desktop.Data.Entities.LocalPosSession
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            OutletId = outletId,
            DeviceId = deviceId,
            UserId = staffId,
            Status = "OPEN",
            BankingModel = bankingModel,
            BankType = bankType,
            PrimaryOperatorId = staffId,
            OpenedAt = DateTime.UtcNow,
            OpeningCash = 0,
            ExpectedCash = 0,
            StaffId = staffId
        };

        _dbContext.PosSessions.Add(newSession);

        AppendSyncEvent(
            entityType: "POS_SESSION",
            entityId: newSession.Id,
            operationType: "CREATE",
            payload: newSession,
            terminalId: deviceId,
            outletId: outletId,
            sessionId: newSession.Id,
            operatorId: staffId
        );

        await _dbContext.SaveChangesAsync();
        return newSession.Id;
    }

    public async Task<string> EnsureEmergencyBankAsync(string managerId, string managerName, string primaryOperatorId, string deviceId, string outletId, string propertyId, string reason)
    {
        // 1. Concurrency Check: Verify no existing OPEN emergency bank for this terminal
        var existingSession = await _dbContext.PosSessions
            .FirstOrDefaultAsync(s => s.DeviceId == deviceId && s.Status == "OPEN" && s.BankingModel == "EMERGENCY_MANAGER");

        if (existingSession != null)
        {
            return existingSession.Id;
        }

        // 2. Create Emergency Session
        var sessionId = Guid.NewGuid().ToString();
        var newSession = new LodgeCore.Desktop.Data.Entities.LocalPosSession
        {
            Id = sessionId,
            PropertyId = propertyId,
            OutletId = outletId,
            DeviceId = deviceId,
            UserId = primaryOperatorId, // Maintains waiter's identity as operator
            Status = "OPEN",
            BankingModel = "EMERGENCY_MANAGER",
            BankType = "EMERGENCY",
            PrimaryOperatorId = primaryOperatorId, // Acting For
            AuthorizedBy = managerId, // Manager Identity
            Reason = reason,
            OpenedAt = DateTime.UtcNow,
            OpeningCash = 0,
            ExpectedCash = 0,
            StaffId = primaryOperatorId
        };

        _dbContext.PosSessions.Add(newSession);

        // 3. Create explicit LocalCashAccount for this Emergency Session
        var cashAccountId = Guid.NewGuid().ToString();
        var newAccount = new LodgeCore.Desktop.Data.Entities.LocalCashAccount
        {
            Id = cashAccountId,
            PropertyId = propertyId,
            OutletId = outletId,
            Type = PosConstants.CashAccountTypes.EmergencyBank,
            Name = $"Emergency Bank - {managerName} - {DateTime.UtcNow:HH:mm}",
            Balance = 0,
            OwnerId = managerId,
            IsActive = true
        };
        _dbContext.CashAccounts.Add(newAccount);

        AppendSyncEvent(
            entityType: "CASH_ACCOUNT",
            entityId: cashAccountId,
            operationType: "CREATE",
            payload: newAccount,
            terminalId: deviceId,
            sessionId: sessionId,
            outletId: outletId,
            operatorId: managerId
        );

        AppendSyncEvent(
            entityType: "POS_SESSION",
            entityId: sessionId,
            operationType: "CREATE",
            payload: newSession,
            terminalId: deviceId,
            outletId: outletId,
            sessionId: sessionId,
            operatorId: managerId
        );

        await _dbContext.SaveChangesAsync();
        return sessionId;
    }

    #region Laundry Module

    public async Task<List<LocalLaundryItem>> GetLaundryItemsAsync(string propertyId)
    {
        return await _dbContext.LaundryItems
            .Where(i => i.PropertyId == propertyId && i.IsActive)
            .ToListAsync();
    }

    public async Task<object> GetLaundryOrdersAsync(string propertyId, string? status = null)
    {
        var query = _dbContext.LaundryOrders
            .Include(o => o.Items)
            .Where(o => o.PropertyId == propertyId);

        if (!string.IsNullOrEmpty(status))
        {
            query = query.Where(o => o.Status == status);
        }

        var orders = await query.OrderByDescending(o => o.CreatedAt).ToListAsync();

        var reservationIds = orders.Where(o => !string.IsNullOrEmpty(o.ReservationId)).Select(o => o.ReservationId!).Distinct().ToList();
        var guestIds = orders.Where(o => !string.IsNullOrEmpty(o.GuestId)).Select(o => o.GuestId).Distinct().ToList();
        var roomIds = orders.Where(o => !string.IsNullOrEmpty(o.RoomId)).Select(o => o.RoomId!).Distinct().ToList();
        var laundryItemIds = orders.SelectMany(o => o.Items).Select(item => item.ItemId).Where(id => !string.IsNullOrEmpty(id)).Distinct().ToList();

        var reservations = await _dbContext.Reservations.Where(r => reservationIds.Contains(r.Id)).ToListAsync();
        var resGuestIds = reservations.Select(r => r.GuestId).Where(id => !string.IsNullOrEmpty(id)).Select(id => id!).ToList();
        var allGuestIds = guestIds.Concat(resGuestIds).Distinct().ToList();
        var guests = await _dbContext.Guests.Where(g => allGuestIds.Contains(g.Id)).ToListAsync();
        var rooms = await _dbContext.Rooms.Where(r => roomIds.Contains(r.Id)).ToListAsync();
        var laundryItems = await _dbContext.LaundryItems.Where(item => laundryItemIds.Contains(item.Id)).ToListAsync();

        var result = orders.Select(o => {
            var res = reservations.FirstOrDefault(r => r.Id == o.ReservationId);
            var resGuest = res != null ? guests.FirstOrDefault(g => g.Id == res.GuestId) : null;
            var guest = guests.FirstOrDefault(g => g.Id == o.GuestId);
            var room = rooms.FirstOrDefault(r => r.Id == o.RoomId);

            return new {
                id = o.Id,
                propertyId = o.PropertyId,
                customerType = o.CustomerType,
                reservationId = o.ReservationId,
                roomId = o.RoomId,
                guestId = o.GuestId,
                folioItemId = o.FolioItemId,
                status = o.Status,
                serviceType = o.ServiceType,
                totalAmount = o.TotalAmount,
                currency = o.Currency,
                specialNotes = o.SpecialNotes,
                requestedAt = o.RequestedAt,
                expectedReadyAt = o.ExpectedReadyAt,
                collectedAt = o.CollectedAt,
                collectedBy = o.CollectedBy,
                readyAt = o.ReadyAt,
                deliveredAt = o.DeliveredAt,
                deliveredBy = o.DeliveredBy,
                version = o.Version,
                createdAt = o.CreatedAt,
                updatedAt = o.UpdatedAt,
                items = o.Items.Select(orderItem => {
                    var laundryItem = laundryItems.FirstOrDefault(item => item.Id == orderItem.ItemId);
                    return new {
                        id = orderItem.Id,
                        itemId = orderItem.ItemId,
                        quantity = orderItem.Quantity,
                        unitPrice = orderItem.UnitPrice,
                        totalPrice = orderItem.TotalPrice,
                        item = laundryItem != null ? new {
                            id = laundryItem.Id,
                            name = laundryItem.Name,
                            category = laundryItem.Category
                        } : null
                    };
                }).ToList(),
                reservation = res != null ? new {
                    id = res.Id,
                    primaryGuest = resGuest != null ? new {
                        firstName = resGuest.FirstName,
                        lastName = resGuest.LastName
                    } : null
                } : null,
                guest = guest != null ? new {
                    firstName = guest.FirstName,
                    lastName = guest.LastName
                } : null,
                room = room != null ? new {
                    id = room.Id,
                    number = room.Number
                } : null
            };
        }).ToList();

        return result;
    }

    public async Task<string> CreateLaundryOrderAsync(string dataJson, string userId, string deviceId)
    {
        using var json = JsonDocument.Parse(dataJson);
        var root = json.RootElement;
        
        var orderId = Guid.NewGuid().ToString();
        var propertyId = root.GetProperty("propertyId").GetString() ?? "";
        await AssertNightAuditAllowsAsync(propertyId);
        var customerType = root.TryGetProperty("customerType", out var ctElem) && ctElem.ValueKind != JsonValueKind.Null ? ctElem.GetString() ?? "IN_HOUSE" : "IN_HOUSE";
        var reservationId = root.TryGetProperty("reservationId", out var rElem) && rElem.ValueKind != JsonValueKind.Null ? rElem.GetString() : null;
        var guestId = root.GetProperty("guestId").GetString() ?? "";
        var roomId = root.TryGetProperty("roomId", out var roomElem) && roomElem.ValueKind != JsonValueKind.Null ? roomElem.GetString() : null;
        var serviceType = root.TryGetProperty("serviceType", out var svcElem) ? svcElem.GetString() ?? "STANDARD" : "STANDARD";
        
        if (customerType == "IN_HOUSE" && string.IsNullOrEmpty(reservationId))
        {
            throw new Exception("IN_HOUSE laundry orders require a valid reservationId.");
        }
        
        decimal total = 0;
        var orderItems = new List<LocalLaundryOrderItem>();
        var requestedQuantities = new Dictionary<string, int>(StringComparer.Ordinal);
        
        if (root.TryGetProperty("items", out var itemsElem) && itemsElem.ValueKind == JsonValueKind.Array)
        {
            var itemsList = await _dbContext.LaundryItems.Where(i => i.PropertyId == propertyId).ToListAsync();
            foreach (var item in itemsElem.EnumerateArray())
            {
                var itemId = item.GetProperty("itemId").GetString() ?? "";
                var qty = item.GetProperty("quantity").GetInt32();
                if (!string.IsNullOrWhiteSpace(itemId) && qty > 0)
                {
                    requestedQuantities[itemId] = requestedQuantities.TryGetValue(itemId, out var existingQuantity)
                        ? existingQuantity + qty
                        : qty;
                }
            }

            foreach (var entry in requestedQuantities)
            {
                var catalogItem = itemsList.FirstOrDefault(i => i.Id == entry.Key);
                if (catalogItem == null) continue;

                var price = catalogItem.BasePrice;
                if (serviceType == "EXPRESS") price *= 1.5m;
                else if (serviceType == "DRY_CLEAN") price *= 2.0m;

                var lineTotal = price * entry.Value;
                total += lineTotal;

                orderItems.Add(new LocalLaundryOrderItem
                {
                    Id = Guid.NewGuid().ToString(),
                    LaundryOrderId = orderId,
                    ItemId = entry.Key,
                    Quantity = entry.Value,
                    UnitPrice = price,
                    TotalPrice = lineTotal
                });
            }
        }
        
        var order = new LocalLaundryOrder
        {
            Id = orderId,
            PropertyId = propertyId,
            CustomerType = customerType,
            ReservationId = reservationId,
            GuestId = guestId,
            RoomId = roomId,
            ServiceType = serviceType,
            Status = "PENDING",
            TotalAmount = total,
            RequestedAt = DateTime.UtcNow,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow,
            Version = 1,
            Items = orderItems
        };
        
        _dbContext.LaundryOrders.Add(order);
        
        var guest = await _dbContext.Guests.FindAsync(guestId);
        
        var payloadObj = new {
            propertyId = order.PropertyId,
            customerType = order.CustomerType,
            reservationId = order.ReservationId,
            guestId = order.GuestId,
            guest = guest,
            roomId = order.RoomId,
            serviceType = order.ServiceType,
            status = order.Status,
            totalAmount = order.TotalAmount,
            requestedAt = order.RequestedAt,
            items = orderItems.Select(i => new { itemId = i.ItemId, quantity = i.Quantity, unitPrice = i.UnitPrice, totalPrice = i.TotalPrice }).ToList()
        };
        
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = order.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "LAUNDRY_ORDER",
            AggregateId = order.Id,
            AggregateVersion = 1,
            EventType = "LAUNDRY_ORDER_CREATED",
            Sequence = 1,
            IdempotencyKey = Guid.NewGuid().ToString(),
            PayloadJson = JsonSerializer.Serialize(payloadObj)
        });

        await _dbContext.SaveChangesAsync();
        return order.Id;
    }

    public async Task UpdateLaundryOrderStatusAsync(string orderId, string status, string userId, string deviceId)
    {
        var order = await _dbContext.LaundryOrders.FindAsync(orderId);
        if (order == null) throw new Exception("Laundry order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId);
        
        var previousStatus = order.Status;
        if (previousStatus == status) return;

        var allowedTransitions = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
        {
            ["PENDING"] = ["COLLECTED", "CANCELLED"],
            ["COLLECTED"] = ["WASHING", "CANCELLED"],
            ["WASHING"] = ["READY", "CANCELLED"],
            ["READY"] = ["DELIVERED", "CANCELLED"],
            ["DELIVERED"] = [],
            ["CANCELLED"] = []
        };
        if (!allowedTransitions.TryGetValue(previousStatus, out var allowed) || !allowed.Contains(status, StringComparer.OrdinalIgnoreCase))
            throw new InvalidOperationException($"Cannot transition laundry order from {previousStatus} to {status}.");
        
        order.Status = status;
        order.UpdatedAt = DateTime.UtcNow;
        if (status == "COLLECTED") order.CollectedAt = DateTime.UtcNow;
        if (status == "READY") order.ReadyAt = DateTime.UtcNow;
        
        int eventVersion = order.Version;
        order.Version++;
        
        _dbContext.LaundryOrderStatusHistory.Add(new LocalLaundryOrderStatusHistory
        {
            Id = Guid.NewGuid().ToString(),
            LaundryOrderId = order.Id,
            PreviousStatus = previousStatus,
            NewStatus = status,
            ChangedBy = userId,
            ChangedAt = DateTime.UtcNow,
            DeviceId = deviceId
        });
        
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = order.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "LAUNDRY_ORDER",
            AggregateId = order.Id,
            AggregateVersion = eventVersion,
            EventType = "LAUNDRY_STATUS_UPDATED",
            Sequence = order.Version,
            IdempotencyKey = Guid.NewGuid().ToString(),
            PayloadJson = JsonSerializer.Serialize(new { status = status })
        });
        
        await _dbContext.SaveChangesAsync();
    }

    public async Task DeliverLaundryOrderAsync(string orderId, string userId, string deviceId)
    {
        var order = await _dbContext.LaundryOrders.FindAsync(orderId);
        if (order == null) throw new Exception("Laundry order not found");
        await AssertNightAuditAllowsAsync(order.PropertyId);
        
        if (order.Status == "DELIVERED") return;
        if (order.Status != "READY")
            throw new InvalidOperationException($"Cannot deliver laundry order while it is {order.Status}. Mark it READY first.");
        var frontdeskSession = await GetActiveFrontdeskSessionAsync(order.PropertyId, userId);
        if (frontdeskSession == null)
            throw new InvalidOperationException("Open your front desk cashier session before delivering laundry.");
        
        var previousStatus = order.Status;
        order.Status = "DELIVERED";
        order.DeliveredAt = DateTime.UtcNow;
        order.DeliveredBy = userId;
        order.UpdatedAt = DateTime.UtcNow;
        int eventVersion = order.Version;
        order.Version++;
        
        _dbContext.LaundryOrderStatusHistory.Add(new LocalLaundryOrderStatusHistory
        {
            Id = Guid.NewGuid().ToString(),
            LaundryOrderId = order.Id,
            PreviousStatus = previousStatus,
            NewStatus = "DELIVERED",
            ChangedBy = userId,
            ChangedAt = DateTime.UtcNow,
            DeviceId = deviceId
        });
        
        var idempotencyKey = $"{order.Id}_DELIVERY_FOLIO_CHARGE";
        
        // Find reservation folio
        var reservation = await _dbContext.Reservations.FirstOrDefaultAsync(r => r.Id == order.ReservationId);
        var folio = reservation?.CorporateAccountId != null
            ? await _dbContext.Folios.FirstOrDefaultAsync(f => f.CorporateAccountId == reservation.CorporateAccountId && f.Type == "CITY_LEDGER" && f.Status == "OPEN")
            : await _dbContext.Folios.FirstOrDefaultAsync(f => f.ReservationId == order.ReservationId);
        if (folio != null && order.TotalAmount > 0)
        {
            if (folio.CorporateAccountId != null)
            {
                var corporateAccount = await _dbContext.CorporateAccounts.FirstOrDefaultAsync(account => account.Id == folio.CorporateAccountId);
                if (corporateAccount == null || !corporateAccount.IsActive)
                    throw new InvalidOperationException("This corporate account is inactive and cannot accept laundry charges.");
                if (corporateAccount.CreditLimit > 0 && !corporateAccount.ExemptFromHighBalance && folio.NetBalance + order.TotalAmount > corporateAccount.CreditLimit)
                    throw new InvalidOperationException("CREDIT_LIMIT_EXCEEDED: Laundry charge exceeds the corporate account credit limit.");
            }
            if (!CheckFolioIdempotency(folio, idempotencyKey))
            {
                folio.TotalCharges += order.TotalAmount;
                var creditApplicationAmount = Math.Min(folio.AvailableCredit, order.TotalAmount);
                folio.AvailableCredit -= creditApplicationAmount;
                ApplyCreditToTransactionsJson(folio, creditApplicationAmount);
                folio.UpdatedAt = DateTime.UtcNow;
                folio.IsDirty = true;
                folio.LocalSequence++;
                int folioEventVersion = folio.Version;
                folio.Version++;

                var newItem = new
                {
                    id = Guid.NewGuid().ToString(),
                    amount = order.TotalAmount,
                    description = $"Laundry Service - {order.ServiceType}",
                    type = "CHARGE",
                    source = "LAUNDRY",
                    reservationId = reservation?.Id ?? folio.ReservationId,
                    idempotencyKey = idempotencyKey,
                    createdAt = DateTime.UtcNow
                };

                UpdateFolioTransactionsJson(folio, "items", newItem);
                if (creditApplicationAmount > 0)
                {
                    UpdateFolioTransactionsJson(folio, "creditApplications", new
                    {
                        id = Guid.NewGuid().ToString(),
                        amount = creditApplicationAmount,
                        source = "LAUNDRY",
                        description = $"Applied guest credit to Laundry Service - {order.ServiceType}",
                        status = "PENDING_SYNC",
                        idempotencyKey = $"CREDIT_APPLICATION:{idempotencyKey}",
                        createdAt = DateTime.UtcNow
                    });
                }

                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    PropertyId = folio.PropertyId,
                    DeviceId = deviceId,
                    OperatorId = userId,
                    AggregateType = "FOLIO",
                    AggregateId = folio.Id,
                    AggregateVersion = folioEventVersion,
                    EventType = "POST_CHARGE",
                    Sequence = folio.LocalSequence,
                    IdempotencyKey = idempotencyKey,
                    PayloadJson = JsonSerializer.Serialize(new { 
                        amount = order.TotalAmount, 
                        description = $"Laundry Service - {order.ServiceType}", 
                        currency = folio.Currency ?? "NGN", 
                        businessDate = frontdeskSession.BusinessDate,
                        originalBusinessDate = frontdeskSession.BusinessDate,
                        idempotencyKey = idempotencyKey,
                        source = "LAUNDRY",
                        creditApplicationAmount,
                        creditApplicationKey = creditApplicationAmount > 0 ? $"CREDIT_APPLICATION:{idempotencyKey}" : null,
                        frontdeskSessionId = frontdeskSession.Id,
                        reservationId = reservation?.Id ?? folio.ReservationId,
                        guestId = reservation?.GuestId
                    })
                });
            }
        }
        
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            PropertyId = order.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "LAUNDRY_ORDER",
            AggregateId = order.Id,
            AggregateVersion = eventVersion,
            EventType = "LAUNDRY_STATUS_UPDATED",
            Sequence = order.Version,
            IdempotencyKey = Guid.NewGuid().ToString(),
            PayloadJson = JsonSerializer.Serialize(new { status = "DELIVERED" })
        });
        
        await _dbContext.SaveChangesAsync();

        // A delivered laundry charge can consume previous-stay guest credit
        // after any same-folio credit has been applied above. Keep this as a
        // separate allocation event so the cloud can validate it atomically.
        if (folio != null && reservation?.GuestId != null && order.TotalAmount > 0)
        {
            var availableGuestCredit = await GetUnusedGuestCreditAsync(reservation.GuestId);
            var amountToApply = Math.Min(order.TotalAmount, availableGuestCredit);
            if (amountToApply > 0.01m)
            {
                await ApplyGuestCreditAsync(
                    folio.Id,
                    null,
                    reservation.GuestId,
                    amountToApply,
                    userId,
                    deviceId,
                    frontdeskSession.BusinessDate,
                    mirrorAsFolioCredit: false);
            }
        }
    }

    /// <summary>
    /// Marks a KOT as PRINTED so the KotPrintService background worker never
    /// re-queues it. Call this after any successful manual reprint.
    /// </summary>
    public async Task MarkKotPrintedAsync(string kotNumber)
    {
        var kot = await _dbContext.PosKots.FirstOrDefaultAsync(k => k.KotNumber == kotNumber);
        if (kot == null) return;
        kot.PrintStatus = "PRINTED";
        kot.PrintedAt = DateTime.UtcNow;
        await _dbContext.SaveChangesAsync();
    }

    #endregion

    #region Guest Credit (Offline Allocation Model)

    /// <summary>
    /// Returns all guests who have available credit for this property.
    /// Available = REFUND_OWED entry amount - SUM of all local allocations.
    /// Guests with zero or negative available credit are excluded.
    /// </summary>
    public async Task<List<GuestCreditSummary>> GetGuestCreditsAsync(string propertyId)
    {
        var entries = await _dbContext.CityLedgerEntries
            .Where(e => e.PropertyId == propertyId && e.Type == "REFUND_OWED" && (e.Status == "OPEN" || e.Status == null))
            .ToListAsync();

        if (entries.Count == 0) return [];

        var entryIds = entries.Select(e => e.Id).ToList();

        // Fetch all local allocations for these entries
        var allocations = await _dbContext.CityLedgerAllocations
            .Where(a => entryIds.Contains(a.CreditEntryId) && a.SyncStatus != "CONFLICTED")
            .ToListAsync();

        var allocationsByEntry = allocations
            .GroupBy(a => a.CreditEntryId)
            .ToDictionary(g => g.Key, g => g.Sum(a => a.Amount));

        var guestIds = entries.Select(e => e.GuestId).Where(g => g != null).Distinct().ToList();
        var guests = await _dbContext.Guests
            .Where(g => guestIds.Contains(g.Id))
            .ToDictionaryAsync(g => g.Id, g => g);

        var summaries = new List<GuestCreditSummary>();
        foreach (var entryGroup in entries.GroupBy(e => e.GuestId))
        {
            var totalCredit = entryGroup.Sum(e => e.Amount);
            var totalAllocated = entryGroup.Sum(e => allocationsByEntry.TryGetValue(e.Id, out var a) ? a : 0m);
            var available = totalCredit - totalAllocated;

            if (available <= 0.01m) continue;

            var guestId = entryGroup.Key;
            guests.TryGetValue(guestId ?? "", out var guest);

            summaries.Add(new GuestCreditSummary
            {
                GuestId = guestId ?? "",
                GuestName = guest != null ? $"{guest.FirstName} {guest.LastName}".Trim() : "Unknown Guest",
                GuestPhone = guest?.Phone ?? "",
                GuestEmail = guest?.Email ?? "",
                AvailableAmount = available,
                Currency = entryGroup.First().Currency,
                LastActivityAt = entryGroup.Max(e => e.CreatedAt),
                // Carry the entry ids so the UI can send them to ApplyGuestCreditAsync
                CreditEntryIds = entryGroup.Select(e => e.Id).ToList(),
                CreditEntries = entryGroup
                    .Where(e => e.Amount - (allocationsByEntry.TryGetValue(e.Id, out var allocatedAmount) ? allocatedAmount : 0m) > 0.01m)
                    .Select(e => new GuestCreditSummary.CreditEntrySummary
                    {
                        Id = e.Id,
                        AvailableAmount = e.Amount - (allocationsByEntry.TryGetValue(e.Id, out var allocatedAmount) ? allocatedAmount : 0m)
                    })
                    .ToList()
            });
        }

        return summaries;
    }

    public async Task<List<object>> GetFrontDeskCityLedgerAsync(string propertyId)
    {
        var entries = await _dbContext.CityLedgerEntries
            .Where(e => e.PropertyId == propertyId && ((e.Type == "TRANSFER_IN" && (e.Status == "OPEN" || e.Status == "PENDING_SETTLEMENT")) || (e.Type == "PAYMENT" && e.Status == "OPEN")))
            .OrderByDescending(e => e.CreatedAt)
            .ToListAsync();
        var allocations = await _dbContext.CityLedgerAllocations.Where(a => a.PropertyId == propertyId).ToListAsync();
        var corporates = await _dbContext.CorporateAccounts.Where(a => a.PropertyId == propertyId).ToListAsync();
        var guests = await _dbContext.Guests.ToDictionaryAsync(g => g.Id, g => $"{g.FirstName} {g.LastName}".Trim());
        var rows = entries.Select(entry => {
            var paid = allocations.Where(a => a.InvoiceId == entry.InvoiceId).Sum(a => a.Amount);
            var corporate = corporates.FirstOrDefault(c => c.CityLedgerAccountId == entry.AccountId);
            if (entry.Type == "PAYMENT" && corporate == null) return null;
            var advancePaid = entry.Type == "PAYMENT" ? allocations.Where(a => a.CreditEntryId == entry.Id).Sum(a => a.Amount) : paid;
            return new {
                entryId = entry.Id, accountId = entry.AccountId, invoiceId = entry.InvoiceId, invoiceNumber = entry.Description ?? entry.Id,
                accountType = corporate == null ? "SKIPPER" : "CORPORATE", entryKind = entry.Type == "PAYMENT" ? "CORPORATE_ADVANCE" : "CITY_LEDGER_INVOICE", accountName = corporate?.Name ?? "Skipper / Walkout",
                guestName = entry.GuestId != null && guests.TryGetValue(entry.GuestId, out var name) ? name : null,
                amount = entry.Amount, paidAmount = advancePaid, outstandingAmount = Math.Max(0, entry.Amount - advancePaid),
                currency = entry.Currency, status = entry.Status, reference = entry.Description, createdAt = entry.CreatedAt,
            };
        }).Where(row => row != null && (row.outstandingAmount > 0.01m || row.status == "PENDING_SETTLEMENT")).Cast<object>().ToList();
        foreach (var corporate in corporates.Where(account => account.IsActive && !string.IsNullOrWhiteSpace(account.CityLedgerAccountId)))
        {
            // Keep a dedicated account row even when invoices exist. This is
            // the entry point for receiving an unapplied corporate advance;
            // it does not create another CityLedgerAccount.
            rows.Add(new { entryId = (string?)null, accountId = corporate.CityLedgerAccountId, invoiceId = (string?)null, invoiceNumber = "Corporate account / advance", accountType = "CORPORATE", entryKind = "CORPORATE_ADVANCE", accountName = corporate.Name, guestName = (string?)null, amount = 0m, paidAmount = 0m, outstandingAmount = 0m, currency = "NGN", status = "ACTIVE", reference = (string?)null, createdAt = DateTime.UtcNow });
        }
        return rows;
    }

    public async Task<object> QueueCityLedgerPaymentAsync(string entryId, string accountId, string? invoiceId, string accountType, decimal amount, string method, string reference, string userId, string deviceId, DateTime businessDate)
    {
        var entry = await _dbContext.CityLedgerEntries.FirstOrDefaultAsync(e => e.Id == entryId);
        if (entry == null) throw new InvalidOperationException("City ledger invoice not found.");
        if (!string.Equals(entry.Status, "OPEN", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("This city ledger balance is no longer open.");
        if (!string.Equals(entry.AccountId, accountId, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("City ledger account mismatch.");
        accountType = accountType.Trim().ToUpperInvariant();
        method = method.Trim().ToUpperInvariant();
        if (accountType is not ("CORPORATE" or "SKIPPER")) throw new InvalidOperationException("Invalid city ledger account type.");
        if (method is not ("CASH" or "BANK_TRANSFER" or "POS" or "CARD" or "CHEQUE" or "OTHER")) throw new InvalidOperationException("Invalid city ledger payment method.");
        if (string.IsNullOrWhiteSpace(reference)) throw new InvalidOperationException("A payment reference is required.");
        var isCorporate = string.Equals(accountType, "CORPORATE", StringComparison.OrdinalIgnoreCase);
        var isCorporateAdvance = isCorporate && string.Equals(entry.Type, "PAYMENT", StringComparison.OrdinalIgnoreCase);
        if (!string.Equals(entry.Type, "TRANSFER_IN", StringComparison.OrdinalIgnoreCase) && !isCorporateAdvance)
            throw new InvalidOperationException("Only open city ledger invoices or corporate advances can receive a payment.");
        var selectedInvoiceId = string.IsNullOrWhiteSpace(invoiceId) ? entry.InvoiceId : invoiceId;
        if (!isCorporate && string.IsNullOrWhiteSpace(selectedInvoiceId)) throw new InvalidOperationException("This walkout entry has no invoice reference.");
        if (amount <= 0) throw new InvalidOperationException("Settlement amount must be positive.");
        if (!isCorporate)
        {
            var allocated = (await _dbContext.CityLedgerAllocations
                .Where(a => a.InvoiceId == selectedInvoiceId)
                .Select(a => a.Amount)
                .ToListAsync())
                .Sum();
            if (amount > entry.Amount - allocated + 0.01m) throw new InvalidOperationException("Settlement exceeds the outstanding invoice balance.");
        }
        if (isCorporateAdvance)
        {
            var allocated = (await _dbContext.CityLedgerAllocations
                .Where(a => a.CreditEntryId == entryId)
                .Select(a => a.Amount)
                .ToListAsync()).Sum();
            if (amount > entry.Amount - allocated + 0.01m) throw new InvalidOperationException("Settlement exceeds the available corporate credit.");
        }
        var frontdeskSession = await GetActiveFrontdeskSessionAsync(entry.PropertyId, userId);
        if (frontdeskSession == null) throw new InvalidOperationException("An open Front Desk shift is required before posting a city ledger payment.");
        var property = await _dbContext.Properties.FindAsync(entry.PropertyId);
        businessDate = property?.BusinessDate.Date ?? businessDate.Date;
        var operationId = Guid.NewGuid().ToString();
        // A ledger entry can receive more than one offline payment over its
        // lifetime.  Do not leave the outbox event at LocalOutboxEvent's
        // default version (1), otherwise the cloud event stream sees every
        // payment as the same stale mutation.
        var aggregateVersion = Math.Max(1, entry.Version);
        entry.Version = aggregateVersion + 1;
        if (!isCorporateAdvance) entry.Status = "PENDING_SETTLEMENT";
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent {
            Id = Guid.NewGuid().ToString(), IdempotencyKey = operationId, PropertyId = entry.PropertyId, DeviceId = deviceId, OperatorId = userId,
            AggregateType = "CITY_LEDGER", AggregateId = entry.Id, EventType = "CITY_LEDGER_PAYMENT",
            AggregateVersion = aggregateVersion,
            PayloadJson = JsonSerializer.Serialize(new { accountId = entry.AccountId, invoiceId = isCorporate ? null : selectedInvoiceId, accountType = isCorporate ? "CORPORATE" : "SKIPPER", frontdeskSessionId = frontdeskSession.Id, shiftReference = frontdeskSession.ShiftReference, amount, method, reference, businessDate, entryId, timestamp = DateTime.UtcNow }),
            Status = "PENDING", CreatedAt = DateTime.UtcNow
        });
        await _dbContext.SaveChangesAsync();
        return new { success = true, pendingSync = true, operationId };
    }

    public async Task<object> QueueCorporateAdvancePaymentAsync(string accountId, decimal amount, string method, string reference, string userId, string deviceId, DateTime businessDate)
    {
        var corporate = await _dbContext.CorporateAccounts.FirstOrDefaultAsync(account => account.CityLedgerAccountId == accountId && account.IsActive);
        if (corporate == null) throw new InvalidOperationException("Active corporate account not found.");
        if (amount <= 0) throw new InvalidOperationException("Advance amount must be positive.");
        method = method.Trim().ToUpperInvariant();
        if (method is not ("CASH" or "BANK_TRANSFER" or "POS" or "CARD" or "CHEQUE" or "OTHER")) throw new InvalidOperationException("Invalid city ledger payment method.");
        if (string.IsNullOrWhiteSpace(reference)) throw new InvalidOperationException("A payment reference is required.");
        var frontdeskSession = await GetActiveFrontdeskSessionAsync(corporate.PropertyId, userId);
        if (frontdeskSession == null) throw new InvalidOperationException("An open Front Desk shift is required before receiving an advance.");
        var operationId = Guid.NewGuid().ToString();
        var entryId = Guid.NewGuid().ToString();
        var entry = new LocalCityLedgerEntry { Id = entryId, PropertyId = corporate.PropertyId, OrganizationId = corporate.OrganizationId, AccountId = accountId, Type = "PAYMENT", Amount = amount, Currency = "NGN", Status = "OPEN", Description = "Unapplied corporate advance", IdempotencyKey = operationId, BusinessDate = frontdeskSession.BusinessDate, CreatedAt = DateTime.UtcNow, Version = 1 };
        _dbContext.CityLedgerEntries.Add(entry);
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent { Id = Guid.NewGuid().ToString(), IdempotencyKey = operationId, PropertyId = corporate.PropertyId, DeviceId = deviceId, OperatorId = userId, AggregateType = "CITY_LEDGER", AggregateId = entryId, AggregateVersion = 1, EventType = "CITY_LEDGER_PAYMENT", PayloadJson = JsonSerializer.Serialize(new { accountId, invoiceId = (string?)null, accountType = "CORPORATE", isCorporateAdvance = true, frontdeskSessionId = frontdeskSession.Id, shiftReference = frontdeskSession.ShiftReference, amount, method, reference, businessDate = frontdeskSession.BusinessDate, entryId, timestamp = DateTime.UtcNow }), Status = "PENDING", CreatedAt = DateTime.UtcNow });
        await _dbContext.SaveChangesAsync();
        return new { success = true, pendingSync = true, operationId };
    }

    /// <summary>
    /// Atomically applies guest credit to a folio offline.
    ///
    /// Invariants (all or nothing):
    ///   1. Validates sufficient available credit
    ///   2. Creates LocalCityLedgerAllocation
    ///   3. Posts a negative PAYMENT item on the folio
    ///   4. Queues GUEST_CREDIT_APPLICATION outbox event
    ///
    /// Returns false if credit is insufficient or the folio is not found.
    /// </summary>
    public async Task<(bool Success, string? Error)> ApplyGuestCreditAsync(
        string folioId,
        string? creditEntryId,
        string guestId,
        decimal amount,
        string appliedBy,
        string deviceId,
        DateTime businessDate,
        bool mirrorAsFolioCredit = false)
    {
        await using var tx = await _dbContext.Database.BeginTransactionAsync();
        try
        {
            // ── 1. Load and validate credit entries ───────────────────────────
            var query = _dbContext.CityLedgerEntries
                .Where(e => e.GuestId == guestId && e.Status == "OPEN");

            if (!string.IsNullOrEmpty(creditEntryId))
            {
                query = query.Where(e => e.Id == creditEntryId && e.Type == "REFUND_OWED");
            }
            else
            {
                query = query.Where(e => e.Type == "REFUND_OWED").OrderBy(e => e.CreatedAt);
            }

            var entries = await query.ToListAsync();

            if (!entries.Any()) return (false, "No available credit entries found.");

            // ── 2. Load folio ─────────────────────────────────────────────────
            var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == folioId);
            if (folio == null) return (false, "Folio not found.");
            if (folio.Status == "CLOSED") return (false, "Cannot apply credit to a closed folio.");
            var frontdeskSession = await GetActiveFrontdeskSessionAsync(folio.PropertyId, appliedBy);
            if (frontdeskSession == null)
                return (false, "Open your front desk cashier session before applying guest credit.");

            // ── 3. Distribute amount across entries ───────────────────────────
            decimal remainingToApply = amount;
            var allocations = new List<LocalCityLedgerAllocation>();
            var outboxEvents = new List<LocalOutboxEvent>();

            foreach (var entry in entries)
            {
                if (remainingToApply <= 0) break;

                var existingAllocations = (await _dbContext.CityLedgerAllocations
                    .Where(a => a.CreditEntryId == entry.Id && a.SyncStatus != "CONFLICTED")
                    .Select(a => a.Amount)
                    .ToListAsync())
                    .Sum();

                var available = entry.Amount - existingAllocations;
                if (available <= 0.01m) continue;

                if (!string.Equals(entry.Currency, folio.Currency ?? "NGN", StringComparison.OrdinalIgnoreCase))
                    return (false, "Credit currency does not match folio currency.");

                var applyNow = Math.Min(available, remainingToApply);
                var offlineOperationId = Guid.NewGuid().ToString();
                
                var allocation = new LocalCityLedgerAllocation
                {
                    Id = Guid.NewGuid().ToString(),
                    CreditEntryId = entry.Id,
                    FolioId = folioId,
                    GuestId = guestId,
                    PropertyId = folio.PropertyId,
                    Amount = applyNow,
                    Currency = folio.Currency ?? "NGN",
                    OfflineOperationId = offlineOperationId,
                    AppliedBy = appliedBy,
                    DeviceId = deviceId,
                    BusinessDate = businessDate,
                    CreatedAt = DateTime.UtcNow,
                    SyncStatus = "PENDING"
                };

                // A credit entry can be applied to more than one folio over
                // time.  Use a monotonic version for each queued application
                // instead of LocalOutboxEvent's default version (1).
                var aggregateVersion = Math.Max(1, entry.Version);
                entry.Version = aggregateVersion + 1;
                
                _dbContext.CityLedgerAllocations.Add(allocation);
                allocations.Add(allocation);

                // Queue GUEST_CREDIT_APPLICATION outbox event per allocation
                var outboxEvent = new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    IdempotencyKey = offlineOperationId,
                    AggregateType = "CITY_LEDGER",
                    AggregateId = entry.Id,
                    AggregateVersion = aggregateVersion,
                    EventType = "GUEST_CREDIT_APPLICATION",
                    PayloadJson = System.Text.Json.JsonSerializer.Serialize(new
                    {
                        type = "GUEST_CREDIT_APPLICATION",
                        guestId,
                        folioId,
                        creditEntryId = entry.Id,
                        allocationId = allocation.Id,
                        offlineOperationId,
                        amount = applyNow,
                        currency = folio.Currency ?? "NGN",
                        appliedBy,
                        deviceId,
                        frontdeskSessionId = frontdeskSession.Id,
                        businessDate = businessDate.ToString("yyyy-MM-dd"),
                        timestamp = DateTime.UtcNow.ToString("O")
                    }),
                    Status = "PENDING",
                    CreatedAt = DateTime.UtcNow
                };
                _dbContext.OutboxEvents.Add(outboxEvent);

                // Keep each allocation as a separate local payment so a
                // rejected allocation can be reversed without reversing
                // other successful allocations from the same request.
                UpdateFolioTransactionsJson(folio, "payments", new
                {
                    id = Guid.NewGuid().ToString(),
                    amount = applyNow,
                    method = "GUEST_CREDIT",
                    type = "PAYMENT",
                    status = "COMPLETED",
                    idempotencyKey = $"dep_pay_{offlineOperationId}",
                    createdAt = DateTime.UtcNow
                });

                remainingToApply -= applyNow;
            }

            if (remainingToApply > 0.01m)
            {
                return (false, $"Insufficient credit. Requested: {amount:F2}, but only {(amount - remainingToApply):F2} was available.");
            }

            // ── 4. Mark fully-consumed entries as SETTLED locally ─────────────
            // This ensures GetGuestCreditsAsync does not re-show the credit as
            // available when the outbox event is still PENDING (not yet synced).
            // The server will independently set SETTLED when it processes the
            // GUEST_CREDIT_APPLICATION outbox event; this is the local mirror.
            foreach (var entry in entries)
            {
                var totalAllocated = (await _dbContext.CityLedgerAllocations
                    .Where(a => a.CreditEntryId == entry.Id && a.SyncStatus != "CONFLICTED")
                    .Select(a => a.Amount)
                    .ToListAsync())
                    .Sum();
                if (totalAllocated >= entry.Amount - 0.01m)
                {
                    entry.Status = "SETTLED";
                    _dbContext.CityLedgerEntries.Update(entry);
                }
            }

            // A previous-stay guest credit is already represented by the city
            // ledger entry/allocation. Only advance deposits need a local
            // FolioCredit mirror; otherwise the same money appears twice.
            var mirrorIdempotencyKey = allocations.FirstOrDefault()?.OfflineOperationId ?? Guid.NewGuid().ToString();
            if (mirrorAsFolioCredit)
            {
                UpdateFolioTransactionsJson(folio, "credits", new
                {
                    id = Guid.NewGuid().ToString(), amount, remainingAmount = amount,
                    method = "GUEST_CREDIT", reference = "", notes = "Applied guest credit (offline)",
                    type = "ADVANCE_DEPOSIT", status = "PENDING_SYNC", idempotencyKey = mirrorIdempotencyKey,
                    createdAt = DateTime.UtcNow
                });
            }

            // Update folio balance
            folio.TotalPayments += amount;
            if (mirrorAsFolioCredit)
            {
                folio.AvailableCredit += amount;
                if (folio.NetBalance > 0m)
                {
                    var debitAmount = Math.Min(folio.NetBalance, amount);
                    ApplyCreditToTransactionsJson(folio, debitAmount);
                    folio.AvailableCredit -= debitAmount;
                }
            }

            folio.IsDirty = true;
            folio.LocalSequence++;
            folio.Version += 1;
            _dbContext.Folios.Update(folio);

            await _dbContext.SaveChangesAsync();
            await tx.CommitAsync();

            return (true, null);
        }
        catch (Exception ex)
        {
            await tx.RollbackAsync();
            return (false, $"Transaction failed: {ex.Message}");
        }
    }

    /// <summary>
    /// Called by SyncEngine when the cloud rejects a GUEST_CREDIT_APPLICATION
    /// with a 409 CONFLICT.  Marks the local allocation as CONFLICTED so the
    /// UI can display a meaningful message to Front Desk.
    /// </summary>
    public async Task MarkCreditAllocationConflictedAsync(string offlineOperationId, string serverMessage)
    {
        var allocation = await _dbContext.CityLedgerAllocations
            .FirstOrDefaultAsync(a => a.OfflineOperationId == offlineOperationId);

        if (allocation == null) return;

        allocation.SyncStatus = "CONFLICTED";
        allocation.ConflictReason = "INSUFFICIENT_CREDIT";
        allocation.ServerMessage = serverMessage;

        // The local mirror was optimistic. Remove only this allocation's
        // payment and make the credit available again locally; successful
        // allocations from the same request remain untouched.
        var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == allocation.FolioId);
        if (folio != null)
        {
            folio.TotalPayments = Math.Max(0m, folio.TotalPayments - allocation.Amount);
            RemoveFolioPaymentFromTransactionsJson(folio, $"dep_pay_{offlineOperationId}");
            folio.IsDirty = true;
        }

        var entry = await _dbContext.CityLedgerEntries.FirstOrDefaultAsync(e => e.Id == allocation.CreditEntryId);
        if (entry != null && entry.Status == "SETTLED")
        {
            var activeAllocated = (await _dbContext.CityLedgerAllocations
                .Where(a => a.CreditEntryId == entry.Id && a.SyncStatus != "CONFLICTED")
                .Select(a => a.Amount)
                .ToListAsync()).Sum();
            if (activeAllocated < entry.Amount - 0.01m) entry.Status = "OPEN";
        }

        await _dbContext.SaveChangesAsync();
    }

    private void RemoveFolioPaymentFromTransactionsJson(LocalFolio folio, string idempotencyKey)
    {
        if (string.IsNullOrWhiteSpace(folio.TransactionsJson)) return;
        try
        {
            var root = System.Text.Json.Nodes.JsonNode.Parse(folio.TransactionsJson) as System.Text.Json.Nodes.JsonObject;
            if (root?["payments"] is not System.Text.Json.Nodes.JsonArray payments) return;

            for (var i = payments.Count - 1; i >= 0; i--)
            {
                if (payments[i] is not System.Text.Json.Nodes.JsonObject payment) continue;
                if (payment["idempotencyKey"]?.GetValue<string>() != idempotencyKey) continue;
                payments.RemoveAt(i);
                break;
            }

            folio.TransactionsJson = root!.ToJsonString();
        }
        catch
        {
            // The accounting total is still corrected; malformed legacy JSON
            // must not prevent the conflict from being surfaced.
        }
    }

    private bool RemoveFolioItemFromTransactionsJson(LocalFolio folio, string idempotencyKey)
        => RemoveFolioItemFromTransactionsJson(folio, idempotencyKey, out _);

    private bool RemoveFolioItemFromTransactionsJson(LocalFolio folio, string idempotencyKey, out string? removedType)
    {
        removedType = null;
        if (string.IsNullOrWhiteSpace(folio.TransactionsJson)) return false;
        try
        {
            var root = JsonNode.Parse(folio.TransactionsJson) as JsonObject;
            if (root?["items"] is not JsonArray items) return false;
            var removed = false;
            for (var i = items.Count - 1; i >= 0; i--)
            {
                if (items[i] is JsonObject item && item["idempotencyKey"]?.GetValue<string>() == idempotencyKey)
                {
                    removedType ??= item["type"]?.GetValue<string>();
                    items.RemoveAt(i);
                    removed = true;
                }
            }
            folio.TransactionsJson = root.ToJsonString();
            return removed;
        }
        catch
        {
            // The authoritative totals are corrected separately; malformed
            // legacy transaction JSON must not prevent state reconciliation.
            return false;
        }
    }

    public async Task MarkCreditAllocationRetryingAsync(string offlineOperationId, string serverMessage)
    {
        var allocation = await _dbContext.CityLedgerAllocations
            .FirstOrDefaultAsync(a => a.OfflineOperationId == offlineOperationId);

        if (allocation == null) return;

        allocation.SyncStatus = "PENDING";
        allocation.ConflictReason = null;
        allocation.ServerMessage = serverMessage;
        await _dbContext.SaveChangesAsync();
    }

    /// <summary>
    /// One-time startup reconciliation: scans all local REFUND_OWED entries that
    /// are still OPEN and marks any that are fully covered by existing local
    /// allocations as SETTLED.
    ///
    /// This repairs guest-credit records that were left OPEN by older app versions
    /// before the ApplyGuestCreditAsync SETTLED-status fix was deployed (e.g.
    /// Michael Margret's 60,000 credit showing as available after it was already
    /// applied to a folio yesterday).
    ///
    /// Safe to call every startup — it is a no-op when nothing needs correcting.
    /// </summary>
    public async Task ReconcileGuestCreditStatusesAsync()
    {
        var openEntries = await _dbContext.CityLedgerEntries
            .Where(e => e.Type == "REFUND_OWED" && (e.Status == "OPEN" || e.Status == null))
            .ToListAsync();

        if (!openEntries.Any()) return;

        var entryIds = openEntries.Select(e => e.Id).ToList();
        // Do not use SQL GROUP BY/SUM here: SQLite's provider cannot aggregate
        // EF-mapped decimal values. The list is already limited to local credit
        // entries, so grouping in managed code is both portable and equivalent.
        var allocationSums = (await _dbContext.CityLedgerAllocations
            .Where(a => entryIds.Contains(a.CreditEntryId))
            .Select(a => new { a.CreditEntryId, a.Amount })
            .ToListAsync())
            .GroupBy(a => a.CreditEntryId)
            .Select(g => new { EntryId = g.Key, Total = g.Sum(a => a.Amount) })
            .ToList();

        var sumByEntry = allocationSums.ToDictionary(x => x.EntryId, x => x.Total);

        var changed = 0;
        foreach (var entry in openEntries)
        {
            if (sumByEntry.TryGetValue(entry.Id, out var allocated) && allocated >= entry.Amount - 0.01m)
            {
                entry.Status = "SETTLED";
                _dbContext.CityLedgerEntries.Update(entry);
                changed++;
            }
        }

        if (changed > 0)
        {
            await _dbContext.SaveChangesAsync();
        }
    }

    #endregion
}
