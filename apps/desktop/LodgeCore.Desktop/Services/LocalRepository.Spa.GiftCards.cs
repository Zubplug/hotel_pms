using System.Text.Json;
using System.Text.Json.Nodes;
using LodgeCore.Desktop.Data.Entities;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    public async Task<JsonObject> GetSpaGiftCardsAsync(string? propertyId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var locations = snapshot["locations"] as JsonArray ?? new JsonArray();
        var cards = new JsonArray();

        int totalCount = 0;
        int activeCount = 0;
        int pendingCount = 0;
        int redeemedCount = 0;
        int voidedCount = 0;
        double totalSold = 0;
        double outstandingBalance = 0;

        foreach (var locNode in locations)
        {
            if (locNode is not JsonObject locObj) continue;
            var spaLocationId = locObj["id"]?.GetValue<string>() ?? "";
            var locationName = locObj["name"]?.GetValue<string>() ?? "Spa";
            var deliveryConfig = locObj["deliveryFeeConfig"] as JsonObject;
            var giftCards = deliveryConfig?["giftCards"] as JsonArray;
            if (giftCards == null) continue;

            foreach (var gcNode in giftCards)
            {
                if (gcNode is not JsonObject gcObj) continue;
                var clone = gcObj.DeepClone().AsObject();
                var amount = ReadDouble(clone["amount"]);
                var remaining = clone["remainingBalance"] != null ? ReadDouble(clone["remainingBalance"]) : amount;
                var status = (clone["status"]?.GetValue<string>() ?? "PENDING_PAYMENT").ToUpperInvariant();

                clone["amount"] = amount;
                clone["remainingBalance"] = remaining;
                clone["currency"] = (clone["currency"]?.GetValue<string>() ?? "NGN").ToUpperInvariant();
                clone["status"] = status;
                clone["spaLocationId"] = spaLocationId;
                clone["locationName"] = locationName;

                totalCount++;
                if (status == "ACTIVE")
                {
                    activeCount++;
                    totalSold += amount;
                    outstandingBalance += Math.Max(0, remaining);
                }
                else if (status == "REDEEMED")
                {
                    redeemedCount++;
                    totalSold += amount;
                }
                else if (status == "PENDING_PAYMENT")
                {
                    pendingCount++;
                }
                else if (status == "VOIDED")
                {
                    voidedCount++;
                }

                cards.Add(clone);
            }
        }

        // Sort newest first by createdAt
        var sorted = cards
            .OfType<JsonObject>()
            .OrderByDescending(c => c["createdAt"]?.GetValue<string>() ?? "")
            .ToList();
        var sortedArr = new JsonArray();
        foreach (var item in sorted) sortedArr.Add(item.DeepClone());

        return new JsonObject
        {
            ["giftCards"] = sortedArr,
            ["summary"] = new JsonObject
            {
                ["totalCount"] = totalCount,
                ["activeCount"] = activeCount,
                ["pendingCount"] = pendingCount,
                ["redeemedCount"] = redeemedCount,
                ["voidedCount"] = voidedCount,
                ["totalSold"] = Math.Round(totalSold, 2),
                ["outstandingBalance"] = Math.Round(outstandingBalance, 2)
            }
        };
    }

    public async Task<JsonObject> RedeemSpaGiftCardAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(string.IsNullOrWhiteSpace(dataJson) ? "{}" : dataJson)?.AsObject() ?? new JsonObject();
        var targetCode = (input["code"]?.GetValue<string>() ?? "").Trim().ToUpperInvariant();
        var requestedLocationId = (input["spaLocationId"]?.GetValue<string>() ?? "").Trim();
        var requestedAmount = ReadDouble(input["amount"]);
        var customRef = (input["ref"]?.GetValue<string>() ?? "").Trim();

        if (string.IsNullOrWhiteSpace(targetCode))
            throw new InvalidOperationException("Gift card code is required.");

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var locations = snapshot["locations"] as JsonArray ?? new JsonArray();

        JsonObject? matchedLoc = null;
        JsonObject? matchedCard = null;
        JsonArray? matchedList = null;

        foreach (var locNode in locations)
        {
            if (locNode is not JsonObject locObj) continue;
            var locId = locObj["id"]?.GetValue<string>() ?? "";
            if (!string.IsNullOrWhiteSpace(requestedLocationId) && !string.Equals(locId, requestedLocationId, StringComparison.OrdinalIgnoreCase))
                continue;

            var deliveryConfig = locObj["deliveryFeeConfig"] as JsonObject;
            var giftCards = deliveryConfig?["giftCards"] as JsonArray;
            if (giftCards == null) continue;

            foreach (var gcNode in giftCards)
            {
                if (gcNode is not JsonObject gcObj) continue;
                var code = (gcObj["code"]?.GetValue<string>() ?? "").Trim().ToUpperInvariant();
                if (code == targetCode)
                {
                    matchedLoc = locObj;
                    matchedCard = gcObj;
                    matchedList = giftCards;
                    break;
                }
            }
            if (matchedCard != null) break;
        }

        if (matchedCard == null || matchedLoc == null || matchedList == null)
            throw new InvalidOperationException($"Gift card {targetCode} was not found in this terminal's synced data.");

        var status = (matchedCard["status"]?.GetValue<string>() ?? "").ToUpperInvariant();
        var currentBalance = matchedCard["remainingBalance"] != null
            ? Math.Max(0, ReadDouble(matchedCard["remainingBalance"]))
            : Math.Max(0, ReadDouble(matchedCard["amount"]));

        if (status != "ACTIVE" || currentBalance <= 0.01)
            throw new InvalidOperationException($"Gift card {targetCode} is not active or has zero remaining balance.");

        var amountToApply = requestedAmount > 0 ? requestedAmount : currentBalance;
        var applied = Math.Min(currentBalance, Math.Round(amountToApply, 2));
        var remaining = Math.Max(0, Math.Round(currentBalance - applied, 2));
        var nowIso = DateTime.UtcNow.ToString("O");
        var spaLocationId = matchedLoc["id"]?.GetValue<string>() ?? "";
        var redeemRef = !string.IsNullOrWhiteSpace(customRef)
            ? customRef
            : $"OFFLINE-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";

        matchedCard["remainingBalance"] = remaining;
        matchedCard["status"] = remaining <= 0.01 ? "REDEEMED" : "ACTIVE";
        var redemptions = matchedCard["redemptions"] as JsonArray ?? new JsonArray();
        redemptions.Add(new JsonObject
        {
            ["amount"] = applied,
            ["ref"] = redeemRef,
            ["redeemedAt"] = nowIso
        });
        matchedCard["redemptions"] = redemptions;

        await SaveSpaSnapshotObjectAsync(snapshot);

        var operationId = Guid.NewGuid().ToString();
        var eventPayload = new JsonObject
        {
            ["spaLocationId"] = spaLocationId,
            ["code"] = targetCode,
            ["amount"] = applied,
            ["ref"] = redeemRef,
            ["redeemedAt"] = nowIso,
            ["actorId"] = userId,
            ["operationId"] = operationId
        };

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = operationId,
            PropertyId = propertyId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = spaLocationId,
            EventType = "SPA_GIFT_CARD_REDEEM",
            OccurredAt = DateTime.UtcNow,
            PayloadJson = eventPayload.ToJsonString(SpaJsonOptions),
            Status = "PENDING",
            AttemptCount = 0,
            CreatedAt = DateTime.UtcNow
        });

        await _dbContext.SaveChangesAsync();

        var resultCard = matchedCard.DeepClone().AsObject();
        resultCard["spaLocationId"] = spaLocationId;
        resultCard["locationName"] = matchedLoc["name"]?.GetValue<string>() ?? "Spa";

        return new JsonObject
        {
            ["ok"] = true,
            ["appliedAmount"] = applied,
            ["remainingBalance"] = remaining,
            ["ref"] = redeemRef,
            ["giftCard"] = resultCard
        };
    }

    private static double ReadDouble(JsonNode? node)
    {
        if (node == null) return 0;
        if (double.TryParse(node.ToString(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var parsed))
            return parsed;
        return 0;
    }
}
