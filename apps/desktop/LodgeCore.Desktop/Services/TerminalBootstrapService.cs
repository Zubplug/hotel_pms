using System;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using LodgeCore.Desktop.Data;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace LodgeCore.Desktop.Services;

public class TerminalBootstrapService
{
    private readonly IServiceProvider _serviceProvider;
    private readonly ICredentialStorageService _credentialStorage;
    private readonly HttpClient _httpClient;

    public TerminalBootstrapService(
        IServiceProvider serviceProvider,
        ICredentialStorageService credentialStorage,
        HttpClient httpClient)
    {
        _serviceProvider = serviceProvider;
        _credentialStorage = credentialStorage;
        _httpClient = httpClient;
    }

    public async Task<object> GetTerminalStatusAsync()
    {
        using var scope = _serviceProvider.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        var terminal = await context.PosTerminals.FirstOrDefaultAsync();

        if (terminal == null)
        {
            return new { registrationState = "UNREGISTERED" };
        }

        // Verify we actually have the secret
        var secret = _credentialStorage.LoadCredential("deviceCredential");
        if (string.IsNullOrEmpty(secret))
        {
        // Database says registered, but OS secret is missing!
        // Auto-heal: wipe the stale row so the terminal is treated as brand-new.
        context.PosTerminals.Remove(terminal);
        await context.SaveChangesAsync();
        return new { registrationState = "UNREGISTERED", error = "Credential was missing — terminal reset to factory state. Please re-provision." };
        }

        string? outletType = null;
        string desktopMode = "UNKNOWN";
        string bankingModel = "CENTRAL_CASHIER";

        var property = await context.Properties.FirstOrDefaultAsync(p => p.Id == terminal.PropertyId);
        if (property != null && !string.IsNullOrWhiteSpace(property.BankingModel))
        {
            bankingModel = property.BankingModel;
        }

        if (!string.IsNullOrEmpty(terminal.OutletId))
        {
            var outlet = await context.PosOutlets.FirstOrDefaultAsync(o => o.Id == terminal.OutletId);
            if (outlet != null)
            {
                if (!string.IsNullOrWhiteSpace(outlet.BankingModel))
                {
                    bankingModel = outlet.BankingModel;
                }
                outletType = outlet.Type;
                if (outletType == "FRONT_DESK")
                {
                    desktopMode = "FRONT_DESK";
                }
                else if (outletType == "SPA")
                {
                    desktopMode = string.Equals(terminal.TerminalType, "SPA_POS", StringComparison.OrdinalIgnoreCase)
                        ? "SPA_POS"
                        : "SPA_RECEPTION";
                }
                else if (outletType == "POOL")
                {
                    desktopMode = "POOL_POS";
                }
                else if (outletType == "RESTAURANT" || outletType == "BAR" || outletType == "ROOM_SERVICE")
                {
                    desktopMode = "POS";
                }
            }
        }

        return new
        {
            registrationState = terminal.RegistrationState,
            terminalId = terminal.Id,
            name = terminal.Name,
            propertyId = terminal.PropertyId,
            licenseState = terminal.LicenseState,
            licenseExpiresAt = terminal.LicenseExpiresAt,
            licenseMigrationGraceUntil = terminal.LicenseMigrationGraceUntil,
            revokedAt = terminal.RevokedAt,
            enabledModules = DeserializeStringArray(terminal.EnabledModulesJson),
            entitlements = DeserializeEntitlements(terminal.EntitlementsJson),
            entitlementsCapturedAt = terminal.EntitlementsCapturedAt,
            onlineOrdersEnabled = terminal.OnlineOrdersEnabled,
            bankingModel = bankingModel,
            outletId = terminal.OutletId,
            outletType = outletType,
            terminalType = terminal.TerminalType,
            desktopMode = desktopMode
        };
    }

    private static string[] DeserializeStringArray(string? json)
    {
        try { return JsonSerializer.Deserialize<string[]>(json ?? "[]") ?? Array.Empty<string>(); }
        catch (JsonException) { return Array.Empty<string>(); }
    }

    private static object[] DeserializeEntitlements(string? json)
    {
        try { return JsonSerializer.Deserialize<object[]>(json ?? "[]") ?? Array.Empty<object>(); }
        catch (JsonException) { return Array.Empty<object>(); }
    }

