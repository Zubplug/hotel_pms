using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Xml.Linq;
using LodgeCore.Desktop.Data.Entities;
using LodgeCore.Desktop.Services;
using LodgeCore.Desktop.Security;
using Microsoft.EntityFrameworkCore;

namespace LodgeCore.Desktop;

public class OfflinePMSInterop
{
    private const string DesktopAppInstallerUrl =
        "https://pms.zubplug.com.ng/api/desktop-update/LodgeCore.appinstaller";
    private static readonly object UpdateStatusLock = new();
    private static readonly SemaphoreSlim UpdateOperationLock = new(1, 1);
    private static DesktopUpdateStatus _updateStatus = new("IDLE", 0, 0, null);

    private sealed record DesktopUpdateStatus(string State, long DownloadedBytes, long TotalBytes, string? Error);

    private readonly LocalRepository _repo;
    private readonly AuthManager _authManager;
    private readonly SessionManager _sessionManager;
    private readonly TerminalBootstrapService _terminalBootstrap;
    private readonly EscPosService _escPos;
    private readonly DesktopServiceManager _serviceManager;

    public OfflinePMSInterop(LocalRepository repo, AuthManager authManager, SessionManager sessionManager, TerminalBootstrapService terminalBootstrap, EscPosService escPos, DesktopServiceManager serviceManager)
    {
        _repo = repo;
        _authManager = authManager;
        _sessionManager = sessionManager;
        _terminalBootstrap = terminalBootstrap;
        _escPos = escPos;
        _serviceManager = serviceManager;
    }

    private readonly JsonSerializerOptions _jsonOptions = new JsonSerializerOptions 
    { 
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles
    };

