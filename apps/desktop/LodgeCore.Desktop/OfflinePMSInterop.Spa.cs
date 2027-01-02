using System.Text.Json;

namespace LodgeCore.Desktop;

public partial class OfflinePMSInterop
{
    private async Task<(string PropertyId, string UserId, string DeviceId)> GetSpaContextAsync()
    {
        var ctx = await GetSecureContextAsync();
        var session = await _authManager.GetSessionAsync();
        var propertyId = session?.PropertyId;

        if (string.IsNullOrWhiteSpace(propertyId))
        {
            try
            {
                var posCtx = await _sessionManager.GetActiveContextAsync();
                propertyId = posCtx.PropertyId;
            }
            catch
            {
                // Ignore if no POS operator context is open; fall back to terminal/property lookup.
            }
        }

        if (string.IsNullOrWhiteSpace(propertyId))
        {
            var terminal = await _repo.GetTerminalAsync(ctx.DeviceId);
            propertyId = terminal?.PropertyId;
        }

        if (string.IsNullOrWhiteSpace(propertyId))
        {
            var properties = await _repo.GetPropertiesAsync();
            propertyId = properties?.FirstOrDefault()?.Id ?? "";
        }

        if (string.IsNullOrWhiteSpace(propertyId))
        {
            throw new InvalidOperationException("No active Spa property context found on this terminal.");
        }

        return (propertyId, ctx.UserId, ctx.DeviceId);
    }

    public async Task<string> SpaGetSnapshotAsync(string? spaLocationId, string? date)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaSnapshotAsync(ctx.PropertyId, spaLocationId, date);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaSearchCustomersAsync(string query, string? propertyId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var targetPropertyId = string.IsNullOrWhiteSpace(propertyId) ? ctx.PropertyId : propertyId;
            var data = await _repo.SearchSpaCustomersAsync(query, targetPropertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaRegisterCustomerAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.RegisterSpaCustomerAsync(dataJson, ctx.PropertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaCreateAppointmentAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.CreateSpaAppointmentAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaUpdateAppointmentStatusAsync(string appointmentId, string action, string? reason)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.UpdateSpaAppointmentStatusAsync(appointmentId, action, reason, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaRescheduleAppointmentAsync(string appointmentId, string scheduledStart, string? reason)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.RescheduleSpaAppointmentAsync(appointmentId, scheduledStart, reason, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaAssignAppointmentTherapistAsync(string appointmentId, string itemId, string therapistId, string? roomId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.AssignSpaAppointmentTherapistAsync(appointmentId, itemId, therapistId, roomId, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaTransitionSessionAsync(string sessionId, string action, string payloadJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.TransitionSpaSessionAsync(sessionId, action, payloadJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaUpdateRoomStatusAsync(string roomId, string status)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.UpdateSpaRoomStatusAsync(roomId, status, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetInventoryAsync(string? spaLocationId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaInventoryAsync(ctx.PropertyId, spaLocationId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaUpsertInventoryItemAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.UpsertSpaInventoryItemAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaUpdateRetailBarcodeAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.UpdateSpaRetailBarcodeAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaReceiveStockBatchAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.ReceiveSpaStockBatchAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaAdjustStockAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.AdjustSpaStockAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaSaveServiceBomAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.SaveSpaServiceBomAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetPosWorkspaceAsync(string? spaLocationId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaPosWorkspaceAsync(ctx.PropertyId, spaLocationId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaCheckoutPosOrderAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.CheckoutSpaPosOrderAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaRefundPosOrderAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.RefundSpaPosOrderAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaUpdateOrderFulfillmentAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.UpdateSpaOrderFulfillmentAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetShiftOverviewAsync(string? spaLocationId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaShiftOverviewAsync(ctx.PropertyId, spaLocationId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaManageShiftAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.ManageSpaShiftAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetMembershipsAsync(string? spaLocationId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaMembershipsAsync(ctx.PropertyId, spaLocationId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaCreateMembershipActionAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.ApplySpaMembershipActionAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaRedeemCreditAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.RedeemSpaCreditAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetLoyaltyAsync(string? guestId)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaLoyaltyOverviewAsync(ctx.PropertyId, guestId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaUpdateLoyaltyProgramAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.UpdateSpaLoyaltyProgramAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaAdjustLoyaltyPointsAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.AdjustSpaLoyaltyPointsAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetGiftCardsAsync()
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaGiftCardsAsync(ctx.PropertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaRedeemGiftCardAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.RedeemSpaGiftCardAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaGetExpensesAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.GetSpaExpensesAsync(dataJson, ctx.PropertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SpaCreateExpenseAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSpaContextAsync();
            var data = await _repo.CreateSpaExpenseAsync(dataJson, ctx.PropertyId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }
}
