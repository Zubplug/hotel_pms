using System.Text.Json;
using System.Text.Json.Nodes;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    private static readonly JsonSerializerOptions SpaJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private async Task<JsonObject> LoadSpaSnapshotObjectAsync()
    {
        var meta = await _dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton");
        if (meta == null || string.IsNullOrWhiteSpace(meta.SpaSnapshotJson))
        {
            return new JsonObject
            {
                ["operatingMode"] = "STANDALONE",
                ["locations"] = new JsonArray(),
                ["categories"] = new JsonArray(),
                ["services"] = new JsonArray(),
                ["therapists"] = new JsonArray(),
                ["rooms"] = new JsonArray(),
                ["equipment"] = new JsonArray(),
                ["appointments"] = new JsonArray()
            };
        }

        var parsed = JsonNode.Parse(meta.SpaSnapshotJson)?.AsObject() ?? new JsonObject();
        var propertyType = parsed["propertyType"]?.GetValue<string>() ?? "HOTEL";
        parsed["operatingMode"] = string.Equals(propertyType, "STANDALONE_SPA", StringComparison.OrdinalIgnoreCase)
            ? "STANDALONE"
            : "HOTEL_INTEGRATED";
        var locations = parsed["locations"] as JsonArray;
        if (locations != null && locations.Count > 0 && parsed["defaultLocationId"] == null)
        {
            parsed["defaultLocationId"] = locations[0]?["id"]?.GetValue<string>();
        }
        return parsed;
    }

    private async Task SaveSpaSnapshotObjectAsync(JsonObject snapshot)
    {
        var meta = await _dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton");
        if (meta == null)
        {
            meta = new LocalSyncMetadata { Id = "singleton", SchemaVersion = "1.0" };
            _dbContext.SyncMetadata.Add(meta);
        }
        meta.SpaSnapshotJson = snapshot.ToJsonString(SpaJsonOptions);
    }

    public async Task<JsonObject> GetSpaSnapshotAsync(string? propertyId, string? spaLocationId, string? date)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        if (!string.IsNullOrWhiteSpace(propertyId))
        {
            snapshot["propertyId"] = propertyId;
        }

        if (!string.IsNullOrWhiteSpace(date) && snapshot["appointments"] is JsonArray appointments)
        {
            var filtered = new JsonArray();
            foreach (var item in appointments)
            {
                if (item == null) continue;
                var startStr = item["scheduledStart"]?.GetValue<string>() ?? "";
                if (!startStr.StartsWith(date, StringComparison.OrdinalIgnoreCase)) continue;
                if (!string.IsNullOrWhiteSpace(spaLocationId) &&
                    !string.Equals(item["spaLocationId"]?.GetValue<string>(), spaLocationId, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                filtered.Add(item.DeepClone());
            }
            snapshot["appointments"] = filtered;
        }

        return snapshot;
    }

    public async Task<JsonObject> SearchSpaCustomersAsync(string query, string? propertyId)
    {
        var term = (query ?? "").Trim().ToLowerInvariant();
        var guestsQuery = _dbContext.Guests.AsQueryable();
        if (!string.IsNullOrWhiteSpace(propertyId))
        {
            guestsQuery = guestsQuery.Where(g => g.PropertyId == propertyId);
        }

        var guests = await guestsQuery
            .OrderByDescending(g => g.UpdatedAt)
            .Take(200)
            .ToListAsync();

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var loyaltyAccMap = new Dictionary<string, JsonObject>(StringComparer.OrdinalIgnoreCase);
        if (snapshot["loyaltyAccounts"] is JsonArray loyAccs)
        {
            foreach (var acc in loyAccs.OfType<JsonObject>())
            {
                var gid = acc["guestId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(gid) && !loyaltyAccMap.ContainsKey(gid))
                {
                    loyaltyAccMap[gid] = acc;
                }
            }
        }

        var customerArr = new JsonArray();
        foreach (var g in guests)
        {
            var full = $"{g.FirstName} {g.LastName}".ToLowerInvariant();
            if (!string.IsNullOrEmpty(term) &&
                !full.Contains(term) &&
                !(g.Phone ?? "").ToLowerInvariant().Contains(term) &&
                !(g.Email ?? "").ToLowerInvariant().Contains(term))
            {
                continue;
            }
            var row = new JsonObject
            {
                ["id"] = g.Id,
                ["firstName"] = g.FirstName,
                ["lastName"] = g.LastName,
                ["phone"] = g.Phone,
                ["email"] = g.Email,
                ["dateOfBirth"] = g.DateOfBirth?.ToString("yyyy-MM-dd"),
                ["notes"] = g.Notes,
                ["isVip"] = g.IsVip
            };
            if (loyaltyAccMap.TryGetValue(g.Id, out var accNode))
            {
                row["spaLoyaltyAccounts"] = new JsonArray
                {
                    new JsonObject
                    {
                        ["pointsBalance"] = accNode["pointsBalance"]?.GetValue<int>() ?? 0,
                        ["lifetimePointsEarned"] = accNode["lifetimePointsEarned"]?.GetValue<int>() ?? 0,
                        ["tierName"] = accNode["tierName"]?.GetValue<string>() ?? "BRONZE"
                    }
                };
            }
            else
            {
                row["spaLoyaltyAccounts"] = new JsonArray();
            }
            customerArr.Add(row);
            if (customerArr.Count >= 120) break;
        }

        var inHouseArr = new JsonArray();
        var operatingMode = snapshot["operatingMode"]?.GetValue<string>() ?? "STANDALONE";
        if (operatingMode == "HOTEL_INTEGRATED")
        {
            var stays = await _dbContext.Reservations
                .Where(r => r.Status == "CHECKED_IN" && (string.IsNullOrWhiteSpace(propertyId) || r.PropertyId == propertyId))
                .Take(100)
                .ToListAsync();
            var resRooms = await _dbContext.ReservationRooms.ToListAsync();
            var rooms = await _dbContext.Rooms.ToListAsync();
            var folios = await _dbContext.Folios.Where(f => f.Status == "OPEN" && f.Type == "ROOM").ToListAsync();

            foreach (var stay in stays)
            {
                var guest = guests.FirstOrDefault(g => g.Id == stay.GuestId);
                var rr = resRooms.FirstOrDefault(x => x.ReservationId == stay.Id);
                var room = rr != null ? rooms.FirstOrDefault(rm => rm.Id == rr.RoomId) : null;
                var folio = folios.FirstOrDefault(f => f.ReservationId == stay.Id);
                var guestName = guest != null ? $"{guest.FirstName} {guest.LastName}".Trim() : "In-House Guest";
                var roomNo = room?.Number ?? "";

                if (!string.IsNullOrEmpty(term) &&
                    !guestName.ToLowerInvariant().Contains(term) &&
                    !roomNo.ToLowerInvariant().Contains(term))
                {
                    continue;
                }

                inHouseArr.Add(new JsonObject
                {
                    ["reservationId"] = stay.Id,
                    ["guestId"] = stay.GuestId,
                    ["customerName"] = guestName,
                    ["customerPhone"] = guest?.Phone,
                    ["customerEmail"] = guest?.Email,
                    ["roomId"] = room?.Id,
                    ["roomNumber"] = roomNo,
                    ["folioId"] = folio?.Id
                });
            }
        }

        return new JsonObject
        {
            ["operatingMode"] = operatingMode,
            ["customers"] = customerArr,
            ["inHouseGuests"] = inHouseArr
        };
    }

    public async Task<JsonObject> RegisterSpaCustomerAsync(string dataJson, string propertyId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid customer payload");
        DateTime? parsedDob = null;
        var dobRaw = input["dateOfBirth"]?.GetValue<string>()?.Trim();
        if (!string.IsNullOrWhiteSpace(dobRaw) && DateTime.TryParse(dobRaw, out var dt))
        {
            parsedDob = dt.Date;
        }
        var guest = new LocalGuest
        {
            Id = Guid.NewGuid().ToString(),
            PropertyId = propertyId,
            FirstName = input["firstName"]?.GetValue<string>()?.Trim() ?? "Spa",
            LastName = input["lastName"]?.GetValue<string>()?.Trim() ?? "Guest",
            Phone = input["phone"]?.GetValue<string>(),
            Email = input["email"]?.GetValue<string>(),
            DateOfBirth = parsedDob,
            Notes = input["notes"]?.GetValue<string>(),
            IsDirty = true,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };
        _dbContext.Guests.Add(guest);
        await _dbContext.SaveChangesAsync();

        return new JsonObject
        {
            ["customer"] = new JsonObject
            {
                ["id"] = guest.Id,
                ["firstName"] = guest.FirstName,
                ["lastName"] = guest.LastName,
                ["phone"] = guest.Phone,
                ["email"] = guest.Email,
                ["dateOfBirth"] = guest.DateOfBirth?.ToString("yyyy-MM-dd"),
                ["notes"] = guest.Notes,
                ["isVip"] = false
            }
        };
    }

    public async Task<JsonObject> CreateSpaAppointmentAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(dataJson)?.AsObject() ?? throw new InvalidOperationException("Invalid appointment payload");
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var spaLocationId = input["spaLocationId"]?.GetValue<string>()
            ?? snapshot["defaultLocationId"]?.GetValue<string>()
            ?? throw new InvalidOperationException("spaLocationId is required");

        var services = snapshot["services"] as JsonArray ?? new JsonArray();
        var therapists = snapshot["therapists"] as JsonArray ?? new JsonArray();
        var rooms = snapshot["rooms"] as JsonArray ?? new JsonArray();
        var resources = snapshot["resources"] as JsonArray ?? new JsonArray();
        var equipmentList = snapshot["equipment"] as JsonArray ?? new JsonArray();
        var locationsList = snapshot["locations"] as JsonArray ?? new JsonArray();
        var targetLoc = locationsList.OfType<JsonObject>().FirstOrDefault(l => l["id"]?.GetValue<string>() == spaLocationId);
        var appointments = snapshot["appointments"] as JsonArray ?? new JsonArray();
        snapshot["appointments"] = appointments;

        var deliveryMode = (input["deliveryMode"]?.GetValue<string>() ?? "IN_SPA").ToUpperInvariant();
        var deliveryAddress = input["deliveryAddress"]?.GetValue<string>()?.Trim();
        var isOffSite = deliveryMode is "HOME_SERVICE" or "OFFICE_SERVICE";
        if (isOffSite && string.IsNullOrWhiteSpace(deliveryAddress))
            throw new InvalidOperationException("Delivery address is required for Home Service and Office Service appointments");

        var startStr = input["scheduledStart"]?.GetValue<string>() ?? throw new InvalidOperationException("scheduledStart is required");
        var cursorStart = DateTime.Parse(startStr).ToUniversalTime();
        var inputItems = input["items"] as JsonArray ?? throw new InvalidOperationException("At least one treatment is required");

        decimal resolvedDeliveryFee = 0m;
        if (input["deliveryFee"] != null)
        {
            resolvedDeliveryFee = Math.Max(0m, ReadDecimal(input["deliveryFee"]));
        }
        else if (deliveryMode != "IN_SPA")
        {
            var firstSvcId = (inputItems.FirstOrDefault() as JsonObject)?["spaServiceId"]?.GetValue<string>();
            var firstSvc = services.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == firstSvcId);
            var svcFee = firstSvc?["deliverySurcharges"]?[deliveryMode];
            var locFee = targetLoc?["deliveryFeeConfig"]?[deliveryMode];
            resolvedDeliveryFee = Math.Max(0m, ReadDecimal(svcFee ?? locFee));
        }

        var appointmentId = Guid.NewGuid().ToString();
        var operationId = $"spa-app-{Guid.NewGuid()}";
        var builtItems = new JsonArray();
        var syncItems = new JsonArray();

        foreach (var rawItem in inputItems)
        {
            if (rawItem is not JsonObject itemObj) continue;
            var svcId = itemObj["spaServiceId"]?.GetValue<string>() ?? "";
            var svc = services.OfType<JsonObject>().FirstOrDefault(s => s["id"]?.GetValue<string>() == svcId)
                ?? throw new InvalidOperationException("Selected Spa service was not found in offline cache");

            var variantId = itemObj["variantId"]?.GetValue<string>();
            var stepArr = svc["steps"] as JsonArray;
            var selectedSteps = new List<JsonObject>();
            if (stepArr != null)
            {
                foreach (var stNode in stepArr.OfType<JsonObject>())
                {
                    if (stNode["isActive"]?.GetValue<bool>() == false) continue;
                    var stVariant = stNode["variantId"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(stVariant) && stVariant != variantId) continue;
                    selectedSteps.Add(stNode);
                }
                var hasVariantSteps = !string.IsNullOrWhiteSpace(variantId) &&
                    selectedSteps.Any(s => s["variantId"]?.GetValue<string>() == variantId);
                selectedSteps = selectedSteps
                    .Where(s => hasVariantSteps
                        ? s["variantId"]?.GetValue<string>() == variantId
                        : string.IsNullOrWhiteSpace(s["variantId"]?.GetValue<string>()))
                    .OrderBy(s => s["sequence"]?.GetValue<int>() ?? 0)
                    .ToList();
            }
            var stepMinutes = selectedSteps.Sum(s => Math.Max(0, s["durationMinutes"]?.GetValue<int>() ?? 0));
            var hasExplicitSteps = stepMinutes > 0;
            var duration = hasExplicitSteps ? stepMinutes : (svc["durationMinutes"]?.GetValue<int>() ?? 60);
            var buffer = svc["bufferMinutes"]?.GetValue<int>() ?? 15;
            var itemStart = cursorStart;
            var itemEnd = itemStart.AddMinutes(duration);
            var bufferEnd = itemEnd.AddMinutes(buffer);

            var assignedIds = new List<string>();
            if (itemObj["therapistIds"] is JsonArray thArr)
            {
                foreach (var n in thArr)
                {
                    var tid = n?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(tid) && !assignedIds.Contains(tid)) assignedIds.Add(tid);
                }
            }
            var singleTherapistId = itemObj["therapistId"]?.GetValue<string>();
            if (!string.IsNullOrWhiteSpace(singleTherapistId) && !assignedIds.Contains(singleTherapistId))
            {
                assignedIds.Add(singleTherapistId);
            }
            var therapistId = assignedIds.FirstOrDefault();
            var roomId = isOffSite ? null : itemObj["roomId"]?.GetValue<string>();
            var equipmentId = itemObj["equipmentId"]?.GetValue<string>();
            var resourceId = isOffSite ? null : itemObj["resourceId"]?.GetValue<string>();
            JsonObject? resourceObj = null;
            var requirements = svc["resourceRequirements"] as JsonArray ?? new JsonArray();
            if (!string.IsNullOrWhiteSpace(resourceId))
            {
                resourceObj = resources.OfType<JsonObject>().FirstOrDefault(r => r["id"]?.GetValue<string>() == resourceId)
                    ?? throw new InvalidOperationException("Selected station or resource was not found in offline cache");
                if ((resourceObj["status"]?.GetValue<string>() ?? "AVAILABLE") == "MAINTENANCE")
                    throw new InvalidOperationException("Selected station or resource is under maintenance");
            }
            else if (!isOffSite && requirements.Count > 0)
            {
                JsonObject? selectedReq = null;
                foreach (var reqNode in requirements.OfType<JsonObject>())
                {
                    if (!string.IsNullOrWhiteSpace(reqNode["addonId"]?.GetValue<string>())) continue;
                    var reqVariant = reqNode["variantId"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(reqVariant) && reqVariant != variantId) continue;
                    if (!string.IsNullOrWhiteSpace(reqVariant) || selectedReq == null) selectedReq = reqNode;
                }
                if (selectedReq == null) selectedReq = requirements.OfType<JsonObject>().FirstOrDefault();
                if (selectedReq != null)
                {
                    var reqKind = selectedReq["resourceKind"]?.GetValue<string>();
                    var exactId = selectedReq["resourceId"]?.GetValue<string>();
                    var allowFallback = selectedReq["allowFallback"]?.GetValue<bool>() ?? false;
                    resourceObj = FindFreeLocalResource(resources, appointments, itemStart, bufferEnd, exactId, reqKind, allowFallback);
                    if (resourceObj == null)
                        throw new InvalidOperationException($"No free {(reqKind ?? "station").ToLowerInvariant().Replace('_', ' ')} is available for this slot");
                    resourceId = resourceObj["id"]?.GetValue<string>();
                }
            }
            if (!string.IsNullOrWhiteSpace(resourceId) && resourceObj != null && string.IsNullOrWhiteSpace(roomId))
            {
                var legacyRoomId = resourceObj["legacyRoomId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(legacyRoomId)) roomId = legacyRoomId;
            }
            var builtSteps = new JsonArray();
            if (hasExplicitSteps)
            {
                var stepCursor = itemStart;
                foreach (var st in selectedSteps)
                {
                    var stDuration = Math.Max(1, st["durationMinutes"]?.GetValue<int>() ?? 0);
                    var stStart = stepCursor;
                    var stEnd = stStart.AddMinutes(stDuration);
                    builtSteps.Add(new JsonObject
                    {
                        ["sequence"] = st["sequence"]?.GetValue<int>() ?? 1,
                        ["nameSnapshot"] = st["name"]?.GetValue<string>() ?? "Step",
                        ["durationMinutes"] = stDuration,
                        ["scheduledStart"] = stStart.ToString("O"),
                        ["scheduledEnd"] = stEnd.ToString("O"),
                        ["status"] = "PENDING",
                        ["therapistId"] = (st["holdsTherapist"]?.GetValue<bool>() ?? true) ? therapistId : null,
                        ["resourceId"] = (st["holdsResource"]?.GetValue<bool>() ?? true) ? resourceId : null
                    });
                    stepCursor = stEnd;
                }
            }

            // Local conflict check against cached/offline appointments
            foreach (var existingApp in appointments.OfType<JsonObject>())
            {
                var appStatus = existingApp["status"]?.GetValue<string>() ?? "";
                if (appStatus is "CANCELLED" or "NO_SHOW" or "COMPLETED") continue;
                var existingItems = existingApp["items"] as JsonArray;
                if (existingItems == null) continue;
                foreach (var exItem in existingItems.OfType<JsonObject>())
                {
                    if ((exItem["status"]?.GetValue<string>() ?? "") is "CANCELLED" or "COMPLETED") continue;
                    if (!DateTime.TryParse(exItem["scheduledStart"]?.GetValue<string>(), out var exStart)) continue;
                    if (!DateTime.TryParse(exItem["scheduledEnd"]?.GetValue<string>(), out var exEnd)) continue;
                    var exBuf = exItem["bufferMinutes"]?.GetValue<int>() ?? 15;
                    var exBufEnd = exEnd.ToUniversalTime().AddMinutes(exBuf);
                    var overlaps = itemStart < exBufEnd && bufferEnd > exStart.ToUniversalTime();
                    if (!overlaps) continue;

                    var exTherapistIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    if (exItem["therapistId"]?.GetValue<string>() is string extId && !string.IsNullOrWhiteSpace(extId))
                        exTherapistIds.Add(extId);
                    if (exItem["therapists"] is JsonArray exThs)
                    {
                        foreach (var xt in exThs.OfType<JsonObject>())
                        {
                            var id = xt["therapistId"]?.GetValue<string>();
                            if (!string.IsNullOrWhiteSpace(id)) exTherapistIds.Add(id);
                        }
                    }

                    foreach (var tid in assignedIds)
                    {
                        if (exTherapistIds.Contains(tid))
                            throw new InvalidOperationException("One of the selected therapists is already booked during this slot");
                    }
                    if (!string.IsNullOrWhiteSpace(roomId) && exItem["roomId"]?.GetValue<string>() == roomId)
                        throw new InvalidOperationException("Selected treatment room is already allocated during this slot");
                    if (!string.IsNullOrWhiteSpace(resourceId) && exItem["resourceId"]?.GetValue<string>() == resourceId)
                        throw new InvalidOperationException("Selected station or resource is already allocated during this slot");
                }
            }

            var itemId = Guid.NewGuid().ToString();
            var sessionId = Guid.NewGuid().ToString();
            var therapistObj = therapists.OfType<JsonObject>().FirstOrDefault(t => t["id"]?.GetValue<string>() == therapistId);
            var roomObj = rooms.OfType<JsonObject>().FirstOrDefault(r => r["id"]?.GetValue<string>() == roomId);
            var eqObj = !string.IsNullOrWhiteSpace(equipmentId)
                ? equipmentList.OfType<JsonObject>().FirstOrDefault(e => e["id"]?.GetValue<string>() == equipmentId)
                : null;
            var equipmentFee = eqObj != null ? Math.Max(0m, ReadDecimal(eqObj["extraFee"])) : 0m;

            var itemTherapistsArr = new JsonArray();
            var syncTherapistIdsArr = new JsonArray();
            var share = assignedIds.Count > 0 ? Math.Round(1m / assignedIds.Count, 4) : 1m;
            for (int tIdx = 0; tIdx < assignedIds.Count; tIdx++)
            {
                var tid = assignedIds[tIdx];
                var tNode = therapists.OfType<JsonObject>().FirstOrDefault(t => t["id"]?.GetValue<string>() == tid);
                syncTherapistIdsArr.Add(tid);
                itemTherapistsArr.Add(new JsonObject
                {
                    ["therapistId"] = tid,
                    ["role"] = tIdx == 0 ? "PRIMARY" : "CO_THERAPIST",
                    ["commissionShare"] = share,
                    ["therapist"] = tNode != null ? new JsonObject { ["id"] = tid, ["displayName"] = tNode["displayName"]?.GetValue<string>() } : null
                });
            }

            builtItems.Add(new JsonObject
            {
                ["id"] = itemId,
                ["appointmentId"] = appointmentId,
                ["spaServiceId"] = svcId,
                ["therapistId"] = therapistId,
                ["roomId"] = roomId,
                ["resourceId"] = resourceId,
                ["equipmentId"] = equipmentId,
                ["equipmentFee"] = equipmentFee,
                ["scheduledStart"] = itemStart.ToString("O"),
                ["scheduledEnd"] = itemEnd.ToString("O"),
                ["durationMinutes"] = duration,
                ["bufferMinutes"] = buffer,
                ["unitPrice"] = svc["price"]?.DeepClone() ?? 0,
                ["status"] = "CONFIRMED",
                ["service"] = new JsonObject
                {
                    ["id"] = svcId,
                    ["name"] = svc["name"]?.GetValue<string>(),
                    ["code"] = svc["code"]?.GetValue<string>(),
                    ["durationMinutes"] = duration,
                    ["bufferMinutes"] = buffer,
                    ["allowPause"] = svc["allowPause"]?.GetValue<bool>() ?? true,
                    ["requiredTherapists"] = svc["requiredTherapists"]?.GetValue<int>() ?? 1,
                    ["imageUrl"] = svc["imageUrl"]?.DeepClone()
                },
                ["therapist"] = therapistObj != null ? new JsonObject { ["id"] = therapistId, ["displayName"] = therapistObj["displayName"]?.GetValue<string>() } : null,
                ["therapists"] = itemTherapistsArr,
                ["room"] = roomObj != null ? new JsonObject { ["id"] = roomId, ["name"] = roomObj["name"]?.GetValue<string>(), ["code"] = roomObj["code"]?.GetValue<string>(), ["status"] = roomObj["status"]?.GetValue<string>() } : null,
                ["resource"] = resourceObj != null ? new JsonObject { ["id"] = resourceId, ["name"] = resourceObj["name"]?.GetValue<string>(), ["kind"] = resourceObj["kind"]?.GetValue<string>(), ["status"] = resourceObj["status"]?.GetValue<string>() } : null,
                ["equipment"] = eqObj != null ? new JsonObject { ["id"] = equipmentId, ["name"] = eqObj["name"]?.GetValue<string>(), ["extraFee"] = equipmentFee } : null,
                ["steps"] = builtSteps,
                ["session"] = new JsonObject
                {
                    ["id"] = sessionId,
                    ["appointmentItemId"] = itemId,
                    ["therapistId"] = therapistId,
                    ["roomId"] = roomId,
                    ["resourceId"] = resourceId,
                    ["status"] = "READY",
                    ["totalPausedSeconds"] = 0
                }
            });

            syncItems.Add(new JsonObject
            {
                ["id"] = itemId,
                ["sessionId"] = sessionId,
                ["spaServiceId"] = svcId,
                ["therapistId"] = therapistId,
                ["therapistIds"] = syncTherapistIdsArr,
                ["roomId"] = roomId,
                ["resourceId"] = resourceId,
                ["equipmentId"] = equipmentId,
                ["steps"] = builtSteps.DeepClone()
            });

            cursorStart = itemEnd;
        }

        var overallStart = builtItems[0]?["scheduledStart"]?.GetValue<string>() ?? startStr;
        var overallEnd = builtItems[builtItems.Count - 1]?["scheduledEnd"]?.GetValue<string>() ?? startStr;
        var appointmentNumber = $"SPA-{DateTime.UtcNow:yyyyMMdd}-{Random.Shared.Next(1000, 9999)}";

        var appointmentObj = new JsonObject
        {
            ["id"] = appointmentId,
            ["spaLocationId"] = spaLocationId,
            ["appointmentNumber"] = appointmentNumber,
            ["source"] = input["source"]?.GetValue<string>() ?? "WALK_IN",
            ["customerType"] = input["customerType"]?.GetValue<string>() ?? "EXTERNAL",
            ["deliveryMode"] = deliveryMode,
            ["deliveryAddress"] = deliveryAddress,
            ["deliveryFee"] = resolvedDeliveryFee,
            ["guestId"] = input["guestId"]?.DeepClone(),
            ["reservationId"] = input["reservationId"]?.DeepClone(),
            ["roomNumberSnapshot"] = input["roomNumber"]?.DeepClone(),
            ["customerName"] = input["customerName"]?.GetValue<string>() ?? "Walk-in Guest",
            ["customerPhone"] = input["customerPhone"]?.DeepClone(),
            ["customerEmail"] = input["customerEmail"]?.DeepClone(),
            ["scheduledStart"] = overallStart,
            ["scheduledEnd"] = overallEnd,
            ["status"] = "CONFIRMED",
            ["notes"] = input["notes"]?.DeepClone(),
            ["items"] = builtItems,
            ["intakes"] = input["intakes"]?.DeepClone(),
            ["consents"] = input["consents"]?.DeepClone()
        };

        appointments.Add(appointmentObj);
        await SaveSpaSnapshotObjectAsync(snapshot);

        var syncPayload = new JsonObject
        {
            ["id"] = appointmentId,
            ["spaLocationId"] = spaLocationId,
            ["source"] = appointmentObj["source"]?.DeepClone(),
            ["customerType"] = appointmentObj["customerType"]?.DeepClone(),
            ["deliveryMode"] = deliveryMode,
            ["deliveryAddress"] = deliveryAddress,
            ["deliveryFee"] = resolvedDeliveryFee,
            ["guestId"] = appointmentObj["guestId"]?.DeepClone(),
            ["reservationId"] = appointmentObj["reservationId"]?.DeepClone(),
            ["roomNumber"] = appointmentObj["roomNumberSnapshot"]?.DeepClone(),
            ["customerName"] = appointmentObj["customerName"]?.DeepClone(),
            ["customerPhone"] = appointmentObj["customerPhone"]?.DeepClone(),
            ["customerEmail"] = appointmentObj["customerEmail"]?.DeepClone(),
            ["scheduledStart"] = overallStart,
            ["notes"] = appointmentObj["notes"]?.DeepClone(),
            ["intakes"] = appointmentObj["intakes"]?.DeepClone(),
            ["consents"] = appointmentObj["consents"]?.DeepClone(),
            ["operationId"] = operationId,
            ["items"] = syncItems
        };

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = operationId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = appointmentId,
            EventType = "SPA_APPOINTMENT_CREATED",
            PayloadJson = syncPayload.ToJsonString(SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["appointment"] = appointmentObj.DeepClone() };
    }

    private static bool IsAppointmentClearedForService(JsonObject snapshot, JsonObject app)
    {
        var posOrderId = app["posOrderId"]?.GetValue<string>();
        if (!string.IsNullOrWhiteSpace(posOrderId))
        {
            var embeddedOrder = app["posOrder"] as JsonObject;
            if (embeddedOrder != null)
            {
                var embeddedPayStatus = (embeddedOrder["paymentStatus"]?.GetValue<string>() ?? "").ToUpperInvariant();
                var embeddedStatus = (embeddedOrder["status"]?.GetValue<string>() ?? "").ToUpperInvariant();
                if (embeddedStatus is not ("VOIDED" or "CANCELLED") &&
                    (embeddedPayStatus == "PAID" || embeddedStatus is "PAID" or "COMPLETED"))
                {
                    return true;
                }
            }

            if (snapshot["recentOrders"] is JsonArray orders)
            {
                var matchedOrder = orders.OfType<JsonObject>()
                    .FirstOrDefault(o => o["id"]?.GetValue<string>() == posOrderId);
                if (matchedOrder != null)
                {
                    var payStatus = (matchedOrder["paymentStatus"]?.GetValue<string>() ?? "").ToUpperInvariant();
                    var ordStatus = (matchedOrder["status"]?.GetValue<string>() ?? "").ToUpperInvariant();
                    if (ordStatus is not ("VOIDED" or "CANCELLED") &&
                        (payStatus == "PAID" || !string.IsNullOrWhiteSpace(matchedOrder["folioId"]?.GetValue<string>())))
                    {
                        return true;
                    }
                }
            }
        }

        var reservationId = app["reservationId"]?.GetValue<string>();
        if (!string.IsNullOrWhiteSpace(reservationId))
        {
            return true;
        }

        return false;
    }

    public async Task<JsonObject> UpdateSpaAppointmentStatusAsync(string appointmentId, string action, string? reason, string propertyId, string userId, string deviceId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var appointments = snapshot["appointments"] as JsonArray ?? new JsonArray();
        var app = appointments.OfType<JsonObject>().FirstOrDefault(a => a["id"]?.GetValue<string>() == appointmentId)
            ?? throw new InvalidOperationException("Appointment not found locally");

        var nowIso = DateTime.UtcNow.ToString("O");
        var currentStatus = app["status"]?.GetValue<string>() ?? "";

        if (action == "CONFIRM")
        {
            if (currentStatus != "PENDING")
                throw new InvalidOperationException($"Only pending appointments can be confirmed (current: {currentStatus}).");
            app["status"] = "CONFIRMED";
            if (app["items"] is JsonArray confirmItems)
            {
                foreach (var item in confirmItems.OfType<JsonObject>())
                {
                    if ((item["status"]?.GetValue<string>() ?? "") == "PENDING")
                        item["status"] = "CONFIRMED";
                }
            }
        }
        else if (action == "CHECK_IN")
        {
            if (currentStatus is not ("PENDING" or "CONFIRMED" or "BOOKED"))
                throw new InvalidOperationException($"Cannot check in an appointment in {currentStatus} state");
            if (!IsAppointmentClearedForService(snapshot, app))
                throw new InvalidOperationException("Payment or an open hotel Room Folio is required before check-in. Collect payment in Spa POS first.");
            if (app["items"] is JsonArray checkItems)
            {
                var hasUnassigned = checkItems.OfType<JsonObject>().Any(it =>
                    !string.Equals(it["status"]?.GetValue<string>(), "CANCELLED", StringComparison.OrdinalIgnoreCase) &&
                    string.IsNullOrWhiteSpace(it["therapistId"]?.GetValue<string>()) &&
                    (it["therapists"] is not JsonArray thArr || thArr.Count == 0));
                if (hasUnassigned)
                    throw new InvalidOperationException("Please assign a therapist to all treatments before checking in this customer.");
            }
            app["status"] = "CHECKED_IN";
            app["checkedInAt"] = nowIso;
            if (app["items"] is JsonArray items)
            {
                foreach (var item in items.OfType<JsonObject>())
                {
                    item["status"] = "CHECKED_IN";
                    if (item["roomId"]?.GetValue<string>() is string roomId)
                    {
                        SetLocalRoomStatus(snapshot, roomId, "OCCUPIED");
                    }
                    if (item["resourceId"]?.GetValue<string>() is string resId && !string.IsNullOrWhiteSpace(resId))
                    {
                        SetLocalResourceStatus(snapshot, resId, "OCCUPIED", matchLegacyRoomId: true);
                    }
                }
            }
        }
        else
        {
            var nextStatus = action == "NO_SHOW" ? "NO_SHOW" : "CANCELLED";
            app["status"] = nextStatus;
            app["cancelledAt"] = nowIso;
            app["cancelReason"] = reason ?? nextStatus;
            if (app["items"] is JsonArray items)
            {
                foreach (var item in items.OfType<JsonObject>())
                {
                    item["status"] = "CANCELLED";
                }
            }
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        var eventType = action == "CONFIRM"
            ? "SPA_APPOINTMENT_CONFIRM"
            : action == "CHECK_IN"
                ? "SPA_APPOINTMENT_CHECKIN"
                : action == "NO_SHOW"
                    ? "SPA_APPOINTMENT_NOSHOW"
                    : "SPA_APPOINTMENT_CANCEL";

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"spa-app-{action}-{appointmentId}-{Guid.NewGuid():N}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = appointmentId,
            EventType = eventType,
            PayloadJson = JsonSerializer.Serialize(new { appointmentId, reason }, SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["appointment"] = app.DeepClone() };
    }

    public async Task<JsonObject> RescheduleSpaAppointmentAsync(string appointmentId, string scheduledStartIso, string? reason, string propertyId, string userId, string deviceId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var appointments = snapshot["appointments"] as JsonArray ?? new JsonArray();
        var app = appointments.OfType<JsonObject>().FirstOrDefault(a => a["id"]?.GetValue<string>() == appointmentId)
            ?? throw new InvalidOperationException("Appointment not found locally");

        var currentStatus = app["status"]?.GetValue<string>() ?? "";
        if (currentStatus is not ("PENDING" or "BOOKED" or "CONFIRMED"))
        {
            throw new InvalidOperationException($"Only pending or confirmed appointments can be rescheduled (current: {currentStatus}).");
        }

        if (!DateTimeOffset.TryParse(scheduledStartIso, out var nextStart))
        {
            throw new InvalidOperationException("Invalid reschedule date and time.");
        }
        nextStart = nextStart.ToUniversalTime();

        var oldStartStr = app["scheduledStart"]?.GetValue<string>();
        var oldEndStr = app["scheduledEnd"]?.GetValue<string>();
        var oldStart = DateTimeOffset.TryParse(oldStartStr, out var parsedOldStart) ? parsedOldStart.ToUniversalTime() : nextStart;
        var oldEnd = DateTimeOffset.TryParse(oldEndStr, out var parsedOldEnd) ? parsedOldEnd.ToUniversalTime() : oldStart.AddMinutes(60);

        var delta = nextStart - oldStart;
        var duration = oldEnd - oldStart;
        if (duration < TimeSpan.FromMinutes(15)) duration = TimeSpan.FromMinutes(15);
        var nextEnd = nextStart + duration;

        var nextStartIso = nextStart.ToString("O");
        var nextEndIso = nextEnd.ToString("O");
        app["scheduledStart"] = nextStartIso;
        app["scheduledEnd"] = nextEndIso;

        if (!string.IsNullOrWhiteSpace(reason))
        {
            var existingNotes = app["notes"]?.GetValue<string>();
            var entry = $"Rescheduled: {reason.Trim()}";
            app["notes"] = string.IsNullOrWhiteSpace(existingNotes) ? entry : $"{existingNotes}\n{entry}";
        }

        var itemPayload = new List<object>();
        if (app["items"] is JsonArray items)
        {
            foreach (var item in items.OfType<JsonObject>())
            {
                if (string.Equals(item["status"]?.GetValue<string>(), "CANCELLED", StringComparison.OrdinalIgnoreCase)) continue;
                var itemId = item["id"]?.GetValue<string>();
                var itemOldStart = DateTimeOffset.TryParse(item["scheduledStart"]?.GetValue<string>(), out var ps) ? ps.ToUniversalTime() : oldStart;
                var itemOldEnd = DateTimeOffset.TryParse(item["scheduledEnd"]?.GetValue<string>(), out var pe) ? pe.ToUniversalTime() : oldEnd;
                var itemNewStartIso = (itemOldStart + delta).ToString("O");
                var itemNewEndIso = (itemOldEnd + delta).ToString("O");
                item["scheduledStart"] = itemNewStartIso;
                item["scheduledEnd"] = itemNewEndIso;

                if (item["steps"] is JsonArray steps)
                {
                    foreach (var step in steps.OfType<JsonObject>())
                    {
                        if (DateTimeOffset.TryParse(step["scheduledStart"]?.GetValue<string>(), out var ss))
                            step["scheduledStart"] = (ss.ToUniversalTime() + delta).ToString("O");
                        if (DateTimeOffset.TryParse(step["scheduledEnd"]?.GetValue<string>(), out var se))
                            step["scheduledEnd"] = (se.ToUniversalTime() + delta).ToString("O");
                    }
                }

                if (!string.IsNullOrWhiteSpace(itemId))
                {
                    itemPayload.Add(new
                    {
                        id = itemId,
                        scheduledStart = itemNewStartIso,
                        scheduledEnd = itemNewEndIso,
                    });
                }
            }
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"spa-app-reschedule-{appointmentId}-{Guid.NewGuid():N}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = appointmentId,
            EventType = "SPA_APPOINTMENT_RESCHEDULED",
            PayloadJson = JsonSerializer.Serialize(new
            {
                appointmentId,
                scheduledStart = nextStartIso,
                scheduledEnd = nextEndIso,
                reason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim(),
                items = itemPayload,
            }, SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["appointment"] = app.DeepClone() };
    }

    public async Task<JsonObject> AssignSpaAppointmentTherapistAsync(string appointmentId, string itemId, string therapistId, string? roomId, string propertyId, string userId, string deviceId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var appointments = snapshot["appointments"] as JsonArray ?? new JsonArray();
        var app = appointments.OfType<JsonObject>().FirstOrDefault(a => a["id"]?.GetValue<string>() == appointmentId)
            ?? throw new InvalidOperationException("Appointment not found locally");

        var currentStatus = app["status"]?.GetValue<string>() ?? "";
        if (currentStatus is "COMPLETED" or "CANCELLED" or "NO_SHOW")
        {
            throw new InvalidOperationException($"Cannot assign therapist on a {currentStatus.ToLowerInvariant()} appointment.");
        }

        var items = app["items"] as JsonArray ?? new JsonArray();
        var item = items.OfType<JsonObject>().FirstOrDefault(i => i["id"]?.GetValue<string>() == itemId)
            ?? items.OfType<JsonObject>().FirstOrDefault()
            ?? throw new InvalidOperationException("Appointment item not found locally");

        var resolvedItemId = item["id"]?.GetValue<string>() ?? itemId;
        var therapists = snapshot["therapists"] as JsonArray ?? new JsonArray();
        var therapistObj = therapists.OfType<JsonObject>().FirstOrDefault(t => t["id"]?.GetValue<string>() == therapistId);
        var therapistName = therapistObj?["displayName"]?.GetValue<string>()
            ?? therapistObj?["name"]?.GetValue<string>()
            ?? "Assigned Specialist";

        item["therapistId"] = therapistId;
        item["therapist"] = new JsonObject
        {
            ["id"] = therapistId,
            ["displayName"] = therapistName,
        };
        item["therapists"] = new JsonArray
        {
            new JsonObject
            {
                ["therapistId"] = therapistId,
                ["role"] = "PRIMARY",
                ["therapist"] = new JsonObject
                {
                    ["id"] = therapistId,
                    ["displayName"] = therapistName,
                },
            }
        };

        if (item["session"] is JsonObject linkedSession)
        {
            linkedSession["therapistId"] = therapistId;
        }

        if (!string.IsNullOrWhiteSpace(roomId))
        {
            var rooms = snapshot["rooms"] as JsonArray ?? new JsonArray();
            var roomObj = rooms.OfType<JsonObject>().FirstOrDefault(r => r["id"]?.GetValue<string>() == roomId);
            item["roomId"] = roomId;
            if (roomObj != null)
            {
                item["room"] = new JsonObject
                {
                    ["id"] = roomId,
                    ["name"] = roomObj["name"]?.GetValue<string>() ?? "Room",
                };
            }
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"spa-app-assign-therapist-{resolvedItemId}-{Guid.NewGuid():N}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = appointmentId,
            EventType = "SPA_APPOINTMENT_THERAPIST_ASSIGNED",
            PayloadJson = JsonSerializer.Serialize(new
            {
                appointmentId,
                itemId = resolvedItemId,
                therapistId,
                roomId = string.IsNullOrWhiteSpace(roomId) ? null : roomId,
            }, SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["appointment"] = app.DeepClone() };
    }

    public async Task<JsonObject> TransitionSpaSessionAsync(string sessionId, string action, string payloadJson, string propertyId, string userId, string deviceId)
    {
        var extra = JsonNode.Parse(string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson)?.AsObject() ?? new JsonObject();
        var snapshot = await LoadSpaSnapshotObjectAsync();
        var appointments = snapshot["appointments"] as JsonArray ?? new JsonArray();

        JsonObject? targetApp = null;
        JsonObject? targetItem = null;
        JsonObject? targetSession = null;

        foreach (var app in appointments.OfType<JsonObject>())
        {
            if (app["items"] is not JsonArray items) continue;
            foreach (var item in items.OfType<JsonObject>())
            {
                if (item["session"] is JsonObject sess && sess["id"]?.GetValue<string>() == sessionId)
                {
                    targetApp = app;
                    targetItem = item;
                    targetSession = sess;
                    break;
                }
            }
            if (targetSession != null) break;
        }

        if (targetSession == null || targetItem == null || targetApp == null)
            throw new InvalidOperationException("Treatment session not found locally");

        var now = DateTime.UtcNow;
        var status = targetSession["status"]?.GetValue<string>() ?? "READY";

        if (action == "START")
        {
            var appStatus = (targetApp["status"]?.GetValue<string>() ?? "").ToUpperInvariant();
            if (appStatus is not ("CHECKED_IN" or "IN_PROGRESS"))
            {
                var guestLabel = targetApp["customerName"]?.GetValue<string>() ?? "the guest";
                throw new InvalidOperationException($"Reception must check in {guestLabel} before treatment can start (current status: {appStatus}).");
            }
            if (!IsAppointmentClearedForService(snapshot, targetApp))
            {
                throw new InvalidOperationException("Payment or an open hotel Room Folio is required before starting treatment. Reception must collect payment in Spa POS first.");
            }
            var hasTherapist =
                !string.IsNullOrWhiteSpace(targetSession["therapistId"]?.GetValue<string>()) ||
                !string.IsNullOrWhiteSpace(targetItem["therapistId"]?.GetValue<string>()) ||
                (targetItem["therapists"] is JsonArray itemTherapists && itemTherapists.Count > 0);
            if (!hasTherapist)
            {
                throw new InvalidOperationException("Please assign a therapist before starting this treatment.");
            }
            targetSession["status"] = "IN_PROGRESS";
            targetSession["startedAt"] = now.ToString("O");
            targetItem["status"] = "IN_PROGRESS";
            targetApp["status"] = "IN_PROGRESS";
            if (targetSession["roomId"]?.GetValue<string>() is string rId) SetLocalRoomStatus(snapshot, rId, "OCCUPIED");
            if (targetSession["resourceId"]?.GetValue<string>() is string sResId && !string.IsNullOrWhiteSpace(sResId))
                SetLocalResourceStatus(snapshot, sResId, "OCCUPIED", matchLegacyRoomId: true);
            if (targetItem["steps"] is JsonArray startSteps)
            {
                var firstPending = startSteps.OfType<JsonObject>()
                    .OrderBy(s => s["sequence"]?.GetValue<int>() ?? 0)
                    .FirstOrDefault(s => (s["status"]?.GetValue<string>() ?? "") == "PENDING");
                if (firstPending != null) firstPending["status"] = "IN_PROGRESS";
            }
        }
        else if (action == "STEP_COMPLETE")
        {
            if (status != "IN_PROGRESS")
                throw new InvalidOperationException("Cannot complete a step unless the session is in progress");
            if (targetItem["steps"] is JsonArray stepList && stepList.Count > 0)
            {
                var ordered = stepList.OfType<JsonObject>().OrderBy(s => s["sequence"]?.GetValue<int>() ?? 0).ToList();
                var current = ordered.FirstOrDefault(s => (s["status"]?.GetValue<string>() ?? "") == "IN_PROGRESS")
                    ?? ordered.FirstOrDefault(s => (s["status"]?.GetValue<string>() ?? "") == "PENDING");
                if (current != null)
                {
                    current["status"] = "COMPLETED";
                    var currentSeq = current["sequence"]?.GetValue<int>() ?? 0;
                    var next = ordered.FirstOrDefault(s =>
                        (s["sequence"]?.GetValue<int>() ?? 0) > currentSeq &&
                        (s["status"]?.GetValue<string>() ?? "") == "PENDING");
                    if (next != null) next["status"] = "IN_PROGRESS";
                }
            }
        }
        else if (action == "PAUSE")
        {
            targetSession["status"] = "PAUSED";
            targetSession["pausedAt"] = now.ToString("O");
            targetItem["status"] = "PAUSED";
        }
        else if (action == "RESUME")
        {
            var pausedAtStr = targetSession["pausedAt"]?.GetValue<string>();
            var existingPaused = targetSession["totalPausedSeconds"]?.GetValue<int>() ?? 0;
            if (DateTime.TryParse(pausedAtStr, out var pausedAt))
            {
                existingPaused += Math.Max(0, (int)Math.Round((now - pausedAt.ToUniversalTime()).TotalSeconds));
            }
            targetSession["totalPausedSeconds"] = existingPaused;
            targetSession["pausedAt"] = null;
            targetSession["status"] = "IN_PROGRESS";
            targetItem["status"] = "IN_PROGRESS";
        }
        else if (action == "COMPLETE")
        {
            if (status == "PAUSED" && DateTime.TryParse(targetSession["pausedAt"]?.GetValue<string>(), out var pausedAt))
            {
                var existingPaused = targetSession["totalPausedSeconds"]?.GetValue<int>() ?? 0;
                targetSession["totalPausedSeconds"] = existingPaused + Math.Max(0, (int)Math.Round((now - pausedAt.ToUniversalTime()).TotalSeconds));
                targetSession["pausedAt"] = null;
            }
            targetSession["status"] = "COMPLETED";
            targetSession["completedAt"] = now.ToString("O");
            targetItem["status"] = "COMPLETED";
            if (targetItem["steps"] is JsonArray doneSteps)
            {
                foreach (var step in doneSteps.OfType<JsonObject>())
                {
                    var stepStatus = step["status"]?.GetValue<string>() ?? "PENDING";
                    if (stepStatus is "PENDING" or "IN_PROGRESS") step["status"] = "COMPLETED";
                }
            }
            if (extra["therapistNotes"] != null) targetSession["therapistNotes"] = extra["therapistNotes"]?.DeepClone();
            if (extra["recommendedProductNote"] != null) targetSession["recommendedProductNote"] = extra["recommendedProductNote"]?.DeepClone();
            if (targetSession["roomId"]?.GetValue<string>() is string rId) SetLocalRoomStatus(snapshot, rId, "CLEANING");
            if (targetSession["resourceId"]?.GetValue<string>() is string cResId && !string.IsNullOrWhiteSpace(cResId))
                SetLocalResourceStatus(snapshot, cResId, "CLEANING", matchLegacyRoomId: true);

            var allCompleted = (targetApp["items"] as JsonArray)?.OfType<JsonObject>()
                .All(i => (i["status"]?.GetValue<string>() ?? "") is "COMPLETED" or "CANCELLED") ?? true;
            if (allCompleted)
            {
                targetApp["status"] = "COMPLETED";
                targetApp["completedAt"] = now.ToString("O");
            }
            DeductLocalSpaConsumables(snapshot, targetItem);
        }

        await SaveSpaSnapshotObjectAsync(snapshot);

        var opId = $"spa-sess-{action}-{sessionId}-{Guid.NewGuid():N}";
        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = opId,
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = targetApp["id"]?.GetValue<string>() ?? sessionId,
            EventType = "SPA_SESSION_TRANSITION",
            PayloadJson = JsonSerializer.Serialize(new
            {
                sessionId,
                action,
                therapistNotes = extra["therapistNotes"]?.GetValue<string>(),
                recommendedProductNote = extra["recommendedProductNote"]?.GetValue<string>(),
                operationId = opId
            }, SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["session"] = targetSession.DeepClone() };
    }

    public async Task<JsonObject> UpdateSpaRoomStatusAsync(string roomId, string status, string propertyId, string userId, string deviceId)
    {
        var snapshot = await LoadSpaSnapshotObjectAsync();
        SetLocalRoomStatus(snapshot, roomId, status);
        SetLocalResourceStatus(snapshot, roomId, status, matchLegacyRoomId: true);
        var matchedResourceById = snapshot["resources"] is JsonArray resArr &&
            resArr.OfType<JsonObject>().Any(r => r["id"]?.GetValue<string>() == roomId);
        await SaveSpaSnapshotObjectAsync(snapshot);

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = $"spa-{(matchedResourceById ? "resource" : "room")}-{roomId}-{Guid.NewGuid():N}",
            PropertyId = propertyId,
            DeviceId = deviceId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = roomId,
            EventType = matchedResourceById ? "SPA_RESOURCE_STATUS" : "SPA_ROOM_STATUS",
            PayloadJson = matchedResourceById
                ? JsonSerializer.Serialize(new { resourceId = roomId, status }, SpaJsonOptions)
                : JsonSerializer.Serialize(new { roomId, status }, SpaJsonOptions),
            Status = "PENDING"
        });

        await _dbContext.SaveChangesAsync();
        return new JsonObject { ["room"] = new JsonObject { ["id"] = roomId, ["status"] = status } };
    }

    private static void SetLocalRoomStatus(JsonObject snapshot, string roomId, string status)
    {
        if (snapshot["rooms"] is not JsonArray rooms) return;
        foreach (var room in rooms.OfType<JsonObject>())
        {
            if (room["id"]?.GetValue<string>() == roomId)
            {
                room["status"] = status;
            }
        }
    }

    private static bool SetLocalResourceStatus(JsonObject snapshot, string id, string status, bool matchLegacyRoomId = false)
    {
        if (snapshot["resources"] is not JsonArray resources) return false;
        var matched = false;
        foreach (var resource in resources.OfType<JsonObject>())
        {
            var rid = resource["id"]?.GetValue<string>();
            var legacyRoomId = resource["legacyRoomId"]?.GetValue<string>();
            var isDirectMatch = rid == id;
            var isLegacyMatch = matchLegacyRoomId && !string.IsNullOrWhiteSpace(legacyRoomId) && legacyRoomId == id;
            if (!isDirectMatch && !isLegacyMatch) continue;
            resource["status"] = status;
            matched = true;
            if (isDirectMatch && !string.IsNullOrWhiteSpace(legacyRoomId) && snapshot["rooms"] is JsonArray rooms)
            {
                foreach (var room in rooms.OfType<JsonObject>())
                {
                    if (room["id"]?.GetValue<string>() == legacyRoomId) room["status"] = status;
                }
            }
        }
        return matched;
    }

    private static bool IsLocalResourceBusy(JsonArray appointments, string resourceId, DateTime itemStart, DateTime bufferEnd)
    {
        foreach (var existingApp in appointments.OfType<JsonObject>())
        {
            var appStatus = existingApp["status"]?.GetValue<string>() ?? "";
            if (appStatus is "CANCELLED" or "NO_SHOW" or "COMPLETED") continue;
            if (existingApp["items"] is not JsonArray existingItems) continue;
            foreach (var exItem in existingItems.OfType<JsonObject>())
            {
                if ((exItem["status"]?.GetValue<string>() ?? "") is "CANCELLED" or "COMPLETED") continue;
                if (exItem["resourceId"]?.GetValue<string>() != resourceId) continue;
                if (!DateTime.TryParse(exItem["scheduledStart"]?.GetValue<string>(), out var exStart)) continue;
                if (!DateTime.TryParse(exItem["scheduledEnd"]?.GetValue<string>(), out var exEnd)) continue;
                var exBuf = exItem["bufferMinutes"]?.GetValue<int>() ?? 15;
                var exBufEnd = exEnd.ToUniversalTime().AddMinutes(exBuf);
                if (itemStart < exBufEnd && bufferEnd > exStart.ToUniversalTime()) return true;
            }
        }
        return false;
    }

    private static JsonObject? FindFreeLocalResource(
        JsonArray resources,
        JsonArray appointments,
        DateTime itemStart,
        DateTime bufferEnd,
        string? exactResourceId,
        string? resourceKind,
        bool allowFallback)
    {
        JsonObject? fallbackMatch = null;
        foreach (var res in resources.OfType<JsonObject>())
        {
            if (res["isActive"]?.GetValue<bool>() == false) continue;
            if ((res["status"]?.GetValue<string>() ?? "AVAILABLE") == "MAINTENANCE") continue;
            var rid = res["id"]?.GetValue<string>();
            if (string.IsNullOrWhiteSpace(rid)) continue;
            if (!string.IsNullOrWhiteSpace(exactResourceId))
            {
                if (rid != exactResourceId) continue;
            }
            else
            {
                var kind = res["kind"]?.GetValue<string>() ?? "";
                if (!string.IsNullOrWhiteSpace(resourceKind) && kind != resourceKind)
                {
                    if (allowFallback && fallbackMatch == null && !IsLocalResourceBusy(appointments, rid, itemStart, bufferEnd))
                        fallbackMatch = res;
                    continue;
                }
            }
            if (IsLocalResourceBusy(appointments, rid, itemStart, bufferEnd)) continue;
            return res;
        }
        return fallbackMatch;
    }
}
