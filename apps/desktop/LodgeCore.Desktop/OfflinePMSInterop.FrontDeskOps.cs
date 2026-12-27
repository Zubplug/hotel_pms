using System.Text.Json;

namespace LodgeCore.Desktop;

public partial class OfflinePMSInterop
{
    private static object? SafeDeserializeJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonSerializer.Deserialize<object>(json); } catch { return null; }
    }

    private async Task<(string UserId, string DeviceId, string PropertyId, string StaffName)> ResolveFrontDeskOpsActorAsync()
    {
        var ctx = await _sessionManager.GetActiveContextAsync();
        var userId = string.IsNullOrWhiteSpace(ctx.StaffId) ? "offline-operator" : ctx.StaffId;
        var deviceId = string.IsNullOrWhiteSpace(ctx.DeviceId) ? "offline-device" : ctx.DeviceId;
        var propertyId = ctx.PropertyId ?? string.Empty;
        var staffName = "Front Desk Staff";
        try
        {
            if (!string.IsNullOrWhiteSpace(userId))
            {
                var found = await _repo.GetStaffDisplayNameAsync(userId);
                if (!string.IsNullOrWhiteSpace(found)) staffName = found;
            }
        }
        catch { }
        return (userId, deviceId, propertyId, staffName);
    }

    public async Task<string> GetGuestServiceCatalogAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetGuestServiceCatalogAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetStayTimingPolicyAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetStayTimingPolicyAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateStayTimingAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var reservationId = root.GetProperty("reservationId").GetString() ?? "";
            bool? earlyCheckIn = root.TryGetProperty("earlyCheckIn", out var ec) && ec.ValueKind is JsonValueKind.True or JsonValueKind.False ? ec.GetBoolean() : null;
            bool? lateCheckOut = root.TryGetProperty("lateCheckOut", out var lc) && lc.ValueKind is JsonValueKind.True or JsonValueKind.False ? lc.GetBoolean() : null;
            decimal? earlyCharge = root.TryGetProperty("earlyCheckInCharge", out var ecc) && ecc.ValueKind == JsonValueKind.Number ? ecc.GetDecimal() : null;
            decimal? lateCharge = root.TryGetProperty("lateCheckOutCharge", out var lcc) && lcc.ValueKind == JsonValueKind.Number ? lcc.GetDecimal() : null;
            bool postCharge = !root.TryGetProperty("postChargeToFolio", out var pc) || pc.GetBoolean();
            var notes = root.TryGetProperty("notes", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() : null;
            string? concessionJson = root.TryGetProperty("concession", out var con) && con.ValueKind == JsonValueKind.Object ? con.GetRawText() : null;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var res = await _repo.UpdateReservationStayTimingAsync(reservationId, earlyCheckIn, lateCheckOut, earlyCharge, lateCharge, postCharge, actor.UserId, actor.DeviceId, notes, concessionJson);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ListRoomBlocksAsync(string propertyId, string? roomId = null)
    {
        try
        {
            var data = await _repo.ListRoomBlocksAsync(propertyId, roomId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateRoomBlockAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.CreateRoomBlockAsync(
                root.TryGetProperty("propertyId", out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() ?? actor.PropertyId : actor.PropertyId,
                root.GetProperty("roomId").GetString() ?? "",
                root.TryGetProperty("type", out var t) ? t.GetString() ?? "OUT_OF_ORDER" : "OUT_OF_ORDER",
                root.GetProperty("startDate").GetString() ?? "",
                root.GetProperty("endDate").GetString() ?? "",
                root.GetProperty("reason").GetString() ?? "",
                root.TryGetProperty("notes", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() : null,
                actor.UserId,
                actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CancelRoomBlockAsync(string blockId)
    {
        try
        {
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.CancelRoomBlockAsync(blockId, actor.UserId, actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ListGuestRequestsAsync(string propertyId, string? status = null, string? type = null)
    {
        try
        {
            var data = await _repo.ListGuestRequestsAsync(propertyId, status, type);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateGuestRequestAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            decimal? charge = root.TryGetProperty("charge", out var c) && c.ValueKind == JsonValueKind.Number ? c.GetDecimal() : null;
            bool postCharge = root.TryGetProperty("postChargeToFolio", out var pc) && pc.GetBoolean();
            string? concessionJson = root.TryGetProperty("concession", out var con) && con.ValueKind == JsonValueKind.Object ? con.GetRawText() : null;
            var data = await _repo.CreateGuestRequestAsync(
                root.TryGetProperty("propertyId", out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() ?? actor.PropertyId : actor.PropertyId,
                root.GetProperty("reservationId").GetString() ?? "",
                root.GetProperty("type").GetString() ?? "SPECIAL_REQUEST",
                root.GetProperty("description").GetString() ?? "",
                root.TryGetProperty("scheduledFor", out var sf) && sf.ValueKind == JsonValueKind.String ? sf.GetString() : null,
                charge,
                postCharge,
                actor.UserId,
                actor.DeviceId,
                concessionJson);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateGuestRequestStatusAsync(string requestId, string status)
    {
        try
        {
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.UpdateGuestRequestStatusAsync(requestId, status, actor.UserId, actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ReplyGuestRequestAsync(string requestId, string replyText, string? status = null)
    {
        try
        {
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.ReplyGuestRequestAsync(requestId, replyText, status, actor.UserId, actor.StaffName, actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ListShiftLogsAsync(string propertyId, string? filter = null, string? category = null)
    {
        try
        {
            var data = await _repo.ListShiftLogsAsync(propertyId, filter, category);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateShiftLogAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.CreateShiftLogAsync(
                root.TryGetProperty("propertyId", out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() ?? actor.PropertyId : actor.PropertyId,
                root.TryGetProperty("category", out var cat) ? cat.GetString() ?? "GENERAL" : "GENERAL",
                root.TryGetProperty("priority", out var pri) ? pri.GetString() ?? "NORMAL" : "NORMAL",
                root.TryGetProperty("isPinned", out var pin) && pin.ValueKind == JsonValueKind.True,
                root.GetProperty("message").GetString() ?? "",
                root.TryGetProperty("roomNumber", out var rn) && rn.ValueKind == JsonValueKind.String ? rn.GetString() : null,
                root.TryGetProperty("reservationId", out var ri) && ri.ValueKind == JsonValueKind.String ? ri.GetString() : null,
                actor.UserId,
                actor.StaffName,
                actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateShiftLogAsync(string logId, string action)
    {
        try
        {
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.UpdateShiftLogAsync(logId, action, actor.UserId, actor.StaffName, actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateGuestAlertAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var guestId = root.GetProperty("guestId").GetString() ?? "";
            var level = root.TryGetProperty("level", out var lv) && lv.ValueKind == JsonValueKind.String ? lv.GetString() ?? "NONE" : "NONE";
            var reason = root.TryGetProperty("reason", out var rs) && rs.ValueKind == JsonValueKind.String ? rs.GetString() ?? "" : "";
            var data = await _repo.UpdateGuestAlertAsync(guestId, level, reason, actor.UserId, actor.StaffName, actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateReservationPrioritiesAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var reservationId = root.GetProperty("reservationId").GetString() ?? "";
            var prioritiesJson = root.TryGetProperty("priorities", out var pr) && pr.ValueKind == JsonValueKind.Array ? pr.GetRawText() : "[]";
            var data = await _repo.UpdateReservationPrioritiesAsync(reservationId, prioritiesJson, actor.UserId, actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ListLostAndFoundAsync(string propertyId, string? status = null, string? category = null)
    {
        try
        {
            var data = await _repo.ListLostAndFoundAsync(propertyId, status, category);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateLostAndFoundAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.CreateLostAndFoundAsync(
                root.TryGetProperty("propertyId", out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() ?? actor.PropertyId : actor.PropertyId,
                root.GetProperty("itemName").GetString() ?? "",
                root.TryGetProperty("category", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() ?? "OTHER" : "OTHER",
                root.TryGetProperty("description", out var d) && d.ValueKind == JsonValueKind.String ? d.GetString() : null,
                root.TryGetProperty("photoUrl", out var pu) && pu.ValueKind == JsonValueKind.String ? pu.GetString() : null,
                root.GetProperty("foundLocation").GetString() ?? "",
                root.TryGetProperty("roomNumber", out var rn) && rn.ValueKind == JsonValueKind.String ? rn.GetString() : null,
                root.TryGetProperty("storageLocation", out var sl) && sl.ValueKind == JsonValueKind.String ? sl.GetString() : null,
                root.TryGetProperty("guestName", out var gn) && gn.ValueKind == JsonValueKind.String ? gn.GetString() : null,
                root.TryGetProperty("guestPhone", out var gp) && gp.ValueKind == JsonValueKind.String ? gp.GetString() : null,
                root.TryGetProperty("reservationId", out var ri) && ri.ValueKind == JsonValueKind.String ? ri.GetString() : null,
                actor.UserId,
                actor.StaffName,
                actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateLostAndFoundAsync(string jsonPayload)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonPayload);
            var root = doc.RootElement;
            var actor = await ResolveFrontDeskOpsActorAsync();
            var data = await _repo.UpdateLostAndFoundAsync(
                root.GetProperty("id").GetString() ?? "",
                root.TryGetProperty("action", out var a) && a.ValueKind == JsonValueKind.String ? a.GetString() ?? "UPDATE" : "UPDATE",
                root.TryGetProperty("storageLocation", out var sl) && sl.ValueKind == JsonValueKind.String ? sl.GetString() : null,
                root.TryGetProperty("guestName", out var gn) && gn.ValueKind == JsonValueKind.String ? gn.GetString() : null,
                root.TryGetProperty("guestPhone", out var gp) && gp.ValueKind == JsonValueKind.String ? gp.GetString() : null,
                root.TryGetProperty("returnedToName", out var rtn) && rtn.ValueKind == JsonValueKind.String ? rtn.GetString() : null,
                root.TryGetProperty("returnedToPhone", out var rtp) && rtp.ValueKind == JsonValueKind.String ? rtp.GetString() : null,
                root.TryGetProperty("returnedIdType", out var rti) && rti.ValueKind == JsonValueKind.String ? rti.GetString() : null,
                root.TryGetProperty("returnedNotes", out var rtnt) && rtnt.ValueKind == JsonValueKind.String ? rtnt.GetString() : null,
                root.TryGetProperty("disposedReason", out var dr) && dr.ValueKind == JsonValueKind.String ? dr.GetString() : null,
                actor.UserId,
                actor.StaffName,
                actor.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
}
