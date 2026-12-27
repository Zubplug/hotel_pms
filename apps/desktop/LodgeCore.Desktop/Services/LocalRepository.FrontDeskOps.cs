using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    public async Task<string?> GetStaffDisplayNameAsync(string staffId)
    {
        var staff = await _dbContext.Staff.AsNoTracking().FirstOrDefaultAsync(s => s.Id == staffId);
        return staff != null ? $"{staff.FirstName} {staff.LastName}".Trim() : null;
    }

    public async Task<object> GetStayTimingPolicyAsync(string propertyId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var prop = await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == propertyId);
        object? policy = null;
        if (!string.IsNullOrWhiteSpace(prop?.StayTimingPolicyJson))
        {
            try { policy = JsonSerializer.Deserialize<object>(prop.StayTimingPolicyJson); } catch { }
        }
        return new
        {
            checkInTime = string.IsNullOrWhiteSpace(prop?.CheckInTime) ? "14:00" : prop.CheckInTime,
            checkOutTime = string.IsNullOrWhiteSpace(prop?.CheckOutTime) ? "12:00" : prop.CheckOutTime,
            timezone = string.IsNullOrWhiteSpace(prop?.Timezone) ? "Africa/Lagos" : prop.Timezone,
            baseCurrency = string.IsNullOrWhiteSpace(prop?.Currency) ? "NGN" : prop.Currency,
            policy
        };
    }

    public async Task<object> GetGuestServiceCatalogAsync(string propertyId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var prop = await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == propertyId);
        object? items = null;
        if (!string.IsNullOrWhiteSpace(prop?.GuestServiceCatalogJson))
        {
            try { items = JsonSerializer.Deserialize<object>(prop.GuestServiceCatalogJson); } catch { }
        }
        return new
        {
            baseCurrency = string.IsNullOrWhiteSpace(prop?.Currency) ? "NGN" : prop.Currency,
            items
        };
    }

    public async Task<object> UpdateReservationStayTimingAsync(
        string reservationId,
        bool? earlyCheckIn,
        bool? lateCheckOut,
        decimal? earlyCheckInCharge,
        decimal? lateCheckOutCharge,
        bool postChargeToFolio,
        string userId,
        string deviceId,
        string? notes = null,
        string? concessionJson = null)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var reservation = await _dbContext.Reservations
            .Include(r => r.Folio)
            .FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null)
            throw new InvalidOperationException("Reservation not found locally.");

        if (earlyCheckIn.HasValue) reservation.EarlyCheckIn = earlyCheckIn.Value;
        if (lateCheckOut.HasValue) reservation.LateCheckOut = lateCheckOut.Value;
        if (!string.IsNullOrWhiteSpace(notes))
        {
            reservation.InternalNotes = string.IsNullOrWhiteSpace(reservation.InternalNotes)
                ? notes.Trim()
                : $"{reservation.InternalNotes}\n{notes.Trim()}";
        }
        reservation.UpdatedAt = DateTime.UtcNow;
        reservation.Version += 1;
        reservation.IsDirty = true;

        object? concessionObj = null;
        if (!string.IsNullOrWhiteSpace(concessionJson))
        {
            try { concessionObj = JsonSerializer.Deserialize<object>(concessionJson); } catch { }
        }

        var opId = $"stay-timing:{reservationId}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = reservation.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "RESERVATION",
            AggregateId = reservationId,
            EventType = "UPDATE_STAY_TIMING",
            AggregateVersion = reservation.Version,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                earlyCheckIn = reservation.EarlyCheckIn,
                lateCheckOut = reservation.LateCheckOut,
                earlyCheckInCharge,
                lateCheckOutCharge,
                notes,
                concession = concessionObj,
                source = "OFFLINE_FRONTDESK"
            })
        });

        var postedCharges = new List<object>();
        if (concessionObj == null && postChargeToFolio && reservation.Folio != null)
        {
            var localProp = await _dbContext.Properties.AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == reservation.PropertyId);
            var currency = reservation.Currency ?? reservation.Folio.Currency ?? "NGN";
            var refCode = reservation.ConfirmationNumber ?? reservation.Id;

            void QueueFeeLine(string lineOpId, decimal lineAmount, string lineDesc, string lineType, string revCat, string revClass)
            {
                if (lineAmount <= 0m) return;
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    IdempotencyKey = lineOpId,
                    PropertyId = reservation.PropertyId,
                    DeviceId = deviceId,
                    OperatorId = userId,
                    AggregateType = "FOLIO",
                    AggregateId = reservation.Folio.Id,
                    EventType = "POST_CHARGE",
                    AggregateVersion = Math.Max(1, reservation.Folio.Version),
                    Status = "PENDING",
                    CreatedAt = DateTime.UtcNow,
                    PayloadJson = JsonSerializer.Serialize(new
                    {
                        amount = lineAmount,
                        description = lineDesc,
                        type = lineType,
                        source = "MANUAL",
                        revenueCategory = revCat,
                        revenueClass = revClass,
                        currency,
                        reservationId = reservation.Id,
                        guestId = reservation.GuestId
                    })
                });
            }

            void QueueFee(string kind, string label, decimal? amt, bool enabled)
            {
                if (!enabled || !amt.HasValue || amt.Value <= 0m) return;
                var feeOpId = $"{opId}:{kind}";
                var breakdown = DecomposeRoomRate(amt.Value, localProp?.RateBreakdownJson, hasDiscount: false, corporateFoodAllocationOverride: false);
                var netAmount = breakdown.NetAccommodation;
                var vatAmount = breakdown.VatAmount;
                var scAmount = breakdown.ServiceChargeAmount;
                var totalPosted = netAmount + vatAmount + scAmount;

                reservation.Folio.TotalCharges += totalPosted;
                if (reservation.Folio.CloudBalance.HasValue) reservation.Folio.CloudBalance += totalPosted;
                reservation.Folio.UpdatedAt = DateTime.UtcNow;
                reservation.Folio.IsDirty = true;

                // 1. Net Room Fee (GL 4050 / ROOM)
                QueueFeeLine(
                    feeOpId,
                    netAmount,
                    $"{label}{(vatAmount > 0m || scAmount > 0m ? " (Net)" : "")} ({refCode})",
                    "CHARGE",
                    "ROOM",
                    kind);

                // 2. VAT (GL 2200 / TAX)
                if (vatAmount > 0m)
                {
                    QueueFeeLine(
                        $"{feeOpId}:VAT",
                        vatAmount,
                        $"{label} VAT ({refCode})",
                        "TAX",
                        "TAX",
                        "VAT");
                }

                // 3. Service Charge (GL 2210 / SERVICE_CHARGE)
                if (scAmount > 0m)
                {
                    QueueFeeLine(
                        $"{feeOpId}:SC",
                        scAmount,
                        $"{label} Service Charge ({refCode})",
                        "CHARGE",
                        "OTHER",
                        "SERVICE_CHARGE");
                }

                postedCharges.Add(new
                {
                    kind,
                    amount = totalPosted.ToString("F2"),
                    netAmount = netAmount.ToString("F2"),
                    vatAmount = vatAmount.ToString("F2"),
                    serviceChargeAmount = scAmount.ToString("F2"),
                    operationId = feeOpId
                });
            }

            QueueFee("EARLY_CHECK_IN", "Early Check-In Fee", earlyCheckInCharge, earlyCheckIn == true);
            QueueFee("LATE_CHECK_OUT", "Late Check-Out Fee", lateCheckOutCharge, lateCheckOut == true);
        }

        await _dbContext.SaveChangesAsync();
        return new
        {
            reservation = new
            {
                id = reservation.Id,
                earlyCheckIn = reservation.EarlyCheckIn,
                lateCheckOut = reservation.LateCheckOut,
                earlyCheckInCharge,
                lateCheckOutCharge,
                internalNotes = reservation.InternalNotes,
                version = reservation.Version
            },
            postedCharges
        };
    }

    public async Task<List<object>> ListRoomBlocksAsync(string propertyId, string? roomId = null)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var query = _dbContext.RoomBlocks.Where(b => b.PropertyId == propertyId && b.Status == "ACTIVE");
        if (!string.IsNullOrWhiteSpace(roomId))
            query = query.Where(b => b.RoomId == roomId);

        var blocks = await query.OrderBy(b => b.StartDate).ToListAsync();
        return blocks.Select(b => (object)new
        {
            id = b.Id,
            roomId = b.RoomId,
            propertyId = b.PropertyId,
            type = b.Type,
            startDate = b.StartDate.ToString("yyyy-MM-dd"),
            endDate = b.EndDate.ToString("yyyy-MM-dd"),
            reason = b.Reason,
            notes = b.Notes,
            authorizedBy = b.AuthorizedBy,
            status = b.Status,
            createdAt = b.CreatedAt.ToString("O"),
            updatedAt = b.UpdatedAt.ToString("O")
        }).ToList();
    }

    public async Task<object> CreateRoomBlockAsync(
        string propertyId,
        string roomId,
        string type,
        string startDate,
        string endDate,
        string reason,
        string? notes,
        string userId,
        string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var start = DateTime.Parse(startDate).Date;
        var end = DateTime.Parse(endDate).Date;
        if (end < start)
            throw new InvalidOperationException("End date cannot be earlier than start date.");

        var overlap = await _dbContext.RoomBlocks.AnyAsync(b =>
            b.RoomId == roomId && b.Status == "ACTIVE" && b.StartDate <= end && b.EndDate >= start);
        if (overlap)
            throw new InvalidOperationException("This room already has an active block overlapping those dates.");

        var block = new LocalRoomBlock
        {
            Id = Guid.NewGuid().ToString(),
            RoomId = roomId,
            PropertyId = propertyId,
            Type = string.IsNullOrWhiteSpace(type) ? "OUT_OF_ORDER" : type.Trim().ToUpperInvariant(),
            StartDate = start,
            EndDate = end,
            Reason = reason.Trim(),
            Notes = string.IsNullOrWhiteSpace(notes) ? null : notes.Trim(),
            AuthorizedBy = userId,
            Status = "ACTIVE",
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow,
            IsDirty = true
        };
        _dbContext.RoomBlocks.Add(block);
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"room-block:create:{block.Id}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "ROOM_BLOCK",
            AggregateId = block.Id,
            EventType = "CREATE",
            AggregateVersion = 1,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                roomId = block.RoomId,
                type = block.Type,
                startDate = block.StartDate.ToString("yyyy-MM-dd"),
                endDate = block.EndDate.ToString("yyyy-MM-dd"),
                reason = block.Reason,
                notes = block.Notes
            })
        });
        await _dbContext.SaveChangesAsync();
        return new
        {
            id = block.Id,
            roomId = block.RoomId,
            propertyId = block.PropertyId,
            type = block.Type,
            startDate = block.StartDate.ToString("yyyy-MM-dd"),
            endDate = block.EndDate.ToString("yyyy-MM-dd"),
            reason = block.Reason,
            notes = block.Notes,
            status = block.Status
        };
    }

    public async Task<object> CancelRoomBlockAsync(string blockId, string userId, string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var block = await _dbContext.RoomBlocks.FirstOrDefaultAsync(b => b.Id == blockId);
        if (block == null) throw new InvalidOperationException("Room block not found.");

        block.Status = "CANCELLED";
        block.UpdatedAt = DateTime.UtcNow;
        block.IsDirty = true;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"room-block:cancel:{block.Id}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            PropertyId = block.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "ROOM_BLOCK",
            AggregateId = block.Id,
            EventType = "CANCEL",
            AggregateVersion = 2,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new { blockId = block.Id, roomId = block.RoomId })
        });
        await _dbContext.SaveChangesAsync();
        return new { id = block.Id, status = block.Status };
    }

    public async Task<List<object>> ListGuestRequestsAsync(string propertyId, string? status = null, string? type = null)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var query = _dbContext.GuestServiceRequests.Where(r => r.PropertyId == propertyId && r.IsActive);
        if (!string.IsNullOrWhiteSpace(status) && status != "ALL")
            query = query.Where(r => r.Status == status);
        if (!string.IsNullOrWhiteSpace(type) && type != "ALL")
            query = query.Where(r => r.Type == type);

        var items = await query.OrderBy(r => r.ScheduledFor).ThenByDescending(r => r.RequestedAt).Take(200).ToListAsync();
        var resIds = items.Select(i => i.ReservationId).Distinct().ToList();
        var reservations = await _dbContext.Reservations
            .Include(r => r.Guest)
            .Include(r => r.Rooms).ThenInclude(rr => rr.Room)
            .Where(r => resIds.Contains(r.Id))
            .ToDictionaryAsync(r => r.Id);

        return items.Select(r =>
        {
            reservations.TryGetValue(r.ReservationId, out var res);
            var activeRoom = res?.Rooms.FirstOrDefault(rr => rr.Status == "ACTIVE")?.Room ?? res?.Rooms.FirstOrDefault()?.Room;
            object? detailsObj = null;
            if (!string.IsNullOrWhiteSpace(r.DetailsJson))
            {
                try { detailsObj = JsonSerializer.Deserialize<object>(r.DetailsJson); } catch { }
            }
            return (object)new
            {
                id = r.Id,
                propertyId = r.PropertyId,
                reservationId = r.ReservationId,
                guestId = r.GuestId,
                guestName = res?.Guest != null ? $"{res.Guest.FirstName} {res.Guest.LastName}".Trim() : "Guest",
                guestPhone = res?.Guest?.Phone ?? "",
                isVip = res?.Guest?.IsVip ?? false,
                roomId = r.RoomId ?? activeRoom?.Id,
                roomNumber = activeRoom?.Number ?? "Unassigned",
                confirmationNumber = res?.ConfirmationNumber ?? "",
                type = r.Type,
                status = r.Status,
                description = r.Description ?? "",
                charge = r.Charge,
                requestedAt = r.RequestedAt.ToString("O"),
                scheduledFor = r.ScheduledFor?.ToString("O"),
                completedAt = r.CompletedAt?.ToString("O"),
                details = detailsObj,
                updatedAt = r.UpdatedAt.ToString("O")
            };
        }).ToList();
    }

    public async Task<object> CreateGuestRequestAsync(
        string propertyId,
        string reservationId,
        string type,
        string description,
        string? scheduledFor,
        decimal? charge,
        bool postChargeToFolio,
        string userId,
        string deviceId,
        string? concessionJson = null)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var reservation = await _dbContext.Reservations
            .Include(r => r.Rooms)
            .Include(r => r.Folio)
            .FirstOrDefaultAsync(r => r.Id == reservationId && r.PropertyId == propertyId);
        if (reservation == null) throw new InvalidOperationException("Reservation not found locally.");

        object? concessionObj = null;
        if (!string.IsNullOrWhiteSpace(concessionJson))
        {
            try { concessionObj = JsonSerializer.Deserialize<object>(concessionJson); } catch { }
        }
        var isConcession = concessionObj != null;

        DateTime? sched = !string.IsNullOrWhiteSpace(scheduledFor) && DateTime.TryParse(scheduledFor, out var dt)
            ? dt.ToUniversalTime()
            : null;
        var roomId = reservation.Rooms.FirstOrDefault(rr => rr.Status == "ACTIVE")?.RoomId ?? reservation.Rooms.FirstOrDefault()?.RoomId;
        var reqEntity = new LocalGuestServiceRequest
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            ReservationId = reservation.Id,
            GuestId = reservation.GuestId ?? "",
            RoomId = roomId,
            Type = type.Trim().ToUpperInvariant(),
            Status = "PENDING",
            Description = description.Trim(),
            Charge = charge,
            RequestedAt = DateTime.UtcNow,
            ScheduledFor = sched,
            IsActive = true,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow,
            IsDirty = true
        };
        if (isConcession)
        {
            try
            {
                using var cDoc = JsonDocument.Parse(concessionJson!);
                var cr = cDoc.RootElement;
                var cType = cr.TryGetProperty("concessionType", out var ct) && ct.ValueKind == JsonValueKind.String ? ct.GetString() : "WAIVER";
                var cPrice = cr.TryGetProperty("catalogPrice", out var cp) && cp.ValueKind == JsonValueKind.Number ? cp.GetDecimal() : 0m;
                var cFinal = cr.TryGetProperty("finalFee", out var cf) && cf.ValueKind == JsonValueKind.Number ? cf.GetDecimal() : 0m;
                var cName = cr.TryGetProperty("serviceName", out var sn) && sn.ValueKind == JsonValueKind.String ? sn.GetString() : reqEntity.Description;
                var cReason = cr.TryGetProperty("reason", out var rr) && rr.ValueKind == JsonValueKind.String ? rr.GetString() : "";
                reqEntity.Charge = cFinal;
                reqEntity.DetailsJson = JsonSerializer.Serialize(new
                {
                    concessionStatus = "PENDING",
                    concessionType = cType,
                    serviceName = cName,
                    catalogPrice = cPrice,
                    discountAmount = Math.Max(0m, cPrice - cFinal),
                    finalFee = cFinal,
                    concessionReason = cReason,
                    source = "OFFLINE_FRONTDESK"
                });
            }
            catch { }
        }
        _dbContext.GuestServiceRequests.Add(reqEntity);

        var baseOpId = $"guest-req:charge:{reqEntity.Id}";
        decimal postedChargeTotal = 0m;
        if (!isConcession && postChargeToFolio && charge.HasValue && charge.Value > 0m && reservation.Folio != null)
        {
            var localProp = await _dbContext.Properties.AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == propertyId);
            var breakdown = DecomposeRoomRate(charge.Value, localProp?.RateBreakdownJson, hasDiscount: false, corporateFoodAllocationOverride: false);
            var netAmount = breakdown.NetAccommodation;
            var vatAmount = breakdown.VatAmount;
            var scAmount = breakdown.ServiceChargeAmount;
            postedChargeTotal = netAmount + vatAmount + scAmount;

            reservation.Folio.TotalCharges += postedChargeTotal;
            if (reservation.Folio.CloudBalance.HasValue) reservation.Folio.CloudBalance += postedChargeTotal;
            reservation.Folio.UpdatedAt = DateTime.UtcNow;
            reservation.Folio.IsDirty = true;

            var currency = reservation.Currency ?? reservation.Folio.Currency ?? "NGN";
            var baseDesc = $"{reqEntity.Type.Replace("_", " ")} — {reqEntity.Description}";

            void QueueLine(string opId, decimal amt, string desc, string type, string revCat, string revClass)
            {
                if (amt <= 0m) return;
                _dbContext.OutboxEvents.Add(new LocalOutboxEvent
                {
                    Id = Guid.NewGuid().ToString(),
                    IdempotencyKey = opId,
                    PropertyId = propertyId,
                    DeviceId = deviceId,
                    OperatorId = userId,
                    AggregateType = "FOLIO",
                    AggregateId = reservation.Folio.Id,
                    EventType = "POST_CHARGE",
                    AggregateVersion = Math.Max(1, reservation.Folio.Version),
                    Status = "PENDING",
                    CreatedAt = DateTime.UtcNow,
                    PayloadJson = JsonSerializer.Serialize(new
                    {
                        amount = amt,
                        description = desc,
                        type,
                        source = "MANUAL",
                        revenueCategory = revCat,
                        revenueClass = revClass,
                        currency,
                        reservationId = reservation.Id,
                        guestId = reservation.GuestId
                    })
                });
            }

            QueueLine(baseOpId, netAmount, $"{baseDesc}{(vatAmount > 0m || scAmount > 0m ? " (Net)" : "")}", "CHARGE", "OTHER", reqEntity.Type);
            if (vatAmount > 0m) QueueLine($"{baseOpId}:VAT", vatAmount, $"{baseDesc} VAT", "TAX", "TAX", "VAT");
            if (scAmount > 0m) QueueLine($"{baseOpId}:SC", scAmount, $"{baseDesc} Service Charge", "CHARGE", "OTHER", "SERVICE_CHARGE");

            reqEntity.DetailsJson = JsonSerializer.Serialize(new
            {
                chargeOperationId = baseOpId,
                postedChargeTotal,
                folioId = reservation.Folio.Id
            });
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"guest-req:create:{reqEntity.Id}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "GUEST_REQUEST",
            AggregateId = reqEntity.Id,
            EventType = "CREATE",
            AggregateVersion = 1,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                reservationId = reqEntity.ReservationId,
                guestId = reqEntity.GuestId,
                roomId = reqEntity.RoomId,
                type = reqEntity.Type,
                status = reqEntity.Status,
                description = reqEntity.Description,
                scheduledFor = reqEntity.ScheduledFor?.ToString("O"),
                charge = reqEntity.Charge,
                chargeOperationId = postedChargeTotal > 0m ? baseOpId : null,
                postedChargeTotal = postedChargeTotal > 0m ? (decimal?)postedChargeTotal : null,
                concession = concessionObj
            })
        });

        await _dbContext.SaveChangesAsync();
        return new { id = reqEntity.Id, status = reqEntity.Status, postedChargeTotal };
    }

    public async Task<object> UpdateGuestRequestStatusAsync(string requestId, string status, string userId, string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var item = await _dbContext.GuestServiceRequests.FirstOrDefaultAsync(r => r.Id == requestId);
        if (item == null) throw new InvalidOperationException("Guest request not found.");

        item.Status = status.Trim().ToUpperInvariant();
        item.CompletedAt = item.Status == "COMPLETED" ? DateTime.UtcNow : null;
        item.UpdatedAt = DateTime.UtcNow;
        item.IsDirty = true;

        decimal reversedAmount = 0m;
        if (item.Status == "CANCELLED" && !string.IsNullOrWhiteSpace(item.DetailsJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(item.DetailsJson);
                var root = doc.RootElement;
                var alreadyReversed = root.TryGetProperty("chargeReversedAt", out var cr) && cr.ValueKind == JsonValueKind.String;
                if (!alreadyReversed && root.TryGetProperty("postedChargeTotal", out var pct) && pct.ValueKind == JsonValueKind.Number)
                {
                    var total = pct.GetDecimal();
                    var folioId = root.TryGetProperty("folioId", out var fid) ? fid.GetString() : null;
                    if (total > 0m && !string.IsNullOrWhiteSpace(folioId))
                    {
                        var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == folioId);
                        if (folio != null)
                        {
                            folio.TotalCharges = Math.Max(0m, folio.TotalCharges - total);
                            if (folio.CloudBalance.HasValue) folio.CloudBalance -= total;
                            folio.UpdatedAt = DateTime.UtcNow;
                            folio.IsDirty = true;
                            reversedAmount = total;
                        }
                        var chargeOpId = root.TryGetProperty("chargeOperationId", out var cop) ? cop.GetString() : $"guest-req:charge:{item.Id}";
                        item.DetailsJson = JsonSerializer.Serialize(new
                        {
                            chargeOperationId = chargeOpId,
                            postedChargeTotal = total,
                            folioId,
                            chargeReversedAt = DateTime.UtcNow.ToString("O"),
                            reversedAmount = total
                        });
                    }
                }
            }
            catch { }
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"guest-req:status:{item.Id}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            PropertyId = item.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "GUEST_REQUEST",
            AggregateId = item.Id,
            EventType = "UPDATE_STATUS",
            AggregateVersion = 2,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                status = item.Status,
                completedAt = item.CompletedAt?.ToString("O"),
                reverseCharge = item.Status == "CANCELLED"
            })
        });
        await _dbContext.SaveChangesAsync();
        return new { id = item.Id, status = item.Status, completedAt = item.CompletedAt?.ToString("O"), reversedAmount };
    }

    public async Task<object> ReplyGuestRequestAsync(string requestId, string replyText, string? status, string userId, string staffName, string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var item = await _dbContext.GuestServiceRequests.FirstOrDefaultAsync(r => r.Id == requestId);
        if (item == null) throw new InvalidOperationException("Guest request not found.");

        var trimmed = (replyText ?? "").Trim();
        if (string.IsNullOrWhiteSpace(trimmed)) throw new InvalidOperationException("Reply message cannot be empty.");

        var messageId = Guid.NewGuid().ToString();
        var createdAt = DateTime.UtcNow.ToString("O");
        var senderName = string.IsNullOrWhiteSpace(staffName) ? "Front Desk" : staffName.Trim();

        // Merge into existing DetailsJson while preserving source, slaMinutes, charge metadata, and prior messages
        var dict = new Dictionary<string, object?>();
        var messages = new List<object>();
        if (!string.IsNullOrWhiteSpace(item.DetailsJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(item.DetailsJson);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in doc.RootElement.EnumerateObject())
                    {
                        if (prop.Name == "messages" && prop.Value.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var m in prop.Value.EnumerateArray())
                            {
                                messages.Add(JsonSerializer.Deserialize<object>(m.GetRawText())!);
                            }
                        }
                        else
                        {
                            dict[prop.Name] = JsonSerializer.Deserialize<object>(prop.Value.GetRawText());
                        }
                    }
                }
            }
            catch { }
        }

        var msgObj = new { id = messageId, sender = "STAFF", senderName, text = trimmed, createdAt };
        messages.Add(msgObj);
        dict["messages"] = messages;
        dict["lastReplyAt"] = createdAt;
        dict["updatedByStaffId"] = userId;
        item.DetailsJson = JsonSerializer.Serialize(dict);

        string? nextStatus = null;
        if (!string.IsNullOrWhiteSpace(status))
        {
            nextStatus = status.Trim().ToUpperInvariant();
            item.Status = nextStatus;
            item.CompletedAt = nextStatus == "COMPLETED" ? DateTime.UtcNow : null;
        }
        item.UpdatedAt = DateTime.UtcNow;
        item.IsDirty = true;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"guest-req:reply:{item.Id}:{messageId}",
            PropertyId = item.PropertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "GUEST_REQUEST",
            AggregateId = item.Id,
            EventType = "REPLY",
            AggregateVersion = 2,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                message = msgObj,
                status = nextStatus
            })
        });

        await _dbContext.SaveChangesAsync();
        return new { id = item.Id, status = item.Status, message = msgObj };
    }

    public async Task<List<object>> ListShiftLogsAsync(string propertyId, string? filter = null, string? category = null)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var query = _dbContext.FrontdeskShiftLogs.Where(l => l.PropertyId == propertyId);
        if (!string.IsNullOrWhiteSpace(category) && category != "ALL")
            query = query.Where(l => l.Category == category);
        if (filter == "PINNED")
            query = query.Where(l => l.IsPinned && l.ResolvedAt == null);
        else if (filter == "UNACKNOWLEDGED")
            query = query.Where(l => l.AcknowledgedAt == null && l.ResolvedAt == null);
        else if (filter == "OPEN")
            query = query.Where(l => l.ResolvedAt == null);
        else if (filter == "RESOLVED")
            query = query.Where(l => l.ResolvedAt != null);

        var items = await query.OrderByDescending(l => l.IsPinned).ThenByDescending(l => l.CreatedAt).Take(150).ToListAsync();
        return items.Select(l => (object)new
        {
            id = l.Id,
            propertyId = l.PropertyId,
            authorStaffId = l.AuthorStaffId,
            authorName = l.AuthorName,
            category = l.Category,
            priority = l.Priority,
            isPinned = l.IsPinned,
            message = l.Message,
            roomNumber = l.RoomNumber,
            reservationId = l.ReservationId,
            businessDate = l.BusinessDate.ToString("yyyy-MM-dd"),
            acknowledgedByStaffId = l.AcknowledgedByStaffId,
            acknowledgedByName = l.AcknowledgedByName,
            acknowledgedAt = l.AcknowledgedAt?.ToString("O"),
            resolvedByStaffId = l.ResolvedByStaffId,
            resolvedByName = l.ResolvedByName,
            resolvedAt = l.ResolvedAt?.ToString("O"),
            createdAt = l.CreatedAt.ToString("O"),
            updatedAt = l.UpdatedAt.ToString("O")
        }).ToList();
    }

    public async Task<object> CreateShiftLogAsync(
        string propertyId,
        string category,
        string priority,
        bool isPinned,
        string message,
        string? roomNumber,
        string? reservationId,
        string authorStaffId,
        string authorName,
        string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == propertyId);
        var opId = $"shift-log:{Guid.NewGuid()}";
        var log = new LocalFrontdeskShiftLog
        {
            Id = Guid.NewGuid().ToString(),
            OrganizationId = "",
            PropertyId = propertyId,
            AuthorStaffId = authorStaffId,
            AuthorName = string.IsNullOrWhiteSpace(authorName) ? "Front Desk Staff" : authorName,
            Category = string.IsNullOrWhiteSpace(category) ? "GENERAL" : category.Trim().ToUpperInvariant(),
            Priority = string.IsNullOrWhiteSpace(priority) ? "NORMAL" : priority.Trim().ToUpperInvariant(),
            IsPinned = isPinned || string.Equals(priority, "URGENT", StringComparison.OrdinalIgnoreCase),
            Message = message.Trim(),
            RoomNumber = string.IsNullOrWhiteSpace(roomNumber) ? null : roomNumber.Trim(),
            ReservationId = string.IsNullOrWhiteSpace(reservationId) ? null : reservationId.Trim(),
            BusinessDate = property != null && property.BusinessDate != default ? property.BusinessDate.Date : DateTime.UtcNow.Date,
            OperationId = opId,
            Version = 1,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow,
            IsDirty = true
        };
        _dbContext.FrontdeskShiftLogs.Add(log);
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = authorStaffId,
            AggregateType = "FRONTDESK_SHIFT_LOG",
            AggregateId = log.Id,
            EventType = "CREATE",
            AggregateVersion = 1,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                authorStaffId = log.AuthorStaffId,
                authorName = log.AuthorName,
                category = log.Category,
                priority = log.Priority,
                isPinned = log.IsPinned,
                message = log.Message,
                roomNumber = log.RoomNumber,
                reservationId = log.ReservationId,
                businessDate = log.BusinessDate.ToString("yyyy-MM-dd")
            })
        });
        await _dbContext.SaveChangesAsync();
        return new { id = log.Id, isPinned = log.IsPinned };
    }

    public async Task<object> UpdateShiftLogAsync(string logId, string action, string staffId, string staffName, string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var log = await _dbContext.FrontdeskShiftLogs.FirstOrDefaultAsync(l => l.Id == logId);
        if (log == null) throw new InvalidOperationException("Shift log entry not found.");

        var now = DateTime.UtcNow;
        var act = action.Trim().ToUpperInvariant();
        if (act == "ACKNOWLEDGE")
        {
            log.AcknowledgedByStaffId = staffId;
            log.AcknowledgedByName = staffName;
            log.AcknowledgedAt = now;
        }
        else if (act == "RESOLVE")
        {
            log.ResolvedByStaffId = staffId;
            log.ResolvedByName = staffName;
            log.ResolvedAt = now;
            log.AcknowledgedByStaffId ??= staffId;
            log.AcknowledgedByName ??= staffName;
            log.AcknowledgedAt ??= now;
            log.IsPinned = false;
        }
        else if (act == "REOPEN")
        {
            log.ResolvedByStaffId = null;
            log.ResolvedByName = null;
            log.ResolvedAt = null;
        }
        else if (act == "TOGGLE_PIN")
        {
            log.IsPinned = !log.IsPinned;
        }

        log.Version += 1;
        log.UpdatedAt = now;
        log.IsDirty = true;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"shift-log:update:{log.Id}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            PropertyId = log.PropertyId,
            DeviceId = deviceId,
            OperatorId = staffId,
            AggregateType = "FRONTDESK_SHIFT_LOG",
            AggregateId = log.Id,
            EventType = "UPDATE",
            AggregateVersion = log.Version,
            Status = "PENDING",
            CreatedAt = now,
            PayloadJson = JsonSerializer.Serialize(new
            {
                isPinned = log.IsPinned,
                acknowledgedByStaffId = log.AcknowledgedByStaffId,
                acknowledgedByName = log.AcknowledgedByName,
                acknowledgedAt = log.AcknowledgedAt?.ToString("O"),
                resolvedByStaffId = log.ResolvedByStaffId,
                resolvedByName = log.ResolvedByName,
                resolvedAt = log.ResolvedAt?.ToString("O")
            })
        });
        await _dbContext.SaveChangesAsync();
        return new { id = log.Id, isPinned = log.IsPinned, acknowledgedAt = log.AcknowledgedAt?.ToString("O"), resolvedAt = log.ResolvedAt?.ToString("O") };
    }

    public async Task<object> UpdateGuestAlertAsync(
        string guestId,
        string level,
        string reason,
        string staffId,
        string staffName,
        string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var guest = await _dbContext.Guests.FirstOrDefaultAsync(g => g.Id == guestId);
        if (guest == null) throw new InvalidOperationException("Guest not found locally.");

        var normalizedLevel = (level ?? "NONE").Trim().ToUpperInvariant();
        if (normalizedLevel != "INFO" && normalizedLevel != "CAUTION" && normalizedLevel != "DO_NOT_RENT")
            normalizedLevel = "NONE";

        var prefs = new Dictionary<string, object?>();
        if (!string.IsNullOrWhiteSpace(guest.PreferencesJson))
        {
            try
            {
                var parsed = JsonSerializer.Deserialize<Dictionary<string, object?>>(guest.PreferencesJson);
                if (parsed != null) prefs = parsed;
            }
            catch { }
        }

        var nowIso = DateTime.UtcNow.ToString("O");
        object? alertObj = null;
        if (normalizedLevel == "NONE")
        {
            prefs.Remove("guestAlert");
        }
        else
        {
            alertObj = new
            {
                level = normalizedLevel,
                reason = (reason ?? "").Trim(),
                updatedAt = nowIso,
                updatedByName = string.IsNullOrWhiteSpace(staffName) ? "Front Desk Staff" : staffName,
                updatedByStaffId = staffId
            };
            prefs["guestAlert"] = alertObj;
        }

        guest.PreferencesJson = JsonSerializer.Serialize(prefs);
        guest.UpdatedAt = DateTime.UtcNow;
        guest.Version += 1;
        guest.IsDirty = true;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"guest-alert:{guest.Id}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            PropertyId = guest.PropertyId,
            DeviceId = deviceId,
            OperatorId = staffId,
            AggregateType = "GUEST",
            AggregateId = guest.Id,
            EventType = "UPDATE_ALERT",
            AggregateVersion = guest.Version,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                level = normalizedLevel,
                reason = (reason ?? "").Trim(),
                updatedAt = nowIso,
                updatedByName = string.IsNullOrWhiteSpace(staffName) ? "Front Desk Staff" : staffName
            })
        });

        await _dbContext.SaveChangesAsync();
        return new { id = guest.Id, guestAlert = alertObj, preferencesJson = guest.PreferencesJson };
    }

    public async Task<object> UpdateReservationPrioritiesAsync(
        string reservationId,
        string prioritiesJson,
        string staffId,
        string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var reservation = await _dbContext.Reservations.FirstOrDefaultAsync(r => r.Id == reservationId);
        if (reservation == null) throw new InvalidOperationException("Reservation not found locally.");

        object? prioritiesObj = null;
        if (!string.IsNullOrWhiteSpace(prioritiesJson))
        {
            try { prioritiesObj = JsonSerializer.Deserialize<object>(prioritiesJson); } catch { }
        }
        reservation.PrioritiesJson = string.IsNullOrWhiteSpace(prioritiesJson) ? "[]" : prioritiesJson;
        reservation.UpdatedAt = DateTime.UtcNow;
        reservation.Version += 1;
        reservation.IsDirty = true;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"res-priorities:{reservation.Id}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            PropertyId = reservation.PropertyId,
            DeviceId = deviceId,
            OperatorId = staffId,
            AggregateType = "RESERVATION",
            AggregateId = reservation.Id,
            EventType = "UPDATE_PRIORITIES",
            AggregateVersion = reservation.Version,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
            PayloadJson = JsonSerializer.Serialize(new
            {
                priorities = prioritiesObj ?? Array.Empty<object>()
            })
        });

        await _dbContext.SaveChangesAsync();
        return new { id = reservation.Id, priorities = prioritiesObj ?? Array.Empty<object>() };
    }

    public async Task<List<object>> ListLostAndFoundAsync(string propertyId, string? status = null, string? category = null)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var query = _dbContext.LostAndFoundItems.Where(i => i.PropertyId == propertyId);
        if (!string.IsNullOrWhiteSpace(status) && status != "ALL")
            query = query.Where(i => i.Status == status);
        if (!string.IsNullOrWhiteSpace(category) && category != "ALL")
            query = query.Where(i => i.Category == category);

        var items = await query.OrderByDescending(i => i.FoundAt).Take(250).ToListAsync();
        return items.Select(i => (object)new
        {
            id = i.Id,
            propertyId = i.PropertyId,
            referenceCode = i.ReferenceCode,
            itemName = i.ItemName,
            category = i.Category,
            description = i.Description,
            photoUrl = i.PhotoUrl,
            foundLocation = i.FoundLocation,
            roomNumber = i.RoomNumber,
            foundByStaffId = i.FoundByStaffId,
            foundByName = i.FoundByName,
            foundAt = i.FoundAt.ToString("O"),
            storageLocation = i.StorageLocation,
            status = i.Status,
            guestName = i.GuestName,
            guestPhone = i.GuestPhone,
            reservationId = i.ReservationId,
            returnedToName = i.ReturnedToName,
            returnedToPhone = i.ReturnedToPhone,
            returnedIdType = i.ReturnedIdType,
            returnedNotes = i.ReturnedNotes,
            returnedByStaffId = i.ReturnedByStaffId,
            returnedByName = i.ReturnedByName,
            returnedAt = i.ReturnedAt?.ToString("O"),
            disposedReason = i.DisposedReason,
            disposedAt = i.DisposedAt?.ToString("O"),
            createdAt = i.CreatedAt.ToString("O"),
            updatedAt = i.UpdatedAt.ToString("O")
        }).ToList();
    }

    public async Task<object> CreateLostAndFoundAsync(
        string propertyId,
        string itemName,
        string category,
        string? description,
        string? photoUrl,
        string foundLocation,
        string? roomNumber,
        string? storageLocation,
        string? guestName,
        string? guestPhone,
        string? reservationId,
        string staffId,
        string staffName,
        string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var now = DateTime.UtcNow;
        var opId = $"lost-found:create:{Guid.NewGuid()}";
        var refCode = $"LF-{now:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..4].ToUpperInvariant()}";
        var item = new LocalLostAndFoundItem
        {
            Id = Guid.NewGuid().ToString(),
            OrganizationId = "",
            PropertyId = propertyId,
            ReferenceCode = refCode,
            ItemName = itemName.Trim(),
            Category = string.IsNullOrWhiteSpace(category) ? "OTHER" : category.Trim().ToUpperInvariant(),
            Description = string.IsNullOrWhiteSpace(description) ? null : description.Trim(),
            PhotoUrl = string.IsNullOrWhiteSpace(photoUrl) ? null : photoUrl,
            FoundLocation = foundLocation.Trim(),
            RoomNumber = string.IsNullOrWhiteSpace(roomNumber) ? null : roomNumber.Trim(),
            FoundByStaffId = staffId,
            FoundByName = string.IsNullOrWhiteSpace(staffName) ? "Front Desk Staff" : staffName,
            FoundAt = now,
            StorageLocation = string.IsNullOrWhiteSpace(storageLocation) ? null : storageLocation.Trim(),
            Status = string.IsNullOrWhiteSpace(storageLocation) ? "FOUND" : "STORED",
            GuestName = string.IsNullOrWhiteSpace(guestName) ? null : guestName.Trim(),
            GuestPhone = string.IsNullOrWhiteSpace(guestPhone) ? null : guestPhone.Trim(),
            ReservationId = string.IsNullOrWhiteSpace(reservationId) ? null : reservationId.Trim(),
            OperationId = opId,
            Version = 1,
            CreatedAt = now,
            UpdatedAt = now,
            IsDirty = true
        };
        _dbContext.LostAndFoundItems.Add(item);
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = staffId,
            AggregateType = "LOST_AND_FOUND",
            AggregateId = item.Id,
            EventType = "CREATE",
            AggregateVersion = 1,
            Status = "PENDING",
            CreatedAt = now,
            PayloadJson = JsonSerializer.Serialize(new
            {
                referenceCode = item.ReferenceCode,
                itemName = item.ItemName,
                category = item.Category,
                description = item.Description,
                photoUrl = item.PhotoUrl,
                foundLocation = item.FoundLocation,
                roomNumber = item.RoomNumber,
                foundByStaffId = item.FoundByStaffId,
                foundByName = item.FoundByName,
                foundAt = item.FoundAt.ToString("O"),
                storageLocation = item.StorageLocation,
                status = item.Status,
                guestName = item.GuestName,
                guestPhone = item.GuestPhone,
                reservationId = item.ReservationId
            })
        });
        await _dbContext.SaveChangesAsync();
        return new { id = item.Id, referenceCode = item.ReferenceCode, status = item.Status };
    }

    public async Task<object> UpdateLostAndFoundAsync(
        string itemId,
        string action,
        string? storageLocation,
        string? guestName,
        string? guestPhone,
        string? returnedToName,
        string? returnedToPhone,
        string? returnedIdType,
        string? returnedNotes,
        string? disposedReason,
        string staffId,
        string staffName,
        string deviceId)
    {
        await _dbContext.ApplyFrontDeskOpsSchemaAsync();
        var item = await _dbContext.LostAndFoundItems.FirstOrDefaultAsync(i => i.Id == itemId);
        if (item == null) throw new InvalidOperationException("Lost & found item not found locally.");

        var now = DateTime.UtcNow;
        var act = (action ?? "UPDATE").Trim().ToUpperInvariant();
        if (act == "STORE")
        {
            item.Status = "STORED";
            if (storageLocation != null) item.StorageLocation = string.IsNullOrWhiteSpace(storageLocation) ? null : storageLocation.Trim();
        }
        else if (act == "CLAIM")
        {
            item.Status = "CLAIMED";
            if (guestName != null) item.GuestName = string.IsNullOrWhiteSpace(guestName) ? null : guestName.Trim();
            if (guestPhone != null) item.GuestPhone = string.IsNullOrWhiteSpace(guestPhone) ? null : guestPhone.Trim();
        }
        else if (act == "RETURN")
        {
            if (string.IsNullOrWhiteSpace(returnedToName))
                throw new InvalidOperationException("Recipient name is required to mark an item returned.");
            item.Status = "RETURNED";
            item.ReturnedToName = returnedToName.Trim();
            item.ReturnedToPhone = string.IsNullOrWhiteSpace(returnedToPhone) ? null : returnedToPhone.Trim();
            item.ReturnedIdType = string.IsNullOrWhiteSpace(returnedIdType) ? null : returnedIdType.Trim();
            item.ReturnedNotes = string.IsNullOrWhiteSpace(returnedNotes) ? null : returnedNotes.Trim();
            item.ReturnedByStaffId = staffId;
            item.ReturnedByName = string.IsNullOrWhiteSpace(staffName) ? "Front Desk Staff" : staffName;
            item.ReturnedAt = now;
        }
        else if (act == "DISPOSE")
        {
            if (string.IsNullOrWhiteSpace(disposedReason))
                throw new InvalidOperationException("Disposal reason is required.");
            item.Status = "DISPOSED";
            item.DisposedReason = disposedReason.Trim();
            item.DisposedAt = now;
        }
        else
        {
            if (storageLocation != null) item.StorageLocation = string.IsNullOrWhiteSpace(storageLocation) ? null : storageLocation.Trim();
            if (guestName != null) item.GuestName = string.IsNullOrWhiteSpace(guestName) ? null : guestName.Trim();
            if (guestPhone != null) item.GuestPhone = string.IsNullOrWhiteSpace(guestPhone) ? null : guestPhone.Trim();
        }

        item.Version += 1;
        item.UpdatedAt = now;
        item.IsDirty = true;

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"lost-found:update:{item.Id}:{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            PropertyId = item.PropertyId,
            DeviceId = deviceId,
            OperatorId = staffId,
            AggregateType = "LOST_AND_FOUND",
            AggregateId = item.Id,
            EventType = "UPDATE",
            AggregateVersion = item.Version,
            Status = "PENDING",
            CreatedAt = now,
            PayloadJson = JsonSerializer.Serialize(new
            {
                status = item.Status,
                storageLocation = item.StorageLocation,
                guestName = item.GuestName,
                guestPhone = item.GuestPhone,
                returnedToName = item.ReturnedToName,
                returnedToPhone = item.ReturnedToPhone,
                returnedIdType = item.ReturnedIdType,
                returnedNotes = item.ReturnedNotes,
                returnedByStaffId = item.ReturnedByStaffId,
                returnedByName = item.ReturnedByName,
                returnedAt = item.ReturnedAt?.ToString("O"),
                disposedReason = item.DisposedReason,
                disposedAt = item.DisposedAt?.ToString("O")
            })
        });

        await _dbContext.SaveChangesAsync();
        return new { id = item.Id, status = item.Status, returnedAt = item.ReturnedAt?.ToString("O") };
    }
}
