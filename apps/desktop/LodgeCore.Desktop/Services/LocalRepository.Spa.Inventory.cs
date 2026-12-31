using System.Text.Json;
using System.Text.Json.Nodes;
using LodgeCore.Desktop.Data.Entities;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    public async Task<JsonObject> GetSpaInventoryAsync(string? propertyId, string? spaLocationId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var locations = snapshot["locations"] as JsonArray ?? new JsonArray();
        var targetLoc = locations.OfType<JsonObject>().FirstOrDefault(l =>
            string.IsNullOrWhiteSpace(spaLocationId) ||
            string.Equals(l["id"]?.GetValue<string>(), spaLocationId, StringComparison.OrdinalIgnoreCase))
            ?? locations.OfType<JsonObject>().FirstOrDefault();

        return new JsonObject
        {
            ["location"] = targetLoc != null
                ? new JsonObject
                {
                    ["id"] = targetLoc["id"]?.DeepClone(),
                    ["name"] = targetLoc["name"]?.DeepClone(),
                    ["warehouseId"] = targetLoc["warehouseId"]?.DeepClone(),
                    ["posOutletId"] = targetLoc["posOutletId"]?.DeepClone()
                }
                : null,
            ["stockItems"] = (snapshot["stockItems"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["retailProducts"] = (snapshot["retailProducts"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["batches"] = (snapshot["batches"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["services"] = (snapshot["services"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["transactions"] = (snapshot["transactions"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["alerts"] = (snapshot["alerts"] as JsonArray)?.DeepClone() ?? new JsonArray()
        };
    }

    public async Task<JsonObject> UpsertSpaInventoryItemAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid inventory payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var stockItems = snapshot["stockItems"] as JsonArray ?? new JsonArray();
        snapshot["stockItems"] = stockItems;

        var itemId = input["stockItemId"]?.GetValue<string>() ?? Guid.NewGuid().ToString();
        var existing = stockItems.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == itemId);
        var initialQty = input["initialQuantity"]?.GetValue<decimal>() ?? 0m;
        var costPrice = input["costPrice"]?.GetValue<decimal>() ?? 0m;

        if (existing == null)
        {
            existing = new JsonObject
            {
                ["id"] = itemId,
                ["name"] = input["name"]?.DeepClone(),
                ["sku"] = input["sku"]?.DeepClone(),
                ["barcode"] = input["barcode"]?.DeepClone(),
                ["baseUnit"] = input["baseUnit"]?.DeepClone() ?? "UNIT",
                ["stockType"] = input["stockType"]?.DeepClone() ?? "SELLABLE",
                ["costPrice"] = costPrice,
                ["quantityOnHand"] = initialQty,
                ["reorderLevel"] = input["reorderLevel"]?.DeepClone(),
                ["trackBatches"] = input["trackBatches"]?.GetValue<bool>() ?? true
            };
            stockItems.Add(existing);
        }
        else
        {
            existing["name"] = input["name"]?.DeepClone();
            existing["costPrice"] = costPrice;
            if (input["reorderLevel"] != null) existing["reorderLevel"] = input["reorderLevel"]?.DeepClone();
        }

        var wantsRetailListing = (input["sellInPos"]?.GetValue<bool>() ?? false)
            || (input["isSellableOnline"]?.GetValue<bool>() ?? false)
            || string.Equals(input["stockType"]?.GetValue<string>(), "SELLABLE", StringComparison.OrdinalIgnoreCase);
        if (wantsRetailListing && input["retailPrice"] != null)
        {
            var retailProducts = snapshot["retailProducts"] as JsonArray ?? new JsonArray();
            snapshot["retailProducts"] = retailProducts;
            var existingRetail = retailProducts.OfType<JsonObject>().FirstOrDefault(r => r["stockItemId"]?.GetValue<string>() == itemId);
            var retailPrice = ReadDecimal(input["retailPrice"]);
            var imageNode = input["imageUrl"]?.DeepClone();
            if (existingRetail == null)
            {
                var posProdId = Guid.NewGuid().ToString();
                retailProducts.Add(new JsonObject
                {
                    ["id"] = Guid.NewGuid().ToString(),
                    ["posProductId"] = posProdId,
                    ["stockItemId"] = itemId,
                    ["brand"] = input["brand"]?.DeepClone(),
                    ["variantLabel"] = input["variantLabel"]?.DeepClone(),
                    ["barcode"] = input["barcode"]?.DeepClone(),
                    ["imageUrl"] = imageNode?.DeepClone(),
                    ["retailPrice"] = retailPrice,
                    ["isSellableOnline"] = input["isSellableOnline"]?.GetValue<bool>() ?? false,
                    ["posProduct"] = new JsonObject
                    {
                        ["id"] = posProdId,
                        ["name"] = input["name"]?.DeepClone(),
                        ["itemCode"] = input["barcode"]?.DeepClone(),
                        ["price"] = retailPrice,
                        ["imageUrl"] = imageNode?.DeepClone()
                    },
                    ["stockItem"] = new JsonObject
                    {
                        ["id"] = itemId,
                        ["name"] = input["name"]?.DeepClone(),
                        ["baseUnit"] = existing["baseUnit"]?.DeepClone(),
                        ["quantityOnHand"] = existing["quantityOnHand"]?.DeepClone()
                    }
                });
            }
            else
            {
                existingRetail["retailPrice"] = retailPrice;
                if (input["isSellableOnline"] != null)
                {
                    existingRetail["isSellableOnline"] = input["isSellableOnline"]?.GetValue<bool>() ?? false;
                }
                if (input["brand"] != null) existingRetail["brand"] = input["brand"]?.DeepClone();
                if (input["variantLabel"] != null) existingRetail["variantLabel"] = input["variantLabel"]?.DeepClone();
                if (input["imageUrl"] != null)
                {
                    existingRetail["imageUrl"] = imageNode?.DeepClone();
                    if (existingRetail["posProduct"] is JsonObject pp)
                    {
                        pp["imageUrl"] = imageNode?.DeepClone();
                        pp["name"] = input["name"]?.DeepClone();
                        pp["price"] = retailPrice;
                    }
                }
            }
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-inv-upsert-{itemId}-{Guid.NewGuid():N}";
        input["stockItemId"] = itemId;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = itemId,
            EventType = "SPA_STOCK_ITEM_UPSERT",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["stockItem"] = existing.DeepClone() };
    }

    public async Task<JsonObject> UpdateSpaRetailBarcodeAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid barcode payload");
        var retailProductId = input["retailProductId"]?.GetValue<string>()?.Trim();
        var stockItemId = input["stockItemId"]?.GetValue<string>()?.Trim();
        var posProductId = input["posProductId"]?.GetValue<string>()?.Trim();
        var barcode = input["barcode"]?.GetValue<string>()?.Trim();

        if (string.IsNullOrWhiteSpace(barcode))
            throw new InvalidOperationException("Barcode is required");
        if (string.IsNullOrWhiteSpace(retailProductId) && string.IsNullOrWhiteSpace(stockItemId) && string.IsNullOrWhiteSpace(posProductId))
            throw new InvalidOperationException("Target product identifier is required");

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var retailProducts = snapshot["retailProducts"] as JsonArray ?? new JsonArray();
        var stockItems = snapshot["stockItems"] as JsonArray ?? new JsonArray();

        JsonObject? matchedRetail = retailProducts.OfType<JsonObject>().FirstOrDefault(r =>
            (!string.IsNullOrWhiteSpace(retailProductId) && string.Equals(r["id"]?.GetValue<string>(), retailProductId, StringComparison.OrdinalIgnoreCase)) ||
            (!string.IsNullOrWhiteSpace(stockItemId) && string.Equals(r["stockItemId"]?.GetValue<string>(), stockItemId, StringComparison.OrdinalIgnoreCase)) ||
            (!string.IsNullOrWhiteSpace(posProductId) && string.Equals(r["posProductId"]?.GetValue<string>(), posProductId, StringComparison.OrdinalIgnoreCase)));

        if (matchedRetail == null)
            throw new InvalidOperationException("Retail product not found offline");

        var resolvedRetailId = matchedRetail["id"]?.GetValue<string>() ?? retailProductId ?? "";
        var resolvedStockId = stockItemId ?? matchedRetail["stockItemId"]?.GetValue<string>();
        var resolvedPosId = posProductId ?? matchedRetail["posProductId"]?.GetValue<string>();

        matchedRetail["barcode"] = barcode;
        if (matchedRetail["posProduct"] is JsonObject pp)
        {
            pp["itemCode"] = barcode;
        }

        if (!string.IsNullOrWhiteSpace(resolvedStockId))
        {
            var matchedStock = stockItems.OfType<JsonObject>().FirstOrDefault(s =>
                string.Equals(s["id"]?.GetValue<string>(), resolvedStockId, StringComparison.OrdinalIgnoreCase));
            if (matchedStock != null)
            {
                matchedStock["barcode"] = barcode;
            }
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-barcode-{resolvedRetailId}-{Guid.NewGuid():N}";
        var outboxPayload = new JsonObject
        {
            ["retailProductId"] = resolvedRetailId,
            ["stockItemId"] = resolvedStockId,
            ["posProductId"] = resolvedPosId,
            ["barcode"] = barcode,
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
            AggregateId = !string.IsNullOrWhiteSpace(resolvedRetailId) ? resolvedRetailId : (resolvedStockId ?? resolvedPosId ?? Guid.NewGuid().ToString()),
            EventType = "SPA_RETAIL_BARCODE_UPDATED",
            PayloadJson = outboxPayload.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject
        {
            ["retailProductId"] = resolvedRetailId,
            ["barcode"] = barcode
        };
    }

    public async Task<JsonObject> ReceiveSpaStockBatchAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid batch payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var stockItems = snapshot["stockItems"] as JsonArray ?? new JsonArray();
        var batches = snapshot["batches"] as JsonArray ?? new JsonArray();
        snapshot["batches"] = batches;

        var stockItemId = input["stockItemId"]?.GetValue<string>() ?? throw new InvalidOperationException("stockItemId is required");
        var qty = input["quantity"]?.GetValue<decimal>() ?? 0m;
        var unitCost = input["unitCost"]?.GetValue<decimal>() ?? 0m;
        var batchNo = input["batchNumber"]?.GetValue<string>() ?? $"BATCH-{DateTime.UtcNow:yyyyMMdd}";

        var item = stockItems.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == stockItemId)
            ?? throw new InvalidOperationException("Stock item not found locally");
        var currentQty = item["quantityOnHand"]?.GetValue<decimal>() ?? 0m;
        item["quantityOnHand"] = currentQty + qty;
        if (unitCost > 0) item["costPrice"] = unitCost;

        var batchId = Guid.NewGuid().ToString();
        var batchObj = new JsonObject
        {
            ["id"] = batchId,
            ["stockItemId"] = stockItemId,
            ["batchNumber"] = batchNo,
            ["expiryDate"] = input["expiryDate"]?.DeepClone(),
            ["quantityReceived"] = qty,
            ["quantityRemaining"] = qty,
            ["unitCost"] = unitCost,
            ["supplierName"] = input["supplierName"]?.DeepClone(),
            ["receivedAt"] = DateTime.UtcNow.ToString("O"),
            ["isExpired"] = false,
            ["stockItem"] = new JsonObject { ["id"] = stockItemId, ["name"] = item["name"]?.DeepClone(), ["baseUnit"] = item["baseUnit"]?.DeepClone() }
        };
        batches.Add(batchObj);
        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-batch-{batchId}";
        input["operationId"] = opId;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = stockItemId,
            EventType = "SPA_BATCH_RECEIVED",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["batch"] = batchObj.DeepClone(), ["stockItem"] = item.DeepClone() };
    }

    public async Task<JsonObject> AdjustSpaStockAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid adjustment payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var stockItems = snapshot["stockItems"] as JsonArray ?? new JsonArray();
        var stockItemId = input["stockItemId"]?.GetValue<string>() ?? throw new InvalidOperationException("stockItemId is required");
        var delta = input["quantityDelta"]?.GetValue<decimal>() ?? 0m;

        var item = stockItems.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == stockItemId)
            ?? throw new InvalidOperationException("Stock item not found locally");
        var currentQty = item["quantityOnHand"]?.GetValue<decimal>() ?? 0m;
        item["quantityOnHand"] = currentQty + delta;

        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-adj-{stockItemId}-{Guid.NewGuid():N}";
        input["operationId"] = opId;
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = stockItemId,
            EventType = "SPA_STOCK_ADJUSTED",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["stockItem"] = item.DeepClone() };
    }

    public async Task<JsonObject> SaveSpaServiceBomAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid BOM payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var services = snapshot["services"] as JsonArray ?? new JsonArray();
        var svcId = input["spaServiceId"]?.GetValue<string>() ?? throw new InvalidOperationException("spaServiceId is required");
        var svc = services.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == svcId);
        if (svc != null)
        {
            if (input["consumables"] is JsonArray cArr) svc["consumables"] = cArr.DeepClone();
            if (input["recommendations"] is JsonArray rArr) svc["productRecommendations"] = rArr.DeepClone();
            await SaveSpaSnapshotObjectAsync(snapshot);
        }

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"spa-bom-{svcId}-{Guid.NewGuid():N}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = svcId,
            EventType = "SPA_BOM_SAVED",
            PayloadJson = input.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["service"] = svc?.DeepClone() };
    }

    private static void DeductLocalSpaConsumables(JsonObject snapshot, JsonObject targetItem)
    {
        var spaServiceId = targetItem["spaServiceId"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(spaServiceId)) return;

        var services = snapshot["services"] as JsonArray;
        var stockItems = snapshot["stockItems"] as JsonArray;
        if (services == null || stockItems == null) return;

        var svc = services.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == spaServiceId);
        if (svc?["consumables"] is not JsonArray bomRows) return;

        foreach (var row in bomRows.OfType<JsonObject>())
        {
            var autoDeduct = row["autoDeductOnComplete"]?.GetValue<bool>() ?? true;
            var consumptionType = row["consumptionType"]?.GetValue<string>() ?? "CONSUMABLE";
            if (!autoDeduct || consumptionType == "LAUNDRY_ALLOCATION") continue;

            var stockItemId = row["stockItemId"]?.GetValue<string>();
            var qty = row["quantity"]?.GetValue<decimal>() ?? 0m;
            if (string.IsNullOrWhiteSpace(stockItemId) || qty <= 0) continue;

            var item = stockItems.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == stockItemId);
            if (item == null) continue;

            var uom = row["unitOfMeasure"]?.GetValue<string>() ?? "UNIT";
            var baseUnit = item["baseUnit"]?.GetValue<string>() ?? "UNIT";
            decimal factor = 1m;
            if (uom == "ML" && baseUnit == "LITRE") factor = 0.001m;
            else if (uom == "LITRE" && baseUnit == "ML") factor = 1000m;
            else if (uom == "GRAM" && baseUnit == "KG") factor = 0.001m;
            else if (uom == "KG" && baseUnit == "GRAM") factor = 1000m;

            var current = item["quantityOnHand"]?.GetValue<decimal>() ?? 0m;
            item["quantityOnHand"] = current - (qty * factor);
        }
    }
}
