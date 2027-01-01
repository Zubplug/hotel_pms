using System.Text.Json;
using System.Text.Json.Nodes;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    public async Task<JsonObject> GetSpaPosWorkspaceAsync(string? propertyId, string? spaLocationId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var locations = snapshot["locations"] as JsonArray ?? new JsonArray();
        var targetLoc = locations.OfType<JsonObject>().FirstOrDefault(l =>
            string.IsNullOrWhiteSpace(spaLocationId) ||
            string.Equals(l["id"]?.GetValue<string>(), spaLocationId, StringComparison.OrdinalIgnoreCase))
            ?? locations.OfType<JsonObject>().FirstOrDefault();

        var propertyType = snapshot["propertyType"]?.GetValue<string>() ?? "HOTEL";
        var operatingMode = string.Equals(propertyType, "STANDALONE_SPA", StringComparison.OrdinalIgnoreCase)
            ? "STANDALONE"
            : "HOTEL_INTEGRATED";

        var checkedOutAppointmentIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var localCheckoutEvents = await _dbContext.OutboxEvents
            .Where(e => e.PropertyId == propertyId && e.AggregateType == "SPA" && e.EventType == "SPA_POS_CHECKOUT")
            .Select(e => e.PayloadJson)
            .ToListAsync();
        foreach (var raw in localCheckoutEvents)
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            try
            {
                var node = JsonNode.Parse(raw);
                var aid = node?["appointmentId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(aid)) checkedOutAppointmentIds.Add(aid);
            }
            catch { }
        }

        var unpaidApps = new JsonArray();
        if (snapshot["appointments"] is JsonArray apps)
        {
            foreach (var app in apps.OfType<JsonObject>())
            {
                var st = (app["status"]?.GetValue<string>() ?? "").ToUpperInvariant();
                if (st is "CANCELLED" or "NO_SHOW") continue;
                var ps = (app["paymentStatus"]?.GetValue<string>() ?? "").ToUpperInvariant();
                if (ps == "PAID") continue;
                var appId = app["id"]?.GetValue<string>() ?? "";
                if (!string.IsNullOrWhiteSpace(appId) && checkedOutAppointmentIds.Contains(appId)) continue;
                if (app["posOrderId"] != null && !string.IsNullOrWhiteSpace(app["posOrderId"]?.GetValue<string>())) continue;
                unpaidApps.Add(app.DeepClone());
            }
        }

        var resolvedPropertyId = propertyId ?? snapshot["propertyId"]?.GetValue<string>() ?? "";
        var localProp = !string.IsNullOrWhiteSpace(resolvedPropertyId)
            ? await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == resolvedPropertyId)
            : await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync();
        JsonNode? propertyObj = localProp != null
            ? new JsonObject
            {
                ["id"] = localProp.Id,
                ["name"] = localProp.Name,
                ["address"] = localProp.Address,
                ["city"] = localProp.City,
                ["state"] = localProp.State,
                ["phone"] = localProp.Phone,
                ["email"] = localProp.Email,
                ["currency"] = string.IsNullOrWhiteSpace(localProp.Currency) ? "NGN" : localProp.Currency
            }
            : snapshot["property"]?.DeepClone();

        var mergedRecentOrders = await MergeLocalOutboxOrdersAsync(snapshot, resolvedPropertyId);

        return new JsonObject
        {
            ["operatingMode"] = operatingMode,
            ["propertyId"] = resolvedPropertyId,
            ["property"] = propertyObj,
            ["location"] = targetLoc?.DeepClone(),
            ["services"] = (snapshot["services"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["retailProducts"] = (snapshot["retailProducts"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["appointments"] = unpaidApps,
            ["openSessions"] = new JsonArray(),
            ["recentOrders"] = mergedRecentOrders,
            ["vouchers"] = (snapshot["vouchers"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["loyaltyProgram"] = GetNormalizedSpaLoyaltyProgram(snapshot, propertyId)
        };
    }

    private async Task<JsonArray> MergeLocalOutboxOrdersAsync(JsonObject snapshot, string? propertyId)
    {
        var merged = new List<JsonObject>();
        var seenIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenOrderNumbers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        if (snapshot["recentOrders"] is JsonArray existing)
        {
            foreach (var o in existing.OfType<JsonObject>())
            {
                var copy = o.DeepClone().AsObject();
                merged.Add(copy);
                var id = copy["id"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(id)) seenIds.Add(id);
                var num = copy["orderNumber"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(num)) seenOrderNumbers.Add(num);
            }
        }

        var outboxEvents = await _dbContext.OutboxEvents
            .AsNoTracking()
            .Where(e =>
                (string.IsNullOrWhiteSpace(propertyId) || e.PropertyId == propertyId) &&
                e.AggregateType == "SPA" &&
                e.EventType == "SPA_POS_CHECKOUT")
            .OrderByDescending(e => e.CreatedAt)
            .Take(200)
            .ToListAsync();

        foreach (var ev in outboxEvents)
        {
            if (string.IsNullOrWhiteSpace(ev.PayloadJson)) continue;
            try
            {
                var p = JsonNode.Parse(ev.PayloadJson)?.AsObject();
                if (p == null) continue;
                var id = p["id"]?.GetValue<string>() ?? ev.AggregateId;
                var orderNumber = p["orderNumber"]?.GetValue<string>();
                if (string.IsNullOrWhiteSpace(orderNumber))
                {
                    var shortTag = (id ?? ev.Id).Replace("-", "");
                    if (shortTag.Length > 8) shortTag = shortTag.Substring(0, 8);
                    orderNumber = $"SPA-OFF-{shortTag.ToUpperInvariant()}";
                }

                if ((!string.IsNullOrWhiteSpace(id) && seenIds.Contains(id)) ||
                    seenOrderNumbers.Contains(orderNumber))
                {
                    continue;
                }

                var itemsArr = new JsonArray();
                decimal computedSubtotal = 0m;
                if (p["items"] is JsonArray rawItems)
                {
                    foreach (var it in rawItems.OfType<JsonObject>())
                    {
                        var qty = ReadDecimal(it["quantity"], 1m);
                        var unitPrice = ReadDecimal(it["unitPrice"]);
                        var lineTotal = qty * unitPrice;
                        computedSubtotal += lineTotal;
                        itemsArr.Add(new JsonObject
                        {
                            ["id"] = Guid.NewGuid().ToString(),
                            ["productName"] = it["name"]?.DeepClone() ?? it["productName"]?.DeepClone() ?? "Item",
                            ["quantity"] = qty,
                            ["unitPrice"] = unitPrice,
                            ["total"] = lineTotal
                        });
                    }
                }

                var subtotal = p["subtotal"] != null ? ReadDecimal(p["subtotal"]) : computedSubtotal;
                var discount = p["discount"] != null ? ReadDecimal(p["discount"]) : ReadDecimal(p["discountAmount"]);
                var total = p["total"] != null ? ReadDecimal(p["total"]) : Math.Max(0m, subtotal - discount);
                var payments = (p["payments"] as JsonArray)?.DeepClone() as JsonArray ?? new JsonArray();
                decimal paidSum = 0m;
                foreach (var leg in payments.OfType<JsonObject>())
                {
                    paidSum += ReadDecimal(leg["amount"]);
                }
                var paymentStatus = p["paymentStatus"]?.GetValue<string>();
                if (string.IsNullOrWhiteSpace(paymentStatus))
                {
                    paymentStatus = total <= 0m || paidSum + 0.5m >= total ? "PAID" : (paidSum > 0m ? "PARTIALLY_PAID" : "UNPAID");
                }

                var reconstructed = new JsonObject
                {
                    ["id"] = id ?? ev.Id,
                    ["orderNumber"] = orderNumber,
                    ["sessionId"] = p["sessionId"]?.DeepClone(),
                    ["displayName"] = p["displayName"]?.DeepClone() ?? p["customerName"]?.DeepClone() ?? "Walk-In Guest",
                    ["status"] = p["status"]?.GetValue<string>() ?? "CLOSED",
                    ["paymentStatus"] = paymentStatus,
                    ["subtotal"] = subtotal,
                    ["discount"] = discount,
                    ["total"] = total,
                    ["createdAt"] = p["createdAt"]?.GetValue<string>() ?? ev.CreatedAt.ToString("O"),
                    ["items"] = itemsArr,
                    ["payments"] = payments,
                    ["syncStatus"] = ev.Status
                };

                merged.Add(reconstructed);
                if (!string.IsNullOrWhiteSpace(id)) seenIds.Add(id);
                seenOrderNumbers.Add(orderNumber);
            }
            catch { }
        }

        var sorted = new JsonArray();
        foreach (var o in merged.OrderByDescending(x => x["createdAt"]?.GetValue<string>() ?? ""))
        {
            sorted.Add(o);
        }
        return sorted;
    }

    public async Task<JsonObject> CheckoutSpaPosOrderAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid checkout payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var recentOrders = snapshot["recentOrders"] as JsonArray ?? new JsonArray();
        snapshot["recentOrders"] = recentOrders;

        var propertyType = snapshot["propertyType"]?.GetValue<string>() ?? "HOTEL";
        var operatingMode = string.Equals(propertyType, "STANDALONE_SPA", StringComparison.OrdinalIgnoreCase)
            ? "STANDALONE"
            : "HOTEL_INTEGRATED";

        var payments = input["payments"] as JsonArray ?? new JsonArray();
        var folioId = input["folioId"]?.GetValue<string>();
        decimal totalPaid = 0m;

        foreach (var leg in payments.OfType<JsonObject>())
        {
            var method = leg["method"]?.GetValue<string>() ?? "CASH";
            var amt = ReadDecimal(leg["amount"]);
            if (amt <= 0) throw new InvalidOperationException("Payment leg must be greater than zero");
            if (method == "ROOM_CHARGE")
            {
                if (operatingMode == "STANDALONE")
                    throw new InvalidOperationException("Room charging is disabled on Standalone Spa accounts");
                if (string.IsNullOrWhiteSpace(folioId))
                    throw new InvalidOperationException("Open guest room folio is required for Room Charge");
                var folio = await _dbContext.Folios.FirstOrDefaultAsync(f => f.Id == folioId);
                if (folio != null)
                {
                    folio.TotalCharges += amt;
                    folio.UpdatedAt = DateTime.UtcNow;
                    folio.IsDirty = true;
                }
            }
            totalPaid += amt;
        }

        var items = input["items"] as JsonArray ?? throw new InvalidOperationException("Cart items required");
        var stockItems = snapshot["stockItems"] as JsonArray ?? new JsonArray();
        var retailProducts = snapshot["retailProducts"] as JsonArray ?? new JsonArray();

        decimal subtotal = 0m;
        decimal serviceSubtotal = 0m;
        decimal retailSubtotal = 0m;
        var builtOrderItems = new JsonArray();
        foreach (var raw in items.OfType<JsonObject>())
        {
            var qty = ReadDecimal(raw["quantity"], 1m);
            var unitPrice = ReadDecimal(raw["unitPrice"]);
            var lineTotal = qty * unitPrice;
            subtotal += lineTotal;
            if (string.Equals(raw["kind"]?.GetValue<string>(), "SERVICE", StringComparison.OrdinalIgnoreCase))
            {
                serviceSubtotal += lineTotal;
            }
            else
            {
                retailSubtotal += lineTotal;
            }
            builtOrderItems.Add(new JsonObject
            {
                ["id"] = Guid.NewGuid().ToString(),
                ["productName"] = raw["name"]?.DeepClone(),
                ["quantity"] = qty,
                ["unitPrice"] = unitPrice,
                ["total"] = lineTotal
            });

            if (raw["kind"]?.GetValue<string>() == "RETAIL")
            {
                var posProdId = raw["posProductId"]?.GetValue<string>();
                var rp = retailProducts.OfType<JsonObject>().FirstOrDefault(r => r["posProductId"]?.GetValue<string>() == posProdId);
                var stockItemId = rp?["stockItemId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(stockItemId))
                {
                    var st = stockItems.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == stockItemId);
                    if (st != null)
                    {
                        var cur = ReadDecimal(st["quantityOnHand"]);
                        st["quantityOnHand"] = cur - qty;
                    }
                }
            }
        }

        var discount = ReadDecimal(input["discountAmount"]);
        var preLoyaltyNet = Math.Max(0m, subtotal - discount);
        var orderId = input["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString();
        var orderNumber = $"SPA-{DateTime.UtcNow:HHmmss}-{Random.Shared.Next(100, 999)}";
        var appointmentId = input["appointmentId"]?.GetValue<string>();

        var guestId = input["guestId"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(guestId) && !string.IsNullOrWhiteSpace(appointmentId) && snapshot["appointments"] is JsonArray allApps)
        {
            var ap = allApps.OfType<JsonObject>().FirstOrDefault(a => a["id"]?.GetValue<string>() == appointmentId);
            guestId = ap?["guestId"]?.GetValue<string>();
        }

        var loyaltyProgram = GetNormalizedSpaLoyaltyProgram(snapshot, propertyId);
        var loyaltyEnabled = ReadBool(loyaltyProgram["isEnabled"]);
        var nairaPerPoint = ReadDecimal(loyaltyProgram["nairaPerPoint"], 10m);
        var minRedeemPoints = ReadInt(loyaltyProgram["minRedeemPoints"], 50);
        var maxRedeemPct = Math.Clamp(ReadInt(loyaltyProgram["maxRedeemPercentOfBill"], 100), 1, 100);
        var earnCurrencyUnit = ReadDecimal(loyaltyProgram["earnCurrencyUnit"], 1000m);
        var earnPointsPerUnit = ReadDecimal(loyaltyProgram["earnPointsPerUnit"], 10m);
        var earnOnServices = ReadBool(loyaltyProgram["earnOnServices"], true);
        var earnOnRetail = ReadBool(loyaltyProgram["earnOnRetail"], true);
        var welcomeBonus = ReadInt(loyaltyProgram["welcomeBonusPoints"], 0);

        var loyaltyAccounts = snapshot["loyaltyAccounts"] as JsonArray ?? new JsonArray();
        snapshot["loyaltyAccounts"] = loyaltyAccounts;
        var loyaltyTransactions = snapshot["loyaltyTransactions"] as JsonArray ?? new JsonArray();
        snapshot["loyaltyTransactions"] = loyaltyTransactions;

        var requestedRedeem = ReadInt(input["redeemPoints"], 0);
        int redeemedPoints = 0;
        decimal loyaltyDiscount = 0m;
        int pointsEarned = 0;
        string? loyaltyTierName = null;
        int? loyaltyFinalBalance = null;

        LocalGuest? matchedGuest = !string.IsNullOrWhiteSpace(guestId)
            ? await _dbContext.Guests.FirstOrDefaultAsync(g => g.Id == guestId)
            : null;

        if (requestedRedeem > 0)
        {
            if (string.IsNullOrWhiteSpace(guestId))
                throw new InvalidOperationException("Select a guest profile before redeeming loyalty points");
            if (!loyaltyEnabled || nairaPerPoint <= 0m)
                throw new InvalidOperationException("Loyalty rewards program is not enabled");

            var acc = GetOrCreateSpaLoyaltyAccountNode(loyaltyAccounts, guestId!, matchedGuest, welcomeBonus, nairaPerPoint, loyaltyTransactions);
            var bal = ReadInt(acc["pointsBalance"], 0);
            var maxAllowedDiscount = Math.Round(preLoyaltyNet * maxRedeemPct / 100m, 2);
            var maxRedeemable = Math.Min(bal, (int)Math.Ceiling(maxAllowedDiscount / nairaPerPoint));

            if (bal < minRedeemPoints || requestedRedeem < minRedeemPoints)
                throw new InvalidOperationException($"Minimum {minRedeemPoints} points required to redeem");
            if (requestedRedeem > bal)
                throw new InvalidOperationException($"Insufficient loyalty points ({bal} available)");

            var targetPts = Math.Min(requestedRedeem, maxRedeemable);
            loyaltyDiscount = Math.Min(maxAllowedDiscount, Math.Round(targetPts * nairaPerPoint, 2));
            redeemedPoints = Math.Min(targetPts, (int)Math.Ceiling(loyaltyDiscount / nairaPerPoint));

            var nextBal = Math.Max(0, bal - redeemedPoints);
            acc["pointsBalance"] = nextBal;
            acc["lifetimePointsRedeemed"] = ReadInt(acc["lifetimePointsRedeemed"], 0) + redeemedPoints;
            acc["updatedAt"] = DateTime.UtcNow.ToString("O");
            loyaltyTierName = acc["tierName"]?.GetValue<string>() ?? "BRONZE";
            loyaltyFinalBalance = nextBal;

            loyaltyTransactions.Insert(0, CreateLocalLoyaltyTxNode(
                guestId!, matchedGuest, "REDEEM", -redeemedPoints, loyaltyDiscount, nextBal,
                "POS_ORDER", orderId, $"Redeemed offline on Spa POS order {orderNumber}"));
            discount += loyaltyDiscount;
        }

        var netTotal = Math.Max(0m, subtotal - discount);
        if (netTotal > 0m && payments.Count == 0)
            throw new InvalidOperationException("Payment legs are required when net payable is above zero");

        if (netTotal > 0m && loyaltyEnabled && !string.IsNullOrWhiteSpace(guestId) && earnCurrencyUnit > 0m && earnPointsPerUnit > 0m)
        {
            var acc = GetOrCreateSpaLoyaltyAccountNode(loyaltyAccounts, guestId!, matchedGuest, welcomeBonus, nairaPerPoint, loyaltyTransactions);
            var grossSum = serviceSubtotal + retailSubtotal;
            var svcPaid = grossSum > 0m ? Math.Round((serviceSubtotal / grossSum) * netTotal, 2) : netTotal;
            var retPaid = Math.Round(netTotal - svcPaid, 2);
            decimal eligiblePaid = 0m;
            if (earnOnServices) eligiblePaid += svcPaid;
            if (earnOnRetail) eligiblePaid += retPaid;

            var lifetimeBefore = ReadInt(acc["lifetimePointsEarned"], 0);
            var (tierName, multiplier) = ResolveSpaLoyaltyTier(lifetimeBefore);
            pointsEarned = (int)Math.Floor((eligiblePaid / earnCurrencyUnit) * earnPointsPerUnit * multiplier);
            if (pointsEarned > 0)
            {
                var nextBal = ReadInt(acc["pointsBalance"], 0) + pointsEarned;
                var nextLifetime = lifetimeBefore + pointsEarned;
                var (nextTier, _) = ResolveSpaLoyaltyTier(nextLifetime);
                acc["pointsBalance"] = nextBal;
                acc["lifetimePointsEarned"] = nextLifetime;
                acc["tierName"] = nextTier;
                acc["updatedAt"] = DateTime.UtcNow.ToString("O");
                loyaltyTierName = nextTier;
                loyaltyFinalBalance = nextBal;

                loyaltyTransactions.Insert(0, CreateLocalLoyaltyTxNode(
                    guestId!, matchedGuest, "EARN", pointsEarned, Math.Round(pointsEarned * nairaPerPoint, 2), nextBal,
                    "POS_ORDER", orderId, $"Earned offline on Spa POS order {orderNumber} ({multiplier}x {nextTier})"));
            }
            else
            {
                loyaltyTierName ??= tierName;
                loyaltyFinalBalance ??= ReadInt(acc["pointsBalance"], 0);
            }
        }

        if (!string.IsNullOrWhiteSpace(appointmentId) && snapshot["appointments"] is JsonArray apps)
        {
            var matchedApp = apps.OfType<JsonObject>().FirstOrDefault(a => a["id"]?.GetValue<string>() == appointmentId);
            if (matchedApp != null)
            {
                var existingOrderId = matchedApp["posOrderId"]?.GetValue<string>();
                var existingPaymentStatus = (matchedApp["paymentStatus"]?.GetValue<string>() ?? "").ToUpperInvariant();
                if (!string.IsNullOrWhiteSpace(existingOrderId) || existingPaymentStatus == "PAID")
                {
                    throw new InvalidOperationException("This appointment has already been checked out offline. Check Orders or Sync Center before taking another payment.");
                }
            }

            var existingOutboxPayloads = await _dbContext.OutboxEvents
                .Where(e => e.PropertyId == propertyId && e.AggregateType == "SPA" && e.EventType == "SPA_POS_CHECKOUT")
                .Select(e => e.PayloadJson)
                .ToListAsync();
            foreach (var raw in existingOutboxPayloads)
            {
                if (string.IsNullOrWhiteSpace(raw)) continue;
                try
                {
                    var aid = JsonNode.Parse(raw)?["appointmentId"]?.GetValue<string>();
                    if (string.Equals(aid, appointmentId, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException("This appointment already has a saved offline checkout in Sync Center. Do not cash it out again.");
                    }
                }
                catch (InvalidOperationException) { throw; }
                catch { }
            }

            if (matchedApp != null)
            {
                matchedApp["posOrderId"] = orderId;
                matchedApp["paymentStatus"] = "PAID";
                matchedApp["paidAt"] = DateTime.UtcNow.ToString("O");
            }
        }

        var spaLocationId = input["spaLocationId"]?.GetValue<string>();
        var spaOutletId = await ResolveSpaPosOutletIdAsync(snapshot, propertyId, spaLocationId);
        var openShift = await _dbContext.PosSessions
            .FirstOrDefaultAsync(s => s.PropertyId == propertyId && s.OutletId == spaOutletId && s.Status == "OPEN");

        decimal cashPaid = 0m;
        foreach (var leg in payments.OfType<JsonObject>())
        {
            var m = (leg["method"]?.GetValue<string>() ?? "CASH").ToUpperInvariant();
            if (m == "CASH") cashPaid += ReadDecimal(leg["amount"]);
        }

        if (openShift != null && cashPaid > 0m)
        {
            openShift.CashSales += cashPaid;
            openShift.ExpectedCash = Math.Round(
                openShift.OpeningCash + openShift.CashSales + openShift.CashIn - openShift.CashOut - openShift.CashRefunds, 2);
            openShift.Version++;
            openShift.UpdatedAt = DateTime.UtcNow;
        }

        var orderObj = new JsonObject
        {
            ["id"] = orderId,
            ["orderNumber"] = orderNumber,
            ["sessionId"] = openShift?.Id,
            ["displayName"] = input["customerName"]?.DeepClone() ?? "Walk-In Guest",
            ["status"] = "CLOSED",
            ["paymentStatus"] = "PAID",
            ["subtotal"] = subtotal,
            ["discount"] = discount,
            ["total"] = netTotal,
            ["createdAt"] = DateTime.UtcNow.ToString("O"),
            ["items"] = builtOrderItems,
            ["payments"] = payments.DeepClone()
        };

        recentOrders.Insert(0, orderObj);
        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = input["operationId"]?.GetValue<string>() ?? $"spa-pos-{orderId}";
        input["id"] = orderId;
        input["orderNumber"] = orderNumber;
        input["displayName"] = orderObj["displayName"]?.DeepClone();
        input["status"] = "CLOSED";
        input["paymentStatus"] = "PAID";
        input["subtotal"] = subtotal;
        input["discount"] = discount;
        input["total"] = netTotal;
        input["createdAt"] = orderObj["createdAt"]?.DeepClone();
        input["operationId"] = opId;
        input["actorId"] = userId;
        if (openShift != null && string.IsNullOrWhiteSpace(input["sessionId"]?.GetValue<string>()))
        {
            input["sessionId"] = openShift.Id;
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = orderId,
            EventType = "SPA_POS_CHECKOUT",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject
        {
            ["order"] = orderObj.DeepClone(),
            ["loyalty"] = new JsonObject
            {
                ["guestId"] = guestId,
                ["redeemedPoints"] = redeemedPoints,
                ["discountAmount"] = loyaltyDiscount,
                ["pointsEarned"] = pointsEarned,
                ["tierName"] = loyaltyTierName,
                ["pointsBalance"] = loyaltyFinalBalance
            }
        };
    }

    public async Task<JsonObject> UpdateSpaOrderFulfillmentAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid fulfillment payload");
        var orderId = input["orderId"]?.GetValue<string>()?.Trim() ?? "";
        var fulfillmentStatus = (input["fulfillmentStatus"]?.GetValue<string>() ?? "").Trim().ToUpperInvariant();
        var note = input["note"]?.GetValue<string>()?.Trim();

        if (string.IsNullOrWhiteSpace(orderId) || string.IsNullOrWhiteSpace(fulfillmentStatus))
            throw new InvalidOperationException("orderId and fulfillmentStatus are required");

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var recentOrders = snapshot["recentOrders"] as JsonArray ?? new JsonArray();
        snapshot["recentOrders"] = recentOrders;

        var matched = recentOrders.OfType<JsonObject>().FirstOrDefault(o =>
            string.Equals(o["id"]?.GetValue<string>(), orderId, StringComparison.OrdinalIgnoreCase));

        string existingNotes = matched?["notes"]?.GetValue<string>() ?? "";
        var cleaned = System.Text.RegularExpressions.Regex.Replace(existingNotes, @"\[FULFILLMENT:[A-Z_]+\]", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();
        var parts = new List<string> { $"[FULFILLMENT:{fulfillmentStatus}]" };
        if (!string.IsNullOrWhiteSpace(cleaned)) parts.Add(cleaned);
        if (!string.IsNullOrWhiteSpace(note)) parts.Add(note);
        var mergedNotes = string.Join("\n", parts);

        if (matched != null)
        {
            matched["notes"] = mergedNotes;
            matched["fulfillmentStatus"] = fulfillmentStatus;
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-fulfill-{orderId}-{fulfillmentStatus}-{Guid.NewGuid():N}";
        var outboxPayload = new JsonObject
        {
            ["orderId"] = orderId,
            ["fulfillmentStatus"] = fulfillmentStatus,
            ["note"] = note,
            ["actorId"] = userId,
            ["operationId"] = opId
        };

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = orderId,
            EventType = "SPA_ORDER_FULFILLMENT_UPDATED",
            PayloadJson = outboxPayload.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject
        {
            ["orderId"] = orderId,
            ["fulfillmentStatus"] = fulfillmentStatus,
            ["notes"] = mergedNotes
        };
    }

    public async Task<JsonObject> RefundSpaPosOrderAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid refund payload");
        var orderId = input["orderId"]?.GetValue<string>() ?? throw new InvalidOperationException("orderId is required");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        if (snapshot["recentOrders"] is JsonArray orders)
        {
            var target = orders.OfType<JsonObject>().FirstOrDefault(o => o["id"]?.GetValue<string>() == orderId);
            if (target != null)
            {
                var prevStatus = target["status"]?.GetValue<string>() ?? "";
                target["status"] = "VOIDED";
                if (!string.Equals(prevStatus, "VOIDED", StringComparison.OrdinalIgnoreCase))
                {
                    var linkedSessionId = target["sessionId"]?.GetValue<string>();
                    decimal cashRefunded = 0m;
                    if (target["payments"] is JsonArray pLegs)
                    {
                        foreach (var leg in pLegs.OfType<JsonObject>())
                        {
                            var m = (leg["method"]?.GetValue<string>() ?? "CASH").ToUpperInvariant();
                            if (m == "CASH") cashRefunded += ReadDecimal(leg["amount"]);
                        }
                    }
                    if (!string.IsNullOrWhiteSpace(linkedSessionId) && cashRefunded > 0m)
                    {
                        var refundShift = await _dbContext.PosSessions
                            .FirstOrDefaultAsync(s => s.Id == linkedSessionId && s.PropertyId == propertyId && s.Status == "OPEN");
                        if (refundShift != null)
                        {
                            refundShift.CashRefunds += cashRefunded;
                            refundShift.ExpectedCash = Math.Round(
                                refundShift.OpeningCash + refundShift.CashSales + refundShift.CashIn - refundShift.CashOut - refundShift.CashRefunds, 2);
                            refundShift.Version++;
                            refundShift.UpdatedAt = DateTime.UtcNow;
                        }
                    }
                }
            }
        }

        if (snapshot["loyaltyTransactions"] is JsonArray ltxs &&
            snapshot["loyaltyAccounts"] is JsonArray laccs &&
            !ltxs.OfType<JsonObject>().Any(t => t["referenceId"]?.GetValue<string>() == orderId && t["referenceType"]?.GetValue<string>() == "REFUND"))
        {
            var matching = ltxs.OfType<JsonObject>().Where(t => t["referenceId"]?.GetValue<string>() == orderId).ToList();
            var program = GetNormalizedSpaLoyaltyProgram(snapshot, propertyId);
            var npp = ReadDecimal(program["nairaPerPoint"], 10m);
            foreach (var orig in matching)
            {
                var gid = orig["guestId"]?.GetValue<string>();
                if (string.IsNullOrWhiteSpace(gid)) continue;
                var acc = laccs.OfType<JsonObject>().FirstOrDefault(a => a["guestId"]?.GetValue<string>() == gid);
                if (acc == null) continue;
                var tType = orig["type"]?.GetValue<string>();
                var pts = ReadInt(orig["points"], 0);
                if (tType == "EARN" && pts > 0)
                {
                    var curBal = ReadInt(acc["pointsBalance"], 0);
                    var clawback = Math.Min(curBal, pts);
                    var nextBal = Math.Max(0, curBal - clawback);
                    acc["pointsBalance"] = nextBal;
                    ltxs.Insert(0, CreateLocalLoyaltyTxNode(gid, null, "REFUND_CLAWBACK", -clawback, Math.Round(clawback * npp, 2), nextBal, "REFUND", orderId, "Points reversed on offline refund"));
                }
                else if (tType == "REDEEM" && pts < 0)
                {
                    var restore = Math.Abs(pts);
                    var nextBal = ReadInt(acc["pointsBalance"], 0) + restore;
                    acc["pointsBalance"] = nextBal;
                    ltxs.Insert(0, CreateLocalLoyaltyTxNode(gid, null, "REFUND_RESTORE", restore, Math.Round(restore * npp, 2), nextBal, "REFUND", orderId, "Redeemed points restored on offline refund"));
                }
            }
        }
        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-ref-{orderId}-{Guid.NewGuid():N}";
        input["operationId"] = opId;
        input["actorId"] = userId;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = orderId,
            EventType = "SPA_POS_REFUND",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["success"] = true, ["orderId"] = orderId };
    }

    private async Task<string> ResolveSpaPosOutletIdAsync(JsonObject snapshot, string propertyId, string? spaLocationId)
    {
        if (snapshot["locations"] is JsonArray locations)
        {
            var matched = locations.OfType<JsonObject>().FirstOrDefault(l =>
                !string.IsNullOrWhiteSpace(spaLocationId) &&
                string.Equals(l["id"]?.GetValue<string>(), spaLocationId, StringComparison.OrdinalIgnoreCase))
                ?? locations.OfType<JsonObject>().FirstOrDefault();
            var locOutlet = matched?["posOutletId"]?.GetValue<string>();
            if (!string.IsNullOrWhiteSpace(locOutlet)) return locOutlet;
        }

        var spaOutlet = await _dbContext.PosOutlets
            .AsNoTracking()
            .FirstOrDefaultAsync(o => o.PropertyId == propertyId && o.Type == "SPA");
        if (spaOutlet != null && !string.IsNullOrWhiteSpace(spaOutlet.Id))
        {
            return spaOutlet.Id;
        }

        return !string.IsNullOrWhiteSpace(spaLocationId) ? $"spa-{spaLocationId}" : $"spa-{propertyId}";
    }

    public async Task<JsonObject> GetSpaShiftOverviewAsync(string propertyId, string? spaLocationId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var outletId = await ResolveSpaPosOutletIdAsync(snapshot, propertyId, spaLocationId);

        var sessions = await _dbContext.PosSessions
            .Include(s => s.CashMovements)
            .Where(s => s.PropertyId == propertyId && s.OutletId == outletId)
            .OrderByDescending(s => s.OpenedAt)
            .Take(20)
            .ToListAsync();

        var active = sessions.FirstOrDefault(s => string.Equals(s.Status, "OPEN", StringComparison.OrdinalIgnoreCase));

        var staffIds = sessions
            .SelectMany(s => new[] { s.OpenedBy, s.PrimaryOperatorId, s.StaffId, s.UserId })
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Distinct()
            .ToList();
        var staffMap = await _dbContext.Staff
            .AsNoTracking()
            .Where(st => staffIds.Contains(st.Id))
            .ToDictionaryAsync(st => st.Id, st => $"{st.FirstName} {st.LastName}".Trim());

        string ResolveName(LocalPosSession s)
        {
            foreach (var candidate in new[] { s.OpenedBy, s.PrimaryOperatorId, s.StaffId, s.UserId })
            {
                if (!string.IsNullOrWhiteSpace(candidate) && staffMap.TryGetValue(candidate, out var name) && !string.IsNullOrWhiteSpace(name))
                    return name;
            }
            return "Spa Cashier";
        }

        var breakdown = new JsonObject();
        int voidCount = 0;
        int outstandingCount = 0;
        int transactionCount = 0;
        decimal cashSalesFromOrders = 0m;
        decimal cardSales = 0m;
        decimal transferSales = 0m;
        decimal roomChargeSales = 0m;

        var orders = await MergeLocalOutboxOrdersAsync(snapshot, propertyId);
        foreach (var o in orders.OfType<JsonObject>())
        {
            var st = (o["status"]?.GetValue<string>() ?? "").ToUpperInvariant();
            var ps = (o["paymentStatus"]?.GetValue<string>() ?? "").ToUpperInvariant();
            if (st == "VOIDED") { voidCount++; continue; }
            if (ps == "UNPAID" || ps == "PARTIALLY_PAID") outstandingCount++;
            if (active != null)
            {
                var orderSessionId = o["sessionId"]?.GetValue<string>();
                var matchesSession = string.Equals(orderSessionId, active.Id, StringComparison.OrdinalIgnoreCase);
                if (!matchesSession && string.IsNullOrWhiteSpace(orderSessionId))
                {
                    if (DateTime.TryParse(o["createdAt"]?.GetValue<string>(), null, System.Globalization.DateTimeStyles.RoundtripKind, out var createdUtc))
                    {
                        matchesSession = createdUtc.ToUniversalTime() >= active.OpenedAt.ToUniversalTime().AddMinutes(-1);
                    }
                }
                if (matchesSession)
                {
                    transactionCount++;
                    if (o["payments"] is JsonArray pLegs)
                    {
                        foreach (var leg in pLegs.OfType<JsonObject>())
                        {
                            var m = (leg["method"]?.GetValue<string>() ?? "CASH").ToUpperInvariant();
                            var amt = ReadDecimal(leg["amount"]);
                            var cur = breakdown[m] != null ? ReadDecimal(breakdown[m]) : 0m;
                            breakdown[m] = cur + amt;
                            if (m == "CASH") cashSalesFromOrders += amt;
                            else if (m == "CARD" || m == "POS") cardSales += amt;
                            else if (m == "BANK_TRANSFER" || m == "TRANSFER") transferSales += amt;
                            else if (m == "ROOM_CHARGE") roomChargeSales += amt;
                        }
                    }
                }
            }
        }

        JsonObject? activeNode = null;
        if (active != null)
        {
            var effectiveCashSales = Math.Max(active.CashSales, cashSalesFromOrders);
            var expected = Math.Round(
                active.OpeningCash + effectiveCashSales + active.CashIn - active.CashOut - active.CashRefunds, 2);
            var movements = new JsonArray();
            foreach (var mv in active.CashMovements.OrderByDescending(m => m.CreatedAt))
            {
                movements.Add(new JsonObject
                {
                    ["id"] = mv.Id,
                    ["type"] = mv.Type,
                    ["amount"] = mv.Amount,
                    ["reason"] = mv.Notes ?? mv.ReasonCode,
                    ["createdAt"] = mv.CreatedAt.ToString("O"),
                    ["createdBy"] = staffMap.TryGetValue(mv.UserId, out var uName) ? uName : "Staff"
                });
            }
            activeNode = new JsonObject
            {
                ["id"] = active.Id,
                ["status"] = active.Status,
                ["businessDate"] = active.OpenedAt.ToLocalTime().ToString("yyyy-MM-dd"),
                ["cashierName"] = ResolveName(active),
                ["openedAt"] = active.OpenedAt.ToString("O"),
                ["openingCash"] = active.OpeningCash,
                ["cashSales"] = effectiveCashSales,
                ["cardSales"] = cardSales,
                ["transferSales"] = transferSales,
                ["roomChargeSales"] = roomChargeSales,
                ["totalSales"] = effectiveCashSales + cardSales + transferSales + roomChargeSales,
                ["transactionCount"] = transactionCount,
                ["cashIn"] = active.CashIn,
                ["cashOut"] = active.CashOut,
                ["cashRefunds"] = active.CashRefunds,
                ["refundTotal"] = active.CashRefunds,
                ["expectedCash"] = expected,
                ["movements"] = movements
            };
        }

        var auditTrail = new JsonArray();
        var shiftEvents = await _dbContext.OutboxEvents
            .AsNoTracking()
            .Where(e =>
                e.PropertyId == propertyId &&
                e.AggregateType == "SPA" &&
                (e.EventType == "SPA_SHIFT_OPENED" ||
                 e.EventType == "SPA_SHIFT_CASH_MOVEMENT" ||
                 e.EventType == "SPA_SHIFT_CLOSED"))
            .OrderByDescending(e => e.CreatedAt)
            .Take(30)
            .ToListAsync();
        foreach (var ev in shiftEvents)
        {
            string? reason = null;
            try
            {
                var p = JsonNode.Parse(ev.PayloadJson)?.AsObject();
                reason = p?["reason"]?.GetValue<string>() ?? p?["notes"]?.GetValue<string>() ?? p?["declarationNotes"]?.GetValue<string>();
            }
            catch { }
            auditTrail.Add(new JsonObject
            {
                ["id"] = ev.Id,
                ["action"] = ev.EventType,
                ["reason"] = reason,
                ["status"] = ev.Status,
                ["createdAt"] = ev.CreatedAt.ToString("O")
            });
        }

        var recentShifts = new JsonArray();
        JsonObject? pendingApprovalShift = null;
        foreach (var s in sessions)
        {
            var ctrl = (s.ControlStatus ?? "").ToUpperInvariant();
            var isPendingApproval = ctrl is "SUBMITTED" or "UNDER_REVIEW" or "RETURNED" or "HANDOVER_PENDING";
            if (pendingApprovalShift == null && activeNode == null && isPendingApproval)
            {
                pendingApprovalShift = new JsonObject
                {
                    ["id"] = s.Id,
                    ["status"] = s.Status,
                    ["controlStatus"] = ctrl,
                    ["businessDate"] = s.BusinessDate.ToString("yyyy-MM-dd"),
                    ["openedAt"] = s.OpenedAt.ToString("O"),
                    ["closedAt"] = s.ClosedAt?.ToString("O"),
                    ["submittedAt"] = s.SubmittedAt?.ToString("O"),
                    ["cashierName"] = ResolveName(s),
                    ["expectedCash"] = s.ExpectedCash,
                    ["actualCash"] = s.ActualCash,
                    ["variance"] = s.Variance
                };
            }
            recentShifts.Add(new JsonObject
            {
                ["id"] = s.Id,
                ["status"] = s.Status,
                ["controlStatus"] = ctrl,
                ["businessDate"] = s.BusinessDate.ToString("yyyy-MM-dd"),
                ["openedAt"] = s.OpenedAt.ToString("O"),
                ["closedAt"] = s.ClosedAt?.ToString("O"),
                ["cashierName"] = ResolveName(s),
                ["openingCash"] = s.OpeningCash,
                ["expectedCash"] = s.ExpectedCash,
                ["actualCash"] = s.ActualCash,
                ["variance"] = s.Variance,
                ["cashSales"] = s.CashSales,
                ["cashRefunds"] = s.CashRefunds,
                ["reasonNotes"] = s.Reason
            });
        }

        return new JsonObject
        {
            ["activeShift"] = activeNode,
            ["pendingApprovalShift"] = pendingApprovalShift,
            ["breakdown"] = breakdown,
            ["voidCount"] = voidCount,
            ["outstandingCount"] = outstandingCount,
            ["auditTrail"] = auditTrail,
            ["recentShifts"] = recentShifts
        };
    }

    public async Task<JsonObject> ManageSpaShiftAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid shift payload");
        var action = (input["action"]?.GetValue<string>() ?? "").ToUpperInvariant();
        var spaLocationId = input["spaLocationId"]?.GetValue<string>();
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var outletId = await ResolveSpaPosOutletIdAsync(snapshot, propertyId, spaLocationId);
        var property = await _dbContext.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == propertyId);
        var businessDate = (property?.BusinessDate ?? DateTime.UtcNow.Date).Date;

        if (action == "OPEN_SHIFT")
        {
            var existing = await _dbContext.PosSessions
                .FirstOrDefaultAsync(s => s.PropertyId == propertyId && s.OutletId == outletId && s.Status == "OPEN");
            if (existing != null)
            {
                return new JsonObject { ["sessionId"] = existing.Id, ["alreadyOpen"] = true };
            }

            var pendingApproval = await _dbContext.PosSessions
                .AsNoTracking()
                .Where(s => s.PropertyId == propertyId && s.OutletId == outletId &&
                            (s.ControlStatus == "SUBMITTED" || s.ControlStatus == "UNDER_REVIEW" ||
                             s.ControlStatus == "RETURNED" || s.ControlStatus == "HANDOVER_PENDING"))
                .OrderByDescending(s => s.ClosedAt ?? s.UpdatedAt)
                .FirstOrDefaultAsync();
            if (pendingApproval != null)
            {
                throw new InvalidOperationException(
                    "Your last submitted shift is still awaiting manager approval. Please align with your manager to approve your last shift before opening a new one.");
            }

            var openingCash = Math.Max(0m, Math.Round(ReadDecimal(input["openingCash"]), 2));
            var notes = input["notes"]?.GetValue<string>();
            var sessionId = input["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString();
            var opId = input["operationId"]?.GetValue<string>() ?? $"spa-shift-open-{sessionId}";

            var created = new LocalPosSession
            {
                Id = sessionId,
                PropertyId = propertyId,
                OutletId = outletId,
                DeviceId = deviceId,
                UserId = userId,
                StaffId = userId,
                PrimaryOperatorId = userId,
                OpenedBy = userId,
                Status = "OPEN",
                ControlStatus = "OPEN",
                BankingModel = "CENTRAL_CASHIER",
                BankType = "CENTRAL",
                OpeningCash = openingCash,
                ExpectedCash = openingCash,
                Reason = notes,
                OpenedAt = DateTime.UtcNow,
                BusinessDate = businessDate,
                Version = 1,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };
            _dbContext.PosSessions.Add(created);

            var outboxPayload = new JsonObject
            {
                ["id"] = sessionId,
                ["sessionId"] = sessionId,
                ["spaLocationId"] = spaLocationId,
                ["outletId"] = outletId,
                ["openingCash"] = openingCash,
                ["notes"] = notes,
                ["businessDate"] = businessDate.ToString("yyyy-MM-dd"),
                ["openedAt"] = created.OpenedAt.ToString("O"),
                ["actorId"] = userId,
                ["operationId"] = opId
            };
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                Id = Guid.NewGuid().ToString(),
                IdempotencyKey = opId,
                PropertyId = propertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "SPA",
                AggregateId = sessionId,
                EventType = "SPA_SHIFT_OPENED",
                PayloadJson = outboxPayload.ToJsonString(SpaJsonOptions),
                Status = "PENDING"
            });

            await _dbContext.SaveChangesAsync();
            return new JsonObject { ["sessionId"] = sessionId, ["status"] = "OPEN" };
        }

        if (action == "CASH_MOVEMENT")
        {
            var sessionId = input["sessionId"]?.GetValue<string>();
            var session = !string.IsNullOrWhiteSpace(sessionId)
                ? await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == sessionId && s.PropertyId == propertyId && s.Status == "OPEN")
                : await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.PropertyId == propertyId && s.OutletId == outletId && s.Status == "OPEN");
            if (session == null) throw new InvalidOperationException("No open Spa POS shift found.");

            var direction = string.Equals(input["direction"]?.GetValue<string>() ?? input["type"]?.GetValue<string>(), "CASH_OUT", StringComparison.OrdinalIgnoreCase)
                ? "CASH_OUT"
                : "CASH_IN";
            var amount = Math.Round(ReadDecimal(input["amount"]), 2);
            if (amount <= 0m) throw new InvalidOperationException("Cash movement amount must be greater than zero.");
            var reason = input["reason"]?.GetValue<string>() ?? input["notes"]?.GetValue<string>() ?? direction;
            var movementId = Guid.NewGuid().ToString();
            var opId = input["operationId"]?.GetValue<string>() ?? $"spa-shift-mv-{movementId}";

            _dbContext.PosCashMovements.Add(new LocalPosCashMovement
            {
                Id = movementId,
                PropertyId = propertyId,
                DeviceId = deviceId,
                PosSessionId = session.Id,
                UserId = userId,
                Amount = amount,
                Currency = "NGN",
                Type = direction,
                ReasonCode = direction,
                Notes = reason,
                OperationId = opId,
                BusinessDate = session.BusinessDate,
                CreatedAt = DateTime.UtcNow
            });

            if (direction == "CASH_IN") session.CashIn += amount;
            else session.CashOut += amount;
            session.ExpectedCash = Math.Round(
                session.OpeningCash + session.CashSales + session.CashIn - session.CashOut - session.CashRefunds, 2);
            session.Version++;
            session.UpdatedAt = DateTime.UtcNow;

            var outboxPayload = new JsonObject
            {
                ["sessionId"] = session.Id,
                ["movementId"] = movementId,
                ["direction"] = direction,
                ["amount"] = amount,
                ["reason"] = reason,
                ["actorId"] = userId,
                ["operationId"] = opId
            };
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                Id = Guid.NewGuid().ToString(),
                IdempotencyKey = opId,
                PropertyId = propertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "SPA",
                AggregateId = session.Id,
                EventType = "SPA_SHIFT_CASH_MOVEMENT",
                PayloadJson = outboxPayload.ToJsonString(SpaJsonOptions),
                Status = "PENDING"
            });

            await _dbContext.SaveChangesAsync();
            return new JsonObject { ["sessionId"] = session.Id, ["movementId"] = movementId, ["expectedCash"] = session.ExpectedCash };
        }

        if (action == "CLOSE_SHIFT")
        {
            var sessionId = input["sessionId"]?.GetValue<string>();
            var session = !string.IsNullOrWhiteSpace(sessionId)
                ? await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == sessionId && s.PropertyId == propertyId && s.Status == "OPEN")
                : await _dbContext.PosSessions.FirstOrDefaultAsync(s => s.PropertyId == propertyId && s.OutletId == outletId && s.Status == "OPEN");
            if (session == null) throw new InvalidOperationException("Active Spa POS shift not found or already closed.");

            var expectedCash = Math.Round(
                session.OpeningCash + session.CashSales + session.CashIn - session.CashOut - session.CashRefunds, 2);
            var cashTouched = session.OpeningCash > 0m || session.CashSales > 0m || session.CashIn > 0m || session.CashOut > 0m || session.CashRefunds > 0m;
            var isCashless = !cashTouched && Math.Abs(expectedCash) < 0.005m;
            var actualCashNode = input["actualCash"];
            decimal actualCash;
            if (actualCashNode == null || string.IsNullOrWhiteSpace(actualCashNode.ToString()))
            {
                if (!isCashless)
                    throw new InvalidOperationException("Actual counted cash is required to close this shift because cash was handled.");
                actualCash = 0m;
            }
            else
            {
                actualCash = Math.Round(ReadDecimal(actualCashNode, -1m), 2);
                if (actualCash < 0m)
                    throw new InvalidOperationException("Actual counted cash must be a non-negative amount.");
            }
            var variance = Math.Round(actualCash - expectedCash, 2);
            var declarationNotes = input["declarationNotes"]?.GetValue<string>() ?? input["notes"]?.GetValue<string>();
            var opId = input["operationId"]?.GetValue<string>() ?? $"spa-shift-close-{session.Id}";

            session.Status = "CLOSED";
            session.ControlStatus = "SUBMITTED";
            session.ExpectedCash = expectedCash;
            session.ActualCash = actualCash;
            session.Variance = variance;
            session.VarianceStatus = Math.Abs(variance) < 0.01m ? "BALANCED" : variance > 0m ? "OVERAGE" : "SHORTAGE";
            session.Reason = declarationNotes ?? session.Reason;
            session.ClosedBy = userId;
            session.ClosedAt = DateTime.UtcNow;
            session.SubmittedBy = userId;
            session.SubmittedAt = DateTime.UtcNow;
            session.Version++;
            session.UpdatedAt = DateTime.UtcNow;

            var outboxPayload = new JsonObject
            {
                ["sessionId"] = session.Id,
                ["actualCash"] = actualCash,
                ["expectedCash"] = expectedCash,
                ["variance"] = variance,
                ["declarationNotes"] = declarationNotes,
                ["closedAt"] = session.ClosedAt?.ToString("O"),
                ["actorId"] = userId,
                ["operationId"] = opId
            };
            _dbContext.OutboxEvents.Add(new LocalOutboxEvent
            {
                Id = Guid.NewGuid().ToString(),
                IdempotencyKey = opId,
                PropertyId = propertyId,
                DeviceId = deviceId,
                OperatorId = userId,
                AggregateType = "SPA",
                AggregateId = session.Id,
                EventType = "SPA_SHIFT_CLOSED",
                PayloadJson = outboxPayload.ToJsonString(SpaJsonOptions),
                Status = "PENDING"
            });

            await _dbContext.SaveChangesAsync();
            return new JsonObject
            {
                ["sessionId"] = session.Id,
                ["status"] = "CLOSED",
                ["expectedCash"] = expectedCash,
                ["actualCash"] = actualCash,
                ["variance"] = variance
            };
        }

        throw new InvalidOperationException($"Unsupported Spa shift action: {action}");
    }

    public async Task<JsonObject> GetSpaLoyaltyOverviewAsync(string? propertyId, string? guestId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var program = GetNormalizedSpaLoyaltyProgram(snapshot, propertyId);
        var accounts = new JsonArray();
        if (snapshot["loyaltyAccounts"] is JsonArray rawAccs)
        {
            foreach (var acc in rawAccs.OfType<JsonObject>())
            {
                if (!string.IsNullOrWhiteSpace(guestId) && acc["guestId"]?.GetValue<string>() != guestId) continue;
                accounts.Add(acc.DeepClone());
            }
        }

        var transactions = new JsonArray();
        if (snapshot["loyaltyTransactions"] is JsonArray rawTxs)
        {
            foreach (var tx in rawTxs.OfType<JsonObject>())
            {
                if (!string.IsNullOrWhiteSpace(guestId) && tx["guestId"]?.GetValue<string>() != guestId) continue;
                transactions.Add(tx.DeepClone());
                if (transactions.Count >= 60) break;
            }
        }

        return new JsonObject
        {
            ["program"] = program,
            ["accounts"] = accounts,
            ["transactions"] = transactions
        };
    }

    public async Task<JsonObject> UpdateSpaLoyaltyProgramAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid loyalty settings payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var program = new JsonObject
        {
            ["propertyId"] = propertyId,
            ["isEnabled"] = ReadBool(input["isEnabled"]),
            ["programName"] = input["programName"]?.GetValue<string>() ?? "Wellness Rewards",
            ["earnCurrencyUnit"] = Math.Max(1m, ReadDecimal(input["earnCurrencyUnit"], 1000m)),
            ["earnPointsPerUnit"] = Math.Max(0.1m, ReadDecimal(input["earnPointsPerUnit"], 10m)),
            ["earnOnServices"] = ReadBool(input["earnOnServices"], true),
            ["earnOnRetail"] = ReadBool(input["earnOnRetail"], true),
            ["earnOnPackages"] = ReadBool(input["earnOnPackages"], true),
            ["earnOnMemberships"] = ReadBool(input["earnOnMemberships"], true),
            ["welcomeBonusPoints"] = Math.Max(0, ReadInt(input["welcomeBonusPoints"], 0)),
            ["nairaPerPoint"] = Math.Max(0.5m, ReadDecimal(input["nairaPerPoint"], 10m)),
            ["minRedeemPoints"] = Math.Max(0, ReadInt(input["minRedeemPoints"], 50)),
            ["maxRedeemPercentOfBill"] = Math.Clamp(ReadInt(input["maxRedeemPercentOfBill"], 100), 1, 100),
            ["allowPartialRedemption"] = ReadBool(input["allowPartialRedemption"], true)
        };
        snapshot["loyaltyProgram"] = program.DeepClone();
        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-loy-cfg-{Guid.NewGuid():N}";
        input["operationId"] = opId;
        input["actorId"] = userId;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = propertyId,
            EventType = "SPA_LOYALTY_PROGRAM_UPDATED",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });
        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["program"] = program };
    }

    public async Task<JsonObject> AdjustSpaLoyaltyPointsAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid loyalty adjustment payload");
        var guestId = input["guestId"]?.GetValue<string>() ?? throw new InvalidOperationException("guestId is required");
        var delta = ReadInt(input["pointsDelta"], 0);
        if (delta == 0) throw new InvalidOperationException("Points adjustment cannot be zero");
        var reason = input["reason"]?.GetValue<string>()?.Trim() ?? "Desktop adjustment";

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var program = GetNormalizedSpaLoyaltyProgram(snapshot, propertyId);
        var welcomeBonus = ReadInt(program["welcomeBonusPoints"], 0);
        var npp = ReadDecimal(program["nairaPerPoint"], 10m);

        var loyaltyAccounts = snapshot["loyaltyAccounts"] as JsonArray ?? new JsonArray();
        snapshot["loyaltyAccounts"] = loyaltyAccounts;
        var loyaltyTransactions = snapshot["loyaltyTransactions"] as JsonArray ?? new JsonArray();
        snapshot["loyaltyTransactions"] = loyaltyTransactions;

        var guest = await _dbContext.Guests.FirstOrDefaultAsync(g => g.Id == guestId);
        var acc = GetOrCreateSpaLoyaltyAccountNode(loyaltyAccounts, guestId, guest, welcomeBonus, npp, loyaltyTransactions);

        var nextBal = ReadInt(acc["pointsBalance"], 0) + delta;
        if (nextBal < 0) throw new InvalidOperationException("Adjustment would result in negative points balance");

        var nextLifetime = delta > 0
            ? ReadInt(acc["lifetimePointsEarned"], 0) + delta
            : ReadInt(acc["lifetimePointsEarned"], 0);
        var (tierName, _) = ResolveSpaLoyaltyTier(nextLifetime);

        acc["pointsBalance"] = nextBal;
        acc["lifetimePointsEarned"] = nextLifetime;
        acc["tierName"] = tierName;
        acc["updatedAt"] = DateTime.UtcNow.ToString("O");

        var txNode = CreateLocalLoyaltyTxNode(
            guestId, guest, delta > 0 ? "BONUS" : "ADJUST", delta, 0m, nextBal, "MANAGER_ADJUST", guestId, reason);
        loyaltyTransactions.Insert(0, txNode);
        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-loy-adj-{Guid.NewGuid():N}";
        input["operationId"] = opId;
        input["actorId"] = userId;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = guestId,
            EventType = "SPA_LOYALTY_ADJUSTED",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });
        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["account"] = acc.DeepClone(), ["transaction"] = txNode.DeepClone() };
    }

    private static decimal ReadDecimal(JsonNode? node, decimal fallback = 0m)
    {
        if (node == null) return fallback;
        if (node is JsonValue val)
        {
            if (val.TryGetValue<decimal>(out var d)) return d;
            if (val.TryGetValue<double>(out var dbl)) return (decimal)dbl;
            if (val.TryGetValue<int>(out var i)) return i;
            if (val.TryGetValue<string>(out var s) && decimal.TryParse(s, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var parsed))
                return parsed;
        }
        return fallback;
    }

    private static int ReadInt(JsonNode? node, int fallback = 0)
    {
        if (node == null) return fallback;
        if (node is JsonValue val)
        {
            if (val.TryGetValue<int>(out var i)) return i;
            if (val.TryGetValue<decimal>(out var d)) return (int)d;
            if (val.TryGetValue<string>(out var s) && decimal.TryParse(s, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var parsed))
                return (int)parsed;
        }
        return fallback;
    }

    private static bool ReadBool(JsonNode? node, bool fallback = false)
    {
        if (node == null) return fallback;
        if (node is JsonValue val)
        {
            if (val.TryGetValue<bool>(out var b)) return b;
            if (val.TryGetValue<string>(out var s) && bool.TryParse(s, out var parsed)) return parsed;
        }
        return fallback;
    }

    private static JsonObject GetNormalizedSpaLoyaltyProgram(JsonObject snapshot, string? propertyId)
    {
        var raw = snapshot["loyaltyProgram"] as JsonObject;
        return new JsonObject
        {
            ["propertyId"] = raw?["propertyId"]?.DeepClone() ?? propertyId ?? "",
            ["isEnabled"] = ReadBool(raw?["isEnabled"], false),
            ["programName"] = raw?["programName"]?.GetValue<string>() ?? "Wellness Rewards",
            ["earnCurrencyUnit"] = ReadDecimal(raw?["earnCurrencyUnit"], 1000m),
            ["earnPointsPerUnit"] = ReadDecimal(raw?["earnPointsPerUnit"], 10m),
            ["earnOnServices"] = ReadBool(raw?["earnOnServices"], true),
            ["earnOnRetail"] = ReadBool(raw?["earnOnRetail"], true),
            ["earnOnPackages"] = ReadBool(raw?["earnOnPackages"], true),
            ["earnOnMemberships"] = ReadBool(raw?["earnOnMemberships"], true),
            ["welcomeBonusPoints"] = ReadInt(raw?["welcomeBonusPoints"], 0),
            ["nairaPerPoint"] = ReadDecimal(raw?["nairaPerPoint"], 10m),
            ["minRedeemPoints"] = ReadInt(raw?["minRedeemPoints"], 50),
            ["maxRedeemPercentOfBill"] = Math.Clamp(ReadInt(raw?["maxRedeemPercentOfBill"], 100), 1, 100),
            ["allowPartialRedemption"] = ReadBool(raw?["allowPartialRedemption"], true)
        };
    }

    private static (string TierName, decimal Multiplier) ResolveSpaLoyaltyTier(int lifetimePointsEarned)
    {
        if (lifetimePointsEarned >= 15000) return ("PLATINUM", 2.0m);
        if (lifetimePointsEarned >= 5000) return ("GOLD", 1.5m);
        if (lifetimePointsEarned >= 1000) return ("SILVER", 1.25m);
        return ("BRONZE", 1.0m);
    }

    private static JsonObject GetOrCreateSpaLoyaltyAccountNode(
        JsonArray accounts,
        string guestId,
        LocalGuest? guest,
        int welcomeBonus,
        decimal nairaPerPoint,
        JsonArray txs)
    {
        var existing = accounts.OfType<JsonObject>().FirstOrDefault(a => a["guestId"]?.GetValue<string>() == guestId);
        if (existing != null) return existing;

        var bonus = Math.Max(0, welcomeBonus);
        var (tierName, _) = ResolveSpaLoyaltyTier(bonus);
        var acc = new JsonObject
        {
            ["id"] = Guid.NewGuid().ToString(),
            ["guestId"] = guestId,
            ["pointsBalance"] = bonus,
            ["lifetimePointsEarned"] = bonus,
            ["lifetimePointsRedeemed"] = 0,
            ["tierName"] = tierName,
            ["updatedAt"] = DateTime.UtcNow.ToString("O"),
            ["guest"] = guest != null
                ? new JsonObject
                {
                    ["id"] = guest.Id,
                    ["firstName"] = guest.FirstName,
                    ["lastName"] = guest.LastName,
                    ["phone"] = guest.Phone,
                    ["email"] = guest.Email
                }
                : null
        };
        accounts.Insert(0, acc);
        if (bonus > 0)
        {
            txs.Insert(0, CreateLocalLoyaltyTxNode(guestId, guest, "ADJUSTMENT", bonus, Math.Round(bonus * nairaPerPoint, 2), bonus, "WELCOME_BONUS", guestId, "Welcome bonus"));
        }
        return acc;
    }

    private static JsonObject CreateLocalLoyaltyTxNode(
        string guestId,
        LocalGuest? guest,
        string type,
        int points,
        decimal nairaValue,
        int balanceAfter,
        string referenceType,
        string referenceId,
        string description)
    {
        return new JsonObject
        {
            ["id"] = Guid.NewGuid().ToString(),
            ["guestId"] = guestId,
            ["type"] = type,
            ["points"] = points,
            ["nairaValue"] = nairaValue,
            ["balanceAfter"] = balanceAfter,
            ["referenceType"] = referenceType,
            ["referenceId"] = referenceId,
            ["description"] = description,
            ["createdAt"] = DateTime.UtcNow.ToString("O"),
            ["guest"] = guest != null
                ? new JsonObject
                {
                    ["id"] = guest.Id,
                    ["firstName"] = guest.FirstName,
                    ["lastName"] = guest.LastName,
                    ["phone"] = guest.Phone
                }
                : null
        };
    }
}