    public async Task<string> GetTerminalStatusAsync()
    {
        try
        {
            var status = await _terminalBootstrap.GetTerminalStatusAsync();
            return JsonSerializer.Serialize(status, _jsonOptions); // We just return it directly since the wrapper expects this shape
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { registrationState = "UNKNOWN", error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetEventInvoicesAsync(string propertyId, string? search = null)
    {
        try
        {
            var invoices = await _repo.GetEventInvoicesAsync(propertyId, search);
            return JsonSerializer.Serialize(new { success = true, data = invoices }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetEventScheduleAsync(string propertyId)
    {
        try
        {
            var items = await _repo.GetEventScheduleAsync(propertyId);
            foreach (var item in items)
            {
                if (item.StartTime.Kind == DateTimeKind.Unspecified)
                    item.StartTime = DateTime.SpecifyKind(item.StartTime, DateTimeKind.Utc);
                if (item.EndTime.Kind == DateTimeKind.Unspecified)
                    item.EndTime = DateTime.SpecifyKind(item.EndTime, DateTimeKind.Utc);
            }
            return JsonSerializer.Serialize(new { success = true, data = items }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetEventHallsAsync(string propertyId)
    {
        try { return JsonSerializer.Serialize(new { success = true, data = await _repo.GetEventHallsAsync(propertyId) }, _jsonOptions); }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> ActivateTerminalAsync(string enrollmentKey, string outletId, string terminalName)
    {
        try
        {
            var result = await _terminalBootstrap.ActivateTerminalAsync(enrollmentKey, outletId, terminalName);
            return JsonSerializer.Serialize(result, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetTerminalActivationOptionsAsync(string enrollmentKey)
    {
        try
        {
            var result = await _terminalBootstrap.GetTerminalActivationOptionsAsync(enrollmentKey);
            return JsonSerializer.Serialize(result, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public string GetAppVersion()
    {
        return JsonSerializer.Serialize(new
        {
            success = true,
            version = Microsoft.Maui.ApplicationModel.AppInfo.Current.VersionString
        }, _jsonOptions);
    }

    public string GetDesktopUpdateStatus()
    {
        lock (UpdateStatusLock)
        {
            return JsonSerializer.Serialize(new
            {
                success = true,
                state = _updateStatus.State,
                downloadedBytes = _updateStatus.DownloadedBytes,
                totalBytes = _updateStatus.TotalBytes,
                progress = _updateStatus.TotalBytes > 0
                    ? Math.Min(100, (int)Math.Round(_updateStatus.DownloadedBytes * 100d / _updateStatus.TotalBytes))
                    : 0,
                error = _updateStatus.Error,
            }, _jsonOptions);
        }
    }

    public async Task<string> OpenDesktopUpdateAsync()
    {
        try
        {
            var accepted = await StartLocalPackageUpdateAsync();
            if (accepted)
            {
                return JsonSerializer.Serialize(new
                {
                    success = true,
                    launchMode = "NATIVE_APP_INSTALLER"
                }, _jsonOptions);
            }

            return JsonSerializer.Serialize(new
            {
                success = false,
                error = "The native Windows App Installer handoff could not be started."
            }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public Task<string> PrepareDesktopUpdateAsync()
    {
        try
        {
            var syncEngine = SyncEngine.Instance;
            // Updating must not depend on cloud synchronization. Offline
            // operations are committed to SQLite first, and the sync engine
            // will retry the durable queue after the new version starts. This
            // is important when the current release is being replaced to fix
            // the very sync failure that would otherwise block the update.
            var health = syncEngine?.GetCurrentHealth();
            return Task.FromResult(JsonSerializer.Serialize(new
            {
                success = true,
                safe = true,
                updateMode = "LOCAL_QUEUE_PRESERVED",
                syncDeferred = true,
                network = health?.Network.ToString() ?? "UNKNOWN",
                syncState = health?.Sync.ToString() ?? "NOT_RUNNING",
                pendingOperations = health?.PendingOperations ?? 0,
                message = "Local operations are preserved. Cloud synchronization will continue after restart."
            }, _jsonOptions));
        }
        catch (Exception ex)
        {
            return Task.FromResult(JsonSerializer.Serialize(new
            {
                success = false,
                safe = false,
                error = $"The local update check could not be completed: {ex.Message}"
            }, _jsonOptions));
        }
    }

    public async Task<string> RestartDesktopForUpdateAsync()
    {
        try
        {
            var accepted = await StartLocalPackageUpdateAsync();
            if (!accepted)
            {
                return JsonSerializer.Serialize(new
                {
                    success = false,
                    restarting = false,
                    error = "The native Windows App Installer handoff could not be started. LodgeCore remains open."
                }, _jsonOptions);
            }

            // Return the IPC response before closing the WebView. Waiting here
            // can make the browser bridge report a transport failure even
            // though PowerShell has already accepted the installer job.
            _ = Task.Run(async () =>
            {
                await Task.Delay(1200);
                Microsoft.Maui.ApplicationModel.MainThread.BeginInvokeOnMainThread(() => Application.Current?.Quit());
            });
            return JsonSerializer.Serialize(new { success = true, restarting = true, launchMode = "NATIVE_APP_INSTALLER" }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, restarting = false, error = ex.Message }, _jsonOptions);
        }
    }

    private static async Task<bool> StartLocalPackageUpdateAsync()
    {
        if (!await UpdateOperationLock.WaitAsync(0))
        {
            SetUpdateStatus("FAILED", 0, 0, "An update is already in progress. Wait for the current installer handoff to finish.");
            return false;
        }

        try
        {
            if (!OperatingSystem.IsWindows()) return false;
            SetUpdateStatus("DOWNLOADING", 0, 0, null);

            // Let Windows App Installer own the package transaction. It knows
            // how to resolve dependencies, present installation UI, defer a
            // package that is still in use, and register the update correctly.
            // The appinstaller file is downloaded locally and opened directly;
            // this does not depend on the disabled ms-appinstaller URI scheme.
            using var client = new HttpClient { Timeout = TimeSpan.FromMinutes(2) };
            using var installerResponse = await client.GetAsync(DesktopAppInstallerUrl, HttpCompletionOption.ResponseHeadersRead);
            installerResponse.EnsureSuccessStatusCode();
            var installerXml = XDocument.Parse(await installerResponse.Content.ReadAsStringAsync());
            var installerRoot = installerXml.Root;
            var mainPackageUri = installerRoot?
                .Elements()
                .FirstOrDefault(element => element.Name.LocalName == "MainPackage")?
                .Attribute("Uri")?.Value;
            var installerVersion = installerRoot?.Attribute("Version")?.Value;
            if (installerRoot?.Name.LocalName != "AppInstaller"
                || ReadTrustedUpdateUri(mainPackageUri) == null
                || !Version.TryParse(installerVersion, out var targetVersion))
                throw new InvalidOperationException("The App Installer manifest is invalid or points outside the LodgeCore update host.");

            var updateDirectory = Path.Combine(Path.GetTempPath(), $"LodgeCore-update-{Guid.NewGuid():N}");
            Directory.CreateDirectory(updateDirectory);
            var appInstallerPath = Path.Combine(updateDirectory, "LodgeCore.appinstaller");
            await File.WriteAllTextAsync(appInstallerPath, installerXml.ToString(SaveOptions.DisableFormatting));
            var scriptPath = Path.Combine(updateDirectory, "install-update.ps1");
            var updateStateDirectory = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "LodgeCore");
            Directory.CreateDirectory(updateStateDirectory);
            var updateStatePath = Path.Combine(updateStateDirectory, "desktop-update-status.json");
            var updateErrorPath = Path.Combine(updateStateDirectory, "desktop-update-error.log");
            var script = string.Join(Environment.NewLine, new[]
            {
                "$statePath = " + ToPowerShellLiteral(updateStatePath),
                "$errorPath = " + ToPowerShellLiteral(updateErrorPath),
                "$stateDirectory = Split-Path -Parent $statePath",
                "New-Item -ItemType Directory -Force -Path $stateDirectory | Out-Null",
                "function Write-UpdateState([string] $state, [string] $error = '') {",
                "  @{ state = $state; error = $error; updatedAt = [DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8",
                "}",
                $"$targetVersion = [Version]{ToPowerShellLiteral(targetVersion.ToString())}",
                "Write-UpdateState 'WAITING_FOR_APP_EXIT'",
                "$processId = " + Environment.ProcessId,
                "$waitUntil = [DateTime]::UtcNow.AddMinutes(3)",
                "while ((Get-Process -Id $processId -ErrorAction SilentlyContinue) -and [DateTime]::UtcNow -lt $waitUntil) { Start-Sleep -Milliseconds 500 }",
                "try {",
                // Opening the local .appinstaller launches the supported native
                // App Installer UI. It remains visible after LodgeCore exits,
                // so the user gets a real install result instead of a silent
                // terminal shutdown.
                $"  Start-Process -FilePath 'explorer.exe' -ArgumentList {ToPowerShellLiteral(appInstallerPath)} -ErrorAction Stop",
                "  Write-UpdateState 'APP_INSTALLER_OPENED'",
                "  $installDeadline = [DateTime]::UtcNow.AddMinutes(15)",
                "  $installedPackage = $null",
                "  while ([DateTime]::UtcNow -lt $installDeadline) {",
                "    $installedPackage = Get-AppxPackage -Name 'com.lodgecore.frontdesk' | Sort-Object Version -Descending | Select-Object -First 1",
                "    if ($installedPackage -and ([Version]$installedPackage.Version -ge $targetVersion)) { break }",
                "    Start-Sleep -Seconds 2",
                "  }",
                "  if (-not $installedPackage -or ([Version]$installedPackage.Version -lt $targetVersion)) { throw 'Windows App Installer did not complete the LodgeCore update.' }",
                "  $appUserModelId = $installedPackage.PackageFamilyName + '!App'",
                "  Start-Process -FilePath 'explorer.exe' -ArgumentList ('shell:AppsFolder\\' + $appUserModelId) -ErrorAction Stop",
                "  Write-UpdateState 'SUCCESS'",
                $"  Remove-Item -LiteralPath {ToPowerShellLiteral(updateDirectory)} -Recurse -Force -ErrorAction SilentlyContinue",
            "} catch {",
                "  $message = ($_ | Out-String).Trim()",
                "  $message | Out-File -FilePath $errorPath -Encoding utf8",
                "  $message | Out-File -FilePath (Join-Path $env:TEMP 'LodgeCore-update-error.log') -Encoding utf8",
                "  Write-UpdateState 'ACTION_REQUIRED' $message",
                $"  Start-Process -FilePath 'explorer.exe' -ArgumentList {ToPowerShellLiteral(appInstallerPath)} -ErrorAction SilentlyContinue",
                "}",
                string.Empty,
            });
            await File.WriteAllTextAsync(scriptPath, script);

            SetUpdateStatus("READY", 1, 1, null);
            // Launch the helper independently from the MAUI process. A child
            // PowerShell process can otherwise be torn down when the packaged
            // app exits, leaving the user at 20% with no installer running.
            var process = Process.Start(new ProcessStartInfo
            {
                FileName = "powershell.exe",
                Arguments = $"-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File {ToPowerShellLiteral(scriptPath)}",
                // UseShellExecute creates an independent Windows process rather
                // than a child WebView process. The installer must survive the
                // MAUI process closing immediately after the IPC response.
                CreateNoWindow = true,
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            if (process == null) throw new InvalidOperationException("The local installer process could not be started.");
            SetUpdateStatus("INSTALLING", 1, 1, null);
            return true;
        }
        catch (Exception ex)
        {
            SetUpdateStatus("FAILED", 0, 0, ex.Message);
            return false;
        }
        finally
        {
            UpdateOperationLock.Release();
        }
    }

    private static void SetUpdateStatus(string state, long downloadedBytes, long totalBytes, string? error)
    {
        lock (UpdateStatusLock) _updateStatus = new DesktopUpdateStatus(state, downloadedBytes, totalBytes, error);
    }

    private static Uri? ReadTrustedUpdateUri(string? value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttps
            || !string.Equals(uri.Host, "pms.zubplug.com.ng", StringComparison.OrdinalIgnoreCase))
            return null;
        return uri;
    }

    private static string ToPowerShellLiteral(string value) =>
        $"'{value.Replace("'", "''", StringComparison.Ordinal)}'";

    public async Task<string> GetSessionAsync()
    {
        try
        {
            var session = await _authManager.GetSessionAsync();
            if (session == null) return JsonSerializer.Serialize(new { success = true, data = (object?)null }, _jsonOptions);

            var staff = await _repo.GetStaffByIdAsync(session.UserId);
            var displayName = staff != null ? $"{staff.FirstName} {staff.LastName}".Trim() : session.UserId;
            var email = string.Empty;

            var enrichedSession = new
            {
                session.SessionId,
                session.UserId,
                session.DeviceId,
                session.PropertyId,
                session.Role,
                session.Permissions,
                session.ExpiresAt,
                session.CreatedAt,
                session.LastOnlineValidationAt,
                session.SessionVersion,
                DisplayName = displayName,
                Email = email
            };

            return JsonSerializer.Serialize(new { success = true, data = enrichedSession }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ForceSyncAsync()
    {
        try
        {
            if (SyncEngine.Instance != null)
            {
                // Guest Credits and other offline reads must not query the
                // freshly-installed SQLite database until the requested pull
                // has completed. TriggerManualSync is fire-and-forget; use the
                // awaitable API so the desktop provider receives a hydrated
                // local snapshot before it renders the tab.
                var completed = await SyncEngine.Instance.ForceSyncAsync();
                return JsonSerializer.Serialize(new { success = completed }, _jsonOptions);
            }
            return JsonSerializer.Serialize(new { success = false, error = "SyncEngine not running" }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetServiceHealthAsync()
    {
        try
        {
            var health = _serviceManager.GetServiceHealth();
            
            // Map our ServiceState enum to strings matching frontend expectation
            var mappedHealth = new Dictionary<string, object>();
            foreach(var kvp in health)
            {
                mappedHealth[kvp.Key] = new {
                    state = kvp.Value.ToString(),
                    lastError = kvp.Value == ServiceState.Error ? "Service failed during startup or operation" : null
                };
            }

            return JsonSerializer.Serialize(new { success = true, services = mappedHealth }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetSyncHealthAsync()
    {
        try
        {
            if (SyncEngine.Instance != null)
            {
                var health = SyncEngine.Instance.GetCurrentHealth();
                // Ensure Enums are serialized as strings
                var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
                options.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter());
                return JsonSerializer.Serialize(new { success = true, data = health }, options);
            }
            return JsonSerializer.Serialize(new { success = false, error = "SyncEngine not running" }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintShiftReportAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "POS_SHIFT_REPORT_PRINT", dataJson);
            
            var report = JsonSerializer.Deserialize<ShiftReportData>(
                dataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
            );

            if (report == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid shift report data" }, _jsonOptions);

            var (success, error) = await _escPos.PrintShiftReportAsync(report, ctx.OutletId);
            
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Error printing shift report: {ex.Message}");
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ProvisionDeviceAsync(string deviceToken)
    {
        try
        {
            await _authManager.StoreDeviceTokenAsync(deviceToken);
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetActiveStaffAsync(string? roleScope = null)
    {
        try
        {
            // Desktop usually operates for the property it was provisioned to.
            // If offline, returning all synced staff is usually fine.
            var session = await _authManager.GetSessionAsync();
            var propertyId = session?.PropertyId;
            
            System.Diagnostics.Debug.WriteLine($"[GetActiveStaffAsync] Called. Session propertyId: {propertyId}");
            
            if (string.IsNullOrEmpty(propertyId))
            {
                var termStatus = await _terminalBootstrap.GetTerminalStatusAsync() as dynamic;
                propertyId = termStatus?.propertyId;
                
                if (string.IsNullOrEmpty(propertyId))
                {
                    var properties = await _repo.GetPropertiesAsync();
                    propertyId = properties?.FirstOrDefault()?.Id ?? "";
                }
                
                System.Diagnostics.Debug.WriteLine($"[GetActiveStaffAsync] Fallback propertyId: {propertyId}");
            }
            
            var staff = await _repo.GetActiveStaffAsync(propertyId, roleScope, outletId: null);
            System.Diagnostics.Debug.WriteLine($"[GetActiveStaffAsync] Retrieved {staff?.Count ?? 0} staff members from local database.");
            
            // SECURITY: Never expose PosPinHash or sensitive sync fields to the React UI
            var safeStaff = (staff ?? new List<LodgeCore.Desktop.Data.Entities.LocalStaff>()).Select(s => new
            {
                s.Id,
                s.FirstName,
                s.LastName,
                s.Role,
                s.IsActive,
                s.HasPosAccess
                // PermissionsJson is also intentionally omitted; React relies on DesktopSession role
            });

            return JsonSerializer.Serialize(new { success = true, data = safeStaff }, _jsonOptions);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[GetActiveStaffAsync] Exception: {ex}");
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> LoginAsync(string staffId, string pin, string? bankingModel = null)
    {
        try
        {
            var staff = await _repo.AuthenticateDesktopUserAsync(staffId, pin);
            if (staff == null)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid PIN" }, _jsonOptions);
            }

            var session = await _authManager.GetSessionAsync();
            var propertyId = session?.PropertyId ?? staff.PropertyId;

            string[] permissions = Array.Empty<string>();
            try
            {
                if (!string.IsNullOrEmpty(staff.PermissionsJson))
                {
                    permissions = JsonSerializer.Deserialize<string[]>(staff.PermissionsJson) ?? Array.Empty<string>();
                }
            }
            catch (Exception ex)
            {
                System.Diagnostics.Debug.WriteLine($"Failed to parse permissions: {ex.Message}");
            }

            // Generate trusted session from the database
            await _authManager.CreateDesktopSessionAsync(
                staff.Id, 
                propertyId, 
                staff.Role, 
                permissions,
                staff.PosTokenVersion
            );
            if (staff.HasPosAccess)
            {
                // Login authenticates the operator but does not restore a
                // prior POS shift. The switch screen must explicitly open or
                // attach the shift after current state has been synchronized.
                await _sessionManager.EstablishOperatorContextAsync(staff.Id);
            }

            var property = await _repo.GetPropertyAsync(propertyId);
            var actualBankingModel = bankingModel ?? property?.BankingModel ?? "CENTRAL_CASHIER";

            string? posSessionId = null;
            bool requiresBank = false;
            string? bankOwner = null;

            var terminal = session != null ? await _repo.GetTerminalAsync(session.DeviceId) : await _repo.GetLocalTerminalAsync();

            if (terminal != null)
            {
                var outlet = await _repo.GetOutletAsync(terminal.OutletId);
                if (!string.IsNullOrWhiteSpace(outlet?.BankingModel))
                {
                    actualBankingModel = outlet.BankingModel!;
                }
                if (actualBankingModel == "SERVER_BANKING")
                {
                    var openSession = await _repo.GetActiveServerBankAsync(staff.Id, propertyId, terminal.OutletId);
                    if (openSession != null)
                    {
                        posSessionId = openSession.Id;
                    }
                }
                else if (actualBankingModel == PosConstants.BankingModels.StationBanking)
                {
                    var openSession = await _repo.GetActiveStationBankAsync(propertyId, terminal.OutletId, terminal.Id);
                    if (openSession != null) posSessionId = openSession.Id;
                    else { requiresBank = true; bankOwner = "POS_CASHIER"; }
                }
                else
                {
                    var openSession = await _repo.GetActiveCentralBankAsync(propertyId, terminal.OutletId);
                    if (openSession != null)
                    {
                        posSessionId = openSession.Id;
                    }
                    else
                    {
                        requiresBank = true;
                        bankOwner = "POS_CASHIER";
                    }
                }
            }


            return JsonSerializer.Serialize(new { 
                success = true, 
                posSessionId, 
                bankingModel = actualBankingModel,
                requiresBank,
                bankOwner
            }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> StartEmergencyBankAsync(string managerId, string pin, string reason, string operatorToken)
    {
        try
        {
            var desktopSession = await _authManager.GetSessionAsync();
            if (desktopSession == null) throw new Exception("No active terminal session.");

            var property = await _repo.GetPropertyAsync(desktopSession.PropertyId);
            if (property == null) throw new Exception("Property not found.");
            
            // Validate property is in CENTRAL_CASHIER mode
            if (property.BankingModel != PosConstants.BankingModels.CentralCashier)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Emergency override is only applicable in Station Banking (Central Cashier) mode." }, _jsonOptions);
            }

            // Authenticate the Manager PIN
            var managerRes = await _repo.AuthorizeManagerOverrideAsync(managerId, pin, desktopSession.PropertyId);
            if (managerRes == null)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid manager PIN or insufficient permissions." }, _jsonOptions);
            }

            // Validate reason
            if (string.IsNullOrWhiteSpace(reason) || reason.Length < 5)
            {
                return JsonSerializer.Serialize(new { success = false, error = "A descriptive reason is required." }, _jsonOptions);
            }

            // Get the primary operator's ID from operatorToken
            // In the desktop app, the primary operator session is managed by SessionManager.
            var posCtx = await _sessionManager.GetActiveContextAsync();
            
            string primaryOperatorId = posCtx.StaffId;
            if (string.IsNullOrEmpty(primaryOperatorId)) {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid primary operator ID." }, _jsonOptions);
            }

            string posSessionId = await _repo.EnsureEmergencyBankAsync(
                managerId: managerRes.Id, 
                managerName: $"{managerRes.FirstName} {managerRes.LastName}",
                primaryOperatorId: primaryOperatorId, 
                deviceId: desktopSession.DeviceId, 
                outletId: posCtx.OutletId ?? "", 
                propertyId: property.Id, 
                reason: reason
            );

            _repo.LogOverrideAudit(
                propertyId: property.Id,
                operatorStaffId: primaryOperatorId,
                managerStaffId: managerRes.Id,
                action: "POS_EMERGENCY_CASH_BANK",
                entityType: "PosSession",
                entityId: posSessionId,
                reason: reason
            );

            return JsonSerializer.Serialize(new { success = true, posSessionId }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ClearSessionAsync()
    {
        try
        {
            _authManager.ClearAuthData();
            // Clear the trusted offline POS operator context too. The till
            // remains open, but the next staff member must enter their PIN.
            await _sessionManager.ClearOperatorSessionAsync();
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> LockSessionAsync()
    {
        // For the desktop POS, locking is identical to clearing the operator session
        // without unprovisioning the terminal.
        return await ClearSessionAsync();
    }

    public async Task<string> GetPropertiesAsync()
    {
        try
        {
            var data = await _repo.GetPropertiesAsync();
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetOutboxEventsAsync()
    {
        try
        {
            var res = await _repo.GetOutboxEventsAsync();
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetOfflineBookingNotificationsAsync(string propertyId)
    {
        try
        {
            var context = await _sessionManager.GetActiveContextAsync();
            var operatorId = context != null && string.Equals(context.PropertyId, propertyId, StringComparison.OrdinalIgnoreCase)
                ? context.StaffId
                : null;
            var notifications = await _repo.GetOfflineBookingNotificationsAsync(propertyId, operatorId);
            return JsonSerializer.Serialize(new { success = true, data = notifications }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> AcknowledgeOfflineBookingNotificationAsync(string propertyId, string notificationId)
    {
        try
        {
            var context = await _sessionManager.GetActiveContextAsync();
            var operatorId = context != null && string.Equals(context.PropertyId, propertyId, StringComparison.OrdinalIgnoreCase)
                ? context.StaffId
                : null;
            var acknowledged = await _repo.AcknowledgeOfflineBookingNotificationAsync(propertyId, notificationId, operatorId);
            return JsonSerializer.Serialize(new { success = acknowledged }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RecoverPosShiftLockedAsync(string propertyId, string orderId, string sessionId)
    {
        try
        {
            var context = await _sessionManager.GetActiveContextAsync();
            if (context == null || string.IsNullOrWhiteSpace(context.SessionId) || context.SessionId != sessionId)
                throw new UnauthorizedAccessException("Open a POS shift before recovering this payment.");
            if (!string.Equals(context.PropertyId, propertyId, StringComparison.OrdinalIgnoreCase))
                throw new UnauthorizedAccessException("The active POS operator is not signed in to this property.");
            var recovered = await _repo.RecoverPosShiftLockedAsync(propertyId, orderId, sessionId, context.StaffId);
            return JsonSerializer.Serialize(new { success = recovered }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    /// <summary>
    /// Returns all guests with available guest credit (REFUND_OWED) for the
    /// current property.  Displayed on the Front Desk "Guest Credits" tab.
    /// </summary>
    public async Task<string> GetGuestCreditsAsync()
    {
        try
        {
            var session = await _authManager.GetSessionAsync();
            var propertyId = session?.PropertyId ?? string.Empty;
            // Repair any pre-existing entries that were left OPEN despite being
            // fully allocated (caused by the missing SETTLED-status assignment
            // in older builds of ApplyGuestCreditAsync).
            await _repo.ReconcileGuestCreditStatusesAsync();
            var credits = await _repo.GetGuestCreditsAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data = credits }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }


    /// <summary>
    /// Atomically applies a guest credit to a folio offline and queues an outbox
    /// event for cloud sync.  Returns success/error.
    /// </summary>
    public async Task<string> ApplyGuestCreditAsync(string payloadJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync("folio:apply_guest_credit", "frontdesk:all");
            var opts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
            var payload = JsonSerializer.Deserialize<JsonElement>(payloadJson, opts);

            var folioId = payload.GetProperty("folioId").GetString() ?? "";
            var creditEntryId = payload.TryGetProperty("creditEntryId", out var ceId) ? ceId.GetString() : null;
            var guestId = payload.GetProperty("guestId").GetString() ?? "";
            var amount = payload.GetProperty("amount").GetDecimal();
            var businessDateStr = payload.TryGetProperty("businessDate", out var bd) ? bd.GetString() : null;
            var businessDate = businessDateStr != null ? DateTime.Parse(businessDateStr) : DateTime.UtcNow.Date;

            var (success, error) = await _repo.ApplyGuestCreditAsync(
                folioId, creditEntryId, guestId, amount,
                ctx.UserId, ctx.DeviceId, businessDate,
                mirrorAsFolioCredit: false);

            if (!success)
                return JsonSerializer.Serialize(new { success = false, error }, _jsonOptions);

            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RequestGuestCreditApplicationAsync(string payloadJson)
    {
        var ctx = await GetSecureContextAsync("folio:apply_guest_credit", "frontdesk:all");
        using var payload = JsonDocument.Parse(payloadJson);
        var root = payload.RootElement;
        var result = await _repo.QueueGuestCreditApplicationRequestAsync(
            root.GetProperty("creditEntryId").GetString() ?? "",
            root.GetProperty("targetFolioId").GetString() ?? "",
            root.GetProperty("sourceGuestId").GetString() ?? "",
            root.GetProperty("amount").GetDecimal(),
            root.GetProperty("reason").GetString() ?? "",
            ctx.UserId,
            ctx.DeviceId,
            root.TryGetProperty("businessDate", out var date) && date.ValueKind == JsonValueKind.String && DateTime.TryParse(date.GetString(), out var parsed) ? parsed : DateTime.UtcNow);
        return JsonSerializer.Serialize(result, _jsonOptions);
    }

    public async Task<string> GetRefundRequestsAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetRefundRequestsAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RequestRefundAsync(string payloadJson)
    {
        try
        {
            var payload = JsonNode.Parse(payloadJson)?.AsObject() ?? throw new Exception("Invalid refund request");
            var ctx = await GetSecureContextAsync();
            if (!string.IsNullOrWhiteSpace(payload["cityLedgerEntryId"]?.ToString()))
            {
                var request = await _repo.QueueGuestCreditRefundRequestAsync(payload["cityLedgerEntryId"]?.ToString() ?? "", payload["guestId"]?.ToString() ?? "", payload["propertyId"]?.ToString() ?? "", payload["amount"]?.GetValue<decimal>() ?? 0, payload["currency"]?.ToString() ?? "NGN", payload["reason"]?.ToString() ?? "", payload["refundMethod"]?.ToString() ?? "BANK_TRANSFER", payload["bankAccountName"]?.ToString(), payload["bankAccountNumber"]?.ToString(), payload["bankName"]?.ToString(), ctx.UserId, ctx.DeviceId, payload["accountType"]?.ToString() ?? "GUEST_CREDIT");
                return JsonSerializer.Serialize(new { success = true, data = request, pendingSync = true }, _jsonOptions);
            }
            throw new InvalidOperationException("Refund requests must be submitted from the Guest Credits tab.");
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetFrontDeskCityLedgerAsync(string propertyId)
    {
        try { return JsonSerializer.Serialize(new { success = true, data = await _repo.GetFrontDeskCityLedgerAsync(propertyId) }, _jsonOptions); }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> SettleCityLedgerAsync(string payloadJson)
    {
        try
        {
            var payload = JsonNode.Parse(payloadJson)?.AsObject() ?? throw new InvalidOperationException("Invalid city ledger settlement");
            var ctx = await GetSecureContextAsync();
            var result = await _repo.QueueCityLedgerPaymentAsync(payload["entryId"]?.ToString() ?? "", payload["accountId"]?.ToString() ?? "", payload["invoiceId"]?.ToString(), payload["accountType"]?.ToString() ?? "", payload["amount"]?.GetValue<decimal>() ?? 0, payload["method"]?.ToString() ?? "BANK_TRANSFER", payload["reference"]?.ToString() ?? "", ctx.UserId, ctx.DeviceId, DateTime.UtcNow.Date);
            return JsonSerializer.Serialize(result, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> ReceiveCorporateAdvanceAsync(string payloadJson)
    {
        try
        {
            var payload = JsonNode.Parse(payloadJson)?.AsObject() ?? throw new InvalidOperationException("Invalid corporate advance");
            var ctx = await GetSecureContextAsync();
            var result = await _repo.QueueCorporateAdvancePaymentAsync(payload["accountId"]?.ToString() ?? "", payload["amount"]?.GetValue<decimal>() ?? 0, payload["method"]?.ToString() ?? "BANK_TRANSFER", payload["reference"]?.ToString() ?? "", ctx.UserId, ctx.DeviceId, DateTime.UtcNow.Date);
            return JsonSerializer.Serialize(result, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetSyncEventsAsync()
    {
        try
        {
            var res = await _repo.GetSyncEventsAsync();
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetActiveReservationsAsync(bool includeCancelled = false)
    {
        try
        {
            var res = await _repo.GetActiveReservationsAsync(includeCancelled);
            var roomTypes = (await _repo.GetRoomTypesAsync(string.Empty))
                .GroupBy(roomType => roomType.Id)
                .ToDictionary(group => group.Key, group => group.First().Name);
            var mapped = res.Select(r =>
            {
                var guestId = r.Guest?.Id ?? r.GuestId ?? "";
                var assignedRoom = r.Rooms?.FirstOrDefault(room => !string.IsNullOrWhiteSpace(room.RoomId));
                var roomId = r.RoomId ?? assignedRoom?.RoomId;
                var roomNumber = assignedRoom?.Room?.Number ?? r.RoomNumber;
                var roomTypeId = assignedRoom?.RoomTypeId ?? r.RoomTypeId;
                var roomTypeName = roomTypeId != null && roomTypes.TryGetValue(roomTypeId, out var name) ? name : "Unassigned";
                return new
                {
                    id = r.Id,
                    confirmationNumber = !string.IsNullOrEmpty(r.ConfirmationNumber) ? r.ConfirmationNumber : (r.Id.Length >= 8 ? r.Id.Substring(0, 8).ToUpper() : r.Id.ToUpper()),
                    status = r.Status,
                    propertyId = r.PropertyId,
                    createdAt = r.CreatedAt,
                    updatedAt = r.UpdatedAt,
                    corporateAccountId = r.CorporateAccountId,
                    corporateAccount = r.CorporateAccount == null ? null : new {
                        id = r.CorporateAccount.Id,
                        name = r.CorporateAccount.Name,
                        code = r.CorporateAccount.Code,
                        depositPolicy = r.CorporateAccount.DepositPolicy,
                        creditLimit = r.CorporateAccount.CreditLimit,
                        exemptFromHighBalance = r.CorporateAccount.ExemptFromHighBalance,
                        cityLedgerAccountId = r.CorporateAccount.CityLedgerAccountId
                    },
                    primaryGuestId = guestId,
                    checkIn = r.CheckInDate,
                    checkOut = r.CheckOutDate,
                    ratePlanSnapshot = !string.IsNullOrEmpty(r.RatePlanSnapshotJson)
                        ? JsonSerializer.Deserialize<System.Text.Json.JsonElement>(r.RatePlanSnapshotJson, _jsonOptions)
                        : default(object),
                    primaryGuest = r.Guest != null 
                        ? new { id = r.Guest.Id, firstName = r.Guest.FirstName, lastName = r.Guest.LastName, phone = r.Guest.Phone ?? "", email = r.Guest.Email ?? "" }
                        : new { id = "unknown", firstName = "Unknown", lastName = "Guest", phone = "", email = "" },
                    reservationRooms = new[] { new { roomId = roomId, room = new { id = roomId, number = roomNumber, status = assignedRoom?.Room?.Status ?? "AVAILABLE" }, roomType = new { name = roomTypeName }, checkIn = r.CheckInDate, checkOut = r.CheckOutDate } },
                    folio = new { id = (r.CorporateAccount?.CorporateFolio ?? r.Folio)?.Id, balance = (r.CorporateAccount?.CorporateFolio ?? r.Folio)?.CheckoutBalance ?? 0, netBalance = (r.CorporateAccount?.CorporateFolio ?? r.Folio)?.CheckoutBalance ?? 0, currency = (r.CorporateAccount?.CorporateFolio ?? r.Folio)?.Currency ?? r.Currency ?? "NGN" },
                    isDirty = r.IsDirty
                };
            });
            return JsonSerializer.Serialize(new { success = true, data = mapped }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    private async Task<(string UserId, string DeviceId, string? OutletId)> GetSecureContextAsync(params string[] requiredPermissions)
    {
        var session = await _authManager.GetSessionAsync();
        if (session == null)
        {
            // POS operators (especially waiters) authenticate through the
            // operator PIN flow, which creates a trusted SessionManager
            // context but not the separate desktop web-login session.
            var posContext = await _sessionManager.GetActiveContextAsync();
            var posStaff = await _repo.GetStaffByIdAsync(posContext.StaffId);
            if (posStaff == null)
                throw new UnauthorizedAccessException("No active POS operator session.");

            string[] posPermissions = Array.Empty<string>();
            if (!string.IsNullOrWhiteSpace(posStaff.PermissionsJson))
            {
                try
                {
                    posPermissions = JsonSerializer.Deserialize<string[]>(posStaff.PermissionsJson) ?? Array.Empty<string>();
                }
                catch
                {
                    posPermissions = Array.Empty<string>();
                }
            }

            if (requiredPermissions != null && requiredPermissions.Length > 0 &&
                !string.Equals(posStaff.Role, "ADMIN", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(posStaff.Role, "MANAGER", StringComparison.OrdinalIgnoreCase))
            {
                var hasPermission = requiredPermissions.Any(permission =>
                    posPermissions.Contains(permission, StringComparer.OrdinalIgnoreCase) ||
                    posPermissions.Contains("pos:all", StringComparer.OrdinalIgnoreCase) ||
                    posPermissions.Contains("frontdesk:all", StringComparer.OrdinalIgnoreCase));
                if (!hasPermission)
                    throw new UnauthorizedAccessException($"Missing required permission: {string.Join(" or ", requiredPermissions)}");
            }

            var posTerminal = await _repo.GetTerminalAsync(posContext.DeviceId);
            return (posContext.StaffId, posContext.DeviceId, posContext.OutletId ?? posTerminal?.OutletId);
        }
        
        if (requiredPermissions != null && requiredPermissions.Length > 0 && session.Role != "ADMIN" && session.Role != "MANAGER")
        {
            bool hasPermission = false;
            bool isFrontdeskRole = string.Equals(session.Role, "RECEPTIONIST", StringComparison.OrdinalIgnoreCase) || 
                                   string.Equals(session.Role, "FRONT_DESK", StringComparison.OrdinalIgnoreCase);

            foreach (var p in requiredPermissions)
            {
                // Implicitly allow frontdesk roles to perform basic frontdesk/reservation actions if no explicit restrictions exist
                if (isFrontdeskRole && (string.Equals(p, "frontdesk:all", StringComparison.OrdinalIgnoreCase) || 
                                        string.Equals(p, "reservation:cancel", StringComparison.OrdinalIgnoreCase) ||
                                        string.Equals(p, "reservation:update", StringComparison.OrdinalIgnoreCase)))
                {
                    hasPermission = true;
                    break;
                }

                if (session.Permissions != null && (
                    session.Permissions.Contains(p, StringComparer.OrdinalIgnoreCase) ||
                    session.Permissions.Contains("frontdesk:all", StringComparer.OrdinalIgnoreCase) ||
                    session.Permissions.Contains("pos:all", StringComparer.OrdinalIgnoreCase)))
                {
                    hasPermission = true;
                    break;
                }
            }
            if (!hasPermission)
            {
                throw new UnauthorizedAccessException($"Missing required permission: {string.Join(" or ", requiredPermissions)}");
            }
        }

        var terminal = await _repo.GetTerminalAsync(session.DeviceId);
        
        return (session.UserId, session.DeviceId, terminal?.OutletId);
    }

    public async Task<string> AssignRoomAsync(string reservationId, string roomId, string roomNumber)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.AssignRoomAsync(reservationId, roomId, roomNumber, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> CancelReservationAsync(string reservationId, string reason = "")
    {
        try
        {
            var ctx = await GetSecureContextAsync("reservation:cancel", "frontdesk:all");
            var success = await _repo.CancelReservationAsync(reservationId, reason, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> MarkLateArrivalAsync(string reservationId, string notes)
    {
        try { var ctx = await GetSecureContextAsync("reservation:update", "frontdesk:all"); var result = await _repo.MarkLateArrivalAsync(reservationId, notes, ctx.UserId, ctx.DeviceId); return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions); }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> AssessNoShowAsync(string reservationId, bool overrideLateArrival = false, string reason = "")
    {
        try { var ctx = await GetSecureContextAsync("reservation:update", "frontdesk:all"); var result = await _repo.AssessNoShowAsync(reservationId, ctx.UserId, ctx.DeviceId, overrideLateArrival, reason); return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions); }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> ReinstateReservationAsync(string reservationId, string reason, string newCheckInDate)
    {
        try { var ctx = await GetSecureContextAsync("refund:approve", "frontdesk:all"); var result = await _repo.ReinstateReservationAsync(reservationId, reason, newCheckInDate, ctx.UserId, ctx.DeviceId); return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions); }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }
    public async Task<string> CheckAvailabilityAsync(string roomNumber, DateTime checkIn, DateTime checkOut)
    {
        try
        {
            var isAvailable = await _repo.IsRoomAvailableAsync(roomNumber, checkIn, checkOut);
            return JsonSerializer.Serialize(new { success = true, isAvailable }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> RecordChargeAsync(string folioId, decimal amount, string description, string? idempotencyKey = null)
    {
        try
        {
            // Accommodation charges are controlled by Night Audit. Front Desk
            // may post POS/laundry services through their dedicated workflows,
            // and same-day checkout posts its own explicit day-use charge.
            var ctx = await GetSecureContextAsync("night_audit:execute");
            var success = await _repo.RecordChargeAsync(folioId, amount, description, ctx.UserId, ctx.DeviceId, idempotencyKey);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PostNightAuditRoomChargesAsync(string propertyId, string? businessDate = null)
    {
        try
        {
            var ctx = await GetSecureContextAsync("night_audit:execute");
            DateTime? auditDate = null;
            if (!string.IsNullOrWhiteSpace(businessDate) && DateTime.TryParse(businessDate, out var parsed)) auditDate = parsed.Date;
            var result = await _repo.PostNightAuditRoomChargesAsync(propertyId, ctx.UserId, ctx.DeviceId, auditDate);
            return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> RecordPaymentAsync(string folioId, decimal amount, string method, string? idempotencyKey = null, string? eventInvoiceId = null, string? notes = null)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.RecordPaymentAsync(folioId, amount, method, ctx.UserId, ctx.DeviceId, idempotencyKey, eventInvoiceId, notes);
            var paymentId = "off-" + Guid.NewGuid().ToString();
            return JsonSerializer.Serialize(new { 
                success, 
                data = new { payment = new { id = paymentId } }
            }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RequestPaymentCorrectionAsync(string paymentId, string correctionJson)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            using var document = JsonDocument.Parse(correctionJson ?? "{}");
            var correctedMethod = document.RootElement.TryGetProperty("correctedMethod", out var method) ? method.GetString() ?? string.Empty : string.Empty;
            var correctedAmount = document.RootElement.TryGetProperty("correctedAmount", out var amountValue) && amountValue.TryGetDecimal(out var parsedAmount) ? parsedAmount : 0m;
            var reason = document.RootElement.TryGetProperty("reason", out var reasonValue) ? reasonValue.GetString() ?? string.Empty : string.Empty;
            var reference = document.RootElement.TryGetProperty("supportingReference", out var referenceValue) ? referenceValue.GetString() : null;
            var idempotencyKey = document.RootElement.TryGetProperty("idempotencyKey", out var key) ? key.GetString() : null;
            var success = await _repo.RequestPaymentCorrectionAsync(paymentId, correctedMethod, correctedAmount, reason, reference, ctx.StaffId, ctx.DeviceId, idempotencyKey ?? $"PAYMENT_CORRECTION_REQUEST:{paymentId}");
            return JsonSerializer.Serialize(new { success, data = new { status = "REQUESTED", offline = true } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetFrontdeskSessionAsync(string propertyId)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            // Return the latest report session, including CLOSED, UNDER_REVIEW,
            // and RECONCILED states so operators can see what happened to their
            // submitted shift after the till was closed.
            var session = await _repo.GetLatestFrontdeskSessionAsync(propertyId, ctx.UserId);
            return JsonSerializer.Serialize(new { success = true, data = new { session } }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetFrontdeskSessionSummaryAsync(string sessionId)
    {
        try
        {
            await GetSecureContextAsync();
            var summary = await _repo.GetFrontdeskSessionSummaryAsync(sessionId);
            return JsonSerializer.Serialize(new { success = true, data = summary }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetFrontdeskCashAccountsAsync(string propertyId)
    {
        try
        {
            await GetSecureContextAsync();
            var accounts = await _repo.GetCashAccountsAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data = accounts }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetFrontdeskReconciliationReportAsync(string propertyId, string startDate, string endDate)
    {
        try
        {
            await GetSecureContextAsync();
            if (!DateTime.TryParse(startDate, out var start) || !DateTime.TryParse(endDate, out var end))
                return JsonSerializer.Serialize(new { success = false, error = "Invalid report date range" }, _jsonOptions);
            var report = await _repo.GetFrontdeskReconciliationReportAsync(propertyId, start, end);
            return JsonSerializer.Serialize(new { success = true, data = report }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> OpenFrontdeskSessionAsync(string propertyId, string cashAccountId, decimal openingFloat)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var session = await _repo.OpenFrontdeskSessionAsync(propertyId, ctx.UserId, cashAccountId, openingFloat, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = new { session } }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> CloseFrontdeskSessionAsync(string sessionId, decimal declaredCash)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var session = await _repo.CloseFrontdeskSessionAsync(sessionId, declaredCash, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = new { session } }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> ReconcileFrontdeskSessionAsync(string sessionId, string decision, string? notes)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var session = await _repo.ReconcileFrontdeskSessionAsync(sessionId, decision, notes, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = new { session } }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }
    public async Task<string> RecordAdvanceDepositAsync(string folioId, decimal amount, string method, string? reference, string? notes, string? idempotencyKey = null)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.RecordAdvanceDepositAsync(folioId, amount, method, reference, notes, ctx.UserId, ctx.DeviceId, idempotencyKey);
            return JsonSerializer.Serialize(new { success, pendingSync = success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> ProcessCheckInAsync(string reservationId, bool bypassKeycard = false, string encodedRoomId = "", string? encodeData = null, bool overrideDeposit = false, string? acknowledgedByStaffId = null, string? reason = null, string? operationId = null, bool manualKey = false)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var res = await _repo.GetReservationAsync(reservationId);
            if (res == null) throw new Exception("Reservation not found");
            var activeRoom = res.Rooms?.FirstOrDefault(room => room.Status == "ACTIVE");
            var roomId = activeRoom?.RoomId ?? res.RoomId;

            if (!bypassKeycard)
            {
                // HARDWARE_ENFORCEMENT removed to allow encoding to be the LAST flow.
                // The desktop provider will perform the DB check-in first, and then call keycards.encode.
            }
            else
            {
                // Manual keys are a supported property workflow, not an
                // emergency bypass. Keep a durable local audit event that is
                // queued with the rest of the offline sync outbox.
                await _repo.RecordKeycardAuditAsync(new LodgeCore.Desktop.Data.Entities.LocalKeycardAudit
                {
                    Id = Guid.NewGuid().ToString(),
                    PropertyId = res.PropertyId,
                    OperationType = manualKey ? "MANUAL_KEY_ISSUED" : "CHECK_IN_BYPASS",
                    ReservationId = reservationId,
                    RoomId = roomId,
                    StatusReason = manualKey ? "Property is configured for manual room-key issuance." : "Check-in hardware enforcement was bypassed by an authorized user.",
                    StaffId = ctx.UserId,
                    DeviceId = ctx.DeviceId,
                    Timestamp = DateTime.UtcNow,
                    BusinessDate = DateTime.UtcNow,
                    Success = true,
                    OperationId = Guid.NewGuid().ToString()
                });
            }

            var success = await _repo.ProcessCheckInAsync(reservationId, ctx.UserId, ctx.DeviceId, encodeData, overrideDeposit, acknowledgedByStaffId, reason, operationId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> ProcessCheckOutAsync(string reservationId, string? managerId = null, string? managerPin = null, string? reason = null)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.ProcessCheckOutAsync(reservationId, ctx.UserId, ctx.DeviceId, managerId, managerPin, reason);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> RequestSkipperCheckoutApprovalAsync(string reservationId, string reason)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.RequestSkipperCheckoutApprovalAsync(reservationId, ctx.UserId, ctx.DeviceId, reason);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> RequestGuestFolioTransferAsync(string sourceFolioId, string targetFolioId, decimal amount, string reason)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var result = await _repo.RequestGuestFolioTransferAsync(sourceFolioId, targetFolioId, amount, ctx.UserId, ctx.DeviceId, reason);
            return JsonSerializer.Serialize(result, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> UpdateHousekeepingTaskStatusAsync(string taskId, string status)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var session = await _authManager.GetSessionAsync();
            var isReceptionist = session?.Role is "RECEPTIONIST" or "FRONT_DESK";
            if (isReceptionist && !string.Equals(status, "INSPECTED", StringComparison.OrdinalIgnoreCase))
                throw new UnauthorizedAccessException("Reception can only inspect completed housekeeping tasks.");
            var success = await _repo.UpdateHousekeepingTaskStatusAsync(taskId, status, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> ResolveMaintenanceTicketAsync(string ticketId)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.ResolveMaintenanceTicketAsync(ticketId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RetryDeadLetterEventsAsync()
    {
        try
        {
            await GetSecureContextAsync(); // Ensure auth
            int count = await _repo.RetryDeadLetterEventsAsync();
            
            return JsonSerializer.Serialize(new { success = true, data = new { requeuedCount = count } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetReservationAsync(string id)
    {
        try
        {
            var r = await _repo.GetReservationAsync(id);
            if (r == null) return JsonSerializer.Serialize(new { success = false, error = "Not found" }, _jsonOptions);
            var property = await _repo.GetPropertyAsync(r.PropertyId);

            var reservationRoomType = string.IsNullOrWhiteSpace(r.RoomTypeId)
                ? null
                : (await _repo.GetRoomTypesAsync(r.PropertyId)).FirstOrDefault(rt => rt.Id == r.RoomTypeId);

            var f = r.CorporateAccount?.CorporateFolio ?? r.Folio;
            var folioJson = f != null && !string.IsNullOrEmpty(f.TransactionsJson) 
                ? JsonSerializer.Deserialize<System.Text.Json.JsonElement>(f.TransactionsJson, _jsonOptions)
                : default;

            var items = folioJson.ValueKind == System.Text.Json.JsonValueKind.Object && folioJson.TryGetProperty("items", out var itemsProp) && itemsProp.ValueKind == System.Text.Json.JsonValueKind.Array
                ? itemsProp.EnumerateArray().Select(i => new {
                    id = i.TryGetProperty("id", out var iid) ? iid.GetString() : null,
                    amount = i.TryGetProperty("amount", out var amt) ? 
                        (amt.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(amt.GetString(), out var d) ? d : 
                        (amt.ValueKind == System.Text.Json.JsonValueKind.Number ? amt.GetDecimal() : 0)) : 0m,
                    type = i.TryGetProperty("type", out var typ) && typ.ValueKind != System.Text.Json.JsonValueKind.Null ? typ.GetString() : "CHARGE",
                    description = i.TryGetProperty("description", out var desc) ? desc.GetString() : null,
                    createdAt = i.TryGetProperty("createdAt", out var ts) ? ts.GetDateTime() : DateTime.UtcNow
                }).ToArray<object>()
                : Array.Empty<object>();

            var payments = folioJson.ValueKind == System.Text.Json.JsonValueKind.Object && folioJson.TryGetProperty("payments", out var payProp) && payProp.ValueKind == System.Text.Json.JsonValueKind.Array
                ? payProp.EnumerateArray().Select(p => new {
                    id = p.TryGetProperty("id", out var pid) ? pid.GetString() : null,
                    idempotencyKey = p.TryGetProperty("idempotencyKey", out var pKey) ? pKey.GetString() : null,
                    amount = p.TryGetProperty("amount", out var pAmt) ? 
                        (pAmt.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(pAmt.GetString(), out var pd) ? pd : 
                        (pAmt.ValueKind == System.Text.Json.JsonValueKind.Number ? pAmt.GetDecimal() : 0)) : 0m,
                    status = p.TryGetProperty("status", out var st) ? st.GetString() : "COMPLETED",
                    method = p.TryGetProperty("method", out var meth) ? meth.GetString() : null,
                    createdAt = p.TryGetProperty("createdAt", out var ts) ? ts.GetDateTime() : DateTime.UtcNow
                }).ToArray<object>()
                : Array.Empty<object>();

            var credits = folioJson.ValueKind == System.Text.Json.JsonValueKind.Object && folioJson.TryGetProperty("credits", out var creditProp) && creditProp.ValueKind == System.Text.Json.JsonValueKind.Array
                ? creditProp.EnumerateArray().Select(c => new {
                    id = c.TryGetProperty("id", out var cid) ? cid.GetString() : null,
                    idempotencyKey = c.TryGetProperty("idempotencyKey", out var cKey) ? cKey.GetString() : null,
                    amount = c.TryGetProperty("amount", out var cAmt)
                        ? (cAmt.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(cAmt.GetString(), out var cd) ? cd : cAmt.ValueKind == System.Text.Json.JsonValueKind.Number ? cAmt.GetDecimal() : 0m)
                        : 0m,
                    remainingAmount = c.TryGetProperty("remainingAmount", out var remaining)
                        ? (remaining.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(remaining.GetString(), out var rd) ? rd : remaining.ValueKind == System.Text.Json.JsonValueKind.Number ? remaining.GetDecimal() : 0m)
                        : 0m,
                    type = c.TryGetProperty("type", out var cType) ? cType.GetString() : "ADVANCE_DEPOSIT",
                    method = c.TryGetProperty("method", out var cMethod) ? cMethod.GetString() : null,
                    reference = c.TryGetProperty("reference", out var cReference) ? cReference.GetString() : null,
                    description = c.TryGetProperty("notes", out var cNotes) ? cNotes.GetString() : null,
                    status = c.TryGetProperty("status", out var cStatus) ? cStatus.GetString() : "AVAILABLE",
                    createdAt = c.TryGetProperty("createdAt", out var cCreated) && cCreated.ValueKind == System.Text.Json.JsonValueKind.String && DateTime.TryParse(cCreated.GetString(), out var createdAt) ? createdAt : DateTime.UtcNow
                }).ToArray<object>()
                : Array.Empty<object>();

            var mapped = new
            {
                id = r.Id,
                confirmationNumber = r.Id.Length >= 8 ? r.Id.Substring(0, 8).ToUpper() : r.Id.ToUpper(),
                status = r.Status,
                propertyId = r.PropertyId,
                primaryGuestId = r.Guest?.Id,
                roomNumber = r.RoomNumber,
                currency = r.Currency ?? "NGN",
                corporateAccountId = r.CorporateAccountId,
                corporateAccount = r.CorporateAccount == null ? null : new {
                    id = r.CorporateAccount.Id,
                    name = r.CorporateAccount.Name,
                    code = r.CorporateAccount.Code,
                    depositPolicy = r.CorporateAccount.DepositPolicy,
                    creditLimit = r.CorporateAccount.CreditLimit,
                    exemptFromHighBalance = r.CorporateAccount.ExemptFromHighBalance,
                    cityLedgerAccountId = r.CorporateAccount.CityLedgerAccountId
                },
                depositRequired = r.DepositRequired,
                depositPaid = r.DepositPaid,
                checkIn = r.CheckInDate,
                checkOut = r.CheckOutDate,
                createdAt = r.CreatedAt,
                updatedAt = r.UpdatedAt,
                noShowPolicy = property == null ? null : new {
                    cutoffTime = property.NoShowCutoffTime,
                    gracePeriodMinutes = property.NoShowGracePeriodMinutes,
                    chargeType = property.NoShowChargeType,
                    chargeValue = property.NoShowChargeValue,
                    refundableUnusedNights = property.NoShowRefundableUnusedNights,
                    allowReinstatement = property.NoShowAllowReinstatement,
                    reinstatementRequiresApproval = property.NoShowReinstatementRequiresApproval
                },
                ratePlanSnapshot = !string.IsNullOrEmpty(r.RatePlanSnapshotJson)
                    ? JsonSerializer.Deserialize<System.Text.Json.JsonElement>(r.RatePlanSnapshotJson, _jsonOptions)
                    : default(object),
                primaryGuest = r.Guest != null ? new {
                    id = r.Guest.Id,
                    firstName = r.Guest.FirstName,
                    lastName = r.Guest.LastName,
                    email = r.Guest.Email,
                    phone = r.Guest.Phone
                } : null,
                reservationRooms = r.Rooms.Any() 
                    ? r.Rooms.Select(room => new {
                        id = room.Id,
                        roomId = room.RoomId,
                        roomTypeId = room.RoomTypeId,
                        checkIn = room.CheckInDate,
                        checkOut = room.CheckOutDate,
                        discountType = room.DiscountType,
                        discountAmount = room.DiscountAmount,
                        discountPercent = room.DiscountPercent,
                        discountReason = room.DiscountReason,
                        discountApprovalId = room.DiscountApprovalId,
                        rateAmount = room.RateAmount > 0 ? room.RateAmount : reservationRoomType?.BasePrice ?? 0,
                        room = new {
                            number = room.Room?.Number ?? r.RoomNumber ?? "Unassigned",
                            roomType = reservationRoomType == null
                                ? new { name = "Unknown", baseRate = 0m, currency = r.Currency ?? "NGN" }
                                : new { name = reservationRoomType.Name, baseRate = reservationRoomType.BasePrice, currency = reservationRoomType.Currency }
                        }
                    }).ToArray()
                    : new[] {
                        new {
                            id = r.Id,
                            roomId = r.RoomId,
                            roomTypeId = r.RoomTypeId,
                            checkIn = r.CheckInDate,
                            checkOut = r.CheckOutDate,
                            discountType = (string?)null,
                            discountAmount = (decimal?)null,
                            discountPercent = (decimal?)null,
                            discountReason = (string?)null,
                            discountApprovalId = (string?)null,
                            rateAmount = reservationRoomType?.BasePrice ?? 0,
                            room = new {
                                number = r.RoomNumber ?? "Unassigned",
                                roomType = reservationRoomType == null
                                    ? new { name = "Unknown", baseRate = 0m, currency = r.Currency ?? "NGN" }
                                    : new { name = reservationRoomType.Name, baseRate = reservationRoomType.BasePrice, currency = reservationRoomType.Currency }
                            }
                        }
                    },
                folios = new[] {
                    new {
                        id = f?.Id,
                        type = f?.Type ?? "ROOM",
                        status = f?.Status ?? "OPEN",
                        balance = f?.CheckoutBalance ?? 0,
                        netBalance = f?.CheckoutBalance ?? 0,
                        totalCharges = f?.TotalCharges ?? 0,
                        totalPayments = f?.TotalPayments ?? 0,
                        availableCredit = f?.AvailableCredit ?? 0,
                        currency = f?.Currency ?? r.Currency ?? "NGN",
                        items = items,
                        payments = payments,
                        credits = credits
                    }
                },
                auditLogs = Array.Empty<object>(),
                lockCredentials = r.LockCredentials.Select(c => new {
                    id = c.Id,
                    reservationId = c.ReservationId,
                    guestId = c.GuestId,
                    roomId = c.RoomId,
                    lockId = c.LockId,
                    credentialType = c.CredentialType,
                    status = c.Status,
                    validFrom = c.ValidFrom,
                    validUntil = c.ValidUntil,
                    cardSerialNumber = c.CardSerialNumber,
                    issueOperationId = c.IssueOperationId,
                    issuedAt = c.IssuedAt,
                    revokedAt = c.RevokedAt,
                    metadata = !string.IsNullOrEmpty(c.MetadataJson) ? JsonSerializer.Deserialize<System.Text.Json.JsonElement>(c.MetadataJson, _jsonOptions) : default(System.Text.Json.JsonElement?)
                }).ToList(),
                lockOperations = r.LockOperations.OrderByDescending(o => o.RequestedAt).Select(o => new {
                    id = o.Id,
                    propertyId = o.PropertyId,
                    reservationId = o.ReservationId,
                    lockId = o.LockId,
                    roomId = o.RoomId,
                    credentialId = o.CredentialId,
                    commandId = o.CommandId,
                    idempotencyKey = o.IdempotencyKey,
                    operation = o.Operation,
                    status = o.Status,
                    errorCode = o.ErrorCode,
                    errorMessage = o.ErrorMessage,
                    payloadHash = o.PayloadHash,
                    attemptCount = o.AttemptCount,
                    requestedAt = o.RequestedAt,
                    startedAt = o.StartedAt,
                    completedAt = o.CompletedAt,
                    agentId = o.AgentId,
                    deviceId = o.DeviceId,
                    metadata = !string.IsNullOrEmpty(o.MetadataJson) ? JsonSerializer.Deserialize<System.Text.Json.JsonElement>(o.MetadataJson, _jsonOptions) : default(System.Text.Json.JsonElement?),
                    command = !string.IsNullOrEmpty(o.CommandJson) ? JsonSerializer.Deserialize<System.Text.Json.JsonElement>(o.CommandJson, _jsonOptions) : default(System.Text.Json.JsonElement?)
                }).ToList()
            };
            return JsonSerializer.Serialize(new { success = true, data = mapped }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetDashboardAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetDashboardAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GetGuestsAsync()
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var data = await _repo.GetGuestsAsync();
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SearchGuestsAsync(string query)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var data = await _repo.SearchGuestsAsync(query);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateGuestAsync(string guestId, string guestDataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync("guest:edit", "frontdesk:all");
            using var doc = JsonDocument.Parse(guestDataJson);
            var root = doc.RootElement;
            var firstName = root.GetProperty("firstName").GetString() ?? "";
            var lastName = root.GetProperty("lastName").GetString() ?? "";
            var email = root.TryGetProperty("email", out var e) ? e.GetString() : null;
            var phone = root.TryGetProperty("phone", out var p) ? p.GetString() : null;

            var success = await _repo.UpdateGuestAsync(guestId, firstName, lastName, email, phone, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GetRoomTypesAsync(string propertyId)
    {
        try
        {
            var data = (await _repo.GetRoomTypesAsync(propertyId)).Select(rt => new { id = rt.Id, name = rt.Name, description = rt.Description, baseRate = rt.BasePrice, maxOccupancy = rt.MaxOccupancy, totalRooms = rt.TotalRooms, referralEnabled = rt.ReferralEnabled, referralCommissionMode = rt.ReferralCommissionMode, referralCommissionValue = rt.ReferralCommissionValue });
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetCorporateAccountsAsync(string propertyId)
    {
        try
        {
            var accounts = await _repo.GetCorporateAccountsAsync(propertyId);
            var data = new List<object>();
            foreach (var ca in accounts)
            {
                var rates = string.IsNullOrWhiteSpace(ca.RatePlanId)
                    ? new List<LocalRate>()
                    : await _repo.GetRatesForRatePlanAsync(ca.RatePlanId);
                data.Add(new
                {
                    id = ca.Id,
                    name = ca.Name,
                    code = ca.Code,
                    contactPerson = ca.ContactPerson,
                    contactEmail = ca.ContactEmail,
                    contactPhone = ca.ContactPhone,
                    ratePlanId = ca.RatePlanId,
                    ratePlan = string.IsNullOrWhiteSpace(ca.RatePlanId) ? null : new
                    {
                        id = ca.RatePlanId,
                        rates = rates.Select(rate => new { id = rate.Id, ratePlanId = rate.RatePlanId, roomTypeId = rate.RoomTypeId, amount = rate.Amount, currency = rate.Currency }).ToList()
                    },
                    cityLedgerAccountId = ca.CityLedgerAccountId,
                    creditLimit = ca.CreditLimit,
                    exemptFromHighBalance = ca.ExemptFromHighBalance,
                    depositPolicy = ca.DepositPolicy
                });
            }
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> LookupReservationByRoomAsync(string roomNo, string propertyId)
    {
        try
        {
            var res = await _repo.GetReservationByRoomNumberAsync(roomNo, propertyId);
            if (res == null)
            {
                return JsonSerializer.Serialize(new { success = false, error = "No active reservation found for this room" }, _jsonOptions);
            }
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateReservationPartyAsync(string dataJson)
    {
        try
        {
            using var doc = JsonDocument.Parse(dataJson);
            var root = doc.RootElement;
            var propertyId = root.GetProperty("propertyId").GetString() ?? string.Empty;
            var payerGuestId = root.TryGetProperty("payerGuestId", out var payerGuestElement) && payerGuestElement.ValueKind == JsonValueKind.String
                ? payerGuestElement.GetString() ?? string.Empty
                : string.Empty;
            var party = new LocalReservationParty
            {
                Id = root.TryGetProperty("partyId", out var partyId) && partyId.ValueKind == JsonValueKind.String
                    ? partyId.GetString() ?? Guid.NewGuid().ToString() : Guid.NewGuid().ToString(),
                PropertyId = propertyId,
                Reference = root.TryGetProperty("reference", out var reference) ? reference.GetString() ?? string.Empty : string.Empty,
                PayerGuestId = payerGuestId,
                BillingMode = "LEAD_PAYER",
                Status = "OPEN",
            };

            if (!root.TryGetProperty("members", out var members) || members.ValueKind != JsonValueKind.Array)
                throw new InvalidOperationException("At least two party reservations are required.");

            var reservations = new List<LocalReservation>();
            foreach (var member in members.EnumerateArray())
            {
                var reservation = new LocalReservation
                {
                    Id = member.TryGetProperty("reservationId", out var reservationId) && reservationId.ValueKind == JsonValueKind.String
                        ? reservationId.GetString() ?? Guid.NewGuid().ToString() : Guid.NewGuid().ToString(),
                    PropertyId = propertyId,
                    GuestId = member.TryGetProperty("guestId", out var memberGuestId) && memberGuestId.ValueKind == JsonValueKind.String ? memberGuestId.GetString() : null,
                    RoomId = member.TryGetProperty("roomId", out var roomId) ? roomId.GetString() : null,
                    RoomNumber = member.TryGetProperty("roomNumber", out var roomNumber) ? roomNumber.GetString() : null,
                    RoomTypeId = member.TryGetProperty("roomTypeId", out var roomTypeId) ? roomTypeId.GetString() : null,
                    Source = root.TryGetProperty("source", out var partySource) && partySource.ValueKind == JsonValueKind.String ? partySource.GetString() : "WALK_IN",
                    Status = "CONFIRMED",
                    Adults = member.TryGetProperty("adults", out var adults) && adults.ValueKind == JsonValueKind.Number ? adults.GetInt32() : 1,
                    Children = member.TryGetProperty("children", out var children) && children.ValueKind == JsonValueKind.Number ? children.GetInt32() : 0,
                };

                if (member.TryGetProperty("guestDetails", out var partyGuestDetails) && partyGuestDetails.ValueKind == JsonValueKind.Object)
                {
                    var newGuest = new LodgeCore.Desktop.Data.Entities.LocalGuest
                    {
                        Id = reservation.GuestId ?? Guid.NewGuid().ToString(),
                        OrganizationId = "",
                        PropertyId = propertyId,
                        FirstName = partyGuestDetails.TryGetProperty("firstName", out var firstName) ? firstName.GetString() ?? "" : "",
                        LastName = partyGuestDetails.TryGetProperty("lastName", out var lastName) ? lastName.GetString() ?? "" : "",
                        Email = partyGuestDetails.TryGetProperty("email", out var email) ? email.GetString() : null,
                        Phone = partyGuestDetails.TryGetProperty("phone", out var phone) ? phone.GetString() : null,
                        Gender = partyGuestDetails.TryGetProperty("gender", out var gender) ? gender.GetString() : null,
                    };
                    reservation.GuestId = newGuest.Id;
                    reservation.Guest = newGuest;
                }

                var checkIn = member.GetProperty("checkIn").GetString() ?? string.Empty;
                var checkOut = member.GetProperty("checkOut").GetString() ?? string.Empty;
                reservation.CheckInDate = ParseBusinessDateOnly(checkIn);
                reservation.CheckOutDate = ParseBusinessDateOnly(checkOut);
                reservation.ConfirmationNumber = member.TryGetProperty("confirmationNumber", out var confirmation)
                    ? confirmation.GetString() : null;
                reservation.Rooms.Add(new LocalReservationRoom
                {
                    Id = member.TryGetProperty("reservationRoomId", out var roomRowId) && roomRowId.ValueKind == JsonValueKind.String
                        ? roomRowId.GetString() ?? Guid.NewGuid().ToString() : Guid.NewGuid().ToString(),
                    ReservationId = reservation.Id,
                    RoomId = reservation.RoomId,
                    RoomTypeId = reservation.RoomTypeId ?? string.Empty,
                    CheckInDate = reservation.CheckInDate,
                    CheckOutDate = reservation.CheckOutDate,
                    Adults = reservation.Adults,
                    Children = reservation.Children,
                    Status = "ACTIVE",
                    DiscountType = member.TryGetProperty("adjustmentType", out var adjustmentType) && adjustmentType.ValueKind == JsonValueKind.String && adjustmentType.GetString() is { } adjustment && adjustment != "NONE"
                        ? adjustment switch { "DISCOUNT_PERCENTAGE" => "PERCENTAGE", "DISCOUNT_FIXED" => "FIXED_AMOUNT", _ => null } : null,
                    DiscountAmount = member.TryGetProperty("adjustmentType", out var adjustmentKind) && adjustmentKind.GetString() == "DISCOUNT_FIXED" && member.TryGetProperty("adjustmentValue", out var fixedValue) && fixedValue.TryGetDecimal(out var fixedAmount) ? fixedAmount : null,
                    DiscountPercent = member.TryGetProperty("adjustmentType", out var percentageKind) && percentageKind.GetString() == "DISCOUNT_PERCENTAGE" && member.TryGetProperty("adjustmentValue", out var percentageValue) && percentageValue.TryGetDecimal(out var percentage) ? percentage : null,
                    DiscountReason = member.TryGetProperty("adjustmentReason", out var adjustmentReason) ? adjustmentReason.GetString() : null,
                    DiscountApprovingManagerId = member.TryGetProperty("acknowledgedByStaffId", out var approvingStaff) ? approvingStaff.GetString() : null,
                });
                reservations.Add(reservation);
            }

            if (string.IsNullOrWhiteSpace(payerGuestId))
            {
                payerGuestId = reservations.FirstOrDefault()?.GuestId ?? string.Empty;
            }
            if (string.IsNullOrWhiteSpace(payerGuestId))
                throw new InvalidOperationException("The lead payer needs an existing guest or complete new guest details.");
            party.PayerGuestId = payerGuestId;

            var ctx = await GetSecureContextAsync("reservation-party:create", "frontdesk:all");
            var created = await _repo.CreateReservationPartyAsync(party, reservations, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = new { party = created.Party, reservations = created.Reservations } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetReservationPartyAsync(string partyId)
    {
        try
        {
            var party = await _repo.GetReservationPartyAsync(partyId);
            if (party == null) return JsonSerializer.Serialize(new { success = false, error = "Reservation party not found" }, _jsonOptions);
            return JsonSerializer.Serialize(new { success = true, data = new { party, reservations = party.Reservations } }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> AddReservationPartyMemberAsync(string partyId, string dataJson)
    {
        try
        {
            using var doc = JsonDocument.Parse(dataJson);
            var root = doc.RootElement;
            var party = await _repo.GetReservationPartyAsync(partyId) ?? throw new InvalidOperationException("Reservation party not found");
            var reservation = new LocalReservation
            {
                Id = root.TryGetProperty("reservationId", out var reservationId) && reservationId.ValueKind == JsonValueKind.String ? reservationId.GetString() ?? Guid.NewGuid().ToString() : Guid.NewGuid().ToString(),
                PropertyId = party.PropertyId, GuestId = root.GetProperty("guestId").GetString(), RoomId = root.GetProperty("roomId").GetString(), RoomTypeId = root.GetProperty("roomTypeId").GetString(), Status = "CONFIRMED", Source = "WALK_IN", Adults = 1, Children = 0,
                CheckInDate = ParseBusinessDateOnly(root.GetProperty("checkIn").GetString() ?? string.Empty), CheckOutDate = ParseBusinessDateOnly(root.GetProperty("checkOut").GetString() ?? string.Empty),
            };
            reservation.Rooms.Add(new LocalReservationRoom { ReservationId = reservation.Id, RoomId = reservation.RoomId, RoomTypeId = reservation.RoomTypeId ?? string.Empty, CheckInDate = reservation.CheckInDate, CheckOutDate = reservation.CheckOutDate, Status = "ACTIVE", DiscountType = root.TryGetProperty("adjustmentType", out var kind) && kind.GetString() == "DISCOUNT_PERCENTAGE" ? "PERCENTAGE" : root.TryGetProperty("adjustmentType", out var fixedKind) && fixedKind.GetString() == "DISCOUNT_FIXED" ? "FIXED_AMOUNT" : null, DiscountAmount = root.TryGetProperty("adjustmentType", out var amountKind) && amountKind.GetString() == "DISCOUNT_FIXED" && root.TryGetProperty("adjustmentValue", out var amount) && amount.TryGetDecimal(out var fixedAmount) ? fixedAmount : null, DiscountPercent = root.TryGetProperty("adjustmentType", out var percentKind) && percentKind.GetString() == "DISCOUNT_PERCENTAGE" && root.TryGetProperty("adjustmentValue", out var percent) && percent.TryGetDecimal(out var percentValue) ? percentValue : null, DiscountReason = root.TryGetProperty("adjustmentReason", out var reason) ? reason.GetString() : null, DiscountApprovingManagerId = root.TryGetProperty("acknowledgedByStaffId", out var approver) ? approver.GetString() : null });
            var ctx = await GetSecureContextAsync("reservation-party:add-member", "frontdesk:all");
            var created = await _repo.AddReservationPartyMemberAsync(party, reservation, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = created }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> CreateReservationAsync(string dataJson)
    {
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(dataJson);
            var root = doc.RootElement;
            
            var res = new LodgeCore.Desktop.Data.Entities.LocalReservation();
            res.Id = Guid.NewGuid().ToString();
            res.PropertyId = root.GetProperty("propertyId").GetString() ?? "";
            
            if (root.TryGetProperty("isNewGuest", out var isNewGuest) && isNewGuest.GetBoolean()) {
                var guestDetails = root.GetProperty("guestDetails");
                var newGuest = new LodgeCore.Desktop.Data.Entities.LocalGuest {
                    Id = Guid.NewGuid().ToString(),
                    OrganizationId = "",
                    PropertyId = res.PropertyId,
                    FirstName = guestDetails.GetProperty("firstName").GetString() ?? "",
                    LastName = guestDetails.GetProperty("lastName").GetString() ?? "",
                    Email = guestDetails.TryGetProperty("email", out var email) ? email.GetString() : null,
                    Phone = guestDetails.TryGetProperty("phone", out var phone) ? phone.GetString() : null,
                    Gender = guestDetails.TryGetProperty("gender", out var gender) ? gender.GetString() : null,
                };
                res.GuestId = newGuest.Id;
                res.Guest = newGuest;
            } else {
                res.GuestId = root.GetProperty("guestId").GetString() ?? "";
            }
            
            res.RoomId = root.TryGetProperty("roomId", out var rId) ? rId.GetString() : null;
            if (string.IsNullOrEmpty(res.RoomId)) res.RoomId = null;

            res.RoomNumber = root.TryGetProperty("roomNumber", out var rNum) ? rNum.GetString() : null;
            if (string.IsNullOrEmpty(res.RoomNumber)) res.RoomNumber = null;

            res.RoomTypeId = root.TryGetProperty("roomTypeId", out var rtId) ? rtId.GetString() : null;
            if (string.IsNullOrEmpty(res.RoomTypeId)) res.RoomTypeId = null;

            // Corporate bookings must retain their account identity before they
            // enter the local repository. The repository uses this value to
            // select the corporate rate, shared city-ledger folio, and outbox
            // payload. Accept both API camelCase and desktop/PascalCase names
            // because this boundary is also used by older desktop clients.
            if (root.TryGetProperty("corporateAccountId", out var corporateAccountId) ||
                root.TryGetProperty("CorporateAccountId", out corporateAccountId))
            {
                res.CorporateAccountId = corporateAccountId.ValueKind == System.Text.Json.JsonValueKind.String
                    ? corporateAccountId.GetString()
                    : null;
            }
            if (string.IsNullOrWhiteSpace(res.CorporateAccountId)) res.CorporateAccountId = null;

            if (res.CorporateAccountId != null)
            {
                var terminalStatus = await _terminalBootstrap.GetTerminalStatusAsync();
                using var terminalDocument = JsonDocument.Parse(JsonSerializer.Serialize(terminalStatus));
                var modulesEnabled = terminalDocument.RootElement.TryGetProperty("enabledModules", out var enabledModules)
                    && enabledModules.ValueKind == JsonValueKind.Array
                    && enabledModules.EnumerateArray().Any(module =>
                        string.Equals(module.GetString(), "MODULE_OPERATIONS", StringComparison.OrdinalIgnoreCase));
                if (!modulesEnabled)
                    throw new InvalidOperationException("Corporate Client reservations require an active Operations entitlement.");
            }

            if (root.TryGetProperty("companyId", out var companyId) ||
                root.TryGetProperty("CompanyId", out companyId))
            {
                res.CompanyId = companyId.ValueKind == System.Text.Json.JsonValueKind.String
                    ? companyId.GetString()
                    : null;
            }

            if (root.TryGetProperty("source", out var source) ||
                root.TryGetProperty("Source", out source))
            {
                res.Source = source.ValueKind == System.Text.Json.JsonValueKind.String
                    ? source.GetString()
                    : null;
            }
            if (res.CorporateAccountId != null)
                res.Source = "CORPORATE";
            else if (string.IsNullOrWhiteSpace(res.Source))
                res.Source = "WALK_IN";

            res.SpecialRequests = root.TryGetProperty("specialRequests", out var sr) ? sr.GetString() : null;

            var isWalkIn = root.TryGetProperty("isWalkIn", out var walkInProp)
                && walkInProp.ValueKind == System.Text.Json.JsonValueKind.True;

            var checkInRaw = root.TryGetProperty("checkIn", out var ciProp) && ciProp.ValueKind == System.Text.Json.JsonValueKind.String
                ? ciProp.GetString()
                : null;
            var checkOutRaw = root.TryGetProperty("checkOut", out var coProp) && coProp.ValueKind == System.Text.Json.JsonValueKind.String
                ? coProp.GetString()
                : null;

            if (!string.IsNullOrWhiteSpace(checkInRaw))
            {
                res.CheckInDate = ParseBusinessDateOnly(checkInRaw);
            }
            if (!string.IsNullOrWhiteSpace(checkOutRaw))
            {
                res.CheckOutDate = ParseBusinessDateOnly(checkOutRaw);
            }
            
            if (root.TryGetProperty("adults", out var ad)) {
                if (ad.ValueKind == System.Text.Json.JsonValueKind.String && int.TryParse(ad.GetString(), out var adVal)) res.Adults = adVal;
                else if (ad.ValueKind == System.Text.Json.JsonValueKind.Number) res.Adults = ad.GetInt32();
            }

            if (root.TryGetProperty("children", out var ch)) {
                if (ch.ValueKind == System.Text.Json.JsonValueKind.String && int.TryParse(ch.GetString(), out var chVal)) res.Children = chVal;
                else if (ch.ValueKind == System.Text.Json.JsonValueKind.Number) res.Children = ch.GetInt32();
            }

            if (root.TryGetProperty("depositRequired", out var dr)) {
                if (dr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(dr.GetString(), out var drVal)) res.DepositRequired = drVal;
                else if (dr.ValueKind == System.Text.Json.JsonValueKind.Number) res.DepositRequired = dr.GetDecimal();
            }

            if (root.TryGetProperty("depositPaid", out var dp)) {
                if (dp.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(dp.GetString(), out var dpVal)) res.DepositPaid = dpVal;
                else if (dp.ValueKind == System.Text.Json.JsonValueKind.Number) res.DepositPaid = dp.GetDecimal();
            }

            var reqStatus = root.TryGetProperty("status", out var st) ? st.GetString() : "CONFIRMED";
            var validStatuses = new[] { "PENDING", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED", "NO_SHOW" };
            res.Status = validStatuses.Contains(reqStatus) ? (reqStatus ?? "CONFIRMED") : "CONFIRMED";
            
            var room = res.Rooms.FirstOrDefault();
            if (room == null) {
                room = new LodgeCore.Desktop.Data.Entities.LocalReservationRoom {
                    Id = Guid.NewGuid().ToString(),
                    ReservationId = res.Id,
                    RoomId = res.RoomId,
                    RoomTypeId = res.RoomTypeId
                };
                res.Rooms.Add(room);
            }
            room.CheckInDate = res.CheckInDate;
            room.CheckOutDate = res.CheckOutDate;

            if (root.TryGetProperty("adjustmentType", out var adjTypeProp) && adjTypeProp.ValueKind != System.Text.Json.JsonValueKind.Null) {
                var adjType = adjTypeProp.GetString();
                if (!string.IsNullOrEmpty(adjType) && adjType != "NONE") {
                    if (adjType == "DISCOUNT_PERCENTAGE") {
                        room.DiscountType = "PERCENTAGE";
                        room.DiscountPercent = root.TryGetProperty("adjustmentValue", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number ? v.GetDecimal() : 0;
                    } else if (adjType == "DISCOUNT_FIXED") {
                        room.DiscountType = "FIXED_AMOUNT";
                        room.DiscountAmount = root.TryGetProperty("adjustmentValue", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number ? v.GetDecimal() : 0;
                    } else if (adjType == "COMP_FULL" || adjType == "COMP_PARTIAL") {
                        room.DiscountType = "COMPLIMENTARY";
                        // Full complimentary covers the entire stay. Do not
                        // represent it as a single-night amount on the local
                        // record, or multi-night check-in may expose bypass.
                        room.DiscountAmount = adjType == "COMP_FULL"
                            ? 0
                            : root.TryGetProperty("adjustmentValue", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number ? v.GetDecimal() : 0;
                    }
                    
                    room.DiscountReason = root.TryGetProperty("adjustmentReason", out var reason) ? reason.GetString() : null;
                    room.DiscountApprovingManagerId = root.TryGetProperty("acknowledgedByStaffId", out var ack) ? ack.GetString() : null;
                }
            }

            res.ConcessionBeneficiaryType = root.TryGetProperty("compBeneficiaryType", out var beneficiaryType)
                ? beneficiaryType.GetString() : "GUEST";
            res.ConcessionBeneficiaryStaffId = root.TryGetProperty("compBeneficiaryStaffId", out var beneficiaryStaffId)
                ? beneficiaryStaffId.GetString() : null;
            res.ConcessionAcknowledgedByStaffId = root.TryGetProperty("acknowledgedByStaffId", out var acknowledgedByStaffId)
                ? acknowledgedByStaffId.GetString() : null;
            res.ConcessionSettlementType = root.TryGetProperty("compSettlementType", out var settlementType)
                ? settlementType.GetString() : "DUTY_MANAGER";

            
            var ctx = await GetSecureContextAsync("reservation:create", "frontdesk:all");
            var created = await _repo.CreateReservationAsync(res, ctx.UserId, ctx.DeviceId, isWalkIn);
            return JsonSerializer.Serialize(new { success = true, data = new { id = created.Id } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    private static DateTime ParseBusinessDateOnly(string raw)
    {
        var trimmed = raw.Trim();
        if (trimmed.Length >= 10 && DateTime.TryParseExact(
                trimmed.Substring(0, 10),
                "yyyy-MM-dd",
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None,
                out var dateOnly))
        {
            return DateTime.SpecifyKind(dateOnly.Date, DateTimeKind.Utc);
        }
        var parsed = DateTime.Parse(
            trimmed,
            System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal);
        return DateTime.SpecifyKind(parsed.Date, DateTimeKind.Utc);
    }
    public async Task<string> GetRoomsAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetRoomsAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data = data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetActiveReservationByRoomAsync(string roomId)
    {
        try
        {
            var data = await _repo.GetActiveReservationByRoomAsync(roomId);
            return JsonSerializer.Serialize(new { success = true, data = data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateRoomStatusAsync(string roomId, string newStatus, string source)
    {
        try
        {
            var data = await _repo.UpdateRoomStatusAsync(roomId, newStatus, source);
            return JsonSerializer.Serialize(new { success = true, data = data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetAvailableRoomsAsync(string propertyId, string roomTypeId, string checkIn, string checkOut)
    {
        try
        {
            var ci = DateTime.Parse(checkIn);
            var co = DateTime.Parse(checkOut);
            var data = await _repo.GetAvailableRoomsAsync(propertyId, roomTypeId, ci, co);
            var types = await _repo.GetRoomTypesAsync(propertyId);
            var mapped = data.Select(r => new {
                id = r.Id,
                propertyId = r.PropertyId,
                number = r.Number,
                status = r.Status,
                housekeepingStatus = r.Status,
                floor = new { number = r.FloorName },
                roomType = types.FirstOrDefault(rt => rt.Id == r.RoomTypeId) != null 
                           ? new { name = types.First(rt => rt.Id == r.RoomTypeId).Name, code = types.First(rt => rt.Id == r.RoomTypeId).Name, baseRate = types.First(rt => rt.Id == r.RoomTypeId).BasePrice, currency = types.First(rt => rt.Id == r.RoomTypeId).Currency }
                           : new { name = "Unknown", code = "UNK", baseRate = 0m, currency = "NGN" }
            });
            return JsonSerializer.Serialize(new { success = true, data = mapped }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> ExtendStayAsync(string reservationId, string newCheckOutDate)
    {
        try
        {
            if (!DateTime.TryParse(newCheckOutDate, out var newCheckOut))
                return JsonSerializer.Serialize(new { success = false, error = "Invalid date" }, _jsonOptions);

            var ctx = await GetSecureContextAsync();
            var success = await _repo.ExtendStayAsync(reservationId, newCheckOut, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RecordKeycardEncodingAsync(string reservationId, string roomId, string? encodeData)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var success = await _repo.RecordKeycardEncodingAsync(reservationId, roomId, ctx.UserId, ctx.DeviceId, encodeData);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PreviewExtendStayAsync(string reservationId, string newCheckOutDate)
    {
        try
        {
            if (!DateTime.TryParse(newCheckOutDate, out var newCheckOut))
                return JsonSerializer.Serialize(new { success = false, error = "Invalid date" }, _jsonOptions);

            var data = await _repo.PreviewExtendStayAsync(reservationId, newCheckOut);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> EditReservationAsync(string dataJson)
    {
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(dataJson);
            var root = doc.RootElement;

            var reservationId = root.GetProperty("reservationId").GetString() ?? throw new Exception("reservationId is required");

            var patch = new LodgeCore.Desktop.Data.Entities.LocalReservationPatch
            {
                GuestId        = root.TryGetProperty("guestId",        out var gId)  ? gId.GetString()  : null,
                CheckIn        = root.TryGetProperty("checkIn",        out var ci) && ci.GetString() != null  ? DateTime.Parse(ci.GetString()!) : (DateTime?)null,
                CheckOut       = root.TryGetProperty("checkOut",       out var co) && co.GetString() != null  ? DateTime.Parse(co.GetString()!) : (DateTime?)null,
                RoomId         = root.TryGetProperty("roomId",         out var rmId) ? rmId.GetString() : null,
                RoomTypeId     = root.TryGetProperty("roomTypeId",     out var rtId) ? rtId.GetString() : null,
                Adults         = root.TryGetProperty("adults",         out var ad)   ? ad.GetInt32()    : (int?)null,
                Children       = root.TryGetProperty("children",       out var ch)   ? ch.GetInt32()    : (int?)null,
                SpecialRequests = root.TryGetProperty("specialRequests", out var sp) ? sp.GetString()   : null,
            };

            var ctx = await GetSecureContextAsync();
            var success = await _repo.EditReservationAsync(reservationId, patch, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ReassignRoomAsync(string dataJson)
    {
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(dataJson);
            var root = doc.RootElement;
            var reservationId = root.GetProperty("reservationId").GetString() ?? throw new Exception("reservationId is required");
            var roomId = root.GetProperty("roomId").GetString() ?? throw new Exception("roomId is required");
            var roomTypeId = root.TryGetProperty("roomTypeId", out var rtId) ? rtId.GetString() : null;

            var ctx = await GetSecureContextAsync();
            var success = await _repo.ReassignRoomAsync(reservationId, roomId, roomTypeId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GetFolioAsync(string folioId)
    {
        try
        {
            var data = await _repo.GetFolioAsync(folioId);
            if (data == null) 
                return JsonSerializer.Serialize(new { success = false, error = "Folio not found" }, _jsonOptions);

            var resultObj = new Dictionary<string, object>
            {
                { "id", data.Id },
                { "propertyId", data.PropertyId },
                { "reservationId", data.ReservationId },
                { "reservation", data.Reservation! },
                { "type", data.Type },
                { "status", data.Status },
                { "totalCharges", data.TotalCharges },
                { "totalPayments", data.TotalPayments },
                // Keep the signed balance. Positive means debt; negative means
                // a guest credit. Clamping here made credits look like a zero
                // balance and caused checkout/folio screens to disagree.
                { "balance", data.CheckoutBalance },
                { "outstandingBalance", data.OutstandingBalance },
                { "creditBalance", data.CreditBalance },
                { "availableCredit", data.AvailableCredit },
                { "createdAt", data.CreatedAt },
                { "updatedAt", data.UpdatedAt },
                { "version", data.Version }
            };

            if (!string.IsNullOrEmpty(data.TransactionsJson))
            {
                try
                {
                    using var doc = JsonDocument.Parse(data.TransactionsJson);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    {
                        if (doc.RootElement.TryGetProperty("items", out var items))
                            resultObj["items"] = items.Clone();
                        else
                            resultObj["items"] = new JsonArray();

                        if (doc.RootElement.TryGetProperty("payments", out var payments))
                            resultObj["payments"] = payments.Clone();
                        else
                            resultObj["payments"] = new JsonArray();
                    }
                    else if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        resultObj["items"] = doc.RootElement.Clone();
                        resultObj["payments"] = new JsonArray();
                    }
                }
                catch (Exception ex)
                {
                    System.Diagnostics.Debug.WriteLine($"Failed to parse folio transactions: {ex.Message}");
                    resultObj["items"] = new JsonArray();
                    resultObj["payments"] = new JsonArray();
                }
            }
            else
            {
                resultObj["items"] = new JsonArray();
                resultObj["payments"] = new JsonArray();
            }

            return JsonSerializer.Serialize(new { success = true, data = resultObj }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GetHousekeepingTasksAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetHousekeepingTasksAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GetMaintenanceTicketsAsync(string propertyId)
    {
        try
        {
            var data = await _repo.GetMaintenanceTicketsAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> CreateMaintenanceTicketAsync(string dataJson)
    {
        try
        {
            var session = await _authManager.GetSessionAsync();
            if (session == null) throw new Exception("Unauthorized");
            var deviceId = await _authManager.GetOrCreateDeviceIdAsync();

            var data = JsonSerializer.Deserialize<LodgeCore.Desktop.Data.Entities.LocalMaintenanceTicket>(dataJson, _jsonOptions);
            if (data == null) throw new Exception("Invalid data");
            
            data.PropertyId = session.PropertyId;

            var result = await _repo.CreateMaintenanceTicketAsync(data, session.UserId, deviceId);
            return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GenerateReceiptAsync(string folioId)
    {
        try
        {
            var data = await _repo.GetFolioAsync(folioId);
            if (data == null) throw new Exception("Folio not found");
            
            // Optionally print receipt via EscPosService if needed
            // await _escPos.PrintReceiptAsync(data);
            
            return JsonSerializer.Serialize(new { success = true, data = data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    /// <summary>
    /// Returns in-house (CHECKED_IN) guests for the property, filtered by
    /// name or room number. Used by the POS cashier's guest-search panel
    /// when selecting a room charge recipient.
    /// </summary>
    public async Task<string> GetInHouseGuestsAsync(string query)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var data = await _repo.GetInHouseGuestsAsync(ctx.PropertyId, query);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetBreakfastEntitlementAsync(string reservationId, string roomNumber)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var result = await _repo.GetBreakfastEntitlementAsync(reservationId, roomNumber);
            return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetBreakfastEntitlementsAsync()
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var result = await _repo.GetBreakfastEntitlementsAsync(ctx.PropertyId);
            return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RedeemBreakfastAsync(string payloadJson)
    {
        try
        {
            // Breakfast redemption is a Restaurant POS operation. Use the
            // provisioned system permission used by normal POS operators;
            // GetSecureContextAsync still accepts pos:all/frontdesk:all for
            // elevated roles.
            var ctx = await GetSecureContextAsync("ACCESS_POS");
            var posContext = await _sessionManager.GetActiveContextAsync();
            using var doc = JsonDocument.Parse(payloadJson);
            var root = doc.RootElement;
            var redemptionOutletId = ctx.OutletId;
            if (string.IsNullOrWhiteSpace(redemptionOutletId) && !string.IsNullOrWhiteSpace(posContext.SessionId))
            {
                var attachedSession = await _repo.GetSessionContextAsync(posContext.SessionId);
                redemptionOutletId = attachedSession?.OutletId;
            }
            if (string.IsNullOrWhiteSpace(redemptionOutletId))
            {
                var terminal = await _repo.GetTerminalAsync(posContext.DeviceId);
                redemptionOutletId = terminal?.OutletId;
            }

            var result = await _repo.RedeemBreakfastAsync(posContext.PropertyId, root.GetProperty("reservationId").GetString() ?? "", root.GetProperty("roomNumber").GetString() ?? "", root.GetProperty("coversRedeemed").GetInt32(), root.TryGetProperty("menuItemId", out var itemId) ? itemId.GetString() : null, root.GetProperty("menuItemName").GetString() ?? "", root.GetProperty("operationId").GetString() ?? "", ctx.DeviceId, redemptionOutletId ?? "", posContext.SessionId, ctx.UserId);
            return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> PrintBreakfastEntitlementsAsync(string printDataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var data = JsonSerializer.Deserialize<BreakfastEntitlementPrintData>(
                printDataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (data == null || data.Rows.Count == 0)
                return JsonSerializer.Serialize(new { success = false, error = "There are no breakfast entitlements to print." }, _jsonOptions);

            data.OperatorName ??= ctx.UserId;
            var result = await _escPos.PrintBreakfastEntitlementsAsync(data, ctx.OutletId);
            return JsonSerializer.Serialize(new { success = result.success, error = result.error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetPosProductsAsync(string propertyId, string outletId = "")
    {
        try
        {
            var data = await _repo.GetPosProductsAsync(propertyId, outletId);
            foreach (var product in data)
            {
                if (string.IsNullOrWhiteSpace(product.Image) || !File.Exists(product.Image)) continue;
                try
                {
                    var bytes = await File.ReadAllBytesAsync(product.Image);
                    if (bytes.Length == 0 || bytes.Length > 10 * 1024 * 1024) continue;
                    var extension = Path.GetExtension(product.Image).ToLowerInvariant();
                    var mime = extension switch
                    {
                        ".jpg" or ".jpeg" => "image/jpeg",
                        ".png" => "image/png",
                        ".webp" => "image/webp",
                        _ => "application/octet-stream"
                    };
                    product.OfflineImage = $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
                }
                catch (IOException)
                {
                    // The product still returns normally and the POS icon fallback is used.
                }
            }
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetCategoriesAsync(string propertyId, string outletId = "")
    {
        try
        {
            var data = await _repo.GetCategoriesAsync(propertyId, outletId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetFloorPlansAsync(string outletId)
    {
        try
        {
            var data = await _repo.GetFloorPlansAsync(outletId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetTablesAsync(string floorPlanId)
    {
        try
        {
            var data = await _repo.GetTablesAsync(floorPlanId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> TransferOrderToTableAsync(string orderId, string targetTableId)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var data = await _repo.TransferOrderToTableAsync(orderId, targetTableId, ctx.StaffId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> MergeOpenOrdersAsync(string sourceOrderId, string targetOrderId)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var data = await _repo.MergeOpenOrdersAsync(sourceOrderId, targetOrderId, ctx.StaffId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        }
        catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> CreatePosOrderAsync(string dataJson)
    {
        try
        {
            var order = JsonSerializer.Deserialize<LodgeCore.Desktop.Data.Entities.LocalPosOrder>(dataJson, _jsonOptions);
            if (order == null) throw new Exception("Invalid order data");
            
            var posCtx = await _sessionManager.GetActiveContextAsync();
            
            // Security: Enforce identity source of truth
            order.PropertyId = posCtx.PropertyId;
            order.OutletId = posCtx.OutletId;
            order.SessionId = posCtx.SessionId;
            order.ServerStaffId = posCtx.StaffId;
            order.CreatedBy = posCtx.StaffId;

            var res = await _repo.CreatePosOrderAsync(order, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreatePoolEntryAsync(string dataJson)
    {
        try
        {
            var entry = JsonSerializer.Deserialize<LocalPoolEntry>(dataJson, _jsonOptions)
                ?? throw new InvalidOperationException("Invalid pool admission data");
            var posCtx = await _sessionManager.GetActiveContextAsync();
            entry.PropertyId = posCtx.PropertyId;
            var capacity = JsonNode.Parse(dataJson)?["facilityCapacity"]?.GetValue<int>() ?? 0;
            var result = await _repo.CreatePoolEntryAsync(entry, posCtx.StaffId, posCtx.DeviceId, posCtx.SessionId, capacity);
            return JsonSerializer.Serialize(new { success = true, data = result }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdatePoolEntryStatusAsync(string entryId, string status)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var result = await _repo.UpdatePoolEntryStatusAsync(entryId, status, posCtx.StaffId, posCtx.DeviceId, posCtx.SessionId);
            return JsonSerializer.Serialize(new { success = result != null, data = result }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreatePoolSaleAsync(string dataJson)
    {
        try
        {
            var order = JsonSerializer.Deserialize<LocalPosOrder>(dataJson, _jsonOptions)
                ?? throw new InvalidOperationException("Invalid pool sale data");
            var posCtx = await _sessionManager.GetActiveContextAsync();
            order.PropertyId = posCtx.PropertyId;
            order.OutletId = string.IsNullOrWhiteSpace(order.OutletId) ? posCtx.OutletId : order.OutletId;
            order.SessionId = posCtx.SessionId;
            order.ServerStaffId = posCtx.StaffId;
            order.CreatedBy = posCtx.StaffId;
            var result = await _repo.CreatePoolSaleAsync(order, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = new { orderId = result.Id, order = result } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetPoolEntriesAsync(string propertyId, string? status = null)
    {
        try
        {
            var entries = await _repo.GetPoolEntriesAsync(propertyId, status);
            return JsonSerializer.Serialize(new { success = true, data = entries }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetPoolSnapshotAsync(string propertyId)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(propertyId))
            {
                var context = await _sessionManager.GetActiveContextAsync();
                propertyId = context.PropertyId;
            }
            var snapshot = await _repo.GetPoolSnapshotAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data = snapshot }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SearchPoolGuestsAsync(string query)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var guests = await _repo.SearchPoolGuestsAsync(ctx.PropertyId, query);
            return JsonSerializer.Serialize(new { success = true, data = new { guestMatches = guests } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ApplyPoolOperationAsync(string action, string dataJson)
    {
        try
        {
            var data = JsonNode.Parse(dataJson) as JsonObject ?? new JsonObject();
            var ctx = await _sessionManager.GetActiveContextAsync();
            var snapshot = await _repo.ApplyPoolOperationAsync(ctx.PropertyId, action, data, ctx.StaffId, ctx.DeviceId, ctx.SessionId);
            return JsonSerializer.Serialize(new { success = true, data = snapshot }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SplitCheckAsync(string orderId, List<string> itemIds)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            var res = await _repo.SplitCheckAsync(orderId, itemIds, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UndoSplitCheckAsync(string orderId)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            var res = await _repo.UndoSplitCheckAsync(orderId, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetWaiterTicketsAsync(string outletId, string operatorToken, string sessionId)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            
            // Fetch tickets using context session ID and staff ID to ensure secure scoping
            var tickets = await _repo.GetWaiterTicketsAsync(outletId, posCtx.StaffId, posCtx.SessionId);
            return JsonSerializer.Serialize(new { success = true, data = tickets }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> FireKotAsync(string orderId, List<string> itemIds)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            var res = await _repo.FireKotAsync(orderId, itemIds, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> FireItemsAsync(string orderId, string itemsJson)
    {
        try
        {
            var items = JsonSerializer.Deserialize<List<LodgeCore.Desktop.Data.Entities.LocalPosOrderItem>>(itemsJson);
            if (items == null || !items.Any()) throw new Exception("No items to fire");

            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            var (order, kots) = await _repo.FireItemsAsync(orderId, items, posCtx.StaffId, posCtx.DeviceId);
            var waiter = await _repo.GetStaffByIdAsync(order.ServerStaffId ?? posCtx.StaffId);
            var waiterName = waiter == null ? "Unknown waiter" : $"{waiter.FirstName} {waiter.LastName}".Trim();
            var printableBatches = kots.Select(kot =>
            {
                var itemIds = JsonSerializer.Deserialize<List<string>>(kot.ItemIdsJson) ?? new List<string>();
                return new
                {
                    kotNumber = kot.KotNumber,
                    orderNumber = kot.OrderNumber,
                    tableNumber = kot.TableNumber,
                    serverName = waiterName,
                    outletName = "",
                    station = kot.ProductionStation,
                    orderType = order.OrderType,
                    isIncremental = true,
                    firedAt = kot.FiredAt ?? kot.CreatedAt,
                    items = order.Items.Where(i => itemIds.Contains(i.Id)).Select(i => new
                    {
                        name = i.ProductName,
                        quantity = i.Quantity,
                        course = i.Course,
                        notes = (string?)null,
                        modifiers = i.Modifiers.Select(m => m.Name).ToList()
                    }).ToList()
                };
            }).ToList();
            
            return JsonSerializer.Serialize(new { 
                success = true, 
                data = new {
                    order = order,
                    newBatches = printableBatches
                }
            }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetActiveOrdersAsync(string filter, string? callerSessionId = null, int page = 1, int pageSize = 50)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            // Prefer the session ID the React layer already knows about (e.g.
            // from localStorage after a shift start) over the one persisted in
            // the operator context, which may still be empty string if the
            // AttachSession IPC hasn't fired yet in the current desktop session.
            var effectiveSessionId = !string.IsNullOrWhiteSpace(callerSessionId)
                ? callerSessionId
                : posCtx.SessionId;
            var result = await _repo.GetActiveOrdersAsync(effectiveSessionId, filter, posCtx.StaffId, page, pageSize);
            return JsonSerializer.Serialize(new { success = true, data = result.Orders, hasMore = result.HasMore, total = result.Total }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetPendingRoomServiceOrderSummaryAsync(string propertyId)
    {
        try
        {
            var summary = await _repo.GetPendingRoomServiceOrderSummaryAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data = summary }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RequestItemModificationAsync(string payloadJson)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var res = await _repo.RequestItemModificationAsync(payloadJson, posCtx.StaffId, posCtx.DeviceId, posCtx.SessionId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RequestDiscountAsync(string payloadJson)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var res = await _repo.RequestDiscountAsync(payloadJson, posCtx.StaffId, posCtx.DeviceId, posCtx.SessionId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RequestComplimentaryAsync(string payloadJson)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var res = await _repo.RequestComplimentaryAsync(payloadJson, posCtx.StaffId, posCtx.DeviceId, posCtx.SessionId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateOrderStatusAsync(string orderId, string status, string reason)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            var res = await _repo.UpdateOrderStatusAsync(orderId, status, reason, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> AcknowledgeRoomServiceOrderAsync(string orderId)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var res = await _repo.AcknowledgeRoomServiceOrderAsync(orderId, posCtx.SessionId, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RejectRoomServiceOrderAsync(string orderId, string reason)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var res = await _repo.RejectRoomServiceOrderAsync(
                orderId, reason, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PayOrderAsync(string orderId, string paymentDataJson)
    {
        try
        {
            var paymentData = JsonSerializer.Deserialize<Dictionary<string, object>>(paymentDataJson);
            if (paymentData == null) throw new Exception("Invalid payment data");

            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            var property = await _repo.GetPropertyAsync(posCtx.PropertyId);
            string fallbackCurrency = property?.Currency ?? "NGN";

            string method = paymentData.ContainsKey("method") ? paymentData["method"]?.ToString() ?? "CASH" : "CASH";
            decimal amount = paymentData.ContainsKey("amount") ? decimal.Parse(paymentData["amount"]?.ToString() ?? "0") : 0;
            string currency = paymentData.ContainsKey("currency") ? paymentData["currency"]?.ToString() ?? fallbackCurrency : fallbackCurrency;
            string? checkId = paymentData.ContainsKey("checkId") ? paymentData["checkId"]?.ToString() : null;
            string? supervisorPin = paymentData.ContainsKey("supervisorPin") ? paymentData["supervisorPin"]?.ToString() : null;
            string? reference = paymentData.ContainsKey("reference") ? paymentData["reference"]?.ToString() : null;
            string? complimentaryJson = null;
            if (paymentData.TryGetValue("complimentary", out var complimentaryValue) && complimentaryValue is JsonElement complimentaryElement)
                complimentaryJson = complimentaryElement.GetRawText();

            // Folio / reservation passed from the POS checkout state for ROOM_CHARGE / COMPLIMENTARY
            string? folioId = paymentData.ContainsKey("folioId") ? paymentData["folioId"]?.ToString() : null;
            string? reservationId = paymentData.ContainsKey("reservationId") ? paymentData["reservationId"]?.ToString() : null;
            int covers = 1;
            if (paymentData.ContainsKey("breakfastRedemption") && paymentData["breakfastRedemption"] is JsonElement redElement)
            {
                if (redElement.TryGetProperty("coversRedeemed", out var covProp))
                    covers = covProp.GetInt32();
                if (string.IsNullOrEmpty(reservationId) && redElement.TryGetProperty("reservationId", out var resProp))
                    reservationId = resProp.GetString();
            }

            // Room charges are regular offline POS payments. The folio is still
            // required and validated below, but no manager approval is needed.
            string? authorizerId = null;
            if (string.Equals(method, "ROOM_CHARGE", StringComparison.OrdinalIgnoreCase))
            {
                if (string.IsNullOrEmpty(folioId))
                    return JsonSerializer.Serialize(new
                    {
                        success = false,
                        error = "A guest folio must be selected before posting a room charge."
                    }, _jsonOptions);

            }
            else if (!string.IsNullOrWhiteSpace(supervisorPin))
            {
                // Non-ROOM_CHARGE payments may carry a supervisorPin for stock override
                var authorizer = await _repo.ValidateSupervisorPinAsync(supervisorPin, posCtx.PropertyId);
                if (authorizer == null) throw new UnauthorizedAccessException("Invalid manager PIN");
                authorizerId = authorizer.Id;
            }
            // ─────────────────────────────────────────────────────────────────────────

            // AUTHORIZATION CHECK
            if (string.IsNullOrEmpty(posCtx.SessionId))
            {
                var outlet = await _repo.GetOutletAsync(posCtx.OutletId ?? string.Empty);
                var effectiveBankingModel = outlet?.BankingModel ?? property?.BankingModel ?? PosConstants.BankingModels.CentralCashier;
                if (property != null)
                {
                    if (effectiveBankingModel == PosConstants.BankingModels.CentralCashier) {
                        return JsonSerializer.Serialize(new { success = false, error = "Waiters cannot process payments. Please direct the guest to the Cashier." }, _jsonOptions);
                    } else if (effectiveBankingModel == PosConstants.BankingModels.ServerBanking) {
                        return JsonSerializer.Serialize(new { success = false, error = "No personal bank found. Please start your personal shift bank." }, _jsonOptions);
                    } else if (effectiveBankingModel == PosConstants.BankingModels.StationBanking) {
                        return JsonSerializer.Serialize(new { success = false, error = "No station bank found. Please ask the POS cashier to open this terminal bank." }, _jsonOptions);
                    }
                }
            }

            var res = await _repo.PayOrderAsync(
                orderId, method, amount, currency,
                checkId ?? "", posCtx.StaffId, posCtx.DeviceId,
                authorizerId,
                folioId: folioId,
                reservationId: reservationId,
                reference: reference,
                covers: covers,
                complimentaryJson: complimentaryJson);

            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetOrderAsync(string orderId)
    {
        try
        {
            var res = await _repo.GetOrderAsync(orderId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetReceiptAsync(string orderId)
    {
        try
        {
            var res = await _repo.GetReceiptAsync(orderId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetServerOrdersAsync(string range, string statusFilter, string? sessionId)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            string? targetSessionId = string.IsNullOrEmpty(sessionId) ? null : await ResolvePosSessionIdAsync(sessionId, ctx);
            var res = await _repo.GetServerOrdersAsync(ctx.StaffId, ctx.PropertyId, range, statusFilter, targetSessionId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetServerSalesAsync(string range, string? sessionId)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            string? targetSessionId = string.IsNullOrEmpty(sessionId) ? null : await ResolvePosSessionIdAsync(sessionId, ctx);
            var res = await _repo.GetServerSalesAsync(ctx.StaffId, ctx.PropertyId, range, targetSessionId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> OpenPosSessionAsync(string propertyId, string outletId, string bankType, string bankingModel, decimal openingBalance)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            // Session creation is always scoped to the provisioned trusted
            // context. Client payload values are only legacy hints.
            propertyId = posCtx.PropertyId;
            outletId = posCtx.OutletId ?? string.Empty;
            var property = await _repo.GetPropertyAsync(propertyId);
            if (property == null || string.IsNullOrWhiteSpace(outletId))
                throw new InvalidOperationException("This terminal has no valid POS outlet configuration.");
            var actualBankingModel = property?.BankingModel ?? "CENTRAL_CASHIER";
            var outlet = await _repo.GetOutletAsync(outletId);
            if (!string.IsNullOrWhiteSpace(outlet?.BankingModel))
            {
                actualBankingModel = outlet.BankingModel!;
            }
            var actualBankType = string.Equals(actualBankingModel, "SERVER_BANKING", StringComparison.OrdinalIgnoreCase)
                ? "SERVER"
                : string.Equals(actualBankingModel, "STATION_BANKING", StringComparison.OrdinalIgnoreCase)
                    ? "STATION"
                    : "CENTRAL";

            var openingStaff = await _repo.GetStaffByIdAsync(posCtx.StaffId);
            var openingRole = openingStaff?.Role ?? string.Empty;
            var normalizedOpeningRole = new string(openingRole
                .Where(char.IsLetter)
                .ToArray())
                .ToUpperInvariant();
            if (actualBankType != "SERVER"
                && (normalizedOpeningRole.Contains("GENERALCASHIER")
                    || normalizedOpeningRole.Contains("CENTRALCASHIER")))
            {
                throw new Exception("General Cashier cannot open the POS bank. A POS cashier must open it.");
            }

            // The client-provided banking model/bank type is only a legacy
            // hint. The property configuration is authoritative.
            var res = await _repo.OpenPosSessionAsync(
                propertyId,
                outletId,
                actualBankType,
                actualBankingModel,
                openingBalance,
                posCtx.StaffId,
                posCtx.DeviceId);
            await _sessionManager.AttachSessionAsync(res.Id);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ClosePosSessionAsync(string sessionId, decimal actualCash, decimal cashPaidOut)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var res = await _repo.SettleSessionAsync(sessionId, actualCash, ctx.UserId, null, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetPendingOrdersForSessionAsync(string sessionId)
    {
        try
        {
            var res = await _repo.GetPendingOrdersForSessionAsync(sessionId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> VoidWholeOrderAsync(string orderId, string reason, string supervisorPin, bool isBarOrder)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            string authorizerId;

            if (isBarOrder)
            {
                // Bar orders: waiter self-authorises — no supervisor PIN required
                authorizerId = posCtx.StaffId;
            }
            else
            {
                // Kitchen/mixed orders: validate supervisor PIN
                var authorizer = await _repo.ValidateSupervisorPinAsync(supervisorPin, posCtx.PropertyId);
                if (authorizer == null)
                    return JsonSerializer.Serialize(new { success = false, error = "Invalid supervisor PIN or unauthorized." }, _jsonOptions);
                authorizerId = authorizer.Id;
            }

            var res = await _repo.VoidWholeOrderAsync(
                orderId, reason, authorizerId,
                posCtx.StaffId, posCtx.DeviceId, requiresAuthorizer: !isBarOrder);

            return JsonSerializer.Serialize(new { success = true, data = new { id = res.Id, status = res.Status } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.InnerException?.InnerException?.Message ?? ex.InnerException?.Message ?? ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> AuthorizeVoidAsync(string orderId, string orderItemId, string reason, string supervisorPin)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            
            // SECURITY: C# handles authorization, bypassing any UI-level tampering
            var authorizer = await _repo.ValidateSupervisorPinAsync(supervisorPin, posCtx.PropertyId);
            if (authorizer == null)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid supervisor PIN or unauthorized." }, _jsonOptions);
            }

            var res = await _repo.AuthorizeVoidAsync(orderId, orderItemId, reason, authorizer.Id, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> RecordRefundAsync(string orderId, decimal amount, string method, string supervisorPin)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            await _repo.RebindOrderToOpenSessionAsync(orderId, posCtx.SessionId);
            
            // SECURITY: Refund authorization
            var authorizer = await _repo.ValidateSupervisorPinAsync(supervisorPin, posCtx.PropertyId);
            if (authorizer == null)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid supervisor PIN or unauthorized." }, _jsonOptions);
            }

            var res = await _repo.RecordRefundAsync(orderId, amount, method, authorizer.Id, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> AuthorizeCashMovementAsync(string propertyId, string sessionId, decimal amount, string type, string reasonCode, string? notes, string supervisorPin)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            
            // SECURITY: Cash movement authorization
            var authorizer = await _repo.ValidateSupervisorPinAsync(supervisorPin, propertyId);
            if (authorizer == null)
            {
                // Log failed attempt if needed, but definitely block
                return JsonSerializer.Serialize(new { success = false, error = "Invalid supervisor PIN or unauthorized." }, _jsonOptions);
            }

            var posCtx = await _sessionManager.GetActiveContextAsync();
            string targetSessionId = await ResolvePosSessionIdAsync(sessionId, posCtx);

            // Create movement
            var res = await _repo.RecordCashMovementAsync(propertyId, targetSessionId, amount, type, reasonCode, notes, null, authorizer.Id, supervisorPin, ctx.UserId, ctx.DeviceId);
            
            // Log authorization explicitly
            await _repo.LogAuthorizationAsync(propertyId, targetSessionId, ctx.UserId, authorizer.Id, type, reasonCode, res.OperationId, ctx.DeviceId);

            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> LogReceiptPrintAsync(string propertyId, string? orderId, string? sessionId, string type, string? reason, int printCount)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var posCtx = await _sessionManager.GetActiveContextAsync();
            string? targetSessionId = string.IsNullOrEmpty(sessionId) ? null : await ResolvePosSessionIdAsync(sessionId, posCtx);
            
            var res = await _repo.RecordReceiptPrintAsync(propertyId, orderId, targetSessionId, type, reason, printCount, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> KeepAliveAsync()
    {
        try
        {
            await _sessionManager.KeepAliveAsync();
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    private static readonly Dictionary<string, (int Attempts, DateTime LockoutEnd)> _pinFailures = new();

    public async Task<string> AuthenticateOperatorAsync(string staffId, string pin, string propertyId, string? sessionId, string? outletId, string? deviceId)
    {
        try
        {
            // We ignore propertyId and sessionId from React to ensure security
            var ctx = await _sessionManager.AuthenticateOperatorAsync(staffId, pin, sessionId);
            var staff = await _repo.GetStaffByIdAsync(staffId);
            if (staff == null) throw new Exception("Staff not found");

            var localTerminal = await _repo.GetLocalTerminalAsync();
            if (localTerminal != null)
            {
                propertyId = localTerminal.PropertyId;
                deviceId ??= localTerminal.Id;
                outletId ??= localTerminal.OutletId;
            }

            var property = await _repo.GetPropertyAsync(propertyId);
            var actualBankingModel = property?.BankingModel ?? "CENTRAL_CASHIER";

            string? posSessionId = null;
            if (!string.IsNullOrEmpty(ctx.SessionId))
            {
                var sessionObj = await _repo.GetSessionContextAsync(ctx.SessionId);
                if (sessionObj != null && string.Equals(sessionObj.Status, "OPEN", StringComparison.OrdinalIgnoreCase) && (string.IsNullOrEmpty(outletId) || sessionObj.OutletId == outletId))
                {
                    posSessionId = sessionObj.Id;
                    if (string.IsNullOrEmpty(outletId))
                        outletId = sessionObj.OutletId;
                }
            }

            bool requiresBank = false;
            string? bankOwner = null;

            if (string.IsNullOrEmpty(deviceId) || string.IsNullOrEmpty(outletId))
            {
                var terminal = await _repo.GetLocalTerminalAsync();
                if (terminal != null)
                {
                    deviceId = terminal.Id;
                    outletId = terminal.OutletId;
                }
            }

            var configuredOutlet = await _repo.GetOutletAsync(outletId ?? string.Empty);
            if (!string.IsNullOrWhiteSpace(configuredOutlet?.BankingModel))
            {
                actualBankingModel = configuredOutlet.BankingModel!;
            }

            var currentStaff = await _repo.GetStaffByIdAsync(staffId);
            var isGeneralCashier = currentStaff != null
                && ($"{currentStaff.Role}".Contains("GENERAL CASHIER", StringComparison.OrdinalIgnoreCase)
                    || $"{currentStaff.Role}".Contains("CENTRAL CASHIER", StringComparison.OrdinalIgnoreCase));
            if (actualBankingModel != "SERVER_BANKING" && isGeneralCashier)
            {
                throw new Exception("General Cashier cannot open the POS bank. A POS cashier must open it.");
            }

            // Central cashiers may explicitly continue the shared till after
            // PIN verification. Server-banking waiters never inherit another
            // waiter's shift; they must open their own approved shift.
            if (string.IsNullOrEmpty(posSessionId)
                && actualBankingModel == "CENTRAL_CASHIER"
                && !string.Equals(currentStaff?.Role, "WAITER", StringComparison.OrdinalIgnoreCase))
            {
                var centralSession = await _repo.GetActiveCentralBankAsync(propertyId, outletId ?? string.Empty);
                if (centralSession != null) posSessionId = centralSession.Id;
            }

            if (string.IsNullOrEmpty(posSessionId) && !string.IsNullOrEmpty(deviceId))
            {
                if (actualBankingModel == "SERVER_BANKING")
                {
                    var openSession = await _repo.GetActiveServerBankAsync(staff.Id, propertyId, outletId ?? string.Empty);
                    if (openSession != null)
                    {
                        posSessionId = openSession.Id;
                    }
                }
                else if (actualBankingModel == "STATION_BANKING")
                {
                    var stationSession = await _repo.GetActiveStationBankAsync(propertyId, outletId ?? string.Empty, deviceId);
                    if (stationSession != null) posSessionId = stationSession.Id;
                }
                else
                {
                    // CENTRAL_CASHIER — look up by outletId when available, else fall back to device
                    LodgeCore.Desktop.Data.Entities.LocalPosSession? openSession = null;
                    if (!string.IsNullOrEmpty(outletId))
                    {
                        openSession = await _repo.GetActiveCentralBankAsync(propertyId, outletId);
                    }
                    // If outletId was empty or no session found by outlet, try the device-scoped session
                    if (openSession == null && !string.IsNullOrEmpty(deviceId))
                    {
                        openSession = await _repo.GetActiveSessionForDeviceAsync(deviceId);
                    }

                    if (openSession != null)
                    {
                        posSessionId = openSession.Id;
                        // Back-fill outletId from the session so the rest of the method has it
                        if (string.IsNullOrEmpty(outletId))
                            outletId = openSession.OutletId;
                    }
                    else if (!string.IsNullOrEmpty(outletId))
                    {
                        // Only ask for a new bank when we definitely have an outlet but no open session
                        requiresBank = true;
                        bankOwner = "POS_CASHIER";
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(posSessionId))
            {
                var pendingStatus = await _repo.GetPendingPosShiftStatusAsync(
                    propertyId,
                    outletId ?? string.Empty,
                    actualBankingModel == "SERVER_BANKING" ? "SERVER" : actualBankingModel == "STATION_BANKING" ? "STATION" : "CENTRAL",
                    staffId,
                    deviceId);
                if (!string.IsNullOrWhiteSpace(pendingStatus))
                {
                    return JsonSerializer.Serialize(new
                    {
                        success = true,
                        data = new
                        {
                            operatorToken = ctx.OperatorTokenVersion,
                            staff,
                            permissions = new[] { staff.Role },
                            bankingModel = actualBankingModel,
                            shiftBlocked = true,
                            shiftBlockStatus = pendingStatus
                        }
                    }, _jsonOptions);
                }
            }

            // Login is the explicit operator choice after the restart/switch
            // screen. If synchronization/local state confirms that this
            // operator already owns an OPEN shift, resume that same shift;
            // do not ask the operator to open a duplicate shift.
            if (!string.IsNullOrWhiteSpace(posSessionId))
            {
                await _sessionManager.AttachSessionAsync(posSessionId);
            }

            // Return the OperatorTokenVersion as the secure token to React
            return JsonSerializer.Serialize(new { 
                success = true, 
                data = new { 
                    operatorToken = ctx.OperatorTokenVersion, 
                    staff, 
                    permissions = new[] { staff.Role },
                    bankingModel = actualBankingModel,
                    posSessionId,
                    operatorSession = posSessionId != null ? new { id = posSessionId, status = "OPEN" } : null,
                    requiresBank,
                    bankOwner
                } 
            }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> ValidateSupervisorPinAsync(string pin)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            var supervisor = await _repo.ValidateSupervisorPinAsync(pin, posCtx.PropertyId);
            
            if (supervisor == null)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid supervisor PIN or unauthorized." }, _jsonOptions);
            }
            
            return JsonSerializer.Serialize(new { success = true, data = new { staffId = supervisor.Id, name = $"{supervisor.FirstName} {supervisor.LastName}" } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetActiveStaffAsync(string propertyId, string? roleScope = null, string? outletId = null)
    {
        try
        {
            if (propertyId == "ALL")
            {
                var posCtx = await _sessionManager.GetActiveContextAsync();
                if (posCtx != null && !string.IsNullOrEmpty(posCtx.PropertyId))
                {
                    propertyId = posCtx.PropertyId;
                }
            }
            var res = await _repo.GetActiveStaffAsync(propertyId, roleScope, outletId, isPosContext: true);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }



    public async Task<string> GetProductModifiersAsync(string productId)
    {
        try
        {
            var res = await _repo.GetProductModifiersAsync(productId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    /// <summary>
    /// Returns pending/acknowledged KOT batches for a given outlet and station.
    /// Maps the local PosKots table (LocalPosKot) to match the cloud ProductionBatch shape.
    /// </summary>
    public async Task<string> GetProductionBatchesAsync(string outletId, string station)
    {
        try
        {
            var kots = await _repo.GetProductionBatchesAsync(outletId, station);
            return JsonSerializer.Serialize(new { success = true, data = kots }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    /// <summary>
    /// Updates the status of a local KOT batch (PENDING → ACKNOWLEDGED → COMPLETED).
    /// </summary>
    public async Task<string> UpdateBatchStatusAsync(string batchId, string status)
    {
        try
        {
            await _repo.UpdateBatchStatusAsync(batchId, status);
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetAuthorizedOutletsAsync(string propertyId, string deviceId)
    {
        try
        {
            var res = await _repo.GetAuthorizedOutletsAsync(propertyId, deviceId);
            return JsonSerializer.Serialize(new { success = true, data = res }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetSessionContextAsync(string sessionId)
    {
        try
        {
            var operatorContext = await _sessionManager.GetActiveContextAsync();
            var property = await _repo.GetPropertyAsync(operatorContext.PropertyId);
            var staff = await _repo.GetStaffByIdAsync(operatorContext.StaffId);
            var terminal = await _repo.GetTerminalAsync(operatorContext.DeviceId);
            var outlet = terminal != null ? await _repo.GetOutletAsync(terminal.OutletId) : null;
            var effectiveBankingModel = outlet?.BankingModel ?? property?.BankingModel;
            var posSession = string.IsNullOrWhiteSpace(sessionId) ? null : await _repo.GetSessionContextAsync(sessionId);

            // In Server Banking, ensure we don't load another waiter's session
            // if React sent a stale sessionId from a previous user. Server
            // sessions are owned by PrimaryOperatorId; UserId is optional for
            // waiters and is often blank in the local projection.
            if (posSession != null && !string.Equals(posSession.Status, "OPEN", StringComparison.OrdinalIgnoreCase))
            {
                posSession = null;
            }

            if (posSession != null 
                && string.Equals(effectiveBankingModel, "SERVER_BANKING", StringComparison.OrdinalIgnoreCase)
                && posSession.PrimaryOperatorId != operatorContext.StaffId
                && posSession.StaffId != operatorContext.StaffId
                && posSession.UserId != operatorContext.StaffId)
            {
                posSession = null;
            }

            // Never let a stale React/localStorage ID break shift-bank loading.
            // The trusted C# operator context is authoritative after a waiter switch.
            if (posSession == null && !string.IsNullOrWhiteSpace(operatorContext.SessionId))
            {
                posSession = await _repo.GetSessionContextAsync(operatorContext.SessionId);
                
                // Also ensure that the session we load from operatorContext
                // actually belongs to them in case it's a stale reference.
                // PrimaryOperatorId is the authoritative owner for server
                // banking; UserId is not populated for every waiter.
                if (posSession != null 
                    && string.Equals(effectiveBankingModel, "SERVER_BANKING", StringComparison.OrdinalIgnoreCase)
                    && posSession.PrimaryOperatorId != operatorContext.StaffId
                    && posSession.StaffId != operatorContext.StaffId
                    && posSession.UserId != operatorContext.StaffId)
                {
                    posSession = null;
                }
            }

            // Do not fall back to whichever bank happens to be open. The
            // operator must explicitly open or attach a shift after login.
            
            // Fallback outlet to the session's outlet if terminal doesn't provide it
            if (outlet == null && posSession != null && !string.IsNullOrEmpty(posSession.OutletId))
            {
                outlet = await _repo.GetOutletAsync(posSession.OutletId);
            }

            var jsonDict = new Dictionary<string, object?>
            {
                ["terminal"] = terminal,
                ["outlet"] = outlet,
                ["operator"] = staff,
                ["primaryOperator"] = staff, // Important for shift bank mapping
                ["permissions"] = staff == null ? Array.Empty<string>() : new[] { staff.Role },
                ["businessDate"] = property?.BusinessDate.ToString("yyyy-MM-dd") ?? DateTime.UtcNow.ToString("yyyy-MM-dd"),
                ["taxConfiguration"] = new { },
                ["currency"] = property?.Currency ?? "NGN"
            };

            if (posSession != null)
            {
                var settlementDetails = await _repo.GetSessionSettlementDetailsAsync(posSession.Id);
                jsonDict["expectedCash"] = settlementDetails.ExpectedCash;
                jsonDict["variance"] = settlementDetails.Variance;
                jsonDict["openingBalance"] = settlementDetails.OpeningFloat;
                jsonDict["cashSales"] = settlementDetails.CashSales;
                jsonDict["cardSales"] = settlementDetails.CardSales;
                jsonDict["bankTransferSales"] = settlementDetails.BankTransferSales;
                jsonDict["roomChargeSales"] = settlementDetails.RoomChargeSales;
                jsonDict["otherSales"] = settlementDetails.OtherSales;
                jsonDict["totalSales"] = settlementDetails.TotalSales;
                jsonDict["cashIn"] = settlementDetails.CashIn;
                jsonDict["cashDrops"] = settlementDetails.CashDrops;
                jsonDict["paidOuts"] = settlementDetails.PaidOuts;
                jsonDict["cashPaidOut"] = settlementDetails.CashDrops + settlementDetails.PaidOuts + settlementDetails.TransfersOut;
                jsonDict["cashRefunds"] = settlementDetails.CashRefunds;
            }

            // Merge posSession properties into root of JSON dictionary
            if (posSession != null)
            {
                var sessionProps = typeof(LodgeCore.Desktop.Data.Entities.LocalPosSession).GetProperties();
                foreach (var prop in sessionProps)
                {
                    jsonDict[JsonNamingPolicy.CamelCase.ConvertName(prop.Name)] = prop.GetValue(posSession);
                }
            }

            return JsonSerializer.Serialize(new { success = true, data = jsonDict }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetCurrentOperatorAsync(string? sessionId, string? operatorToken = null)
    {
        try
        {
            var ctx = await _sessionManager.GetActiveContextAsync();
            
            if (!string.IsNullOrEmpty(operatorToken) && ctx.OperatorTokenVersion != operatorToken)
            {
                return JsonSerializer.Serialize(new { success = false, error = "Invalid operator token" }, _jsonOptions);
            }

            var staff = await _repo.GetStaffByIdAsync(ctx.StaffId);
            
            // To ensure compatibility with frontend's existing expectations if a session actually existed
            object? sessionData = null;
            if (!string.IsNullOrEmpty(sessionId)) 
            {
                sessionData = await _repo.GetCurrentOperatorSessionAsync(ctx.DeviceId, sessionId);
            }
            
            return JsonSerializer.Serialize(new { success = true, data = new { staff, operatorSession = sessionData } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    private async Task<string> ResolvePosSessionIdAsync(string? providedSessionId, LodgeCore.Desktop.Data.Entities.LocalOperatorContext posCtx)
    {
        if (!string.IsNullOrWhiteSpace(providedSessionId))
        {
            var providedSession = await _repo.GetSessionContextAsync(providedSessionId);
            if (providedSession != null &&
                string.Equals(providedSession.Status, "OPEN", StringComparison.OrdinalIgnoreCase))
            {
                var property = await _repo.GetPropertyAsync(posCtx.PropertyId);
                var outlet = await _repo.GetOutletAsync(posCtx.OutletId ?? string.Empty);
                var effectiveBankingModel = outlet?.BankingModel ?? property?.BankingModel;
                if (!string.Equals(effectiveBankingModel, "SERVER_BANKING", StringComparison.OrdinalIgnoreCase) ||
                    (providedSession.PrimaryOperatorId == posCtx.StaffId ||
                     providedSession.StaffId == posCtx.StaffId ||
                     providedSession.UserId == posCtx.StaffId))
                {
                    return providedSession.Id;
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(posCtx.SessionId))
        {
            var contextSession = await _repo.GetSessionContextAsync(posCtx.SessionId);
            if (contextSession != null && string.Equals(contextSession.Status, "OPEN", StringComparison.OrdinalIgnoreCase))
                return contextSession.Id;
        }

        throw new InvalidOperationException("No POS shift is attached to this operator. Open or select a shift first.");
    }

    public async Task<string> GetCashMovementsAsync(string sessionId)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            // If they pass null/empty or it's for their own session, we use the active one
            string targetSession = await ResolvePosSessionIdAsync(sessionId, posCtx);
            var movements = await _repo.GetCashMovementsAsync(targetSession);
            return JsonSerializer.Serialize(new { success = true, data = movements }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetSessionSettlementDetailsAsync(string sessionId)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            string targetSession = await ResolvePosSessionIdAsync(sessionId, posCtx);
            var details = await _repo.GetSessionSettlementDetailsAsync(targetSession);
            var session = await _repo.GetSessionContextAsync(targetSession);
            return JsonSerializer.Serialize(new { 
                success = true, 
                data = new {
                    session,
                    expectedCash = details.ExpectedCash,
                    variance = details.Variance,
                    openingBalance = details.OpeningFloat,
                    cashSales = details.CashSales,
                    cardSales = details.CardSales,
                    bankTransferSales = details.BankTransferSales,
                    roomChargeSales = details.RoomChargeSales,
                    otherSales = details.OtherSales,
                    totalSales = details.TotalSales,
                    cashIn = details.CashIn,
                    cashDrops = details.CashDrops,
                    paidOuts = details.PaidOuts,
                    transfersOut = details.TransfersOut,
                    cashRefunds = details.CashRefunds
                }
            }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateCashMovementAsync(string propertyId, string sessionId, decimal amount, string type, string reasonCode, string? notes, string? receiptReference, string? managerId, string? managerPin)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            // Enforce identity
            string targetSessionId = await ResolvePosSessionIdAsync(sessionId, posCtx);
            var movement = await _repo.RecordCashMovementAsync(posCtx.PropertyId, targetSessionId, amount, type, reasonCode, notes, receiptReference, managerId, managerPin, posCtx.StaffId, posCtx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = movement }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SettleSessionAsync(string sessionId, decimal actualCash, string operatorId, string? authorizerId)
    {
        try
        {
            var posCtx = await _sessionManager.GetActiveContextAsync();
            // Enforce identity
            string targetSessionId = await ResolvePosSessionIdAsync(sessionId, posCtx);
            var settlement = await _repo.SettleSessionAsync(targetSessionId, actualCash, posCtx.StaffId, authorizerId, posCtx.DeviceId);
            var closedSession = await _repo.GetSessionContextAsync(targetSessionId);
            
            // Log out the operator securely after settling
            await _sessionManager.ClearOperatorSessionAsync();
            
            return JsonSerializer.Serialize(new { success = true, data = new { settlement, session = closedSession, status = closedSession?.Status } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }
    public async Task<string> GetPendingHandoversAsync(string propertyId)
    {
        try {
            var data = await _repo.GetPendingHandoversAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        } catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetCashOfficeOverviewAsync(string propertyId)
    {
        try {
            var data = await _repo.GetCashOfficeOverviewAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        } catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> OpenSafeAsync(string propertyId, decimal amount, string managerId, string managerPin, string reason)
    {
        try {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var data = await _repo.OpenSafeAsync(propertyId, amount, managerId, managerPin, ctx.DeviceId, reason);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        } catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> GetSafeLedgerAsync(string propertyId)
    {
        try {
            var data = await _repo.GetSafeLedgerAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        } catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> RecordBankDepositAsync(string propertyId, decimal amount, string reference, string managerId, string managerPin, string reason)
    {
        try {
            var ctx = await _sessionManager.GetActiveContextAsync();
            var data = await _repo.RecordBankDepositAsync(propertyId, amount, reference, managerId, managerPin, ctx.DeviceId, reason);
            return JsonSerializer.Serialize(new { success = true, data }, _jsonOptions);
        } catch (Exception ex) { return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions); }
    }

    public async Task<string> OpenCashDrawerAsync()
    {
        try
        {
            var ctx = await GetSecureContextAsync("pos:cashdrawer", "pos:all");
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "CASH_DRAWER_OPEN", null);
            var (success, error) = await _escPos.OpenCashDrawerAsync(ctx.OutletId);
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintReceiptAsync(string receiptDataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "RECEIPT_PRINT", receiptDataJson);

            var receipt = JsonSerializer.Deserialize<ReceiptData>(
                receiptDataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
            );

            if (receipt == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid receipt data" }, _jsonOptions);

            var (success, error) = await _escPos.PrintReceiptAsync(receipt, ctx.OutletId);
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintRegistrationCardAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "REGISTRATION_CARD_PRINT", dataJson);
            
            using var doc = JsonDocument.Parse(dataJson);
            var reservationId = doc.RootElement.TryGetProperty("reservationId", out var idProp) ? idProp.GetString() : null;
            if (string.IsNullOrEmpty(reservationId)) throw new Exception("reservationId required");

            var reservation = await _repo.GetReservationAsync(reservationId);
            if (reservation == null) throw new Exception("Reservation not found");
            var guest = reservation.Guest;
            if (guest == null) throw new Exception("Guest not found");

            var cardData = new RegistrationCardData(
                GuestName: $"{guest.FirstName} {guest.LastName}",
                Email: guest.Email,
                Phone: guest.Phone,
                ConfirmationNumber: reservation.Id.Substring(0, 8).ToUpper(),
                RoomNumber: reservation.RoomNumber,
                ArrivalDate: reservation.CheckInDate.ToLocalTime(),
                DepartureDate: reservation.CheckOutDate.ToLocalTime(),
                Adults: reservation.Adults,
                Children: reservation.Children,
                PropertyName: null,
                PropertyAddress: null
            );

            var (success, error) = await _escPos.PrintRegistrationCardAsync(cardData, ctx.OutletId);
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintGuestFolioAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "GUEST_FOLIO_PRINT", dataJson);
            
            var folio = JsonSerializer.Deserialize<GuestFolioData>(
                dataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
            );

            if (folio == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid folio data" }, _jsonOptions);

            var (success, error) = await _escPos.PrintGuestFolioAsync(folio, ctx.OutletId);
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintPaymentReceiptAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "FRONTDESK_PAYMENT_RECEIPT_PRINT", dataJson);
            
            var payment = JsonSerializer.Deserialize<PaymentReceiptData>(
                dataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
            );

            if (payment == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid payment data" }, _jsonOptions);

            var (success, error) = await _escPos.PrintPaymentReceiptAsync(payment, ctx.OutletId);
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintKitchenTicketAsync(string ticketDataJson)
    {
        try
        {
            // ⚠  REPRINT PATH ONLY.
            // Do NOT call this method after fireItems / sendOrder. The KotPrintService
            // background service is the sole print authority for new tickets — calling
            // this would print every ticket twice.
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "KITCHEN_TICKET_REPRINT", ticketDataJson);

            var kot = JsonSerializer.Deserialize<KotData>(
                ticketDataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
            );

            if (kot == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid KOT data" }, _jsonOptions);

            var (success, error) = await _escPos.PrintKotAsync(kot, ctx.OutletId);

            if (success)
            {
                // Mark the KOT as PRINTED so KotPrintService never re-queues it.
                await _repo.MarkKotPrintedAsync(kot.KotNumber);
            }

            return JsonSerializer.Serialize(new { success, error = string.IsNullOrEmpty(error) ? null : error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }


    public async Task<string> PrintLaundryTicketAsync(string ticketDataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "LAUNDRY_TICKET_PRINT", ticketDataJson);
            var ticket = JsonSerializer.Deserialize<LaundryTicketData>(ticketDataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (ticket == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid laundry ticket data" }, _jsonOptions);
            var (success, error) = await _escPos.PrintLaundryTicketAsync(ticket, ctx.OutletId);
            return JsonSerializer.Serialize(new { success, error }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> PrintLaundryDocumentsAsync(string ticketDataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "LAUNDRY_DOCUMENTS_PRINT", ticketDataJson);
            var ticket = JsonSerializer.Deserialize<LaundryTicketData>(ticketDataJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (ticket == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid laundry ticket data" }, _jsonOptions);

            var laundry = await _escPos.PrintLaundryTicketAsync(ticket, ctx.OutletId);
            var customer = await _escPos.PrintLaundryCustomerDocumentsAsync(ticket, ctx.OutletId);
            var errors = string.Join(" | ", new[] { laundry.error, customer.error }.Where(e => !string.IsNullOrWhiteSpace(e)));
            return JsonSerializer.Serialize(new { success = laundry.success && customer.success, error = string.IsNullOrWhiteSpace(errors) ? null : errors }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    // ── Printer Configuration Management ──────────────────────────────────────

    private async Task<(string UserId, string DeviceId, string? OutletId)> GetPrinterContextAsync()
    {
        // POS waiters authenticate through SessionManager, not the separate
        // desktop web-login session managed by AuthManager. Printer setup is a
        // terminal/operator function, so use the trusted POS context here.
        var context = await _sessionManager.GetActiveContextAsync();
        return (context.StaffId, context.DeviceId, context.OutletId);
    }

    public async Task<string> GetPrintersAsync()
    {
        try
        {
            var ctx = await GetPrinterContextAsync();
            var printers = await _escPos.GetPrintersAsync(ctx.OutletId);
            return JsonSerializer.Serialize(new { success = true, data = printers }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SavePrinterAsync(string printerConfigJson)
    {
        try
        {
            await GetPrinterContextAsync();
            var config = JsonSerializer.Deserialize<LocalPrinterConfig>(
                printerConfigJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
            );
            if (config == null)
                return JsonSerializer.Serialize(new { success = false, error = "Invalid printer config" }, _jsonOptions);

            if (string.IsNullOrEmpty(config.Id)) config.Id = Guid.NewGuid().ToString();
            var saved = await _escPos.SavePrinterAsync(config);
            return JsonSerializer.Serialize(new { success = true, data = saved }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> DeletePrinterAsync(string printerId)
    {
        try
        {
            await GetPrinterContextAsync();
            await _escPos.DeletePrinterAsync(printerId);
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> TestPrinterAsync(string printerConfigJson)
    {
        try
        {
            await GetPrinterContextAsync();
            var printer = JsonSerializer.Deserialize<LocalPrinterConfig>(printerConfigJson, _jsonOptions);
            if (printer == null) throw new Exception("Invalid printer configuration.");

            var (success, message) = await _escPos.TestPrintAsync(printer);
            return JsonSerializer.Serialize(new { success, message }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetAvailableHardwarePrintersAsync()
    {
        try
        {
            await GetPrinterContextAsync();
            var list = await _escPos.GetAvailablePrintersAsync();
            return JsonSerializer.Serialize(new { success = true, data = list }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> SendToKdsAsync(string orderDataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            // TODO: Send via WebSocket or local network to KDS display
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, "KDS_ORDER_SENT", orderDataJson);
            return JsonSerializer.Serialize(new { success = true, message = "Order sent to KDS" }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateKdsStatusAsync(string orderId, string itemId, string status)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.LogHardwareEventAsync(ctx.UserId, ctx.DeviceId, $"KDS_STATUS_{status}", $"order:{orderId} item:{itemId}");
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    #region Laundry Module

    public async Task<string> GetLaundryItemsAsync(string propertyId)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var items = await _repo.GetLaundryItemsAsync(propertyId);
            return JsonSerializer.Serialize(new { success = true, data = items }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> GetLaundryOrdersAsync(string propertyId, string? status = null)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var orders = await _repo.GetLaundryOrdersAsync(propertyId, status);
            return JsonSerializer.Serialize(new { success = true, data = orders }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> CreateLaundryOrderAsync(string dataJson)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            var orderId = await _repo.CreateLaundryOrderAsync(dataJson, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true, data = new { id = orderId } }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> UpdateLaundryOrderStatusAsync(string orderId, string status)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.UpdateLaundryOrderStatusAsync(orderId, status, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    public async Task<string> DeliverLaundryOrderAsync(string orderId)
    {
        try
        {
            var ctx = await GetSecureContextAsync();
            await _repo.DeliverLaundryOrderAsync(orderId, ctx.UserId, ctx.DeviceId);
            return JsonSerializer.Serialize(new { success = true }, _jsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { success = false, error = ex.Message }, _jsonOptions);
        }
    }

    #endregion
}
