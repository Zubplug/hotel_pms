using System.Text.Json;
using System.Text.Json.Nodes;
using LodgeCore.Desktop.Data.Entities;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    public async Task<JsonObject> GetSpaMembershipsAsync(string? propertyId, string? spaLocationId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var propertyType = snapshot["propertyType"]?.GetValue<string>() ?? "HOTEL";
        var operatingMode = string.Equals(propertyType, "STANDALONE_SPA", StringComparison.OrdinalIgnoreCase)
            ? "STANDALONE"
            : "HOTEL_INTEGRATED";
        var ledger = snapshot["creditLedger"] as JsonArray ?? new JsonArray();
        decimal liability = 0m;
        foreach (var e in ledger.OfType<JsonObject>())
        {
            liability += e["amountDelta"]?.GetValue<decimal>() ?? 0m;
        }

        return new JsonObject
        {
            ["operatingMode"] = operatingMode,
            ["plans"] = (snapshot["membershipPlans"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["memberships"] = (snapshot["memberships"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["packages"] = (snapshot["packages"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["packagePurchases"] = (snapshot["packagePurchases"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["ledgerEntries"] = ledger.DeepClone(),
            ["services"] = (snapshot["services"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["deferredLiabilityBalance"] = Math.Max(0m, liability)
        };
    }

    public async Task<JsonObject> ApplySpaMembershipActionAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid membership payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var action = input["action"]?.GetValue<string>() ?? "";
        var opId = input["operationId"]?.GetValue<string>() ?? $"spa-mbr-{action}-{Guid.NewGuid():N}";
        input["operationId"] = opId;
        input["actorId"] = userId;

        var ledger = snapshot["creditLedger"] as JsonArray ?? new JsonArray();
        snapshot["creditLedger"] = ledger;

        if (action == "CREATE_PLAN")
        {
            var plans = snapshot["membershipPlans"] as JsonArray ?? new JsonArray();
            snapshot["membershipPlans"] = plans;
            var plan = input.DeepClone().AsObject();
            plan["id"] = Guid.NewGuid().ToString();
            plans.Add(plan);
        }
        else if (action == "CREATE_PACKAGE")
        {
            var packages = snapshot["packages"] as JsonArray ?? new JsonArray();
            snapshot["packages"] = packages;
            var pkg = input.DeepClone().AsObject();
            pkg["id"] = Guid.NewGuid().ToString();
            packages.Add(pkg);
        }
        else if (action == "SELL_MEMBERSHIP")
        {
            var plans = snapshot["membershipPlans"] as JsonArray ?? new JsonArray();
            var memberships = snapshot["memberships"] as JsonArray ?? new JsonArray();
            snapshot["memberships"] = memberships;

            var planId = input["membershipPlanId"]?.GetValue<string>();
            var plan = plans.OfType<JsonObject>().FirstOrDefault(p => p["id"]?.GetValue<string>() == planId);
            var price = plan?["price"]?.GetValue<decimal>() ?? 0m;
            var credits = plan?["includedCreditsPerCycle"]?.GetValue<int>() ?? 1;
            var mbrId = input["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString();
            input["id"] = mbrId;

            memberships.Insert(0, new JsonObject
            {
                ["id"] = mbrId,
                ["membershipPlanId"] = planId,
                ["membershipNumber"] = $"MBR-{DateTime.UtcNow:HHmmss}",
                ["customerName"] = input["customerName"]?.DeepClone(),
                ["customerPhone"] = input["customerPhone"]?.DeepClone(),
                ["status"] = "ACTIVE",
                ["totalCycleCredits"] = credits,
                ["remainingCycleCredits"] = credits,
                ["purchasePrice"] = price,
                ["unitAllocatedValue"] = credits > 0 ? price / credits : 0m,
                ["endDate"] = DateTime.UtcNow.AddMonths(1).ToString("O"),
                ["plan"] = plan?.DeepClone()
            });
            ledger.Insert(0, new JsonObject
            {
                ["id"] = Guid.NewGuid().ToString(),
                ["entryType"] = "PURCHASE",
                ["creditsDelta"] = credits,
                ["amountDelta"] = price,
                ["notes"] = $"Offline membership sale ({input["customerName"]?.GetValue<string>()})",
                ["createdAt"] = DateTime.UtcNow.ToString("O")
            });
        }
        else if (action == "SELL_PACKAGE")
        {
            var packages = snapshot["packages"] as JsonArray ?? new JsonArray();
            var purchases = snapshot["packagePurchases"] as JsonArray ?? new JsonArray();
            snapshot["packagePurchases"] = purchases;

            var pkgId = input["spaPackageId"]?.GetValue<string>();
            var pkg = packages.OfType<JsonObject>().FirstOrDefault(p => p["id"]?.GetValue<string>() == pkgId);
            var price = pkg?["price"]?.GetValue<decimal>() ?? 0m;
            var credits = pkg?["totalCredits"]?.GetValue<int>() ?? 5;
            var days = pkg?["validityDays"]?.GetValue<int>() ?? 180;
            var purchId = input["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString();
            input["id"] = purchId;

            purchases.Insert(0, new JsonObject
            {
                ["id"] = purchId,
                ["spaPackageId"] = pkgId,
                ["packageCode"] = $"PKG-{DateTime.UtcNow:HHmmss}",
                ["customerName"] = input["customerName"]?.DeepClone(),
                ["customerPhone"] = input["customerPhone"]?.DeepClone(),
                ["status"] = "ACTIVE",
                ["totalCredits"] = credits,
                ["remainingCredits"] = credits,
                ["purchasePrice"] = price,
                ["unitAllocatedValue"] = credits > 0 ? price / credits : 0m,
                ["expiresAt"] = DateTime.UtcNow.AddDays(days).ToString("O"),
                ["spaPackage"] = pkg?.DeepClone()
            });
            ledger.Insert(0, new JsonObject
            {
                ["id"] = Guid.NewGuid().ToString(),
                ["entryType"] = "PURCHASE",
                ["creditsDelta"] = credits,
                ["amountDelta"] = price,
                ["notes"] = $"Offline package sale ({input["customerName"]?.GetValue<string>()})",
                ["createdAt"] = DateTime.UtcNow.ToString("O")
            });
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = input["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString(),
            EventType = "SPA_MEMBERSHIP_ACTION",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return await GetSpaMembershipsAsync(propertyId, null);
    }

    public async Task<JsonObject> RedeemSpaCreditAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid redemption payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var sourceType = input["sourceType"]?.GetValue<string>() ?? "PACKAGE";
        var sourceId = input["sourceId"]?.GetValue<string>() ?? throw new InvalidOperationException("sourceId is required");
        var credits = Math.Max(1, input["creditsCount"]?.GetValue<int>() ?? 1);
        decimal releasedAmt = 0m;

        if (sourceType == "PACKAGE")
        {
            var purchases = snapshot["packagePurchases"] as JsonArray ?? new JsonArray();
            var p = purchases.OfType<JsonObject>().FirstOrDefault(x => x["id"]?.GetValue<string>() == sourceId)
                ?? throw new InvalidOperationException("Package purchase not found");
            var rem = p["remainingCredits"]?.GetValue<int>() ?? 0;
            if (rem < credits) throw new InvalidOperationException("Insufficient package credits");
            var unitVal = p["unitAllocatedValue"]?.GetValue<decimal>() ?? 0m;
            releasedAmt = unitVal * credits;
            p["remainingCredits"] = rem - credits;
            if (rem - credits == 0) p["status"] = "EXHAUSTED";
        }
        else
        {
            var memberships = snapshot["memberships"] as JsonArray ?? new JsonArray();
            var m = memberships.OfType<JsonObject>().FirstOrDefault(x => x["id"]?.GetValue<string>() == sourceId)
                ?? throw new InvalidOperationException("Membership not found");
            var rem = m["remainingCycleCredits"]?.GetValue<int>() ?? 0;
            if (rem < credits) throw new InvalidOperationException("Insufficient membership credits");
            var unitVal = m["unitAllocatedValue"]?.GetValue<decimal>() ?? 0m;
            releasedAmt = unitVal * credits;
            m["remainingCycleCredits"] = rem - credits;
        }

        var ledger = snapshot["creditLedger"] as JsonArray ?? new JsonArray();
        snapshot["creditLedger"] = ledger;
        ledger.Insert(0, new JsonObject
        {
            ["id"] = Guid.NewGuid().ToString(),
            ["entryType"] = "REDEMPTION",
            ["creditsDelta"] = -credits,
            ["amountDelta"] = -releasedAmt,
            ["notes"] = input["notes"]?.GetValue<string>() ?? $"Offline redemption ({credits} credit)",
            ["createdAt"] = DateTime.UtcNow.ToString("O")
        });

        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = input["operationId"]?.GetValue<string>() ?? $"spa-redeem-{sourceId}-{Guid.NewGuid():N}";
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
            AggregateId = sourceId,
            EventType = "SPA_CREDIT_REDEEMED",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["recognizedRevenueAmount"] = releasedAmt };
    }
}
