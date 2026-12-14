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

        var unpaidApps = new JsonArray();
        if (snapshot["appointments"] is JsonArray apps)
        {
            foreach (var app in apps.OfType<JsonObject>())
            {
                var st = app["status"]?.GetValue<string>() ?? "";
                if (st is "CANCELLED" or "NO_SHOW") continue;
                if (app["posOrderId"] != null && !string.IsNullOrWhiteSpace(app["posOrderId"]?.GetValue<string>())) continue;
                unpaidApps.Add(app.DeepClone());
            }
        }

        return new JsonObject
        {
            ["operatingMode"] = operatingMode,
            ["propertyId"] = propertyId ?? snapshot["propertyId"]?.GetValue<string>() ?? "",
            ["location"] = targetLoc?.DeepClone(),
            ["services"] = (snapshot["services"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["retailProducts"] = (snapshot["retailProducts"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["appointments"] = unpaidApps,
            ["openSessions"] = new JsonArray(),
            ["recentOrders"] = (snapshot["recentOrders"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["vouchers"] = (snapshot["vouchers"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["loyaltyProgram"] = GetNormalizedSpaLoyaltyProgram(snapshot, propertyId)
        };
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
            if (matchedApp != null) matchedApp["posOrderId"] = orderId;
        }

        var orderObj = new JsonObject
        {
            ["id"] = orderId,
            ["orderNumber"] = orderNumber,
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

    public async Task<JsonObject> RefundSpaPosOrderAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid refund payload");
        var orderId = input["orderId"]?.GetValue<string>() ?? throw new InvalidOperationException("orderId is required");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        if (snapshot["recentOrders"] is JsonArray orders)
        {
            var target = orders.OfType<JsonObject>().FirstOrDefault(o => o["id"]?.GetValue<string>() == orderId);
            if (target != null) target["status"] = "VOIDED";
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