    public async Task<JsonElement> GetTerminalActivationOptionsAsync(string enrollmentKey)
    {
        var response = await _httpClient.PostAsJsonAsync("pos/activation/options", new { enrollmentKey });
        var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
        if (!response.IsSuccessStatusCode)
        {
            var message = payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("error", out var error)
                ? error.GetString()
                : "Unable to validate enrollment key.";
            throw new Exception(message);
        }
        return payload;
    }

    public async Task<object> ActivateTerminalAsync(string enrollmentKey, string outletId, string terminalName, string? terminalType = null)
    {
        // The property enrollment key authorizes joining the property. The
        // cloud then issues a separate device credential for this terminal.
        var requestPayload = new
        {
            enrollmentKey,
            outletId,
            terminalName,
            terminalType
        };

        var response = await _httpClient.PostAsJsonAsync("pos/activation", requestPayload);
        
        if (!response.IsSuccessStatusCode)
        {
            var error = await response.Content.ReadAsStringAsync();
            throw new Exception($"Cloud activation failed: {error}");
        }

        var result = await response.Content.ReadFromJsonAsync<ProvisioningResponse>();
        if (result == null || !result.Success)
        {
            throw new Exception("Invalid response from activation API.");
        }

        // 2. Store Credential in DPAPI
        _credentialStorage.SaveCredential("deviceCredential", result.Data.DeviceCredential);

        // 3. Store Identity and Snapshot in SQLite
        using var scope = _serviceProvider.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        
        // Clear any old terminal data
        context.PosTerminals.RemoveRange(context.PosTerminals);
        
        var terminalInfo = result.Data.TerminalIdentity;

        // Provisioning is a terminal identity boundary. Do not reuse a pull
        // cursor from an earlier catalog snapshot for this terminal; the next
        // sync must bootstrap the complete outlet catalog before the POS is
        // used. This is local-only and does not affect cloud records.
        Microsoft.Maui.Storage.Preferences.Default.Remove($"LastPull_{terminalInfo.PropertyId}_{terminalInfo.Id}");
        
        var newTerminal = new LocalPosTerminal
        {
            Id = terminalInfo.Id,
            TerminalCode = terminalInfo.TerminalCode,
            Name = terminalInfo.Name,
            TerminalType = terminalInfo.TerminalType,
            OrganisationId = terminalInfo.OrganisationId,
            PropertyId = terminalInfo.PropertyId,
            OutletId = terminalInfo.OutletId,
            RegistrationState = terminalInfo.RegistrationState,
            LicenseState = terminalInfo.LicenseState,
            LicenseExpiresAt = terminalInfo.LicenseExpiresAt,
            OfflineLicenseGraceUntil = terminalInfo.LicenseExpiresAt.HasValue
                ? DateTime.UtcNow.AddHours(72) < terminalInfo.LicenseExpiresAt.Value.ToUniversalTime()
                    ? DateTime.UtcNow.AddHours(72)
                    : terminalInfo.LicenseExpiresAt.Value.ToUniversalTime()
                : null,
            LicenseMigrationGraceUntil = null,
            EnabledModulesJson = JsonSerializer.Serialize(terminalInfo.EnabledModules ?? Array.Empty<string>()),
            EntitlementsJson = JsonSerializer.Serialize(terminalInfo.Entitlements ?? Array.Empty<EntitlementInfo>()),
            EntitlementsCapturedAt = terminalInfo.EntitlementsCapturedAt,
            OnlineOrdersEnabled = terminalInfo.OnlineOrdersEnabled,
            ConfigurationVersion = terminalInfo.ConfigurationVersion,
            StaffVersion = terminalInfo.StaffVersion,
            MenuVersion = terminalInfo.MenuVersion,
            RegisteredAt = DateTime.UtcNow
        };

        // Bind the secure local identity to the provisioned cloud terminal.
        // Older builds generated a separate random device ID, which caused
        // the session guard to reject an otherwise valid provisioned terminal.
        await Microsoft.Maui.Storage.SecureStorage.Default.SetAsync("LodgeCore_DeviceId", terminalInfo.Id);

        context.PosTerminals.Add(newTerminal);

        // Keep the terminal usable while the first authoritative sync is in
        // flight. Provisioning returns the property identity before the full
        // property projection is downloaded; without this row the desktop
        // property selector renders "No Property Selected" indefinitely.
        if (!string.IsNullOrWhiteSpace(terminalInfo.PropertyId) &&
            !await context.Properties.AnyAsync(p => p.Id == terminalInfo.PropertyId))
        {
            var propertyName = "Provisioned property";
            var propertyCode = string.Empty;
            var currency = "NGN";
            var timezone = "UTC";
            var businessDate = DateTime.UtcNow.Date;

            if (result.Data.Snapshot.ValueKind == JsonValueKind.Object &&
                result.Data.Snapshot.TryGetProperty("property", out var propertyProp) &&
                propertyProp.ValueKind == JsonValueKind.Object)
            {
                if (propertyProp.TryGetProperty("name", out var nameProp) && nameProp.ValueKind == JsonValueKind.String)
                    propertyName = nameProp.GetString() ?? propertyName;
                if (propertyProp.TryGetProperty("code", out var codeProp) && codeProp.ValueKind == JsonValueKind.String)
                    propertyCode = codeProp.GetString() ?? propertyCode;
                if (propertyProp.TryGetProperty("currency", out var currencyProp) && currencyProp.ValueKind == JsonValueKind.String)
                    currency = currencyProp.GetString() ?? currency;
                if (propertyProp.TryGetProperty("timezone", out var timezoneProp) && timezoneProp.ValueKind == JsonValueKind.String)
                    timezone = timezoneProp.GetString() ?? timezone;
                if (propertyProp.TryGetProperty("businessDate", out var dateProp) &&
                    dateProp.ValueKind == JsonValueKind.String &&
                    DateTime.TryParse(dateProp.GetString(), out var parsedBusinessDate))
                    businessDate = parsedBusinessDate;
            }

            context.Properties.Add(new LocalProperty
            {
                Id = terminalInfo.PropertyId,
                Name = propertyName,
                Code = propertyCode,
                Currency = currency,
                Timezone = timezone,
                BusinessDate = businessDate,
                AuditStatus = "OPEN",
                IsActive = true,
                BankingModel = "SERVER_BANKING"
            });
        }
        
        context.PosOutlets.RemoveRange(context.PosOutlets);

        if (result.Data.Snapshot.ValueKind != JsonValueKind.Undefined && result.Data.Snapshot.TryGetProperty("outlet", out var outletProp))
        {
            var outlet = JsonSerializer.Deserialize<LocalPosOutlet>(outletProp.GetRawText(), new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (outlet != null)
            {
                context.PosOutlets.Add(outlet);
            }
        }
        
        await context.SaveChangesAsync();

        // Provisioning only writes the terminal identity and the small bootstrap
        // snapshot. Wake the background engine immediately so a fresh install
        // hydrates the full offline POS dataset instead of waiting for its
        // first backoff interval (or remaining empty until the next restart).
        SyncEngine.Instance?.TriggerManualSync();

        return new { success = true, registrationState = newTerminal.RegistrationState };
    }
}

public class ProvisioningResponse
{
    public bool Success { get; set; }
    public ProvisioningData Data { get; set; } = new();
}

public class ProvisioningData
{
    public TerminalIdentity TerminalIdentity { get; set; } = new();
    public string DeviceCredential { get; set; } = string.Empty;
    public JsonElement Snapshot { get; set; }
}

public class TerminalIdentity
{
    public string Id { get; set; } = string.Empty;
    public string TerminalCode { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string TerminalType { get; set; } = string.Empty;
    public string OrganisationId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string RegistrationState { get; set; } = string.Empty;
    public string LicenseState { get; set; } = string.Empty;
    public DateTime? LicenseExpiresAt { get; set; }
    public string[]? EnabledModules { get; set; }
    public EntitlementInfo[]? Entitlements { get; set; }
    public DateTime? EntitlementsCapturedAt { get; set; }
    public bool OnlineOrdersEnabled { get; set; }
    public int ConfigurationVersion { get; set; }
    public int StaffVersion { get; set; }
    public int MenuVersion { get; set; }
}

public class EntitlementInfo
{
    public string ProductCode { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public DateTime StartsAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public int? Quantity { get; set; }
}
