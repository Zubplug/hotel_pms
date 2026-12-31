using System.Net.Http.Json;
using System.Net.Http.Headers;
using System.Text.Json;
using LodgeCore.Desktop.Data;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace LodgeCore.Desktop.Services;

/// <summary>
/// Background service responsible for flushing the LocalSyncEvent queue to the cloud API,
/// and pulling new state from the cloud API to apply to the local SQLite database.
/// Runs continuously while the application is alive.
/// </summary>
public class SyncEngine : BackgroundService
{
    private const long MaxCachedMenuImageBytes = 10 * 1024 * 1024;
    private const int DeadLetterRetryCooldownMinutes = 15;

    private static string GetMenuImageCacheDirectory()
        => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LodgeCore", "pos-menu-images");

    private static string GetMenuImageCachePath(string productId, string imageUrl)
    {
        var extension = Path.GetExtension(new Uri(imageUrl).AbsolutePath).ToLowerInvariant();
        if (extension is not ".jpg" and not ".jpeg" and not ".png" and not ".webp") extension = ".img";
        return Path.Combine(GetMenuImageCacheDirectory(), $"{productId}{extension}");
    }

    private async Task<string?> CacheMenuImageAsync(string productId, string? imageUrl, string? existingPath, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(imageUrl) || !Uri.TryCreate(imageUrl, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")) return null;
        var cachePath = GetMenuImageCachePath(productId, imageUrl);
        if (string.Equals(existingPath, cachePath, StringComparison.OrdinalIgnoreCase) && File.Exists(cachePath)) return cachePath;

        try
        {
            using var response = await _httpClient.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!response.IsSuccessStatusCode) return File.Exists(existingPath) ? existingPath : null;
            if (response.Content.Headers.ContentLength is > MaxCachedMenuImageBytes) return File.Exists(existingPath) ? existingPath : null;
            var bytes = await response.Content.ReadAsByteArrayAsync(cancellationToken);
            if (bytes.Length == 0 || bytes.Length > MaxCachedMenuImageBytes) return File.Exists(existingPath) ? existingPath : null;
            Directory.CreateDirectory(GetMenuImageCacheDirectory());
            await File.WriteAllBytesAsync(cachePath, bytes, cancellationToken);
            return cachePath;
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or TaskCanceledException)
        {
            _logger.LogDebug(ex, "Unable to cache menu image for product {ProductId}; keeping the previous cache when available", productId);
            return File.Exists(existingPath) ? existingPath : null;
        }
    }

    /// <summary>
    /// Retries menu images whose cloud URL is known but whose local file was
    /// not cached. This is deliberately independent of the pull cursor: a
    /// transient image/CDN failure must not permanently hide an image just
    /// because the product row itself did not change afterward.
    /// </summary>
    private async Task RetryMissingMenuImagesAsync(CancellationToken cancellationToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        var products = await dbContext.PosProducts
            .Where(product => product.ImageUrl != null && product.ImageUrl != "")
            .Take(250)
            .ToListAsync(cancellationToken);

        var changed = false;
        foreach (var product in products)
        {
            if (!string.IsNullOrWhiteSpace(product.Image) && File.Exists(product.Image)) continue;

            var cachedPath = await CacheMenuImageAsync(product.Id, product.ImageUrl, product.Image, cancellationToken);
            if (string.IsNullOrWhiteSpace(cachedPath) || !File.Exists(cachedPath)) continue;

            product.Image = cachedPath;
            changed = true;
        }

        if (changed) await dbContext.SaveChangesAsync(cancellationToken);
    }

    private static bool TryParseUtcDateOnly(string? raw, out DateTime result)
    {
        result = default;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var trimmed = raw.Trim();
        if (trimmed.Length >= 10 && DateTime.TryParseExact(
                trimmed.Substring(0, 10),
                "yyyy-MM-dd",
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None,
                out var dateOnly))
        {
            result = DateTime.SpecifyKind(dateOnly.Date, DateTimeKind.Utc);
            return true;
        }
        if (DateTime.TryParse(
                trimmed,
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal,
                out var parsed))
        {
            result = DateTime.SpecifyKind(parsed.Date, DateTimeKind.Utc);
            return true;
        }
        return false;
    }

    private static DateTime ParseSyncDate(JsonElement element, string propertyName, DateTime fallback)
    {
        return element.TryGetProperty(propertyName, out var value)
            && value.ValueKind != JsonValueKind.Null
            && DateTime.TryParse(value.GetString(), out var parsed)
            ? parsed
            : fallback;
    }

    private readonly IServiceProvider _serviceProvider;
    private readonly ILogger<SyncEngine> _logger;
    private readonly HttpClient _httpClient;
    private readonly AuthManager _authManager;
    private readonly ICredentialStorageService _credentialStorage;
    
    // We can wire this to MAUI Connectivity events. For now, assume online.
    private bool _isOnline = true; 
    private int _consecutiveFailures = 0; // Tracks failures for exponential backoff
    private readonly SemaphoreSlim _forceSyncSemaphore = new SemaphoreSlim(0, 1);
    private readonly object _manualSyncWaitersLock = new();
    private readonly List<TaskCompletionSource<bool>> _manualSyncWaiters = new();

    public enum NetworkState { ONLINE, OFFLINE }
    public enum SyncState { NEVER_SYNCED, SYNCING, UP_TO_DATE, ERROR }
    
    public class SyncHealthInfo
    {
        public NetworkState Network { get; set; }
        public SyncState Sync { get; set; }
        public DateTime? LastSyncAt { get; set; }
        public string? LastError { get; set; }
        public string? Phase { get; set; }
        public int Current { get; set; }
        public int Total { get; set; }
        public string? Message { get; set; }
        public int PendingOperations { get; set; }
        public DateTime? LastPushAttemptAt { get; set; }
        public string? LastPushEndpoint { get; set; }
        public int LastPushBatchSize { get; set; }
        public int? LastPushHttpStatus { get; set; }
    }

    public static event Action<SyncHealthInfo>? OnSyncHealthChanged;

    public static event Action<string, string>? OnCheckoutRestored;
    
    public static SyncEngine? Instance { get; private set; }

    private DateTime? _lastSuccess = null;
    private string? _lastError = null;
    private SyncState _lastSyncState = SyncState.NEVER_SYNCED;
    private string? _lastPhase = null;
    private int _lastCurrent = 0;
    private int _lastTotal = 0;
    private string? _lastMessage = null;
    private DateTime? _lastPushAttemptAt = null;
    private string? _lastPushEndpoint = null;
    private int _lastPushBatchSize = 0;
    private int? _lastPushHttpStatus = null;

    public SyncEngine(IServiceProvider serviceProvider, ILogger<SyncEngine> logger, AuthManager authManager, HttpClient httpClient, ICredentialStorageService credentialStorage)
    {
        _serviceProvider = serviceProvider;
        _logger = logger;
        _authManager = authManager;
        _httpClient = httpClient;
        _credentialStorage = credentialStorage;
        Instance = this;
    }

    public override Task StartAsync(CancellationToken cancellationToken)
    {
#if WINDOWS || MACCATALYST || IOS || ANDROID
        _isOnline = Microsoft.Maui.Networking.Connectivity.Current.NetworkAccess == Microsoft.Maui.Networking.NetworkAccess.Internet;
        Microsoft.Maui.Networking.Connectivity.Current.ConnectivityChanged += OnConnectivityChanged;
#endif
        return base.StartAsync(cancellationToken);
    }

    public override Task StopAsync(CancellationToken cancellationToken)
    {
#if WINDOWS || MACCATALYST || IOS || ANDROID
        Microsoft.Maui.Networking.Connectivity.Current.ConnectivityChanged -= OnConnectivityChanged;
#endif
        return base.StopAsync(cancellationToken);
    }

#if WINDOWS || MACCATALYST || IOS || ANDROID
    private void OnConnectivityChanged(object? sender, Microsoft.Maui.Networking.ConnectivityChangedEventArgs e)
    {
        bool wasOnline = _isOnline;
        _isOnline = e.NetworkAccess == Microsoft.Maui.Networking.NetworkAccess.Internet;
        
        if (!wasOnline && _isOnline)
        {
            _logger.LogInformation("Network connectivity restored. Triggering immediate sync.");
            TriggerManualSync();
        }
        else if (wasOnline && !_isOnline)
        {
            _logger.LogWarning("Network connectivity lost. Pausing sync operations.");
            BroadcastHealth(_lastSyncState, "Device is offline");
        }
    }
#endif

    public void TriggerManualSync()
    {
        // Do not drop a wake-up while a cycle is running. An event may have
        // been written after PushPendingEventsAsync queried the queue; keeping
        // the semaphore signalled guarantees an immediate follow-up cycle.
        if (_forceSyncSemaphore.CurrentCount == 0)
        {
            _forceSyncSemaphore.Release();
        }
    }

    /// <summary>
    /// Requests a sync and waits until the corresponding sync cycle has
    /// completed.  TriggerManualSync is intentionally fire-and-forget for
    /// background callers, but authentication must not read the local shift
    /// database until an online approval refresh has actually finished.
    /// </summary>
    public async Task<bool> ForceSyncAsync(CancellationToken cancellationToken = default)
    {
        if (!_isOnline) return false;

        var waiter = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_manualSyncWaitersLock)
        {
            _manualSyncWaiters.Add(waiter);
        }

        TriggerManualSync();

        using var registration = cancellationToken.Register(() => waiter.TrySetCanceled(cancellationToken));
        try
        {
            return await waiter.Task.ConfigureAwait(false);
        }
        finally
        {
            lock (_manualSyncWaitersLock)
            {
                _manualSyncWaiters.Remove(waiter);
            }
        }
    }

    /// <summary>
    /// Refreshes only the property business-date and Night Audit control state.
    /// This is used before POS authentication so login does not wait for the
    /// full guest/folio/POS synchronization cycle.
    /// </summary>
    public async Task<bool> RefreshControlStateAsync(CancellationToken cancellationToken = default)
    {
        if (!_isOnline) return false;

        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        var identity = await GetSyncIdentityAsync(cancellationToken);
        if (identity == null) return false;

        var token = await GetActiveTokenAsync();
        if (string.IsNullOrWhiteSpace(token)) return false;

        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            $"sync/control-state?propertyId={Uri.EscapeDataString(identity.PropertyId)}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Control-state refresh returned HTTP {StatusCode}", response.StatusCode);
            return false;
        }

        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        if (!document.RootElement.TryGetProperty("property", out var propertyElement)
            || propertyElement.ValueKind != JsonValueKind.Object)
            return false;

        var property = await dbContext.Properties.FindAsync(new object[] { identity.PropertyId }, cancellationToken);
        if (property == null) return false;

        if (propertyElement.TryGetProperty("businessDate", out var businessDate)
            && businessDate.ValueKind != JsonValueKind.Null
            && TryParseUtcDateOnly(businessDate.GetString(), out var parsedBusinessDate))
            property.BusinessDate = parsedBusinessDate;

        if (propertyElement.TryGetProperty("auditStatus", out var auditStatus)
            && auditStatus.ValueKind != JsonValueKind.Null)
            property.AuditStatus = auditStatus.GetString() ?? property.AuditStatus;

        // The control-state endpoint also carries only the POS shift
        // projection for this terminal's outlet. Hydrate it without waiting
        // for the full desktop pull so an automatically recovered shift can
        // be resumed immediately at login.
        if (document.RootElement.TryGetProperty("posSessions", out var posSessions)
            && posSessions.ValueKind == JsonValueKind.Array)
        {
            foreach (var sessionEl in posSessions.EnumerateArray())
            {
                if (!sessionEl.TryGetProperty("id", out var sessionIdEl)) continue;
                var sessionId = sessionIdEl.GetString();
                if (string.IsNullOrWhiteSpace(sessionId)) continue;

                var session = await dbContext.PosSessions.FirstOrDefaultAsync(s => s.Id == sessionId, cancellationToken);
                if (session == null)
                {
                    session = new LodgeCore.Desktop.Data.Entities.LocalPosSession { Id = sessionId };
                    dbContext.PosSessions.Add(session);
                }

                session.PropertyId = identity.PropertyId;
                session.OutletId = sessionEl.TryGetProperty("outletId", out var outlet) ? outlet.GetString() ?? session.OutletId : session.OutletId;
                session.DeviceId = sessionEl.TryGetProperty("deviceId", out var device) && device.ValueKind != JsonValueKind.Null ? device.GetString() : session.DeviceId;
                session.BankingModel = sessionEl.TryGetProperty("bankingModel", out var bankingModel) ? bankingModel.GetString() ?? session.BankingModel : session.BankingModel;
                session.BankType = sessionEl.TryGetProperty("bankType", out var bankType) ? bankType.GetString() ?? session.BankType : session.BankType;
                session.PrimaryOperatorId = sessionEl.TryGetProperty("primaryOperatorId", out var primaryOperator) && primaryOperator.ValueKind != JsonValueKind.Null ? primaryOperator.GetString() : session.PrimaryOperatorId;
                session.OpenedBy = sessionEl.TryGetProperty("openedBy", out var openedBy) && openedBy.ValueKind != JsonValueKind.Null ? openedBy.GetString() : session.OpenedBy;
                session.Status = sessionEl.TryGetProperty("status", out var status) ? status.GetString() ?? session.Status : session.Status;
                session.ControlStatus = sessionEl.TryGetProperty("controlStatus", out var controlStatus) ? controlStatus.GetString() ?? session.ControlStatus : session.ControlStatus;
                session.ApprovalDecision = sessionEl.TryGetProperty("approvalDecision", out var approval) && approval.ValueKind != JsonValueKind.Null ? approval.GetString() : session.ApprovalDecision;
                session.ApprovalNotes = sessionEl.TryGetProperty("approvalNotes", out var approvalNotes) && approvalNotes.ValueKind != JsonValueKind.Null ? approvalNotes.GetString() : session.ApprovalNotes;
                session.Reason = sessionEl.TryGetProperty("reason", out var reason) && reason.ValueKind != JsonValueKind.Null ? reason.GetString() : session.Reason;
                if (sessionEl.TryGetProperty("businessDate", out var businessDateEl) && DateTime.TryParse(businessDateEl.GetString(), out var businessDateValue)) session.BusinessDate = businessDateValue;
                if (sessionEl.TryGetProperty("openedAt", out var openedAtEl) && DateTime.TryParse(openedAtEl.GetString(), out var openedAtValue)) session.OpenedAt = openedAtValue;
                if (sessionEl.TryGetProperty("closedAt", out var closedAtEl) && closedAtEl.ValueKind != JsonValueKind.Null && DateTime.TryParse(closedAtEl.GetString(), out var closedAtValue)) session.ClosedAt = closedAtValue;
                if (sessionEl.TryGetProperty("updatedAt", out var updatedAtEl) && DateTime.TryParse(updatedAtEl.GetString(), out var updatedAtValue)) session.UpdatedAt = updatedAtValue;
                if (sessionEl.TryGetProperty("openingCash", out var openingCash) && openingCash.TryGetDecimal(out var openingCashValue)) session.OpeningCash = openingCashValue;
                if (sessionEl.TryGetProperty("expectedCash", out var expectedCash) && expectedCash.TryGetDecimal(out var expectedCashValue)) session.ExpectedCash = expectedCashValue;
                if (sessionEl.TryGetProperty("actualCash", out var actualCash) && actualCash.ValueKind != JsonValueKind.Null && actualCash.TryGetDecimal(out var actualCashValue)) session.ActualCash = actualCashValue;
                if (sessionEl.TryGetProperty("variance", out var variance) && variance.ValueKind != JsonValueKind.Null && variance.TryGetDecimal(out var varianceValue)) session.Variance = varianceValue;
            }
        }

        await dbContext.SaveChangesAsync(cancellationToken);
        return true;
    }

    private void CompleteManualSyncWaiters(bool succeeded)
    {
        List<TaskCompletionSource<bool>> waiters;
        lock (_manualSyncWaitersLock)
        {
            waiters = _manualSyncWaiters.ToList();
            _manualSyncWaiters.Clear();
        }

        foreach (var waiter in waiters)
        {
            waiter.TrySetResult(succeeded);
        }
    }

    public async Task<bool> RetryDeadLetterEventAsync(string eventId)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LodgeCore.Desktop.Data.LocalDbContext>();
        
        var evt = await db.OutboxEvents.FindAsync(eventId);
        if (evt == null || (evt.Status != "DEAD_LETTER" && evt.Status != "RETRY_EXHAUSTED")) return false;
        
        evt.Status = "PENDING";
        evt.AttemptCount = 0;
        evt.NextAttemptAt = DateTime.UtcNow;
        evt.LastError = null;
        
        await db.SaveChangesAsync();
        TriggerManualSync();
        return true;
    }

    private record SyncIdentity(string DeviceId, string PropertyId, string? TerminalId);

    // Catalog and configuration cursors belong to a physical terminal, not
    // to the property. Reusing a property-wide cursor allows a newly
    // provisioned outlet terminal to start with an incremental pull produced
    // by another terminal (for example, Restaurant POS), leaving its local
    // outlet catalog incomplete.
    private static string PullCursorKey(SyncIdentity identity)
        => $"LastPull_{identity.PropertyId}_{identity.TerminalId ?? identity.DeviceId}";

    private async Task<SyncIdentity?> GetSyncIdentityAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        
        var deviceId = await _authManager.GetOrCreateDeviceIdAsync();

        var terminal = await dbContext.PosTerminals.FirstOrDefaultAsync(stoppingToken);
        var session = await _authManager.GetSessionAsync();
        var propertyId = session?.PropertyId ?? terminal?.PropertyId;
        
        if (string.IsNullOrEmpty(propertyId)) 
        {
            _logger.LogWarning("GetSyncIdentityAsync: PropertyId is missing. Cannot proceed with sync.");
            return null;
        }

        return new SyncIdentity(deviceId, propertyId, terminal?.Id);
    }
    
    private async Task<string?> GetActiveTokenAsync()
    {
        var token = _credentialStorage.LoadCredential("deviceCredential");
        if (string.IsNullOrEmpty(token))
        {
            token = await _authManager.GetAuthTokenAsync();
        }
        return token;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("SyncEngine is starting.");

        try 
        {
            using var scope = _serviceProvider.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

            // Repair databases created by older desktop versions before the
            // first pull. Corporate/city-ledger folios historically used an
            // empty string for ReservationId, but that column is unique and
            // multiple such folios cannot coexist in SQLite.
            await dbContext.Database.ExecuteSqlRawAsync(
                "UPDATE Folios SET ReservationId = NULL WHERE ReservationId = '';",
                stoppingToken
            );

            // Ensure the SyncMetadata table exists (for existing non-migrated DBs before this change)
            await dbContext.Database.ExecuteSqlRawAsync(
                "CREATE TABLE IF NOT EXISTS SyncMetadata (Id TEXT PRIMARY KEY, LastSuccessfulSyncAt TEXT, LastSyncVersion TEXT, SchemaVersion TEXT);"
            );
            try
            {
                await dbContext.Database.ExecuteSqlRawAsync(
                    "ALTER TABLE SyncMetadata ADD COLUMN OfflineNotificationsJson TEXT;",
                    stoppingToken
                );
            }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
            try
            {
                await dbContext.Database.ExecuteSqlRawAsync(
                    "ALTER TABLE SyncMetadata ADD COLUMN PoolSnapshotJson TEXT;",
                    stoppingToken
                );
            }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
            try
            {
                await dbContext.Database.ExecuteSqlRawAsync(
                    "ALTER TABLE SyncMetadata ADD COLUMN SpaSnapshotJson TEXT;",
                    stoppingToken
                );
            }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }

            var meta = await dbContext.SyncMetadata.FirstOrDefaultAsync(stoppingToken);
            if (meta != null && meta.LastSuccessfulSyncAt.HasValue)
            {
                _lastSuccess = meta.LastSuccessfulSyncAt.Value;
                _logger.LogInformation($"Restored last successful sync timestamp: {_lastSuccess}");
            }

            // Recover any crashed processing events to PENDING so they are retried
            await dbContext.Database.ExecuteSqlRawAsync(
                "UPDATE SyncEvents SET Status = 'PENDING' WHERE Status = 'PROCESSING';", stoppingToken
            );
            await dbContext.Database.ExecuteSqlRawAsync(
                "UPDATE OutboxEvents SET Status = 'PENDING' WHERE Status = 'PROCESSING';", stoppingToken
            );
            _logger.LogInformation("Recovered crashed processing events (if any).");

            // One-time safe migration: move legacy SPA support tickets queued in the POS
            // SyncEvents table into OutboxEvents so PushSpaOutboxAsync delivers them to sync/push/spa.
            var legacySpaTickets = await dbContext.SyncEvents
                .Where(e =>
                    e.OperationType == "SUPPORT_SYNC_ERROR" &&
                    e.OperationId.StartsWith("SUPPORT_SYNC_ERROR:SPA:") &&
                    (e.Status == "PENDING" || e.Status == "FAILED"))
                .ToListAsync(stoppingToken);
            if (legacySpaTickets.Count > 0)
            {
                var migrated = 0;
                foreach (var old in legacySpaTickets)
                {
                    var alreadyQueued = await dbContext.OutboxEvents
                        .AnyAsync(e => e.IdempotencyKey == old.OperationId, stoppingToken);
                    if (!alreadyQueued)
                    {
                        dbContext.OutboxEvents.Add(new LocalOutboxEvent
                        {
                            IdempotencyKey = old.OperationId,
                            PropertyId = old.EntityId,
                            DeviceId = old.TerminalId,
                            AggregateType = "SUPPORT",
                            AggregateId = old.EntityId,
                            EventType = "SUPPORT_SYNC_ERROR",
                            PayloadJson = old.PayloadJson,
                            Status = "PENDING",
                            CreatedAt = old.CreatedAt,
                        });
                    }
                    old.Status = "SYNCED";
                    old.ErrorMessage = null;
                    migrated++;
                }
                await dbContext.SaveChangesAsync(stoppingToken);
                _logger.LogInformation("Migrated {Count} legacy SPA support ticket(s) from SyncEvents to OutboxEvents.", migrated);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to load sync metadata on startup.");
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            if (_isOnline)
            {
                var cycleSucceeded = false;
                try
                {
                    _logger.LogInformation("[SYNC-CYCLE] Starting sync cycle. Online={Online}", _isOnline);
                    BroadcastHealth(SyncState.SYNCING, null, "PREP", 0, 1, "Preparing sync...");
                    // ── Sync guests FIRST so GuestId FK is satisfied when
                    //    reservations are saved in PullUpdatesAsync below.
                    await SyncGuestsIncrementalAsync(stoppingToken);

                    // Pull control state before pushing queued offline events.
                    // This refreshes AuditStatus/businessDate so reconnecting
                    // terminals do not blindly submit old-date work during
                    // an active cloud Night Audit.
                    await PullUpdatesAsync(stoppingToken);
                    // Image caching is retried outside the pull cursor. A
                    // product may be unchanged after a temporary CDN/network
                    // failure, but its image still needs to become available
                    // to the fully offline POS terminal.
                    try { await RetryMissingMenuImagesAsync(stoppingToken); }
                    catch (Exception ex) { _logger.LogWarning(ex, "Failed to retry missing POS menu images"); }

                    try { await PushPendingEventsAsync(stoppingToken); } catch (Exception ex) { _logger.LogError(ex, "Failed to push POS events"); }
                    try { await PushFrontDeskOutboxAsync(stoppingToken); } catch (Exception ex) { _logger.LogError(ex, "Failed to push Front Desk events"); }
                    try { await PushSpaOutboxAsync(stoppingToken); } catch (Exception ex) { _logger.LogError(ex, "Failed to push Spa events"); }
                    try { await PushKeycardAuditsAsync(stoppingToken); } catch (Exception ex) { _logger.LogError(ex, "Failed to push Keycard events"); }

                    // Pushes happen after the control-state pull above. Pull
                    // once more so accepted offline payments/advances and the
                    // repaired folio balance are visible immediately instead
                    // of waiting for the next (possibly backoff-delayed) cycle.
                    try { await PullUpdatesAsync(stoppingToken); }
                    catch (Exception ex) { _logger.LogWarning(ex, "Post-push pull failed; accepted events will be reflected on the next sync cycle."); }

                    try { await SyncRefundStatusesAsync(stoppingToken); } catch (Exception ex) { _logger.LogWarning(ex, "Failed to sync refund statuses"); }

                    // Resolve any conflicts that emerged from the push/pull
                    using (var scope = _serviceProvider.CreateScope())
                    {
                        var resolver = scope.ServiceProvider.GetRequiredService<ConflictResolver>();
                        await resolver.ResolveConflictsAsync();
                    }
                    
                    _consecutiveFailures = 0;
                    _lastSuccess = DateTime.UtcNow;
                    _lastError = null;
                    cycleSucceeded = true;
                    BroadcastHealth(SyncState.UP_TO_DATE, null, "COMPLETE", 1, 1, "Sync complete");
                }
                catch (Exception ex)
                {
                    _consecutiveFailures++;
                    _lastError = SanitizeErrorMessage(ex);
                    _logger.LogError(ex, $"An error occurred during the sync cycle. Failure count: {_consecutiveFailures}");
                    BroadcastHealth(SyncState.ERROR, _lastError);
                }
                finally
                {
                    try
                    {
                        await LogSyncDiagnosticSummary(stoppingToken);
                    }
                    finally
                    {
                        CompleteManualSyncWaiters(cycleSucceeded);
                    }
                }
            }
            else
            {
                _logger.LogWarning("[SYNC-CYCLE] Skipped sync cycle because the desktop reports offline connectivity.");
                BroadcastHealth(_lastSyncState, "Device is offline");
            }

            // Exponential backoff logic: Max 5 minutes (300 seconds), Base 30 seconds
            var delaySeconds = Math.Min(300, 30 * Math.Pow(2, _consecutiveFailures));
            try 
            {
                await _forceSyncSemaphore.WaitAsync(TimeSpan.FromSeconds(delaySeconds), stoppingToken);
            }
            catch (OperationCanceledException) { }
        }

        _logger.LogInformation("SyncEngine is stopping.");
    }

    private string SanitizeErrorMessage(Exception ex)
    {
        // Temporarily expose the raw inner message so we can debug this crash!
        var msg = ex.InnerException != null ? ex.InnerException.Message : ex.Message;
        return string.IsNullOrEmpty(msg) ? "Unknown error occurred" : msg;
    }

    private static string NormalizeProductionStation(string? station)
    {
        var normalized = (station ?? string.Empty).Trim().ToUpperInvariant();
        return normalized switch
        {
            "BAR" => "BAR",
            "DIRECT" => "DIRECT",
            "NONE" => "NONE",
            _ => "KITCHEN",
        };
    }

    private async Task LogSyncDiagnosticSummary(CancellationToken stoppingToken)
    {
        try
        {
            using var scope = _serviceProvider.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
            var identity = await GetSyncIdentityAsync(stoppingToken);
            
            var connectionState = _isOnline ? "ONLINE" : "OFFLINE";
            var deviceId = identity?.DeviceId ?? "UNKNOWN";
            var propertyId = identity?.PropertyId ?? "UNKNOWN";

            var lastPull = identity == null ? "Never" : Preferences.Get(PullCursorKey(identity), "Never");
            var lastPush = _lastSuccess.HasValue ? _lastSuccess.Value.ToString("o") : "Never";

            var pendingOutbox = await dbContext.OutboxEvents.CountAsync(e => e.Status == "PENDING" || e.Status == "FAILED" || e.Status == "CONFLICT", stoppingToken);
            var processing = await dbContext.OutboxEvents.CountAsync(e => e.Status == "PROCESSING", stoppingToken) + await dbContext.SyncEvents.CountAsync(e => e.Status == "PROCESSING", stoppingToken);
            var failedRetryableOutbox = await dbContext.OutboxEvents.CountAsync(e => e.Status == "FAILED", stoppingToken);
            var deadLetterOutbox = await dbContext.OutboxEvents.CountAsync(e => e.Status == "DEAD_LETTER", stoppingToken);

            var posPending = await dbContext.SyncEvents.CountAsync(e => e.Status == "PENDING" || e.Status == "FAILED", stoppingToken);
            var keycardsPending = await dbContext.KeycardAudits.CountAsync(a => a.SyncStatus == "PENDING", stoppingToken);

            var errorStr = string.IsNullOrEmpty(_lastError) ? "None" : _lastError;

            var summary = $@"
=== SYNC STATUS ===
Connection:       {connectionState}
Device:           {deviceId}
Property:         {propertyId}

Last Pull:        {lastPull}
Last Push:        {lastPush}

Pending Outbox:   {pendingOutbox}
Processing:       {processing}
Failed Retryable: {failedRetryableOutbox}
Dead Letter:      {deadLetterOutbox}

POS Pending:      {posPending}
FrontDesk:        {pendingOutbox}
Keycards:         {keycardsPending}

Last Error:       {errorStr}
Last Push Attempt: {_lastPushAttemptAt?.ToString("o") ?? "Never"}
Push Endpoint:     {_lastPushEndpoint ?? "Never"}
Push Batch:        {_lastPushBatchSize}
Push HTTP Status:  {_lastPushHttpStatus?.ToString() ?? "Never"}
===================";
            
            _logger.LogInformation(summary);
        }
        catch (Exception ex)
        {
            _logger.LogWarning($"Failed to write sync diagnostic summary: {ex.Message}");
        }
    }

    private void BroadcastHealth(SyncState state, string? error = null, string? phase = null, int current = 0, int total = 0, string? message = null)
    {
        _lastSyncState = state;
        if (error != null) _lastError = error;
        if (phase != null) _lastPhase = phase;
        if (total > 0)
        {
            _lastCurrent = current;
            _lastTotal = total;
        }
        if (message != null) _lastMessage = message;

        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        
        var pendingCount = 0;
        try 
        {
            pendingCount = dbContext.SyncEvents.Count(e => e.Status == "PENDING" || e.Status == "PROCESSING" || e.Status == "FAILED")
                         + dbContext.OutboxEvents.Count(e => e.Status == "PENDING" || e.Status == "PROCESSING" || e.Status == "FAILED");
        } 
        catch (Exception ex) { _logger.LogWarning($"Failed to count pending events: {ex.Message}"); }

        if (state == SyncState.SYNCING && pendingCount == 0 && string.IsNullOrEmpty(phase))
        {
            // Just starting push phase, keep syncing state
        }
        else if (state == SyncState.SYNCING && phase == null)
        {
            // Legacy call compatibility
        }

        try 
        {
            OnSyncHealthChanged?.Invoke(new SyncHealthInfo
            {
                Network = _isOnline ? NetworkState.ONLINE : NetworkState.OFFLINE,
                Sync = state,
                LastSyncAt = _lastSuccess,
                PendingOperations = pendingCount,
                LastError = _lastError,
                Phase = phase,
                Current = current,
                Total = total,
                Message = message,
                LastPushAttemptAt = _lastPushAttemptAt,
                LastPushEndpoint = _lastPushEndpoint,
                LastPushBatchSize = _lastPushBatchSize,
                LastPushHttpStatus = _lastPushHttpStatus
            });
        }
        catch (Exception ex)
        {
            _logger.LogWarning($"BroadcastHealth invocation failed: {ex.Message}");
        }
    }

    public SyncHealthInfo GetCurrentHealth()
    {
        int pendingCount = 0;
        try 
        {
            using var scope = _serviceProvider.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
            pendingCount = dbContext.SyncEvents.Count(e => e.Status == "PENDING" || e.Status == "PROCESSING" || e.Status == "FAILED")
                         + dbContext.OutboxEvents.Count(e => e.Status == "PENDING" || e.Status == "PROCESSING" || e.Status == "FAILED");
        } 
        catch (Exception ex) { _logger.LogWarning($"Failed to count pending events: {ex.Message}"); }

        return new SyncHealthInfo
        {
            Network = _isOnline ? NetworkState.ONLINE : NetworkState.OFFLINE,
            Sync = _lastSyncState,
            LastSyncAt = _lastSuccess,
            PendingOperations = pendingCount,
            LastError = _lastError,
            Phase = _lastPhase,
            Current = _lastCurrent,
            Total = _lastTotal,
            Message = _lastMessage,
            LastPushAttemptAt = _lastPushAttemptAt,
            LastPushEndpoint = _lastPushEndpoint,
            LastPushBatchSize = _lastPushBatchSize,
            LastPushHttpStatus = _lastPushHttpStatus
        };
    }

    /// <summary>
    /// Pushes pending operations to the cloud with retry logic.
    /// </summary>
    private async Task PushPendingEventsAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        if (!await HasUsableLocalLicenseAsync(dbContext, stoppingToken))
        {
            _logger.LogWarning("[PUSH-POS] Skipping queued operations because the locally cached license is expired, revoked, or unavailable.");
            return;
        }

        await PromoteLocalSyncIncidentsAsync(dbContext, "POS", stoppingToken);

        // Older builds classified SHIFT_LOCKED as a permanent conflict. It
        // is recoverable: the cloud can open/reuse the next approved shift
        // after rollover and Night Audit. Requeue only this exact conflict;
        // all other conflict types remain protected for manual review.
        var recoverableLockedEvents = await dbContext.SyncEvents
            .Where(e => e.Status == "CONFLICT"
                && e.ErrorCode == "SHIFT_LOCKED"
                && (e.EntityType == "POS_ORDER"
                    || e.EntityType == "POS_PAYMENT"
                    || e.EntityType == "POS_ORDER_ITEM"
                    || e.EntityType == "POS_KOT"))
            .ToListAsync(stoppingToken);
        if (recoverableLockedEvents.Any())
        {
            foreach (var evt in recoverableLockedEvents)
            {
                evt.Status = "FAILED";
                evt.ErrorCode = "SHIFT_REOPEN_PENDING";
                evt.ErrorMessage = "TRANSIENT: Waiting for approved POS shift recovery";
                evt.NextAttemptAt = DateTime.UtcNow;
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            _logger.LogInformation("[PUSH-POS] Requeued {EventCount} recoverable SHIFT_LOCKED event(s) for automatic shift recovery.", recoverableLockedEvents.Count);
        }

        // A transient failure must not become a permanent desktop tombstone.
        // Requeue only after a cooldown so an unavailable service cannot cause
        // a hot retry loop. Business-rule rejections remain dead-lettered for
        // staff review and are never replayed automatically.
        var posRetryCutoff = DateTime.UtcNow.AddMinutes(-DeadLetterRetryCooldownMinutes);
        var cooledPosFailures = await dbContext.SyncEvents
            .Where(e => e.Status == "DEAD_LETTER" || e.Status == "RETRY_EXHAUSTED")
            .ToListAsync(stoppingToken);
        var requeuedPosFailures = cooledPosFailures
            .Where(e => (e.LastAttemptAt ?? e.CreatedAt) <= posRetryCutoff)
            .Where(e => IsAutomaticallyRetryableError(e.ErrorMessage, e.ErrorCode))
            .ToList();
        if (requeuedPosFailures.Any())
        {
            foreach (var evt in requeuedPosFailures)
            {
                evt.Status = "FAILED";
                evt.AttemptCount = 0;
                evt.LastAttemptAt = null;
                evt.NextAttemptAt = DateTime.UtcNow;
                evt.ErrorMessage = $"TRANSIENT: Automatic retry after {DeadLetterRetryCooldownMinutes}-minute cooldown. Previous error: {FormatPushError(evt.ErrorMessage)}";
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            _logger.LogInformation("[PUSH-POS] Requeued {EventCount} cooled transient failure(s).", requeuedPosFailures.Count);
        }

        var deadEvents = await dbContext.SyncEvents
            .Where(e => (e.Status == "PENDING" || e.Status == "FAILED") && e.AttemptCount >= 5
                && (e.ErrorMessage == null || !e.ErrorMessage.StartsWith("TRANSIENT:")))
            .ToListAsync(stoppingToken);
        if (deadEvents.Any())
        {
            foreach (var evt in deadEvents) evt.Status = "DEAD_LETTER";
            await dbContext.SaveChangesAsync(stoppingToken);
        }

        // A permanently rejected ORDER_CREATED must stop its dependent local
        // events as well. Otherwise payment/completion events keep receiving
        // RETRYABLE_ORDER_NOT_FOUND forever even though the parent order can
        // never be materialized in the cloud.
        await DeadLetterDependentPosEventsAsync(dbContext, stoppingToken);

        var pendingEvents = await dbContext.SyncEvents
            .Where(e => e.Status == "PENDING" || e.Status == "FAILED")
            .OrderBy(e => e.SequenceNumber)
            .Take(100) // Batch push limit
            .ToListAsync(stoppingToken);

        if (!pendingEvents.Any()) return;

        // Apply exponential backoff in memory
        var now = DateTime.UtcNow;
        var backoffEvents = pendingEvents.Where(e => e.LastAttemptAt != null && e.LastAttemptAt.Value.AddSeconds(Math.Min(3600, Math.Pow(2, e.AttemptCount) * 5)) > now).ToList();
        var eligibleEvents = pendingEvents.Except(backoffEvents).ToList();

        if (!eligibleEvents.Any()) return;

        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) return;

        // Older desktop builds wrote POS events with UNKNOWN_DEVICE because
        // operator authentication read a different SecureStorage key. Rebind
        // those still-pending local events to this terminal once, so they are
        // not stranded by the terminal ownership filter below.
        var legacyDeviceEvents = eligibleEvents
            .Where(e => string.IsNullOrWhiteSpace(e.TerminalId)
                || e.TerminalId.Equals("UNKNOWN_DEVICE", StringComparison.OrdinalIgnoreCase))
            .ToList();
        foreach (var evt in legacyDeviceEvents)
        {
            evt.TerminalId = identity.DeviceId;
        }
        if (legacyDeviceEvents.Any())
        {
            await dbContext.SaveChangesAsync(stoppingToken);
            _logger.LogInformation("[PUSH-POS] Rebound {EventCount} legacy POS event(s) from UNKNOWN_DEVICE to {DeviceId}.",
                legacyDeviceEvents.Count, identity.DeviceId);
        }

        if (string.IsNullOrEmpty(identity.TerminalId))
        {
            _logger.LogWarning("[PUSH-POS] Skipping push: no registered terminal UUID is available. DeviceId={DeviceId} PropertyId={PropertyId}", identity.DeviceId, identity.PropertyId);
            return;
        }
        
        // Ensure we only push events for THIS terminal/device
        var terminalEvents = eligibleEvents
            .Where(e => e.TerminalId == identity.DeviceId || e.TerminalId == identity.TerminalId)
            .ToList();

        // Keep each order and reservation chain in sequence. A later event
        // must not jump over an earlier unresolved event for the same order or
        // reservation, even when the earlier event is in backoff or waiting for
        // manual review. Unrelated chains still sync normally.
        var unresolvedTerminalEvents = await dbContext.SyncEvents
            .Where(e => (e.TerminalId == identity.DeviceId || e.TerminalId == identity.TerminalId)
                && e.Status != "SYNCED")
            .ToListAsync(stoppingToken);
        var earliestUnresolvedByDependency = new Dictionary<string, LocalSyncEvent>(StringComparer.OrdinalIgnoreCase);
        foreach (var unresolvedEvent in unresolvedTerminalEvents)
        {
            foreach (var dependencyKey in GetPosDependencyKeys(unresolvedEvent))
            {
                if (!earliestUnresolvedByDependency.TryGetValue(dependencyKey, out var earliest)
                    || unresolvedEvent.SequenceNumber < earliest.SequenceNumber)
                {
                    earliestUnresolvedByDependency[dependencyKey] = unresolvedEvent;
                }
            }
        }
        var dependencyBlockedOperationIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var evt in terminalEvents)
        {
            foreach (var dependencyKey in GetPosDependencyKeys(evt))
            {
                if (earliestUnresolvedByDependency.TryGetValue(dependencyKey, out var earliest)
                    && !string.Equals(earliest.OperationId, evt.OperationId, StringComparison.Ordinal)
                    && earliest.SequenceNumber < evt.SequenceNumber)
                {
                    dependencyBlockedOperationIds.Add(evt.OperationId);
                    _logger.LogInformation(
                        "[PUSH-POS] Deferring {EntityType}/{OperationType} {OperationId}; earlier event {EarlierOperationId} for {DependencyKey} is not synchronized yet.",
                        evt.EntityType, evt.OperationType, evt.OperationId, earliest.OperationId, dependencyKey);
                    break;
                }
            }
        }

        // Never send a child POS event in the same batch as a new parent
        // order. The cloud processes events independently; if ORDER_CREATED
        // is rejected (for example because a modifier is no longer active),
        // PAYMENT_RECORDED/ORDER_COMPLETED would otherwise race ahead and
        // produce misleading ORDER_NOT_FOUND failures.
        var parentOrderIdsInBatch = terminalEvents
            .Where(e => e.EntityType == "POS_ORDER" && e.OperationType == "ORDER_CREATED")
            .Select(e => e.EntityId)
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var eventsToPush = terminalEvents
            .Where(e => !dependencyBlockedOperationIds.Contains(e.OperationId))
            .Where(e => !IsDependentOnNewOrder(e, parentOrderIdsInBatch))
            .ToList();
        if (!eventsToPush.Any()) return;

        _logger.LogInformation("[PUSH-POS] Preparing {EventCount} events. PropertyId={PropertyId} TerminalId={TerminalId} DeviceId={DeviceId}", eventsToPush.Count, identity.PropertyId, identity.TerminalId, identity.DeviceId);
        _lastPushAttemptAt = DateTime.UtcNow;
        _lastPushEndpoint = $"{_httpClient.BaseAddress}pos/sync/push";
        _lastPushBatchSize = eventsToPush.Count;
        _lastPushHttpStatus = null;

        var token = await GetActiveTokenAsync();
        if (string.IsNullOrEmpty(token))
        {
            _logger.LogWarning("[PUSH-POS] Skipping push: no device credential token is available. TerminalId={TerminalId}", identity.TerminalId);
            foreach (var evt in eventsToPush)
            {
                evt.Status = "FAILED";
                evt.ErrorMessage = "No device credential token available";
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            await QueuePosSyncSupportTicketAsync(dbContext, identity, eventsToPush, "No device credential token available; POS synchronization could not start.", stoppingToken);
            return;
        }
        _httpClient.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);

        // Mark as PROCESSING in-memory so they don't get double-pushed if loop overlaps
        foreach (var evt in eventsToPush)
        {
            evt.Status = "PROCESSING";
            evt.AttemptCount++;
            evt.LastAttemptAt = DateTime.UtcNow;
        }
        await dbContext.SaveChangesAsync(stoppingToken);

        try
        {
            var request = new HttpRequestMessage(HttpMethod.Post, "pos/sync/push");
            request.Content = JsonContent.Create(new
            {
                propertyId = identity.PropertyId,
                events = eventsToPush.Select(evt => new
                {
                    operationId = evt.OperationId,
                    sequenceNumber = evt.SequenceNumber,
                    terminalId = identity.TerminalId,
                    outletId = evt.OutletId,
                    sessionId = evt.SessionId,
                    operatorId = evt.OperatorId,
                    entityType = evt.EntityType,
                    entityId = evt.EntityId,
                    operationType = evt.OperationType,
                    payloadJson = evt.PayloadJson,
                    createdAt = evt.CreatedAt
                }).ToList()
            });
            _logger.LogInformation("[PUSH-POS] Sending POST to {BaseAddress}pos/sync/push. EventIds={EventIds}", _httpClient.BaseAddress, string.Join(",", eventsToPush.Select(evt => evt.OperationId)));
            
            var response = await _httpClient.SendAsync(request, stoppingToken);
            _lastPushHttpStatus = (int)response.StatusCode;
            var responseBody = await response.Content.ReadAsStringAsync(stoppingToken);
            _logger.LogInformation("[PUSH-POS] Server response HTTP {StatusCode}. Body={ResponseBody}", (int)response.StatusCode, responseBody.Length > 1000 ? responseBody[..1000] : responseBody);
            
            if (response.IsSuccessStatusCode)
            {
                var result = System.Text.Json.JsonSerializer.Deserialize<SyncPushResponse>(responseBody, new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                if (result != null)
                {
                    foreach (var evt in eventsToPush)
                    {
                        if (result.Accepted?.Contains(evt.OperationId) == true || result.AlreadyProcessed?.Contains(evt.OperationId) == true)
                        {
                            evt.Status = "SYNCED";
                            evt.ErrorCode = null;
                            evt.ErrorMessage = null;
                        }
                        else if (result.Rejected?.Contains(evt.OperationId) == true)
                        {
                            var rejectionError = result.Results?.FirstOrDefault(r => r.Id == evt.OperationId)?.Error
                                ?? "Rejected by cloud validation";
                            if (rejectionError.Contains("RETRYABLE_SHIFT_REOPEN", StringComparison.OrdinalIgnoreCase))
                            {
                                // The cloud has not yet confirmed that the
                                // business date, Night Audit, and previous
                                // shift approval allow automatic recovery.
                                // Keep the event in the outbox and retry after
                                // the next control-state refresh.
                                evt.Status = "FAILED";
                                evt.ErrorCode = "SHIFT_REOPEN_PENDING";
                                evt.ErrorMessage = $"TRANSIENT: {rejectionError}";
                                evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(30);
                            }
                            else if (rejectionError.Contains("SHIFT_LOCKED", StringComparison.OrdinalIgnoreCase))
                            {
                                // A locked shift is recoverable by the cloud
                                // shift-reopen protocol. Keep the original
                                // event and payment idempotency keys intact;
                                // the next retry will rebind it to the new
                                // approved shift when controls allow it.
                                evt.Status = "FAILED";
                                evt.ErrorCode = "SHIFT_REOPEN_PENDING";
                                evt.ErrorMessage = $"TRANSIENT: {rejectionError}";
                                evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(30);
                            }
                            else
                            {
                                var isRetryable = rejectionError.StartsWith("RETRYABLE_", StringComparison.OrdinalIgnoreCase);
                                evt.Status = isRetryable ? "FAILED" : "DEAD_LETTER";
                                evt.ErrorMessage = isRetryable ? $"TRANSIENT: {rejectionError}" : rejectionError;
                                if (!isRetryable) evt.NextAttemptAt = null;
                            }
                        }
                        else if (result.Results?.FirstOrDefault(r => r.Id == evt.OperationId)?.Status == "RETRY")
                        {
                            evt.Status = "FAILED";
                            evt.ErrorMessage = $"TRANSIENT: {result.Results.First(r => r.Id == evt.OperationId).Error ?? "Cloud requested a retry"}";
                        }
                        else if (result.Conflicts?.Contains(evt.OperationId) == true)
                        {
                            evt.Status = "CONFLICT";
                            evt.ErrorMessage = "Conflict detected by cloud";
                        }
                        else
                        {
                            // If it wasn't in any array, assume failed
                            evt.Status = "FAILED";
                            evt.ErrorMessage = "Cloud response omitted this event";
                        }
                    }
                }
            }
            else
            {
                _logger.LogWarning("[PUSH-POS] Push failed. HTTP {StatusCode} Body={ResponseBody}", (int)response.StatusCode, responseBody);
                foreach (var evt in eventsToPush) evt.Status = "FAILED";
                await dbContext.SaveChangesAsync(stoppingToken);
                throw new Exception($"Network error pushing POS events. Status: {response.StatusCode}");
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to push sync events");
            foreach (var evt in eventsToPush)
            {
                evt.Status = "FAILED";
                evt.ErrorMessage = $"TRANSIENT: {ex.Message}";
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            await QueuePosSyncSupportTicketAsync(dbContext, identity, eventsToPush, ex.Message, stoppingToken);
            throw;
        }

        await dbContext.SaveChangesAsync(stoppingToken);
        await QueuePosSyncSupportTicketAsync(
            dbContext,
            identity,
            eventsToPush.Where(evt => evt.Status is "DEAD_LETTER" or "CONFLICT"),
            "Cloud rejected or conflicted an offline POS synchronization event.",
            stoppingToken);

        // The parent rejection is now persisted, so dependent events that
        // were held back from the batch can be conclusively dead-lettered in
        // the same sync cycle.
        await DeadLetterDependentPosEventsAsync(dbContext, stoppingToken);
    }

    private static async Task QueuePosSyncSupportTicketAsync(
        LocalDbContext dbContext,
        SyncIdentity? identity,
        IEnumerable<LocalSyncEvent> failedEvents,
        string error,
        CancellationToken stoppingToken)
    {
        if (identity == null) return;
        var events = failedEvents.Where(evt => evt.OperationType != "SUPPORT_SYNC_ERROR").Take(20).ToList();
        if (events.Count == 0) return;
        var detailedError = string.Join("\n", new[] { error }.Concat(events.Select(evt => evt.ErrorMessage).Where(message => !string.IsNullOrWhiteSpace(message))).Distinct());
        // Keep the incident key independent of the current transport/error
        // text. DNS failures often change wording between attempts; the same
        // business events must still produce one consolidated support case.
        var seed = $"{identity.PropertyId}|{identity.TerminalId ?? identity.DeviceId}|POS|{string.Join(',', events.Select(evt => evt.OperationId).OrderBy(id => id, StringComparer.Ordinal))}";
        var digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(seed))).ToLowerInvariant();
        var idempotencyKey = $"SUPPORT_SYNC_ERROR:POS:{digest}";
        if (await dbContext.SyncEvents.AnyAsync(evt => evt.OperationId == idempotencyKey, stoppingToken)) return;
        var first = events[0];
        dbContext.SyncEvents.Add(new LocalSyncEvent
        {
            OperationId = idempotencyKey,
            SequenceNumber = (await dbContext.SyncEvents.MaxAsync(evt => (long?)evt.SequenceNumber, stoppingToken) ?? 0) + 1,
            TerminalId = identity.TerminalId ?? identity.DeviceId,
            EntityType = "SUPPORT",
            EntityId = identity.PropertyId,
            OperationType = "SUPPORT_SYNC_ERROR",
            PayloadJson = JsonSerializer.Serialize(new
            {
                failedEventType = first.OperationType,
                failedAggregateType = first.EntityType,
                failedAggregateId = first.EntityId,
                error = detailedError.Length > 4000 ? detailedError[..4000] : detailedError,
                attemptCount = first.AttemptCount,
                occurredAt = first.CreatedAt,
                eventCount = events.Count,
                eventIds = events.Select(evt => evt.OperationId).ToArray(),
            }),
            PayloadHash = digest,
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
        });
        await dbContext.SaveChangesAsync(stoppingToken);
    }

    private static bool IsDependentOnNewOrder(LocalSyncEvent evt, HashSet<string> parentOrderIds)
    {
        if (parentOrderIds.Count == 0) return false;
        if (evt.EntityType == "POS_ORDER"
            && evt.OperationType == "ORDER_CREATED") return false;
        if (evt.EntityType != "POS_ORDER"
            && evt.EntityType != "POS_PAYMENT"
            && evt.EntityType != "POS_ORDER_ITEM") return false;

        if (parentOrderIds.Contains(evt.EntityId)) return true;
        return parentOrderIds.Any(orderId =>
            evt.PayloadJson.Contains(orderId, StringComparison.OrdinalIgnoreCase));
    }

    private static async Task DeadLetterDependentPosEventsAsync(
        LocalDbContext dbContext,
        CancellationToken stoppingToken)
    {
        var rejectedOrders = await dbContext.SyncEvents
            .Where(e => e.Status == "DEAD_LETTER"
                && e.EntityType == "POS_ORDER"
                && e.OperationType == "ORDER_CREATED")
            .Select(e => new { e.EntityId, e.ErrorMessage })
            .ToListAsync(stoppingToken);

        if (rejectedOrders.Count == 0) return;

        var pendingDependents = await dbContext.SyncEvents
            .Where(e => e.Status == "PENDING" || e.Status == "FAILED" || e.Status == "PROCESSING")
            .Where(e => e.EntityType == "POS_PAYMENT"
                || e.EntityType == "POS_ORDER"
                || e.EntityType == "POS_ORDER_ITEM")
            .ToListAsync(stoppingToken);

        var changed = false;
        foreach (var rejectedOrder in rejectedOrders)
        {
            if (string.IsNullOrWhiteSpace(rejectedOrder.EntityId)) continue;
            var parentError = rejectedOrder.ErrorMessage ?? "The POS order was rejected by cloud validation.";

            foreach (var dependent in pendingDependents)
            {
                if (dependent.EntityType == "POS_ORDER"
                    && string.Equals(dependent.EntityId, rejectedOrder.EntityId, StringComparison.OrdinalIgnoreCase)
                    && dependent.OperationType == "ORDER_CREATED")
                {
                    continue;
                }

                if (!dependent.PayloadJson.Contains(rejectedOrder.EntityId, StringComparison.OrdinalIgnoreCase)
                    && !string.Equals(dependent.EntityId, rejectedOrder.EntityId, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                dependent.Status = "DEAD_LETTER";
                dependent.ErrorCode = "PARENT_ORDER_REJECTED";
                dependent.ErrorMessage = $"Blocked because POS order {rejectedOrder.EntityId} was rejected: {parentError}";
                dependent.NextAttemptAt = null;
                changed = true;
            }
        }

        if (changed) await dbContext.SaveChangesAsync(stoppingToken);
    }

    private class SyncPushResponse
    {
        public List<string>? Accepted { get; set; }
        public List<string>? AlreadyProcessed { get; set; }
        public List<string>? Rejected { get; set; }
        public List<string>? Conflicts { get; set; }
        public List<SyncPushResult>? Results { get; set; }
        public string? ServerCursor { get; set; }
    }

    private class SyncPushResult
    {
        public string? Id { get; set; }
        public string? Status { get; set; }
        public string? Error { get; set; }
    }

    private async Task PushKeycardAuditsAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

        var pendingAudits = await dbContext.KeycardAudits
            .Where(a => a.SyncStatus == "PENDING")
            .OrderBy(a => a.Timestamp)
            .Take(50)
            .ToListAsync(stoppingToken);

        if (!pendingAudits.Any()) return;

        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) return;

        _logger.LogInformation($"Pushing {pendingAudits.Count} keycard audits to cloud...");
        
        var token = await GetActiveTokenAsync();
        if (!string.IsNullOrEmpty(token))
        {
            _httpClient.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        }

        foreach (var audit in pendingAudits)
        {
            try
            {
                // In production, this pushes to the cloud /api/v1/hardware/keycards/audit endpoint
                var request = new HttpRequestMessage(HttpMethod.Post, "hardware/keycards/audit");
                request.Headers.Add("Idempotency-Key", audit.OperationId);
                request.Content = JsonContent.Create(new { propertyId = identity.PropertyId, audit = audit });
                
                var response = await _httpClient.SendAsync(request, stoppingToken);
                
                if (response.IsSuccessStatusCode)
                {
                    audit.SyncStatus = "SYNCED";
                }
                else
                {
                    _logger.LogWarning($"Failed to push keycard audit {audit.OperationId}. HTTP Status: {response.StatusCode}");
                    // Do not mark SYNCED. Leaves it in PENDING to retry on next cycle.
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, $"Failed to push keycard audit {audit.OperationId}");
                break; // Stop loop to retry later
            }
        }

        await dbContext.SaveChangesAsync(stoppingToken);
    }

    /// <summary>
    /// Pulls property config and staff records (with permissions) from the cloud.
    /// This is the authoritative source for:
    ///   - Property timezone and EarlyCheckinWindowHours
    ///   - Staff POS PIN hashes and permission arrays
    /// Applies changes to SQLite so the desktop can operate offline.
    /// </summary>
    private async Task PullUpdatesAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) throw new Exception("Terminal identity not provisioned or property ID missing.");
        
        var propertyId = identity.PropertyId;

        // Financial POS records are event-sourced locally. A pull must never
        // replace a record while any local event for that aggregate/session is
        // still pending, failed, processing, or conflicted.
        async Task<bool> HasPendingPosEventAsync(string aggregateId)
        {
            return await dbContext.SyncEvents.AnyAsync(e =>
                (e.EntityId == aggregateId || e.SessionId == aggregateId) &&
                (e.Status == "PENDING" || e.Status == "PROCESSING" || 
                 (e.Status == "FAILED" && e.AttemptCount < 5)), stoppingToken);
        }
        
        var token = await GetActiveTokenAsync();
        if (string.IsNullOrEmpty(token)) throw new Exception("No auth token available; skipping pull.");

        _httpClient.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);

        // Refresh the terminal license before applying the rest of the pull.
        // If the network is unavailable this safely leaves the last locally
        // validated license in place for offline operation.
        await RefreshTerminalLicenseAsync(dbContext, identity, token, stoppingToken);
        await RefreshTerminalEntitlementsAsync(dbContext, identity, token, stoppingToken);

        bool hasMore = true;
        int pageCount = 0;
        var cursorRecoveryAttempted = false;

        while (hasMore && !stoppingToken.IsCancellationRequested)
        {
            // Keep the cursor used for this request in memory.  The pull API
            // must advance it whenever it says that another page exists;
            // otherwise this loop downloads the same page forever.
            var pullCursorKey = PullCursorKey(identity);
            var lastPullStr = Preferences.Get(pullCursorKey, "");
            var isIncremental = !string.IsNullOrEmpty(lastPullStr);
            var cursorParam = isIncremental ? $"&cursor={Uri.EscapeDataString(lastPullStr)}" : "";
            var blockingSessionIds = await dbContext.PosSessions
                .Where(s => s.PropertyId == propertyId &&
                    (s.ControlStatus == "SUBMITTED" || s.ControlStatus == "UNDER_REVIEW" ||
                     s.ControlStatus == "RETURNED" || s.ControlStatus == "HANDOVER_PENDING" ||
                     (string.IsNullOrEmpty(s.ControlStatus) &&
                      (s.Status == "RECONCILIATION_REQUIRED" || s.Status == "CLOSING"))))
                .Select(s => s.Id)
                .Take(100)
                .ToListAsync(stoppingToken);
            var reconcileSessionParam = blockingSessionIds.Count > 0
                ? $"&reconcilePosSessionIds={Uri.EscapeDataString(string.Join(',', blockingSessionIds))}"
                : "";

            var response = await _httpClient.GetAsync(
                $"sync/pull?propertyId={Uri.EscapeDataString(identity.PropertyId)}{cursorParam}{reconcileSessionParam}&limit=500&includeGuests=false",
                stoppingToken);

            if (!response.IsSuccessStatusCode)
            {
                if ((int)response.StatusCode == 401 || (int)response.StatusCode == 403)
                {
                    if (await TryRefreshDeviceTokenAsync(stoppingToken))
                    {
                        throw new Exception("Refreshed device token. Will retry pull in next cycle.");
                    }
                    BroadcastHealth(SyncState.ERROR, null, "AUTH_ERROR", 0, 1, $"Auth failed: {response.StatusCode}. Please re-authenticate.");
                }
                throw new Exception($"Sync pull returned {(int)response.StatusCode}");
            }

            var json = await response.Content.ReadAsStringAsync(stoppingToken);
            using var doc = System.Text.Json.JsonDocument.Parse(json);
            var root = doc.RootElement;

            await ApplyOfflineBookingNotificationsAsync(dbContext, root, propertyId, stoppingToken);
            await ApplyFrontDeskOpsPullAsync(dbContext, root, propertyId, stoppingToken);

            pageCount++;
            hasMore = root.TryGetProperty("hasMore", out var hm) && hm.GetBoolean();
            var nextCursor = root.TryGetProperty("syncedAt", out var sa) && sa.ValueKind != System.Text.Json.JsonValueKind.Null ? sa.GetString() : null;

            if (hasMore && string.IsNullOrWhiteSpace(nextCursor))
            {
                throw new InvalidOperationException(
                    $"General sync returned more pages without a cursor (page {pageCount}).");
            }

            if (hasMore && !string.IsNullOrEmpty(lastPullStr) &&
                string.Equals(lastPullStr, nextCursor, StringComparison.Ordinal))
            {
                // Older pull cursors contain only millisecond precision while
                // PostgreSQL may contain microseconds. If the server cuts a
                // page inside that same millisecond, retry once from a clean
                // snapshot instead of repeatedly requesting the same page.
                if (!cursorRecoveryAttempted)
                {
                    cursorRecoveryAttempted = true;
                    Preferences.Remove(pullCursorKey);
                    _logger.LogWarning(
                        "General sync cursor did not advance at {Cursor}; resetting the local pull cursor and retrying a full pull.",
                        lastPullStr);
                    pageCount = 0;
                    hasMore = true;
                    continue;
                }

                throw new InvalidOperationException(
                    $"General sync cursor did not advance on page {pageCount}: {nextCursor}");
            }

            try
            {
            // ---- Apply property config ------------------------------------
            if (root.TryGetProperty("property", out var propEl))
            {
                var localProp = await dbContext.Properties
                    .FirstOrDefaultAsync(p => p.Id == propertyId, stoppingToken);

                if (localProp != null)
                {
                    if (propEl.TryGetProperty("name", out var name))
                        localProp.Name = name.GetString() ?? localProp.Name;
                    
                    if (propEl.TryGetProperty("code", out var code))
                        localProp.Code = code.GetString() ?? localProp.Code;

                    if (propEl.TryGetProperty("city", out var city))
                        localProp.City = city.GetString() ?? localProp.City;
                    
                    if (propEl.TryGetProperty("currency", out var curr))
                        localProp.Currency = curr.GetString() ?? localProp.Currency;

                    if (propEl.TryGetProperty("timezone", out var tz))
                        localProp.Timezone = tz.GetString() ?? localProp.Timezone;

                    if (propEl.TryGetProperty("earlyCheckinWindowHours", out var eciw))
                        localProp.EarlyCheckinWindowHours = eciw.GetInt32();

                    if (propEl.TryGetProperty("bankingModel", out var bm))
                        localProp.BankingModel = bm.GetString() ?? localProp.BankingModel;

                    if (propEl.TryGetProperty("keyAccessMode", out var kam))
                    {
                        var mode = kam.GetString()?.ToUpperInvariant();
                        if (mode is "MANUAL_KEY" or "HARDWARE_ENCODER") localProp.KeyAccessMode = mode;
                    }

                    if (propEl.TryGetProperty("fnbInventoryControlMode", out var fnbInventoryMode)
                        && fnbInventoryMode.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        var mode = fnbInventoryMode.GetString()?.ToUpperInvariant();
                        if (mode is "SALE_ONLY" or "DEDUCT") localProp.FnbInventoryControlMode = mode;
                    }

                    if (propEl.TryGetProperty("depositApprovalThreshold", out var dat) && dat.TryGetDecimal(out var depositThreshold))
                        localProp.DepositApprovalThreshold = depositThreshold;
                    if (propEl.TryGetProperty("creditAdjustmentApprovalThreshold", out var caat) && caat.TryGetDecimal(out var creditThreshold))
                        localProp.CreditAdjustmentApprovalThreshold = creditThreshold;
                    if (propEl.TryGetProperty("refundApprovalThreshold", out var rat) && rat.TryGetDecimal(out var refundThreshold))
                        localProp.RefundApprovalThreshold = refundThreshold;
                    if (propEl.TryGetProperty("offlineHighValueDepositPolicy", out var ohp))
                        localProp.OfflineHighValueDepositPolicy = ohp.GetString() ?? localProp.OfflineHighValueDepositPolicy;
                    if (propEl.TryGetProperty("noShowCutoffTime", out var nsc))
                        localProp.NoShowCutoffTime = nsc.GetString() ?? localProp.NoShowCutoffTime;
                    if (propEl.TryGetProperty("noShowGracePeriodMinutes", out var nsg) && nsg.TryGetInt32(out var graceMinutes))
                        localProp.NoShowGracePeriodMinutes = Math.Max(0, graceMinutes);
                    if (propEl.TryGetProperty("noShowChargeType", out var nsct))
                        localProp.NoShowChargeType = nsct.GetString() ?? localProp.NoShowChargeType;
                    if (propEl.TryGetProperty("noShowChargeValue", out var nscv) && nscv.TryGetDecimal(out var chargeValue))
                        localProp.NoShowChargeValue = Math.Max(0, chargeValue);
                    if (propEl.TryGetProperty("noShowRefundableUnusedNights", out var nsr))
                        localProp.NoShowRefundableUnusedNights = nsr.ValueKind == System.Text.Json.JsonValueKind.True;
                    if (propEl.TryGetProperty("noShowAllowReinstatement", out var nsa))
                        localProp.NoShowAllowReinstatement = nsa.ValueKind == System.Text.Json.JsonValueKind.True;
                    if (propEl.TryGetProperty("noShowReinstatementRequiresApproval", out var nsra))
                        localProp.NoShowReinstatementRequiresApproval = nsra.ValueKind == System.Text.Json.JsonValueKind.True;
                    if (propEl.TryGetProperty("rateBreakdownConfigVersion", out var rbv) && rbv.TryGetInt32(out var serverVer))
                    {
                        // Stale-config protection: only update if server version >= local version
                        if (serverVer >= localProp.RateBreakdownConfigVersion)
                        {
                            localProp.RateBreakdownConfigVersion = serverVer;
                            if (propEl.TryGetProperty("rateBreakdownJson", out var rbj) && rbj.ValueKind != System.Text.Json.JsonValueKind.Null)
                            {
                                var rawJson = rbj.GetString();
                                if (!string.IsNullOrWhiteSpace(rawJson))
                                {
                                    try
                                    {
                                        using var parsedTest = System.Text.Json.JsonDocument.Parse(rawJson);
                                        localProp.RateBreakdownJson = rawJson;
                                    }
                                    catch
                                    {
                                        // Do not overwrite existing valid config if incoming payload is malformed
                                    }
                                }
                            }
                        }
                    }
                    else if (propEl.TryGetProperty("rateBreakdownJson", out var rbjFallback) && rbjFallback.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        var rawJson = rbjFallback.GetString();
                        if (!string.IsNullOrWhiteSpace(rawJson))
                        {
                            try
                            {
                                using var parsedTest = System.Text.Json.JsonDocument.Parse(rawJson);
                                localProp.RateBreakdownJson = rawJson;
                            }
                            catch
                            {
                                // Never replace a valid local configuration with malformed legacy payload.
                            }
                        }
                    }

                    if (propEl.TryGetProperty("checkInTime", out var cit) && cit.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrWhiteSpace(cit.GetString()))
                        localProp.CheckInTime = cit.GetString()!;
                    if (propEl.TryGetProperty("checkOutTime", out var cot) && cot.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrWhiteSpace(cot.GetString()))
                        localProp.CheckOutTime = cot.GetString()!;
                    if (propEl.TryGetProperty("stayTimingPolicyJson", out var stp) && stp.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrWhiteSpace(stp.GetString()) && stp.GetString() != "null")
                        localProp.StayTimingPolicyJson = stp.GetString();
                    if (propEl.TryGetProperty("guestServiceCatalogJson", out var gsc) && gsc.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrWhiteSpace(gsc.GetString()) && gsc.GetString() != "null")
                        localProp.GuestServiceCatalogJson = gsc.GetString();

                    if (root.TryGetProperty("syncedAt", out var syncedAtEl))
                    {
                        // Removed inline LastPull setting to rely on nextCursor at the end of the batch
                    }

                    if (propEl.TryGetProperty("businessDate", out var bd) &&
                        bd.ValueKind != System.Text.Json.JsonValueKind.Null && TryParseUtcDateOnly(bd.GetString(), out var parsedDate))
                        localProp.BusinessDate = parsedDate;
                    if (propEl.TryGetProperty("breakfastEligibilitySnapshotDate", out var besd))
                        localProp.BreakfastEligibilitySnapshotDate = besd.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(besd.GetString(), out var parsedBreakfastSnapshotDate)
                            ? parsedBreakfastSnapshotDate
                            : null;
                    if (propEl.TryGetProperty("auditStatus", out var auditStatus) && auditStatus.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.AuditStatus = auditStatus.GetString() ?? localProp.AuditStatus;
                    if (propEl.TryGetProperty("kitchenServiceOutletId", out var kitchenOutlet) && kitchenOutlet.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.KitchenServiceOutletId = kitchenOutlet.GetString();
                    if (propEl.TryGetProperty("address", out var address) && address.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.Address = address.GetString() ?? localProp.Address;
                    if (propEl.TryGetProperty("city", out var cityContact) && cityContact.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.City = cityContact.GetString() ?? localProp.City;
                    if (propEl.TryGetProperty("state", out var state) && state.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.State = state.GetString() ?? localProp.State;
                    if (propEl.TryGetProperty("phone", out var phone) && phone.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.Phone = phone.GetString() ?? localProp.Phone;
                    if (propEl.TryGetProperty("email", out var email) && email.ValueKind != System.Text.Json.JsonValueKind.Null)
                        localProp.Email = email.GetString() ?? localProp.Email;
                }
                else
                {
                    localProp = new LodgeCore.Desktop.Data.Entities.LocalProperty
                    {
                        Id = propertyId,
                        Name = propEl.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "Unknown" : "Unknown",
                        Code = propEl.TryGetProperty("code", out var c) && c.ValueKind != System.Text.Json.JsonValueKind.Null ? c.GetString() ?? "" : "",
                        Address = propEl.TryGetProperty("address", out var addr2) && addr2.ValueKind != System.Text.Json.JsonValueKind.Null ? addr2.GetString() ?? "" : "",
                        City = propEl.TryGetProperty("city", out var cy) && cy.ValueKind != System.Text.Json.JsonValueKind.Null ? cy.GetString() ?? "" : "",
                        State = propEl.TryGetProperty("state", out var state2) && state2.ValueKind != System.Text.Json.JsonValueKind.Null ? state2.GetString() ?? "" : "",
                        Phone = propEl.TryGetProperty("phone", out var phone2) && phone2.ValueKind != System.Text.Json.JsonValueKind.Null ? phone2.GetString() ?? "" : "",
                        Email = propEl.TryGetProperty("email", out var email2) && email2.ValueKind != System.Text.Json.JsonValueKind.Null ? email2.GetString() ?? "" : "",
                        Currency = propEl.TryGetProperty("currency", out var cur) && cur.ValueKind != System.Text.Json.JsonValueKind.Null ? cur.GetString() ?? "NGN" : "NGN",
                        Timezone = propEl.TryGetProperty("timezone", out var tz2) && tz2.ValueKind != System.Text.Json.JsonValueKind.Null ? tz2.GetString() ?? "Africa/Lagos" : "Africa/Lagos",
                        IsActive = true,
                        EarlyCheckinWindowHours = propEl.TryGetProperty("earlyCheckinWindowHours", out var eciw2) ? eciw2.GetInt32() : 2,
                        BankingModel = propEl.TryGetProperty("bankingModel", out var bm2) && bm2.ValueKind != System.Text.Json.JsonValueKind.Null ? bm2.GetString() ?? "SERVER_BANKING" : "SERVER_BANKING",
                        KeyAccessMode = propEl.TryGetProperty("keyAccessMode", out var kam2) && kam2.GetString()?.ToUpperInvariant() is "MANUAL_KEY" ? "MANUAL_KEY" : "HARDWARE_ENCODER",
                        DepositApprovalThreshold = propEl.TryGetProperty("depositApprovalThreshold", out var dat2) && dat2.TryGetDecimal(out var depositThreshold2) ? depositThreshold2 : 250000m,
                        CreditAdjustmentApprovalThreshold = propEl.TryGetProperty("creditAdjustmentApprovalThreshold", out var caat2) && caat2.TryGetDecimal(out var creditThreshold2) ? creditThreshold2 : 1m,
                        RefundApprovalThreshold = propEl.TryGetProperty("refundApprovalThreshold", out var rat2) && rat2.TryGetDecimal(out var refundThreshold2) ? refundThreshold2 : 1m,
                        OfflineHighValueDepositPolicy = propEl.TryGetProperty("offlineHighValueDepositPolicy", out var ohp2) && ohp2.ValueKind != System.Text.Json.JsonValueKind.Null ? ohp2.GetString() ?? "BLOCK" : "BLOCK",
                        NoShowCutoffTime = propEl.TryGetProperty("noShowCutoffTime", out var nsc2) && nsc2.ValueKind != System.Text.Json.JsonValueKind.Null ? nsc2.GetString() ?? "02:00" : "02:00",
                        NoShowGracePeriodMinutes = propEl.TryGetProperty("noShowGracePeriodMinutes", out var nsg2) && nsg2.TryGetInt32(out var graceMinutes2) ? Math.Max(0, graceMinutes2) : 0,
                        NoShowChargeType = propEl.TryGetProperty("noShowChargeType", out var nsct2) && nsct2.ValueKind != System.Text.Json.JsonValueKind.Null ? nsct2.GetString() ?? "FIRST_NIGHT" : "FIRST_NIGHT",
                        NoShowChargeValue = propEl.TryGetProperty("noShowChargeValue", out var nscv2) && nscv2.TryGetDecimal(out var chargeValue2) ? Math.Max(0, chargeValue2) : 0,
                        NoShowRefundableUnusedNights = !propEl.TryGetProperty("noShowRefundableUnusedNights", out var nsr2) || nsr2.ValueKind == System.Text.Json.JsonValueKind.True,
                        NoShowAllowReinstatement = !propEl.TryGetProperty("noShowAllowReinstatement", out var nsa2) || nsa2.ValueKind == System.Text.Json.JsonValueKind.True,
                        NoShowReinstatementRequiresApproval = !propEl.TryGetProperty("noShowReinstatementRequiresApproval", out var nsra2) || nsra2.ValueKind == System.Text.Json.JsonValueKind.True,
                        KitchenServiceOutletId = propEl.TryGetProperty("kitchenServiceOutletId", out var kitchenOutlet2) && kitchenOutlet2.ValueKind != System.Text.Json.JsonValueKind.Null ? kitchenOutlet2.GetString() : null,
                        FnbInventoryControlMode = propEl.TryGetProperty("fnbInventoryControlMode", out var fnbInventoryMode2) && fnbInventoryMode2.ValueKind != System.Text.Json.JsonValueKind.Null && (fnbInventoryMode2.GetString()?.ToUpperInvariant() is "SALE_ONLY" or "DEDUCT") ? fnbInventoryMode2.GetString()!.ToUpperInvariant() : "DEDUCT",
                        AuditStatus = propEl.TryGetProperty("auditStatus", out var auditStatus2) && auditStatus2.ValueKind != System.Text.Json.JsonValueKind.Null ? auditStatus2.GetString() ?? "OPEN" : "OPEN",
                        BusinessDate = propEl.TryGetProperty("businessDate", out var bd2) && bd2.ValueKind != System.Text.Json.JsonValueKind.Null && TryParseUtcDateOnly(bd2.GetString(), out var parsedDate2) ? parsedDate2 : DateTime.UtcNow.Date
                    };
                    if (propEl.TryGetProperty("breakfastEligibilitySnapshotDate", out var besd2) &&
                        besd2.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(besd2.GetString(), out var parsedBreakfastSnapshotDate2))
                        localProp.BreakfastEligibilitySnapshotDate = parsedBreakfastSnapshotDate2;
                    dbContext.Properties.Add(localProp);
                }
            }

            // Persist the property control state as soon as it is applied.
            // A later, unrelated pull section must not be able to discard a
            // completed Night Audit/business-date update and leave POS login
            // blocked on an old SQLite snapshot.
            if (root.TryGetProperty("property", out _))
                await dbContext.SaveChangesAsync(stoppingToken);

            if (root.TryGetProperty("poolSnapshot", out var poolSnapshot) && poolSnapshot.ValueKind == JsonValueKind.Object)
            {
                var poolMeta = await dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton", stoppingToken);
                if (poolMeta == null)
                {
                    poolMeta = new LodgeCore.Desktop.Data.Entities.LocalSyncMetadata { Id = "singleton", SchemaVersion = "1.0" };
                    dbContext.SyncMetadata.Add(poolMeta);
                }
                poolMeta.PoolSnapshotJson = poolSnapshot.GetRawText();
            }
            if (root.TryGetProperty("spaSnapshot", out var spaSnapshot) && spaSnapshot.ValueKind == JsonValueKind.Object)
            {
                var spaMeta = await dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton", stoppingToken);
                if (spaMeta == null)
                {
                    spaMeta = new LodgeCore.Desktop.Data.Entities.LocalSyncMetadata { Id = "singleton", SchemaVersion = "1.0" };
                    dbContext.SyncMetadata.Add(spaMeta);
                }

                try
                {
                    var incomingObj = System.Text.Json.Nodes.JsonNode.Parse(spaSnapshot.GetRawText())?.AsObject();
                    if (incomingObj != null && !string.IsNullOrWhiteSpace(spaMeta.SpaSnapshotJson))
                    {
                        var existingObj = System.Text.Json.Nodes.JsonNode.Parse(spaMeta.SpaSnapshotJson)?.AsObject();
                        var existingOrders = existingObj?["recentOrders"] as System.Text.Json.Nodes.JsonArray;
                        var incomingOrders = incomingObj["recentOrders"] as System.Text.Json.Nodes.JsonArray ?? new System.Text.Json.Nodes.JsonArray();
                        if (existingOrders != null && existingOrders.Count > 0)
                        {
                            var seenIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                            foreach (var o in incomingOrders.OfType<System.Text.Json.Nodes.JsonObject>())
                            {
                                var id = o["id"]?.GetValue<string>();
                                if (!string.IsNullOrWhiteSpace(id)) seenIds.Add(id);
                            }

                            var unsyncedIds = await dbContext.OutboxEvents
                                .AsNoTracking()
                                .Where(e => e.PropertyId == propertyId && e.AggregateType == "SPA" && e.EventType == "SPA_POS_CHECKOUT" && e.Status != "SYNCED")
                                .Select(e => e.AggregateId)
                                .ToListAsync(stoppingToken);
                            var unsyncedSet = new HashSet<string>(unsyncedIds.Where(x => !string.IsNullOrWhiteSpace(x))!, StringComparer.OrdinalIgnoreCase);

                            var preserved = new List<System.Text.Json.Nodes.JsonObject>();
                            foreach (var o in existingOrders.OfType<System.Text.Json.Nodes.JsonObject>())
                            {
                                var id = o["id"]?.GetValue<string>();
                                if (string.IsNullOrWhiteSpace(id) || seenIds.Contains(id)) continue;
                                if (unsyncedSet.Contains(id) || id.StartsWith("spa-pos-", StringComparison.OrdinalIgnoreCase))
                                {
                                    preserved.Add(o.DeepClone().AsObject());
                                    seenIds.Add(id);
                                }
                            }
                            if (preserved.Count > 0)
                            {
                                for (var i = preserved.Count - 1; i >= 0; i--)
                                {
                                    incomingOrders.Insert(0, preserved[i]);
                                }
                                incomingObj["recentOrders"] = incomingOrders;
                            }
                        }
                        spaMeta.SpaSnapshotJson = incomingObj.ToJsonString(new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
                    }
                    else
                    {
                        spaMeta.SpaSnapshotJson = spaSnapshot.GetRawText();
                    }
                }
                catch
                {
                    spaMeta.SpaSnapshotJson = spaSnapshot.GetRawText();
                }
            }

            if (root.TryGetProperty("cashAccounts", out var cashAccountsArray) && cashAccountsArray.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                var cashAccountIndex = 0;
                var cashAccountCount = cashAccountsArray.GetArrayLength();
                foreach (var accountEl in cashAccountsArray.EnumerateArray())
                {
                    cashAccountIndex++;
                    BroadcastHealth(SyncState.SYNCING, null, "CASH_ACCOUNTS", cashAccountIndex, cashAccountCount, "Syncing cash accounts...");
                    var accountId = accountEl.TryGetProperty("id", out var accountIdEl) ? accountIdEl.GetString() : null;
                    if (string.IsNullOrWhiteSpace(accountId)) continue;

                    var account = await dbContext.CashAccounts.FirstOrDefaultAsync(a => a.Id == accountId, stoppingToken);
                    if (account == null)
                    {
                        account = new LodgeCore.Desktop.Data.Entities.LocalCashAccount { Id = accountId, PropertyId = propertyId };
                        dbContext.CashAccounts.Add(account);
                    }

                    account.PropertyId = propertyId;
                    account.OutletId = accountEl.TryGetProperty("outletId", out var outletIdEl) && outletIdEl.ValueKind != System.Text.Json.JsonValueKind.Null ? outletIdEl.GetString() : null;
                    account.Name = accountEl.TryGetProperty("name", out var accountNameEl) ? accountNameEl.GetString() ?? account.Name : account.Name;
                    account.Type = accountEl.TryGetProperty("type", out var accountTypeEl) ? accountTypeEl.GetString() ?? account.Type : account.Type;
                    account.OwnerId = accountEl.TryGetProperty("ownerId", out var ownerIdEl) && ownerIdEl.ValueKind != System.Text.Json.JsonValueKind.Null ? ownerIdEl.GetString() : null;
                    account.Balance = accountEl.TryGetProperty("balance", out var balanceEl)
                        ? balanceEl.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(balanceEl.GetString(), out var balanceFromString)
                            ? balanceFromString
                            : balanceEl.ValueKind == System.Text.Json.JsonValueKind.Number && balanceEl.TryGetDecimal(out var balanceFromNumber)
                                ? balanceFromNumber
                                : account.Balance
                        : account.Balance;
                    account.IsActive = !accountEl.TryGetProperty("isActive", out var activeEl) || activeEl.ValueKind == System.Text.Json.JsonValueKind.True;
                }
            }

            // ---- Apply staff records --------------------------------------
            if (root.TryGetProperty("staff", out var staffArray))
            {
                var incomingStaffIds = new HashSet<string>();
                var staffArrayLength = staffArray.GetArrayLength();
                var currentIndex = 0;

                foreach (var staffEl in staffArray.EnumerateArray())
                {
                    currentIndex++;
                    BroadcastHealth(SyncState.SYNCING, null, "STAFF", currentIndex, staffArrayLength, "Downloading staff...");

                    var staffId = staffEl.GetProperty("id").GetString() ?? "";
                    if (string.IsNullOrEmpty(staffId)) continue;

                    var existing = await dbContext.Staff
                        .FirstOrDefaultAsync(s => s.Id == staffId, stoppingToken);

                    if (existing != null)
                    {
                        // Update mutable fields — never overwrite Id
                        // Keep the local cache explicitly bound to the terminal
                        // property; a reused/stale cache must not retain the
                        // previous property's staff scope.
                        existing.PropertyId = propertyId;
                        existing.FirstName = staffEl.TryGetProperty("firstName", out var fn) && fn.ValueKind != System.Text.Json.JsonValueKind.Null ? fn.GetString() ?? existing.FirstName : existing.FirstName;
                        existing.LastName = staffEl.TryGetProperty("lastName", out var ln) && ln.ValueKind != System.Text.Json.JsonValueKind.Null ? ln.GetString() ?? existing.LastName : existing.LastName;
                        existing.Role = staffEl.TryGetProperty("role", out var role) && role.ValueKind != System.Text.Json.JsonValueKind.Null ? role.GetString() ?? existing.Role : existing.Role;
                        existing.PosPinHash = staffEl.TryGetProperty("posPinHash", out var pin)
                            ? (pin.GetString() ?? "") : existing.PosPinHash;
                        existing.PosTokenVersion = staffEl.TryGetProperty("posTokenVersion", out var tv)
                            ? tv.GetInt32() : existing.PosTokenVersion;
                        existing.IsActive = staffEl.TryGetProperty("isActive", out var ia)
                            ? ia.GetBoolean() : existing.IsActive;
                        existing.HasPosAccess = staffEl.TryGetProperty("hasPosAccess", out var hpa)
                            ? hpa.GetBoolean() : existing.HasPosAccess;
                        existing.PermissionsJson = staffEl.TryGetProperty("permissionsJson", out var pj) && pj.ValueKind != System.Text.Json.JsonValueKind.Null ? pj.GetString() ?? existing.PermissionsJson : existing.PermissionsJson;
                        existing.AllowedOutletIds = staffEl.TryGetProperty("allowedOutletIds", out var aoi) && aoi.ValueKind == System.Text.Json.JsonValueKind.Array
                            ? aoi.GetRawText() : existing.AllowedOutletIds;
                    }
                    else
                    {
                        // New staff member — add to local DB
                        dbContext.Staff.Add(new LodgeCore.Desktop.Data.Entities.LocalStaff
                        {
                            Id              = staffId,
                            PropertyId      = propertyId,
                            FirstName       = staffEl.TryGetProperty("firstName", out var fn2) && fn2.ValueKind != System.Text.Json.JsonValueKind.Null ? fn2.GetString() ?? "" : "",
                            LastName        = staffEl.TryGetProperty("lastName",  out var ln2) ? ln2.GetString() ?? "" : "",
                            Role            = staffEl.TryGetProperty("role",      out var role2) ? role2.GetString() ?? "" : "",
                            PosPinHash      = staffEl.TryGetProperty("posPinHash", out var pin2) ? (pin2.GetString() ?? "") : "",
                            PosTokenVersion = staffEl.TryGetProperty("posTokenVersion", out var tv2) ? tv2.GetInt32() : 1,
                            IsActive        = staffEl.TryGetProperty("isActive",   out var ia2) && ia2.GetBoolean(),
                            HasPosAccess    = staffEl.TryGetProperty("hasPosAccess", out var hpa2) && hpa2.GetBoolean(),
                            PermissionsJson = staffEl.TryGetProperty("permissionsJson", out var pj2) && pj2.ValueKind != System.Text.Json.JsonValueKind.Null ? pj2.GetString() ?? "[]" : "[]",
                            AllowedOutletIds = staffEl.TryGetProperty("allowedOutletIds", out var aoi2) && aoi2.ValueKind == System.Text.Json.JsonValueKind.Array ? aoi2.GetRawText() : "[]",
                        });
                    }
                    
                    incomingStaffIds.Add(staffId);
                }

                // SECURITY: Remove local staff that were excluded from the sync payload
                // (e.g. fired, POS access revoked, or property access removed).
                // Failing to delete these would allow indefinitely cached PIN logins.
                var obsoleteStaff = await dbContext.Staff
                    .Where(s => !incomingStaffIds.Contains(s.Id))
                    .ToListAsync(stoppingToken);

                if (obsoleteStaff.Any() && !isIncremental)
                {
                    dbContext.Staff.RemoveRange(obsoleteStaff);
                    _logger.LogInformation($"Removed {obsoleteStaff.Count} revoked staff members.");
                }
            }

            // ---- Apply Front Desk Operational Cache -------------------------
            
            // 1. Room Types
            if (root.TryGetProperty("roomTypes", out var rtArray))
            {
                var len = rtArray.GetArrayLength();
                var i = 0;
                foreach (var el in rtArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "ROOM_TYPES", i, len, "Syncing room types...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var rt = await dbContext.RoomTypes.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (rt == null)
                    {
                        rt = new LodgeCore.Desktop.Data.Entities.LocalRoomType { Id = id, PropertyId = propertyId, CreatedAt = DateTime.UtcNow };
                        dbContext.RoomTypes.Add(rt);
                    }
                    // Room-type identity is property-scoped in the offline
                    // cache. Refresh it on every pull so a reused local DB
                    // cannot hide valid types from the active property.
                    rt.PropertyId = propertyId;
                    rt.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    rt.Code = el.TryGetProperty("code", out var cd) && cd.ValueKind != System.Text.Json.JsonValueKind.Null ? cd.GetString() ?? "" : "";
                    rt.Description = el.TryGetProperty("description", out var d) && d.ValueKind != System.Text.Json.JsonValueKind.Null ? d.GetString() : null;
                    if (el.TryGetProperty("baseRate", out var br) && br.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        rt.BasePrice = br.ValueKind == System.Text.Json.JsonValueKind.Number && br.TryGetDecimal(out var baseRateNumber)
                            ? baseRateNumber
                            : decimal.TryParse(br.GetString(), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var baseRateText)
                                ? baseRateText
                                : 0m;
                    }
                    else rt.BasePrice = 0m;
                    rt.Currency = el.TryGetProperty("currency", out var curr) && curr.ValueKind != System.Text.Json.JsonValueKind.Null ? curr.GetString() ?? "NGN" : "NGN";
                    rt.MaxOccupancy = el.TryGetProperty("maxOccupancy", out var mo) ? mo.GetInt32() : 2;
                    rt.MaxAdults = el.TryGetProperty("maxAdults", out var ma) ? ma.GetInt32() : 2;
                    rt.MaxChildren = el.TryGetProperty("maxChildren", out var mc) ? mc.GetInt32() : 0;
                    rt.DefaultBedConfig = el.TryGetProperty("defaultBedConfig", out var dbc) && dbc.ValueKind != System.Text.Json.JsonValueKind.Null ? dbc.GetString() : null;
                    rt.IsActive = el.TryGetProperty("isActive", out var ia) ? ia.GetBoolean() : true;
                    rt.ReferralEnabled = !el.TryGetProperty("referralEnabled", out var re) || re.ValueKind == System.Text.Json.JsonValueKind.Null || re.GetBoolean();
                    rt.ReferralCommissionMode = el.TryGetProperty("referralCommissionMode", out var rcm) && rcm.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? rcm.GetString() ?? "PERCENT"
                        : "PERCENT";
                    if (el.TryGetProperty("referralCommissionValue", out var rcv) && rcv.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        rt.ReferralCommissionValue = rcv.ValueKind == System.Text.Json.JsonValueKind.Number && rcv.TryGetDecimal(out var commissionNumber)
                            ? commissionNumber
                            : decimal.TryParse(rcv.GetString(), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var commissionText)
                                ? commissionText
                                : 0m;
                    }
                    else rt.ReferralCommissionValue = 0m;
                    rt.UpdatedAt = DateTime.UtcNow;
                }
            }

            // 1.5. Corporate Accounts
            if (root.TryGetProperty("corporateAccounts", out var corpAccArray))
            {
                var len = corpAccArray.GetArrayLength();
                var i = 0;
                foreach (var el in corpAccArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "CORPORATE_ACCOUNTS", i, len, "Syncing corporate accounts...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var ca = await dbContext.CorporateAccounts.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (ca == null)
                    {
                        ca = new LodgeCore.Desktop.Data.Entities.LocalCorporateAccount { Id = id, PropertyId = propertyId, UpdatedAt = DateTime.UtcNow };
                        dbContext.CorporateAccounts.Add(ca);
                    }
                    ca.OrganizationId = el.TryGetProperty("organizationId", out var org) && org.ValueKind != System.Text.Json.JsonValueKind.Null ? org.GetString() ?? "" : "";
                    ca.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    ca.Code = el.TryGetProperty("code", out var cd) && cd.ValueKind != System.Text.Json.JsonValueKind.Null ? cd.GetString() ?? "" : "";
                    ca.ContactPerson = el.TryGetProperty("contactPerson", out var cp) && cp.ValueKind != System.Text.Json.JsonValueKind.Null ? cp.GetString() : null;
                    ca.ContactEmail = el.TryGetProperty("contactEmail", out var ce) && ce.ValueKind != System.Text.Json.JsonValueKind.Null ? ce.GetString() : null;
                    ca.ContactPhone = el.TryGetProperty("contactPhone", out var ph) && ph.ValueKind != System.Text.Json.JsonValueKind.Null ? ph.GetString() : null;
                    ca.RatePlanId = el.TryGetProperty("ratePlanId", out var rp) && rp.ValueKind != System.Text.Json.JsonValueKind.Null ? rp.GetString() : null;
                    ca.CityLedgerAccountId = el.TryGetProperty("cityLedgerAccountId", out var cla) && cla.ValueKind != System.Text.Json.JsonValueKind.Null ? cla.GetString() : null;
                    ca.CreditLimit = el.TryGetProperty("creditLimit", out var cl) && cl.ValueKind != System.Text.Json.JsonValueKind.Null ? (cl.ValueKind == System.Text.Json.JsonValueKind.Number ? cl.GetDecimal() : (decimal.TryParse(cl.GetString(), out var cld) ? cld : 0m)) : 0m;
                    ca.ExemptFromHighBalance = el.TryGetProperty("exemptFromHighBalance", out var ef) && ef.ValueKind == System.Text.Json.JsonValueKind.True;
                    ca.DepositPolicy = el.TryGetProperty("depositPolicy", out var dp) && dp.ValueKind != System.Text.Json.JsonValueKind.Null ? dp.GetString() ?? "WAIVED" : "WAIVED";
                    ca.IsActive = el.TryGetProperty("isActive", out var ia) && (ia.ValueKind == System.Text.Json.JsonValueKind.True || ia.ValueKind == System.Text.Json.JsonValueKind.False) ? ia.GetBoolean() : true;
                    ca.UpdatedAt = DateTime.UtcNow;
                }
            }
            
            if (root.TryGetProperty("ratePlans", out var ratePlansArray))
            {
                var len = ratePlansArray.GetArrayLength();
                var i = 0;
                foreach (var el in ratePlansArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "RATE_PLANS", i, len, "Syncing rate plans...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var rp = await dbContext.RatePlans.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (rp == null)
                    {
                        rp = new LodgeCore.Desktop.Data.Entities.LocalRatePlan { Id = id, PropertyId = propertyId };
                        dbContext.RatePlans.Add(rp);
                    }
                    rp.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    rp.Code = el.TryGetProperty("code", out var cd) && cd.ValueKind != System.Text.Json.JsonValueKind.Null ? cd.GetString() ?? "" : "";
                    rp.Type = el.TryGetProperty("type", out var t) && t.ValueKind != System.Text.Json.JsonValueKind.Null ? t.GetString() ?? "STANDARD" : "STANDARD";
                    rp.IsPublic = el.TryGetProperty("isPublic", out var pub) ? pub.GetBoolean() : true;
                    rp.IsActive = el.TryGetProperty("isActive", out var act) ? act.GetBoolean() : true;
                    rp.IncludeFoodAllocation = el.TryGetProperty("includeFoodAllocation", out var ifa) && ifa.ValueKind == System.Text.Json.JsonValueKind.True;
                    rp.UpdatedAt = DateTime.UtcNow;
                }
            }

            if (root.TryGetProperty("rates", out var ratesArray))
            {
                var len = ratesArray.GetArrayLength();
                var i = 0;
                foreach (var el in ratesArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "RATES", i, len, "Syncing rates...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var r = await dbContext.Rates.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (r == null)
                    {
                        r = new LodgeCore.Desktop.Data.Entities.LocalRate { Id = id, PropertyId = propertyId };
                        dbContext.Rates.Add(r);
                    }
                    r.RatePlanId = el.TryGetProperty("ratePlanId", out var rpid) && rpid.ValueKind != System.Text.Json.JsonValueKind.Null ? rpid.GetString() ?? "" : "";
                    r.RoomTypeId = el.TryGetProperty("roomTypeId", out var rtid) && rtid.ValueKind != System.Text.Json.JsonValueKind.Null ? rtid.GetString() ?? "" : "";
                    
                    if (el.TryGetProperty("amount", out var amnt) && amnt.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        if (amnt.ValueKind == System.Text.Json.JsonValueKind.Number && amnt.TryGetDecimal(out var numericAmount))
                            r.Amount = numericAmount;
                        else if (amnt.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(amnt.GetString(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var textAmount))
                            r.Amount = textAmount;
                    }
                    else if (el.TryGetProperty("baseAmount", out var baseAmnt) && baseAmnt.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        if (baseAmnt.ValueKind == System.Text.Json.JsonValueKind.Number && baseAmnt.TryGetDecimal(out var numericBaseAmount))
                            r.Amount = numericBaseAmount;
                        else if (baseAmnt.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(baseAmnt.GetString(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var textBaseAmount))
                            r.Amount = textBaseAmount;
                    }

                    r.Currency = el.TryGetProperty("currency", out var curr) && curr.ValueKind != System.Text.Json.JsonValueKind.Null ? curr.GetString() ?? "NGN" : "NGN";
                    r.UpdatedAt = DateTime.UtcNow;
                }
            }
            
            // 2. Rooms
            if (root.TryGetProperty("rooms", out var roomsArray))
            {
                var len = roomsArray.GetArrayLength();
                var i = 0;
                foreach (var el in roomsArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "ROOMS", i, len, "Syncing rooms...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var room = await dbContext.Rooms.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (room == null)
                    {
                        room = new LodgeCore.Desktop.Data.Entities.LocalRoom { Id = id, PropertyId = propertyId, CreatedAt = DateTime.UtcNow };
                        dbContext.Rooms.Add(room);
                    }
                    // Existing rows may have been created before provisioning
                    // or by a previous property snapshot. Keep the local
                    // property scope aligned with the current pull.
                    room.PropertyId = propertyId;
                    room.Number = el.TryGetProperty("number", out var num) && num.ValueKind != System.Text.Json.JsonValueKind.Null ? num.GetString() ?? "" : "";
                    room.Code = el.TryGetProperty("code", out var cd) && cd.ValueKind != System.Text.Json.JsonValueKind.Null ? cd.GetString() ?? room.Number : room.Number;
                    room.DisplayName = el.TryGetProperty("displayName", out var dn) && dn.ValueKind != System.Text.Json.JsonValueKind.Null ? dn.GetString() : null;
                    room.BuildingId = el.TryGetProperty("buildingId", out var bid) && bid.ValueKind != System.Text.Json.JsonValueKind.Null ? bid.GetString() : null;
                    room.BuildingName = el.TryGetProperty("building", out var bld) && bld.ValueKind != System.Text.Json.JsonValueKind.Null && bld.TryGetProperty("name", out var bnm) && bnm.ValueKind != System.Text.Json.JsonValueKind.Null ? bnm.GetString() : null;
                    room.FloorId = el.TryGetProperty("floorId", out var fid) && fid.ValueKind != System.Text.Json.JsonValueKind.Null ? fid.GetString() : null;
                    room.FloorName = el.TryGetProperty("floor", out var flr) && flr.ValueKind != System.Text.Json.JsonValueKind.Null && flr.TryGetProperty("name", out var fnm) && fnm.ValueKind != System.Text.Json.JsonValueKind.Null ? fnm.GetString() : null;
                    room.FloorNumber = el.TryGetProperty("floor", out var flr2) && flr2.ValueKind != System.Text.Json.JsonValueKind.Null && flr2.TryGetProperty("number", out var fnum) ? fnum.GetInt32() : (int?)null;
                    var incomingRoomStatus = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? (st.GetString() ?? "").Trim().ToUpperInvariant()
                        : "";
                    var hasCheckedInReservation = await dbContext.Reservations
                        .AnyAsync(reservation => reservation.Status == "CHECKED_IN"
                            && reservation.Rooms.Any(reservationRoom => reservationRoom.RoomId == id && reservationRoom.Status == "ACTIVE"), stoppingToken);

                    if (hasCheckedInReservation)
                    {
                        room.Status = "OCCUPIED";
                        room.HousekeepingStatus = el.TryGetProperty("housekeepingStatus", out var occupiedHs) && occupiedHs.ValueKind != JsonValueKind.Null
                            ? occupiedHs.GetString() ?? room.HousekeepingStatus
                            : room.HousekeepingStatus;
                    }
                    else
                    {
                        room.Status = incomingRoomStatus;
                        room.HousekeepingStatus = el.TryGetProperty("housekeepingStatus", out var hs) && hs.ValueKind != System.Text.Json.JsonValueKind.Null
                            ? hs.GetString() ?? ""
                            : "";
                    }
                    room.IsOccupied = room.Status == "OCCUPIED";
                    room.MaintenanceStatus = el.TryGetProperty("maintenanceStatus", out var ms) && ms.ValueKind != System.Text.Json.JsonValueKind.Null ? ms.GetString() ?? "" : "";
                    room.RoomTypeId = el.TryGetProperty("roomTypeId", out var rti) && rti.ValueKind != System.Text.Json.JsonValueKind.Null ? rti.GetString() ?? "" : "";
                    room.LockSystemCode = el.TryGetProperty("lockSystemCode", out var lsc) && lsc.ValueKind != System.Text.Json.JsonValueKind.Null ? lsc.GetString() : (el.TryGetProperty("code", out var loldc) && loldc.ValueKind != System.Text.Json.JsonValueKind.Null ? loldc.GetString() : null);
                    room.MaxOccupancy = el.TryGetProperty("maxOccupancy", out var mo) ? mo.GetInt32() : 2;
                    room.MaxAdults = el.TryGetProperty("maxAdults", out var ma) ? ma.GetInt32() : 2;
                    room.MaxChildren = el.TryGetProperty("maxChildren", out var mc) ? mc.GetInt32() : 0;
                    room.IsAccessible = el.TryGetProperty("isAccessible", out var isa) && isa.GetBoolean();
                    room.IsActive = el.TryGetProperty("isActive", out var ia) ? ia.GetBoolean() : true;
                    room.UpdatedAt = DateTime.UtcNow;
                }
            }

            // ---- Recover active Front Desk sessions ----------------------
            // The pull endpoint always includes OPEN sessions so a clean
            // reinstall can restore the receptionist's till and its cash
            // movements. Upsert by immutable IDs to remain idempotent.
            if (root.TryGetProperty("frontdeskSessions", out var frontdeskSessions) && frontdeskSessions.ValueKind == JsonValueKind.Array)
            {
                foreach (var sessionEl in frontdeskSessions.EnumerateArray())
                {
                    var sessionId = sessionEl.TryGetProperty("id", out var sid) ? sid.GetString() : null;
                    var sessionPropertyId = sessionEl.TryGetProperty("propertyId", out var spid) ? spid.GetString() : propertyId;
                    if (string.IsNullOrWhiteSpace(sessionId) || sessionPropertyId != propertyId) continue;

                    var localSession = await dbContext.FrontdeskSessions.FirstOrDefaultAsync(s => s.Id == sessionId, stoppingToken);
                    if (localSession == null)
                    {
                        localSession = new LodgeCore.Desktop.Data.Entities.LocalFrontdeskSession { Id = sessionId };
                        dbContext.FrontdeskSessions.Add(localSession);
                    }

                    localSession.PropertyId = propertyId;
                    localSession.StaffId = sessionEl.TryGetProperty("staffId", out var staffId) ? staffId.GetString() ?? "" : localSession.StaffId;
                    localSession.CashAccountId = sessionEl.TryGetProperty("cashAccountId", out var cashAccountId) ? cashAccountId.GetString() ?? "" : localSession.CashAccountId;
                    localSession.ShiftReference = sessionEl.TryGetProperty("shiftReference", out var shiftReference) ? shiftReference.GetString() ?? "" : localSession.ShiftReference;
                    localSession.Status = sessionEl.TryGetProperty("status", out var sessionStatus) ? sessionStatus.GetString() ?? "OPEN" : "OPEN";
                    localSession.ControlStatus = sessionEl.TryGetProperty("controlStatus", out var controlStatus) && controlStatus.ValueKind != JsonValueKind.Null
                        ? controlStatus.GetString() ?? localSession.ControlStatus
                        : localSession.Status switch
                        {
                            "RECONCILED" => "RECONCILED",
                            "UNDER_REVIEW" => "UNDER_REVIEW",
                            "CLOSED" or "CLOSING" => "SUBMITTED",
                            _ => localSession.ControlStatus
                        };
                    if (sessionEl.TryGetProperty("varianceStatus", out var varianceStatus))
                        localSession.VarianceStatus = varianceStatus.ValueKind == JsonValueKind.Null ? null : varianceStatus.GetString();

                    if (sessionEl.TryGetProperty("businessDate", out var businessDate) && DateTime.TryParse(businessDate.GetString(), out var parsedBusinessDate)) localSession.BusinessDate = parsedBusinessDate;
                    if (sessionEl.TryGetProperty("openingFloat", out var openingFloat) && decimal.TryParse(openingFloat.ToString(), out var parsedOpeningFloat)) localSession.OpeningFloat = parsedOpeningFloat;
                    if (sessionEl.TryGetProperty("systemExpectedCash", out var expectedCash) && decimal.TryParse(expectedCash.ToString(), out var parsedExpectedCash)) localSession.SystemExpectedCash = parsedExpectedCash;
                    if (sessionEl.TryGetProperty("declaredCash", out var declaredCash))
                    {
                        if (declaredCash.ValueKind == System.Text.Json.JsonValueKind.Null) localSession.DeclaredCash = null;
                        else if (decimal.TryParse(declaredCash.ToString(), out var parsedDeclaredCash)) localSession.DeclaredCash = parsedDeclaredCash;
                    }
                    if (sessionEl.TryGetProperty("variance", out var variance))
                    {
                        if (variance.ValueKind == System.Text.Json.JsonValueKind.Null) localSession.Variance = null;
                        else if (decimal.TryParse(variance.ToString(), out var parsedVariance)) localSession.Variance = parsedVariance;
                    }
                    if (sessionEl.TryGetProperty("openedAt", out var openedAt) && DateTime.TryParse(openedAt.GetString(), out var parsedOpenedAt)) localSession.OpenedAt = parsedOpenedAt;
                    if (sessionEl.TryGetProperty("closingAt", out var closingAt) && closingAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(closingAt.GetString(), out var parsedClosingAt)) localSession.ClosingAt = parsedClosingAt;
                    if (sessionEl.TryGetProperty("closedAt", out var closedAt) && closedAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(closedAt.GetString(), out var parsedClosedAt)) localSession.ClosedAt = parsedClosedAt;
                    if (sessionEl.TryGetProperty("reconciledAt", out var reconciledAt) && reconciledAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(reconciledAt.GetString(), out var parsedReconciledAt)) localSession.ReconciledAt = parsedReconciledAt;
                    localSession.ReconciledBy = sessionEl.TryGetProperty("reconciledBy", out var reconciledBy) && reconciledBy.ValueKind != System.Text.Json.JsonValueKind.Null ? reconciledBy.GetString() : localSession.ReconciledBy;
                    localSession.ReconciliationDecision = sessionEl.TryGetProperty("reconciliationDecision", out var reconciliationDecision) && reconciliationDecision.ValueKind != System.Text.Json.JsonValueKind.Null ? reconciliationDecision.GetString() : localSession.ReconciliationDecision;
                    localSession.ReconciliationNotes = sessionEl.TryGetProperty("reconciliationNotes", out var reconciliationNotes) && reconciliationNotes.ValueKind != System.Text.Json.JsonValueKind.Null ? reconciliationNotes.GetString() : localSession.ReconciliationNotes;
                    localSession.SubmittedBy = sessionEl.TryGetProperty("submittedBy", out var submittedBy) && submittedBy.ValueKind != System.Text.Json.JsonValueKind.Null ? submittedBy.GetString() : localSession.SubmittedBy;
                    localSession.ReviewStartedBy = sessionEl.TryGetProperty("reviewStartedBy", out var reviewStartedBy) && reviewStartedBy.ValueKind != System.Text.Json.JsonValueKind.Null ? reviewStartedBy.GetString() : localSession.ReviewStartedBy;
                    localSession.ApprovalDecision = sessionEl.TryGetProperty("approvalDecision", out var approvalDecision) && approvalDecision.ValueKind != System.Text.Json.JsonValueKind.Null ? approvalDecision.GetString() : localSession.ApprovalDecision;
                    localSession.ApprovalNotes = sessionEl.TryGetProperty("approvalNotes", out var approvalNotes) && approvalNotes.ValueKind != System.Text.Json.JsonValueKind.Null ? approvalNotes.GetString() : localSession.ApprovalNotes;
                    if (sessionEl.TryGetProperty("submittedAt", out var submittedAt) && submittedAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(submittedAt.GetString(), out var parsedSubmittedAt)) localSession.SubmittedAt = parsedSubmittedAt;
                    if (sessionEl.TryGetProperty("reviewStartedAt", out var reviewStartedAt) && reviewStartedAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(reviewStartedAt.GetString(), out var parsedReviewStartedAt)) localSession.ReviewStartedAt = parsedReviewStartedAt;
                    if (sessionEl.TryGetProperty("handoverAt", out var handoverAt) && handoverAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(handoverAt.GetString(), out var parsedHandoverAt)) localSession.HandoverAt = parsedHandoverAt;
                    if (sessionEl.TryGetProperty("depositedAt", out var depositedAt) && depositedAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(depositedAt.GetString(), out var parsedDepositedAt)) localSession.DepositedAt = parsedDepositedAt;
                    localSession.CreatedAt = sessionEl.TryGetProperty("createdAt", out var createdAt) && DateTime.TryParse(createdAt.GetString(), out var parsedCreatedAt) ? parsedCreatedAt : localSession.CreatedAt;
                    localSession.UpdatedAt = sessionEl.TryGetProperty("updatedAt", out var updatedAt) && DateTime.TryParse(updatedAt.GetString(), out var parsedUpdatedAt) ? parsedUpdatedAt : DateTime.UtcNow;

                    if (sessionEl.TryGetProperty("cashMovements", out var movements) && movements.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        foreach (var movementEl in movements.EnumerateArray())
                        {
                            var movementId = movementEl.TryGetProperty("id", out var mid) ? mid.GetString() : null;
                            if (string.IsNullOrWhiteSpace(movementId)) continue;
                            var movement = await dbContext.PosCashMovements.FirstOrDefaultAsync(m => m.Id == movementId, stoppingToken);
                            if (movement == null)
                            {
                                movement = new LodgeCore.Desktop.Data.Entities.LocalPosCashMovement { Id = movementId };
                                dbContext.PosCashMovements.Add(movement);
                            }
                            movement.PropertyId = propertyId;
                            movement.DeviceId = movementEl.TryGetProperty("deviceId", out var movementDevice) ? movementDevice.GetString() ?? "" : movement.DeviceId;
                            movement.FrontdeskSessionId = sessionId;
                            movement.PosSessionId = movementEl.TryGetProperty("posSessionId", out var posSessionId) && posSessionId.ValueKind != System.Text.Json.JsonValueKind.Null ? posSessionId.GetString() : movement.PosSessionId;
                            movement.UserId = movementEl.TryGetProperty("userId", out var movementUser) ? movementUser.GetString() ?? "" : movement.UserId;
                            movement.Amount = movementEl.TryGetProperty("amount", out var movementAmount) && decimal.TryParse(movementAmount.ToString(), out var parsedAmount) ? parsedAmount : movement.Amount;
                            movement.Currency = movementEl.TryGetProperty("currency", out var movementCurrency) ? movementCurrency.GetString() ?? "NGN" : movement.Currency;
                            movement.Type = movementEl.TryGetProperty("type", out var movementType) ? movementType.ToString() : movement.Type;
                            movement.SourceAccountId = movementEl.TryGetProperty("sourceAccountId", out var sourceAccount) ? sourceAccount.GetString() ?? "" : movement.SourceAccountId;
                            movement.DestinationAccountId = movementEl.TryGetProperty("destinationAccountId", out var destinationAccount) ? destinationAccount.GetString() ?? "" : movement.DestinationAccountId;
                            movement.ReasonCode = movementEl.TryGetProperty("reasonCode", out var reasonCode) ? reasonCode.GetString() ?? "" : movement.ReasonCode;
                            movement.Notes = movementEl.TryGetProperty("notes", out var movementNotes) && movementNotes.ValueKind != System.Text.Json.JsonValueKind.Null ? movementNotes.GetString() : movement.Notes;
                            movement.ReceiptReference = movementEl.TryGetProperty("receiptReference", out var receiptReference) && receiptReference.ValueKind != System.Text.Json.JsonValueKind.Null ? receiptReference.GetString() : movement.ReceiptReference;
                            movement.OperationId = movementEl.TryGetProperty("operationId", out var operationId) ? operationId.GetString() ?? "" : movement.OperationId;
                            movement.BusinessDate = movementEl.TryGetProperty("businessDate", out var movementDate) && movementDate.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(movementDate.GetString(), out var parsedMovementDate) ? parsedMovementDate : movement.BusinessDate;
                            movement.AuthorizedBy = movementEl.TryGetProperty("authorizedBy", out var authorizedBy) && authorizedBy.ValueKind != System.Text.Json.JsonValueKind.Null ? authorizedBy.GetString() : movement.AuthorizedBy;
                            movement.CreatedAt = movementEl.TryGetProperty("createdAt", out var movementCreatedAt) && DateTime.TryParse(movementCreatedAt.GetString(), out var parsedMovementCreatedAt) ? parsedMovementCreatedAt : movement.CreatedAt;
                        }
                    }
                }
            }

            // 4. Reservations
            if (root.TryGetProperty("reservations", out var resArray))
            {
                var len = resArray.GetArrayLength();
                var i = 0;
                // Keep track of incoming reservation IDs to remove stale cached ones
                var incomingResIds = new HashSet<string>();

                foreach (var el in resArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "RESERVATIONS", i, len, "Syncing reservations...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    incomingResIds.Add(id);
                    
                    var res = await dbContext.Reservations.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (res != null && res.IsDirty) continue;

                    if (res == null)
                    {
                        res = new LodgeCore.Desktop.Data.Entities.LocalReservation { Id = id, PropertyId = propertyId, CreatedAt = DateTime.UtcNow };
                        dbContext.Reservations.Add(res);
                    }
                    res.GuestId = el.TryGetProperty("primaryGuestId", out var pg) && pg.ValueKind != System.Text.Json.JsonValueKind.Null ? pg.GetString() : null;
                    res.CorporateAccountId = el.TryGetProperty("corporateAccountId", out var ca) && ca.ValueKind != System.Text.Json.JsonValueKind.Null ? ca.GetString() : null;
                    
                    if (!string.IsNullOrEmpty(res.GuestId))
                    {
                        // Removed stub guest logic per user request to allow SQLite constraint to fail
                    }

                    res.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "" : "";
                    
                    var existingRooms = await dbContext.ReservationRooms.Where(rr => rr.ReservationId == id).ToListAsync(stoppingToken);
                    if (existingRooms.Any()) dbContext.ReservationRooms.RemoveRange(existingRooms);

                    var flattenedRoomId = el.TryGetProperty("roomId", out var rid) && rid.ValueKind != System.Text.Json.JsonValueKind.Null ? rid.GetString() : null;
                    if (!string.IsNullOrEmpty(flattenedRoomId))
                    {
                        var rr = new LodgeCore.Desktop.Data.Entities.LocalReservationRoom
                        {
                            // ReservationRoom.id is the identity used by
                            // offline discount/complimentary events. Preserve
                            // the server ID so those events can be replayed
                            // against the same row after reconnecting.
                            Id = el.TryGetProperty("reservationRoomId", out var reservationRoomId) &&
                                 reservationRoomId.ValueKind != System.Text.Json.JsonValueKind.Null &&
                                 !string.IsNullOrWhiteSpace(reservationRoomId.GetString())
                                ? reservationRoomId.GetString()!
                                : Guid.NewGuid().ToString(),
                            ReservationId = id,
                            RoomId = flattenedRoomId,
                            RoomTypeId = el.TryGetProperty("roomTypeId", out var rtid) && rtid.ValueKind != System.Text.Json.JsonValueKind.Null ? rtid.GetString() ?? "" : "",
                            // Preserve the cloud reservation-room lifecycle.
                            // Online bookings arrive with ACTIVE assignments;
                            // forcing every row to PENDING makes the desktop
                            // treat a valid assigned room as unassigned.
                            Status = el.TryGetProperty("reservationRoomStatus", out var reservationRoomStatus) &&
                                     reservationRoomStatus.ValueKind != System.Text.Json.JsonValueKind.Null &&
                                     !string.IsNullOrWhiteSpace(reservationRoomStatus.GetString())
                                ? reservationRoomStatus.GetString()!
                                : "ACTIVE"
                        };
                        
                        if (el.TryGetProperty("checkIn", out var rci) && rci.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(rci.GetString(), out var rcid)) rr.CheckInDate = rcid;
                        if (el.TryGetProperty("checkOut", out var rco) && rco.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(rco.GetString(), out var rcod)) rr.CheckOutDate = rcod;
                        rr.Adults = el.TryGetProperty("adults", out var radl) ? radl.GetInt32() : 1;
                        rr.Children = el.TryGetProperty("children", out var rchl) ? rchl.GetInt32() : 0;
                        if (el.TryGetProperty("rateAmount", out var rateAmount) && rateAmount.ValueKind != System.Text.Json.JsonValueKind.Null)
                        {
                            if (rateAmount.ValueKind == System.Text.Json.JsonValueKind.Number && rateAmount.TryGetDecimal(out var effectiveRate)) rr.RateAmount = effectiveRate;
                            else if (decimal.TryParse(rateAmount.GetString(), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var effectiveRateText)) rr.RateAmount = effectiveRateText;
                        }
                        rr.DiscountType = el.TryGetProperty("discountType", out var dt) && dt.ValueKind != System.Text.Json.JsonValueKind.Null ? dt.GetString() : null;
                        if (el.TryGetProperty("discountAmount", out var da) && da.ValueKind != System.Text.Json.JsonValueKind.Null)
                        {
                            if (da.ValueKind == System.Text.Json.JsonValueKind.Number && da.TryGetDecimal(out var dav)) rr.DiscountAmount = dav;
                            else if (decimal.TryParse(da.GetString(), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var davText)) rr.DiscountAmount = davText;
                        }
                        if (el.TryGetProperty("discountPercent", out var dp) && dp.ValueKind != System.Text.Json.JsonValueKind.Null)
                        {
                            if (dp.ValueKind == System.Text.Json.JsonValueKind.Number && dp.TryGetDecimal(out var dpv)) rr.DiscountPercent = dpv;
                            else if (decimal.TryParse(dp.GetString(), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var dpvText)) rr.DiscountPercent = dpvText;
                        }
                        rr.DiscountReason = el.TryGetProperty("discountReason", out var drea) && drea.ValueKind != System.Text.Json.JsonValueKind.Null ? drea.GetString() : null;
                        rr.DiscountApprovalId = el.TryGetProperty("discountApprovalId", out var dai) && dai.ValueKind != System.Text.Json.JsonValueKind.Null ? dai.GetString() : null;
                        // Reuse the existing local fields for a pending request,
                        // but mark its approval id so the UI never applies it to
                        // the effective rate before auditor approval.
                        if (el.TryGetProperty("pendingDiscountType", out var pdt) && pdt.ValueKind != System.Text.Json.JsonValueKind.Null)
                        {
                            rr.DiscountType = pdt.GetString();
                            if (el.TryGetProperty("pendingDiscountAmount", out var pda) && pda.ValueKind == System.Text.Json.JsonValueKind.Number && pda.TryGetDecimal(out var pendingAmount)) rr.DiscountAmount = pendingAmount;
                            if (el.TryGetProperty("pendingDiscountPercent", out var pdp) && pdp.ValueKind == System.Text.Json.JsonValueKind.Number && pdp.TryGetDecimal(out var pendingPercent)) rr.DiscountPercent = pendingPercent;
                            rr.DiscountReason = el.TryGetProperty("pendingDiscountReason", out var pdr) && pdr.ValueKind != System.Text.Json.JsonValueKind.Null ? pdr.GetString() : rr.DiscountReason;
                            rr.DiscountApprovalId = "PENDING:" + (el.TryGetProperty("pendingDiscountApprovalId", out var pdi) ? pdi.GetString() : "");
                        }
                        
                        dbContext.ReservationRooms.Add(rr);
                    }
                    
                    if (el.TryGetProperty("checkIn", out var ci) && ci.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(ci.GetString(), out var cid))
                        res.CheckInDate = cid;
                    if (el.TryGetProperty("checkOut", out var co) && co.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(co.GetString(), out var cod))
                        res.CheckOutDate = cod;

                    if (string.IsNullOrWhiteSpace(res.RoomTypeId))
                    {
                        res.RoomTypeId = res.Rooms.FirstOrDefault()?.RoomTypeId;
                    }
                    
                    res.Adults = el.TryGetProperty("adults", out var adl) ? adl.GetInt32() : res.Adults;
                    res.Children = el.TryGetProperty("children", out var chl) ? chl.GetInt32() : res.Children;
                    res.SpecialRequests = el.TryGetProperty("specialRequests", out var sr) && sr.ValueKind != System.Text.Json.JsonValueKind.Null ? sr.GetString() : res.SpecialRequests;
                    res.ConfirmationNumber = el.TryGetProperty("confirmationNumber", out var cn) && cn.ValueKind != System.Text.Json.JsonValueKind.Null ? cn.GetString() : res.ConfirmationNumber;
                    if (el.TryGetProperty("depositRequired", out var dr) && dr.ValueKind != System.Text.Json.JsonValueKind.Null && decimal.TryParse(dr.GetString() ?? dr.GetRawText(), out var drv))
                        res.DepositRequired = drv;
                    if (el.TryGetProperty("depositPaid", out var dp2) && dp2.ValueKind != System.Text.Json.JsonValueKind.Null && decimal.TryParse(dp2.GetString() ?? dp2.GetRawText(), out var dpaid))
                        res.DepositPaid = dpaid;
                        
                    res.CompanyId = el.TryGetProperty("companyId", out var comp) && comp.ValueKind != System.Text.Json.JsonValueKind.Null ? comp.GetString() : null;
                    res.Source = el.TryGetProperty("source", out var src) && src.ValueKind != System.Text.Json.JsonValueKind.Null ? src.GetString() : null;
                    res.ChannelRef = el.TryGetProperty("channelRef", out var cref) && cref.ValueKind != System.Text.Json.JsonValueKind.Null ? cref.GetString() : null;
                    res.RatePlanId = el.TryGetProperty("ratePlanId", out var rpi) && rpi.ValueKind != System.Text.Json.JsonValueKind.Null ? rpi.GetString() : null;
                    res.RatePlanSnapshotJson = el.TryGetProperty("ratePlanSnapshot", out var rps) && rps.ValueKind == System.Text.Json.JsonValueKind.Object ? rps.GetRawText() : null;
                    res.Currency = el.TryGetProperty("currency", out var cur) && cur.ValueKind != System.Text.Json.JsonValueKind.Null ? cur.GetString() : null;
                    res.InternalNotes = el.TryGetProperty("internalNotes", out var inn) && inn.ValueKind != System.Text.Json.JsonValueKind.Null ? inn.GetString() : null;
                    res.EarlyCheckIn = el.TryGetProperty("earlyCheckIn", out var eci) && eci.GetBoolean();
                    res.LateCheckOut = el.TryGetProperty("lateCheckOut", out var lco) && lco.GetBoolean();
                    if (el.TryGetProperty("priorities", out var prios) && prios.ValueKind == System.Text.Json.JsonValueKind.Array)
                        res.PrioritiesJson = prios.GetRawText();
                    
                    if (el.TryGetProperty("cancelledAt", out var canAt) && canAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(canAt.GetString(), out var canAtD)) res.CancelledAt = canAtD;
                    res.CancelledBy = el.TryGetProperty("cancelledBy", out var canBy) && canBy.ValueKind != System.Text.Json.JsonValueKind.Null ? canBy.GetString() : null;
                    res.CancellationReason = el.TryGetProperty("cancellationReason", out var canRe) && canRe.ValueKind != System.Text.Json.JsonValueKind.Null ? canRe.GetString() : null;
                    
                    if (el.TryGetProperty("noShowAt", out var nsAt) && nsAt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(nsAt.GetString(), out var nsAtD)) res.NoShowAt = nsAtD;
                    res.NoShowBy = el.TryGetProperty("noShowBy", out var nsBy) && nsBy.ValueKind != System.Text.Json.JsonValueKind.Null ? nsBy.GetString() : null;
                    res.LateArrivalExpected = el.TryGetProperty("lateArrivalExpected", out var lae) && lae.ValueKind == System.Text.Json.JsonValueKind.True;
                    res.LateArrivalNotes = el.TryGetProperty("lateArrivalNotes", out var lan) && lan.ValueKind != System.Text.Json.JsonValueKind.Null ? lan.GetString() : null;
                    if (el.TryGetProperty("lateArrivalAt", out var laat) && laat.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(laat.GetString(), out var laatD)) res.LateArrivalAt = laatD;
                    res.LateArrivalBy = el.TryGetProperty("lateArrivalBy", out var lab) && lab.ValueKind != System.Text.Json.JsonValueKind.Null ? lab.GetString() : null;
                    if (el.TryGetProperty("noShowAssessedAt", out var nsa) && nsa.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(nsa.GetString(), out var nsaD)) res.NoShowAssessedAt = nsaD;
                    if (el.TryGetProperty("noShowChargeAmount", out var nsc) && nsc.ValueKind != System.Text.Json.JsonValueKind.Null && decimal.TryParse(nsc.GetString() ?? nsc.GetRawText(), out var nscD)) res.NoShowChargeAmount = nscD;
                    if (el.TryGetProperty("noShowRefundableAmount", out var nsr) && nsr.ValueKind != System.Text.Json.JsonValueKind.Null && decimal.TryParse(nsr.GetString() ?? nsr.GetRawText(), out var nsrD)) res.NoShowRefundableAmount = nsrD;
                    if (el.TryGetProperty("reinstatedAt", out var ria) && ria.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(ria.GetString(), out var riaD)) res.ReinstatedAt = riaD;
                    res.ReinstatedBy = el.TryGetProperty("reinstatedBy", out var rib) && rib.ValueKind != System.Text.Json.JsonValueKind.Null ? rib.GetString() : null;
                    res.ReinstatementReason = el.TryGetProperty("reinstatementReason", out var rir) && rir.ValueKind != System.Text.Json.JsonValueKind.Null ? rir.GetString() : null;
                    res.CreatedBy = el.TryGetProperty("createdBy", out var cb) && cb.ValueKind != System.Text.Json.JsonValueKind.Null ? cb.GetString() : null;
                    res.Version = el.TryGetProperty("version", out var resVer) && resVer.TryGetInt32(out var resVerInt) ? resVerInt : res.Version;

                    res.UpdatedAt = DateTime.UtcNow;

                    // Parse LockCredentials
                    if (el.TryGetProperty("lockCredentials", out var credsArray) && credsArray.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var incomingCredIds = new HashSet<string>();
                        foreach (var credEl in credsArray.EnumerateArray())
                        {
                            var credId = credEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(credId)) continue;
                            incomingCredIds.Add(credId);

                            var cred = await dbContext.LockCredentials.FirstOrDefaultAsync(c => c.Id == credId, stoppingToken);
                            if (cred == null)
                            {
                                cred = new LodgeCore.Desktop.Data.Entities.LocalLockCredential { Id = credId, ReservationId = id, CreatedAt = DateTime.UtcNow };
                                dbContext.LockCredentials.Add(cred);
                            }
                            cred.GuestId = credEl.TryGetProperty("guestId", out var cg) && cg.ValueKind != System.Text.Json.JsonValueKind.Null ? cg.GetString() : null;
                            cred.RoomId = credEl.TryGetProperty("roomId", out var cri) && cri.ValueKind != System.Text.Json.JsonValueKind.Null ? cri.GetString() ?? "" : "";
                            cred.LockId = credEl.TryGetProperty("lockId", out var cli) && cli.ValueKind != System.Text.Json.JsonValueKind.Null ? cli.GetString() ?? "" : "";
                            cred.CredentialType = credEl.TryGetProperty("credentialType", out var cct) && cct.ValueKind != System.Text.Json.JsonValueKind.Null ? cct.GetString() ?? "rfid" : "rfid";
                            cred.Status = credEl.TryGetProperty("status", out var cst) && cst.ValueKind != System.Text.Json.JsonValueKind.Null ? cst.GetString() ?? "PENDING" : "PENDING";
                            if (credEl.TryGetProperty("validFrom", out var cvf) && cvf.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(cvf.GetString(), out var cvfd)) cred.ValidFrom = cvfd;
                            if (credEl.TryGetProperty("validUntil", out var cvu) && cvu.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(cvu.GetString(), out var cvud)) cred.ValidUntil = cvud;
                            cred.CardSerialNumber = credEl.TryGetProperty("cardSerialNumber", out var csn) && csn.ValueKind != System.Text.Json.JsonValueKind.Null ? csn.GetString() : null;
                            cred.IssueOperationId = credEl.TryGetProperty("issueOperationId", out var cio) && cio.ValueKind != System.Text.Json.JsonValueKind.Null ? cio.GetString() : null;
                            if (credEl.TryGetProperty("issuedAt", out var cia) && cia.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(cia.GetString(), out var ciad)) cred.IssuedAt = ciad;
                            if (credEl.TryGetProperty("revokedAt", out var cra) && cra.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(cra.GetString(), out var crad)) cred.RevokedAt = crad;
                            cred.MetadataJson = credEl.TryGetProperty("metadata", out var csm) ? csm.GetRawText() : null;
                            cred.UpdatedAt = DateTime.UtcNow;
                        }
                        
                        var staleCreds = await dbContext.LockCredentials
                            .Where(c => c.ReservationId == id && !incomingCredIds.Contains(c.Id))
                            .ToListAsync(stoppingToken);
                        if (staleCreds.Any() && !isIncremental) dbContext.LockCredentials.RemoveRange(staleCreds);
                    }

                    // Parse LockOperations
                    if (el.TryGetProperty("lockOperations", out var opsArray) && opsArray.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var incomingOpIds = new HashSet<string>();
                        foreach (var opEl in opsArray.EnumerateArray())
                        {
                            var opId = opEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(opId)) continue;
                            incomingOpIds.Add(opId);

                            var op = await dbContext.LockOperations.FirstOrDefaultAsync(o => o.Id == opId, stoppingToken);
                            if (op == null)
                            {
                                op = new LodgeCore.Desktop.Data.Entities.LocalLockOperation { Id = opId, PropertyId = propertyId, ReservationId = id };
                                dbContext.LockOperations.Add(op);
                            }
                            op.LockId = opEl.TryGetProperty("lockId", out var oli) && oli.ValueKind != System.Text.Json.JsonValueKind.Null ? oli.GetString() : null;
                            op.RoomId = opEl.TryGetProperty("roomId", out var ori) && ori.ValueKind != System.Text.Json.JsonValueKind.Null ? ori.GetString() : null;
                            op.CredentialId = opEl.TryGetProperty("credentialId", out var oci) && oci.ValueKind != System.Text.Json.JsonValueKind.Null ? oci.GetString() : null;
                            op.CommandId = opEl.TryGetProperty("commandId", out var ocmd) && ocmd.ValueKind != System.Text.Json.JsonValueKind.Null ? ocmd.GetString() : null;
                            op.IdempotencyKey = opEl.TryGetProperty("idempotencyKey", out var oik) && oik.ValueKind != System.Text.Json.JsonValueKind.Null ? oik.GetString() : null;
                            op.Operation = opEl.TryGetProperty("operation", out var oop) && oop.ValueKind != System.Text.Json.JsonValueKind.Null ? oop.GetString() ?? "" : "";
                            op.Status = opEl.TryGetProperty("status", out var ost) && ost.ValueKind != System.Text.Json.JsonValueKind.Null ? ost.GetString() ?? "QUEUED" : "QUEUED";
                            op.ErrorCode = opEl.TryGetProperty("errorCode", out var oec) && oec.ValueKind != System.Text.Json.JsonValueKind.Null ? oec.GetString() : null;
                            op.ErrorMessage = opEl.TryGetProperty("errorMessage", out var oem) && oem.ValueKind != System.Text.Json.JsonValueKind.Null ? oem.GetString() : null;
                            op.PayloadHash = opEl.TryGetProperty("payloadHash", out var oph) && oph.ValueKind != System.Text.Json.JsonValueKind.Null ? oph.GetString() : null;
                            op.AttemptCount = opEl.TryGetProperty("attemptCount", out var oac) ? oac.GetInt32() : 0;
                            if (opEl.TryGetProperty("requestedAt", out var orq) && orq.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(orq.GetString(), out var orqd)) op.RequestedAt = orqd;
                            if (opEl.TryGetProperty("startedAt", out var osa) && osa.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(osa.GetString(), out var osad)) op.StartedAt = osad;
                            if (opEl.TryGetProperty("completedAt", out var oca) && oca.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(oca.GetString(), out var ocad)) op.CompletedAt = ocad;
                            op.AgentId = opEl.TryGetProperty("agentId", out var oai) && oai.ValueKind != System.Text.Json.JsonValueKind.Null ? oai.GetString() : null;
                            op.DeviceId = opEl.TryGetProperty("deviceId", out var odi) && odi.ValueKind != System.Text.Json.JsonValueKind.Null ? odi.GetString() : null;
                            op.MetadataJson = opEl.TryGetProperty("metadata", out var ometa) ? ometa.GetRawText() : null;
                            
                            // To mimic standard GraphQL/Prisma include format we need the command populated
                            if (opEl.TryGetProperty("command", out var opCmd))
                            {
                                op.CommandJson = opCmd.GetRawText();
                            }
                        }
                        
                        var staleOps = await dbContext.LockOperations
                            .Where(o => o.ReservationId == id && !incomingOpIds.Contains(o.Id))
                            .ToListAsync(stoppingToken);
                        if (staleOps.Any() && !isIncremental) dbContext.LockOperations.RemoveRange(staleOps);
                    }
                }
                
                // Remove reservations that are no longer in the cache window
                var staleRes = await dbContext.Reservations
                    .Where(r => !incomingResIds.Contains(r.Id) && !r.IsDirty)
                    .ToListAsync(stoppingToken);
                
                if (staleRes.Any() && !isIncremental)
                {
                    dbContext.Reservations.RemoveRange(staleRes);
                }
            }

            // A checked-out extension is intentionally accepted by the cloud
            // as PENDING_APPROVAL. Once an authorized reviewer approves it,
            // the reservation is pulled back as CHECKED_IN with the approved
            // checkout date. Reconcile the originating local event here so
            // the desktop does not keep displaying a completed recovery as
            // an unresolved approval or retry it on a later sync.
            await ReconcileApprovedExtensionEventsAsync(dbContext, propertyId, stoppingToken);

            // 4.5. Night-Audit breakfast eligibility snapshot. This is the
            // authoritative offline guest list for complimentary breakfast on
            // the current property business date; it is not reconstructed from
            // mutable reservation status.
            if (root.TryGetProperty("breakfastEligibilitySnapshots", out var breakfastSnapshots)
                && breakfastSnapshots.ValueKind == JsonValueKind.Array)
            {
                var incomingSnapshotIds = new HashSet<string>();
                foreach (var el in breakfastSnapshots.EnumerateArray())
                {
                    var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                    if (string.IsNullOrWhiteSpace(id)) continue;
                    incomingSnapshotIds.Add(id);

                    var snapshot = dbContext.BreakfastEligibilitySnapshots.Local.FirstOrDefault(x => x.Id == id)
                        ?? await dbContext.BreakfastEligibilitySnapshots.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (snapshot == null)
                    {
                        snapshot = new LodgeCore.Desktop.Data.Entities.LocalBreakfastEligibilitySnapshot { Id = id };
                        dbContext.BreakfastEligibilitySnapshots.Add(snapshot);
                    }

                    snapshot.PropertyId = propertyId;
                    snapshot.BusinessDate = ParseSyncDate(el, "businessDate", snapshot.BusinessDate);
                    snapshot.RedeemableBusinessDate = ParseSyncDate(el, "redeemableBusinessDate", snapshot.RedeemableBusinessDate);
                    snapshot.ReservationId = el.TryGetProperty("reservationId", out var reservationId) ? reservationId.GetString() ?? "" : snapshot.ReservationId;
                    snapshot.ReservationRoomId = el.TryGetProperty("reservationRoomId", out var roomId) ? roomId.GetString() ?? "" : snapshot.ReservationRoomId;
                    snapshot.GuestId = el.TryGetProperty("guestId", out var guestId) ? guestId.GetString() ?? "" : snapshot.GuestId;
                    snapshot.RoomId = el.TryGetProperty("roomId", out var assignedRoomId) && assignedRoomId.ValueKind != JsonValueKind.Null ? assignedRoomId.GetString() : null;
                    snapshot.RoomNumber = el.TryGetProperty("roomNumber", out var roomNumber) ? roomNumber.GetString() ?? "Unassigned" : "Unassigned";
                    snapshot.GuestName = el.TryGetProperty("guestName", out var guestName) ? guestName.GetString() ?? "In-House Guest" : "In-House Guest";
                    snapshot.MaxCoversAllowed = el.TryGetProperty("maxCoversAllowed", out var maxCovers) && maxCovers.TryGetInt32(out var max) ? Math.Max(1, max) : 1;
                    snapshot.Status = el.TryGetProperty("status", out var status) ? status.GetString() ?? "ELIGIBLE" : "ELIGIBLE";
                    snapshot.Reason = el.TryGetProperty("reason", out var reason) && reason.ValueKind != JsonValueKind.Null ? reason.GetString() : null;
                    snapshot.CreatedAt = ParseSyncDate(el, "createdAt", snapshot.CreatedAt);
                }

                var propertyBusinessDate = (await dbContext.Properties.FirstOrDefaultAsync(p => p.Id == propertyId, stoppingToken))?.BusinessDate.Date;
                if (propertyBusinessDate.HasValue)
                {
                    var staleSnapshots = await dbContext.BreakfastEligibilitySnapshots
                        .Where(x => x.PropertyId == propertyId
                            && x.RedeemableBusinessDate.Date == propertyBusinessDate.Value
                            && !incomingSnapshotIds.Contains(x.Id))
                        .ToListAsync(stoppingToken);
                    if (staleSnapshots.Count > 0) dbContext.BreakfastEligibilitySnapshots.RemoveRange(staleSnapshots);
                }
            }

            // 5. Folios
            if (root.TryGetProperty("folios", out var foliosArray))
            {
                var len = foliosArray.GetArrayLength();
                var i = 0;
                var incomingFolioIds = new HashSet<string>();
                var retainedFolioIds = new HashSet<string>();

                foreach (var el in foliosArray.EnumerateArray())
                {
                    i++;
                    BroadcastHealth(SyncState.SYNCING, null, "FOLIOS", i, len, "Syncing folios...");
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    incomingFolioIds.Add(id);

                    var corporateAccountId = el.TryGetProperty("corporateAccountId", out var cai) &&
                                             cai.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? cai.GetString()
                        : null;
                    var reservationId = el.TryGetProperty("reservationId", out var ri) &&
                                        ri.ValueKind != System.Text.Json.JsonValueKind.Null &&
                                        !string.IsNullOrWhiteSpace(ri.GetString())
                        ? ri.GetString()
                        : null;
                    
                    // Querying the database does not see entities that were
                    // added earlier in this same sync page (or already
                    // tracked by the reservation cache). Prefer the change
                    // tracker first so duplicate payload rows never create a
                    // second LocalFolio instance with the same key.
                    var folio = dbContext.Folios.Local.FirstOrDefault(x => x.Id == id);
                    if (folio == null)
                    {
                        folio = await dbContext.Folios.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    }
                    if (folio == null && reservationId != null)
                    {
                        folio = dbContext.Folios.Local.FirstOrDefault(x => x.ReservationId == reservationId);
                        if (folio == null)
                        {
                            folio = await dbContext.Folios.FirstOrDefaultAsync(x => x.ReservationId == reservationId, stoppingToken);
                        }
                    }
                    if (folio == null && corporateAccountId != null)
                    {
                        folio = dbContext.Folios.Local.FirstOrDefault(x =>
                            x.CorporateAccountId == corporateAccountId && x.Type == "CITY_LEDGER");
                        if (folio == null)
                        {
                            folio = await dbContext.Folios.FirstOrDefaultAsync(x =>
                                x.CorporateAccountId == corporateAccountId && x.Type == "CITY_LEDGER", stoppingToken);
                        }
                    }
                    // A dirty local folio means there are local events waiting
                    // for the cloud; it must not hide authoritative financial
                    // changes such as Night Audit room charges. Local events
                    // live in OutboxEvents and will be replayed independently,
                    // so apply the server snapshot here and let checkout block
                    // while unresolved financial events remain.

                    if (folio != null)
                    {
                        // The cloud ID can differ from a locally-created
                        // offline folio ID. Keep the matched local row from
                        // being classified as stale during this full pull.
                        retainedFolioIds.Add(folio.Id);
                    }

                    if (folio == null)
                    {
                        folio = new LodgeCore.Desktop.Data.Entities.LocalFolio { Id = id, PropertyId = propertyId, CreatedAt = DateTime.UtcNow };
                        dbContext.Folios.Add(folio);
                    }
                    // ReservationId is optional for city-ledger/corporate folios.
                    // Never use an empty string as a sentinel: ReservationId is
                    // unique and multiple corporate folios would collide on it.
                    folio.CorporateAccountId = corporateAccountId;
                    folio.ReservationId = reservationId;
                    folio.Type = el.TryGetProperty("type", out var folioType) && folioType.ValueKind != System.Text.Json.JsonValueKind.Null ? folioType.GetString() ?? "ROOM" : "ROOM";
                    folio.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "" : "";
                    folio.TotalCharges = ReadDecimal(el, "totalCharges");
                    folio.TotalPayments = ReadDecimal(el, "totalPayments");
                    folio.CloudBalance = el.TryGetProperty("balance", out var cloudBalance) && cloudBalance.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? cloudBalance.ValueKind == System.Text.Json.JsonValueKind.Number && cloudBalance.TryGetDecimal(out var balanceNumber)
                            ? balanceNumber
                            : cloudBalance.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(cloudBalance.GetString(), out var balanceText)
                                ? balanceText
                                : folio.CloudBalance
                        : folio.CloudBalance;
                    folio.Version = el.TryGetProperty("version", out var folioVersion) && folioVersion.TryGetInt32(out var serverFolioVersion)
                        ? serverFolioVersion
                        : folio.Version;
                    folio.AvailableCredit = el.TryGetProperty("availableCredit", out var ac) && ac.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? ReadDecimal(ac)
                        : el.TryGetProperty("credits", out var credits) && credits.ValueKind == System.Text.Json.JsonValueKind.Array
                            ? credits.EnumerateArray().Sum(credit => ReadDecimal(credit, "remainingAmount"))
                            : 0m;
                    // Keep locally-created financial entries visible while their
                    // outbox events are still unresolved. The server snapshot
                    // remains authoritative for totals; this merge only keeps
                    // pending local evidence from disappearing during a pull.
                    folio.TransactionsJson = await MergePendingFolioTransactionsAsync(
                        dbContext,
                        folio,
                        el.GetRawText(),
                        stoppingToken);
                    folio.UpdatedAt = DateTime.UtcNow;
                }
                
                var staleFolios = await dbContext.Folios
                    .Where(f => !incomingFolioIds.Contains(f.Id) &&
                                !retainedFolioIds.Contains(f.Id) &&
                                !f.IsDirty)
                    .ToListAsync(stoppingToken);
                if (staleFolios.Any() && !isIncremental)
                {
                    dbContext.Folios.RemoveRange(staleFolios);
                }
            }

            // Issued event invoices used by the offline front-desk receivables tab.
            if (root.TryGetProperty("eventInvoices", out var eventInvoicesArray))
            {
                var incomingEventInvoiceIds = new HashSet<string>();
                foreach (var el in eventInvoicesArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    incomingEventInvoiceIds.Add(id);

                    var invoice = dbContext.EventInvoices.Local.FirstOrDefault(x => x.Id == id)
                        ?? await dbContext.EventInvoices.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (invoice == null)
                    {
                        invoice = new LodgeCore.Desktop.Data.Entities.LocalEventInvoice { Id = id, PropertyId = propertyId };
                        dbContext.EventInvoices.Add(invoice);
                    }

                    invoice.PropertyId = propertyId;
                    invoice.EventId = el.TryGetProperty("eventId", out var eventId) && eventId.ValueKind != System.Text.Json.JsonValueKind.Null ? eventId.GetString() : null;
                    invoice.FolioId = el.TryGetProperty("folioId", out var folioId) && folioId.ValueKind != System.Text.Json.JsonValueKind.Null ? folioId.GetString() : null;
                    invoice.CityLedgerAccountId = el.TryGetProperty("cityLedgerAccountId", out var cityLedgerAccountId) && cityLedgerAccountId.ValueKind != System.Text.Json.JsonValueKind.Null ? cityLedgerAccountId.GetString() : null;
                    invoice.CityLedgerInvoiceId = el.TryGetProperty("cityLedgerInvoiceId", out var cityLedgerInvoiceId) && cityLedgerInvoiceId.ValueKind != System.Text.Json.JsonValueKind.Null ? cityLedgerInvoiceId.GetString() : null;
                    invoice.EventInvoiceWorkflowStatus = el.TryGetProperty("workflowStatus", out var workflowStatus) && workflowStatus.ValueKind != System.Text.Json.JsonValueKind.Null ? workflowStatus.GetString() : null;
                    if (el.TryGetProperty("cityLedgerInvoice", out var cityLedgerInvoice) && cityLedgerInvoice.ValueKind == System.Text.Json.JsonValueKind.Object && cityLedgerInvoice.TryGetProperty("entries", out var ledgerEntries) && ledgerEntries.ValueKind == System.Text.Json.JsonValueKind.Array)
                        invoice.CityLedgerEntryId = ledgerEntries.EnumerateArray().FirstOrDefault(entry => entry.TryGetProperty("type", out var entryType) && entryType.GetString() == "TRANSFER_IN").TryGetProperty("id", out var ledgerEntryId) ? ledgerEntryId.GetString() : null;
                    invoice.EventName = el.TryGetProperty("event", out var eventElement) && eventElement.TryGetProperty("name", out var eventName) ? eventName.GetString() ?? "Event" : "Event";
                    var guestName = "";
                    if (eventElement.ValueKind == System.Text.Json.JsonValueKind.Object && eventElement.TryGetProperty("guest", out var guest) && guest.ValueKind == System.Text.Json.JsonValueKind.Object)
                    {
                        var firstName = guest.TryGetProperty("firstName", out var first) ? first.GetString() : "";
                        var lastName = guest.TryGetProperty("lastName", out var last) ? last.GetString() : "";
                        guestName = $"{firstName} {lastName}".Trim();
                    }
                    if (string.IsNullOrWhiteSpace(guestName) && eventElement.ValueKind == System.Text.Json.JsonValueKind.Object && eventElement.TryGetProperty("corporateAccount", out var corporate) && corporate.ValueKind == System.Text.Json.JsonValueKind.Object && corporate.TryGetProperty("name", out var corporateName))
                        guestName = corporateName.GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(guestName) && eventElement.ValueKind == System.Text.Json.JsonValueKind.Object && eventElement.TryGetProperty("contactName", out var contactName))
                        guestName = contactName.GetString() ?? "";
                    invoice.ClientName = guestName;
                    invoice.Status = el.TryGetProperty("status", out var status) ? status.GetString() ?? "UNPAID" : "UNPAID";
                    invoice.TotalAmount = ReadDecimal(el, "totalAmount");
                    invoice.PaidAmount = ReadDecimal(el, "paidAmount");
                    invoice.Currency = el.TryGetProperty("currency", out var currency) ? currency.GetString() ?? "NGN" : "NGN";
                    invoice.UpdatedAt = DateTime.UtcNow;
                }

                if (!isIncremental)
                {
                    var staleInvoices = await dbContext.EventInvoices.Where(x => x.PropertyId == propertyId && !incomingEventInvoiceIds.Contains(x.Id)).ToListAsync(stoppingToken);
                    if (staleInvoices.Any()) dbContext.EventInvoices.RemoveRange(staleInvoices);
                }
            }

            // Read-only event schedule for Front Desk offline operations.
            if (root.TryGetProperty("eventSchedule", out var eventScheduleArray))
            {
                var incomingScheduleIds = new HashSet<string>();
                foreach (var el in eventScheduleArray.EnumerateArray())
                {
                    var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                    if (string.IsNullOrWhiteSpace(id)) continue;
                    incomingScheduleIds.Add(id);
                    var item = dbContext.EventScheduleItems.Local.FirstOrDefault(x => x.Id == id)
                        ?? await dbContext.EventScheduleItems.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (item == null)
                    {
                        item = new LodgeCore.Desktop.Data.Entities.LocalEventScheduleItem { Id = id, PropertyId = propertyId };
                        dbContext.EventScheduleItems.Add(item);
                    }
                    item.PropertyId = propertyId;
                    item.EventId = el.TryGetProperty("eventId", out var eventId) ? eventId.GetString() ?? "" : "";
                    item.HallId = el.TryGetProperty("hallId", out var hallId) ? hallId.GetString() ?? "" : "";
                    var hasEvent = el.TryGetProperty("event", out var ev) && ev.ValueKind == System.Text.Json.JsonValueKind.Object;
                    item.EventName = hasEvent && ev.TryGetProperty("name", out var name) ? name.GetString() ?? "Event" : "Event";
                    item.EventStatus = ev.ValueKind == System.Text.Json.JsonValueKind.Object && ev.TryGetProperty("status", out var eventStatus) ? eventStatus.GetString() ?? "" : "";
                    item.ContactName = ev.ValueKind == System.Text.Json.JsonValueKind.Object && ev.TryGetProperty("contactName", out var contact) ? contact.GetString() ?? "" : "";
                    item.ExpectedGuests = ev.ValueKind == System.Text.Json.JsonValueKind.Object && ev.TryGetProperty("expectedGuests", out var guests) ? guests.GetInt32() : 0;
                    var hasHall = el.TryGetProperty("hall", out var hall) && hall.ValueKind == System.Text.Json.JsonValueKind.Object;
                    item.HallName = hasHall && hall.TryGetProperty("name", out var hallName) ? hallName.GetString() ?? "Hall" : "Hall";
                    item.HallCode = hasHall && hall.TryGetProperty("code", out var hallCode) ? hallCode.GetString() ?? "" : "";
                    item.HallCapacity = hasHall && hall.TryGetProperty("capacity", out var capacity) ? capacity.GetInt32() : 0;
                    item.StartTime = el.TryGetProperty("startTime", out var start) ? start.GetDateTime() : DateTime.UtcNow;
                    item.EndTime = el.TryGetProperty("endTime", out var end) ? end.GetDateTime() : item.StartTime;
                    item.SetupBufferMinutes = el.TryGetProperty("setupBufferMinutes", out var setup) ? setup.GetInt32() : 0;
                    item.TeardownBufferMinutes = el.TryGetProperty("teardownBufferMinutes", out var teardown) ? teardown.GetInt32() : 0;
                    item.Status = el.TryGetProperty("status", out var bookingStatus) ? bookingStatus.GetString() ?? "ACTIVE" : "ACTIVE";
                    item.UpdatedAt = DateTime.UtcNow;
                }
                var staleSchedule = await dbContext.EventScheduleItems.Where(x => x.PropertyId == propertyId && !incomingScheduleIds.Contains(x.Id)).ToListAsync(stoppingToken);
                if (staleSchedule.Any()) dbContext.EventScheduleItems.RemoveRange(staleSchedule);
            }

            if (root.TryGetProperty("eventHalls", out var eventHallsArray))
            {
                var incomingHallIds = new HashSet<string>();
                foreach (var el in eventHallsArray.EnumerateArray())
                {
                    var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                    if (string.IsNullOrWhiteSpace(id)) continue;
                    incomingHallIds.Add(id);
                    var hall = dbContext.EventHalls.Local.FirstOrDefault(x => x.Id == id)
                        ?? await dbContext.EventHalls.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (hall == null)
                    {
                        hall = new LodgeCore.Desktop.Data.Entities.LocalEventHall { Id = id, PropertyId = propertyId };
                        dbContext.EventHalls.Add(hall);
                    }
                    hall.PropertyId = propertyId;
                    hall.Name = el.TryGetProperty("name", out var name) ? name.GetString() ?? "Hall" : "Hall";
                    hall.Code = el.TryGetProperty("code", out var code) ? code.GetString() ?? "" : "";
                    hall.Capacity = el.TryGetProperty("capacity", out var capacity) ? capacity.GetInt32() : 0;
                    hall.IsActive = el.TryGetProperty("isActive", out var active) ? active.GetBoolean() : true;
                    hall.UpdatedAt = DateTime.UtcNow;
                }
                var staleHalls = await dbContext.EventHalls.Where(x => x.PropertyId == propertyId && !incomingHallIds.Contains(x.Id)).ToListAsync(stoppingToken);
                if (staleHalls.Any()) dbContext.EventHalls.RemoveRange(staleHalls);
            }

            // 6. POS Outlets
            if (root.TryGetProperty("posOutlets", out var posOutletsArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in posOutletsArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    incomingIds.Add(id);
                    
                    var outlet = await dbContext.PosOutlets.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (outlet == null)
                    {
                        outlet = new LodgeCore.Desktop.Data.Entities.LocalPosOutlet { Id = id };
                        dbContext.PosOutlets.Add(outlet);
                    }
                    outlet.PropertyId = el.TryGetProperty("propertyId", out var pid) && pid.ValueKind != System.Text.Json.JsonValueKind.Null ? pid.GetString() ?? "" : "";
                    outlet.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    outlet.Type = el.TryGetProperty("type", out var t) && t.ValueKind != System.Text.Json.JsonValueKind.Null ? t.GetString() ?? "" : "";
                    outlet.IsActive = el.TryGetProperty("isActive", out var ia) && ia.GetBoolean();
                    outlet.AutoLockSeconds = el.TryGetProperty("autoLockSeconds", out var als) && als.ValueKind == System.Text.Json.JsonValueKind.Number ? als.GetInt32() : null;
                    outlet.WarehouseId = el.TryGetProperty("warehouse", out var warehouse) && warehouse.ValueKind == System.Text.Json.JsonValueKind.Object && warehouse.TryGetProperty("id", out var warehouseId) ? warehouseId.GetString() : null;
                    outlet.BankingModel = el.TryGetProperty("bankingModel", out var outletBankingModel) && outletBankingModel.ValueKind != JsonValueKind.Null
                        ? outletBankingModel.GetString()
                        : null;
                    outlet.TaxMode = el.TryGetProperty("taxMode", out var outletTaxMode) && outletTaxMode.ValueKind != JsonValueKind.Null
                        ? (outletTaxMode.GetString() ?? "INCLUSIVE").ToUpperInvariant() : "INCLUSIVE";
                    outlet.ServiceChargeRate = el.TryGetProperty("serviceChargeRate", out var outletSc) ? ReadDecimal(el, "serviceChargeRate") : 0m;
                    outlet.RoomServiceFee = el.TryGetProperty("roomServiceFee", out var outletRoomFee) ? ReadDecimal(el, "roomServiceFee") : 0m;
                }
                
                if (posOutletsArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.PosOutlets.Where(o => o.PropertyId == propertyId && !incomingIds.Contains(o.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.PosOutlets.RemoveRange(stale);
                }

                await dbContext.SaveChangesAsync(stoppingToken);
            }

            // 7. POS Categories
            if (root.TryGetProperty("posCategories", out var posCategoriesArray))
            {
                var incomingIds = new HashSet<string>();
                var outletIds = await dbContext.PosOutlets.Where(o => o.PropertyId == propertyId).Select(o => o.Id).ToListAsync(stoppingToken);

                foreach (var el in posCategoriesArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    var outletId = el.TryGetProperty("outletId", out var oid) && oid.ValueKind != System.Text.Json.JsonValueKind.Null ? oid.GetString() : "";
                    
                    if (string.IsNullOrEmpty(id) || string.IsNullOrEmpty(outletId) || !outletIds.Contains(outletId)) continue;
                    incomingIds.Add(id);

                    var cat = await dbContext.ProductCategories.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (cat == null)
                    {
                        cat = new LodgeCore.Desktop.Data.Entities.LocalProductCategory { Id = id };
                        dbContext.ProductCategories.Add(cat);
                    }
                    cat.OutletId = outletId;
                    cat.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    cat.IsActive = el.TryGetProperty("isActive", out var ia) && ia.GetBoolean();
                    cat.SortOrder = el.TryGetProperty("sortOrder", out var so) && so.ValueKind == System.Text.Json.JsonValueKind.Number ? so.GetInt32() : 0;
                    // KOT routing — default KITCHEN if cloud field is missing (rolling deployment safety)
                    cat.ProductionStation = el.TryGetProperty("productionStation", out var ps) && ps.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? ps.GetString() ?? "KITCHEN" : "KITCHEN";
                }
                
                // Incremental pulls are normally partial. They are not an
                // authoritative replacement for the terminal's complete
                // category set. Deleting every local category not present in
                // a partial response makes a newly provisioned outlet lose its
                // menu immediately after login, when operator auth refreshes
                // the sync. Only a full pull may reconcile removals this way.
                if (posCategoriesArray.GetArrayLength() > 0 && !isIncremental)
                {
                    var stale = await dbContext.ProductCategories.Where(c => outletIds.Contains(c.OutletId) && !incomingIds.Contains(c.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.ProductCategories.RemoveRange(stale);
                }
            }

            // 8. POS Products
            if (root.TryGetProperty("posProducts", out var posProductsArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in posProductsArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    var elPropertyId = el.TryGetProperty("propertyId", out var pid) && pid.ValueKind != System.Text.Json.JsonValueKind.Null ? pid.GetString() : "";
                    
                    if (string.IsNullOrEmpty(id) || elPropertyId != propertyId) continue;
                    incomingIds.Add(id);

                    var prod = await dbContext.PosProducts.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (prod == null)
                    {
                        prod = new LodgeCore.Desktop.Data.Entities.LocalPosProduct { Id = id, PropertyId = propertyId };
                        dbContext.PosProducts.Add(prod);
                    }
                    prod.CategoryId = el.TryGetProperty("categoryId", out var cid) && cid.ValueKind != System.Text.Json.JsonValueKind.Null ? cid.GetString() ?? "" : "";
                    prod.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    prod.Description = el.TryGetProperty("description", out var desc) && desc.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? desc.GetString() : null;
                    var remoteImage = el.TryGetProperty("image", out var img) && img.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? img.GetString() : null;
                    var imageChanged = !string.Equals(prod.ImageUrl, remoteImage, StringComparison.Ordinal);
                    prod.ImageUrl = remoteImage;
                    if (imageChanged || !File.Exists(prod.Image))
                        prod.Image = await CacheMenuImageAsync(id, remoteImage, prod.Image, stoppingToken);
                    prod.Price = el.TryGetProperty("price", out var pr) 
                        ? (pr.ValueKind == System.Text.Json.JsonValueKind.Number ? pr.GetDecimal() : (pr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(pr.GetString(), out var dp) ? dp : 0m)) 
                        : 0m;
                    prod.StaffPricePercent = el.TryGetProperty("staffPricePercent", out var spp)
                        ? (spp.ValueKind == System.Text.Json.JsonValueKind.Number ? spp.GetDecimal() : (spp.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(spp.GetString(), out var dsp) ? dsp : 100m))
                        : 100m;
                    prod.StaffPricePercent = Math.Clamp(prod.StaffPricePercent, 0m, 100m);
                    prod.TaxRate = el.TryGetProperty("taxRate", out var tr) 
                        ? (tr.ValueKind == System.Text.Json.JsonValueKind.Number ? tr.GetDecimal() : (tr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(tr.GetString(), out var dt) ? dt : 0m)) 
                        : 0m;
                    prod.TaxTreatment = el.TryGetProperty("taxTreatment", out var treatment) && treatment.ValueKind != JsonValueKind.Null
                        ? (treatment.GetString() ?? "STANDARD").ToUpperInvariant() : "STANDARD";
                    prod.IsActive = el.TryGetProperty("isActive", out var ia) && ia.GetBoolean();
                    prod.InventoryMode = el.TryGetProperty("inventoryMode", out var im) && im.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? im.GetString() ?? "NON_STOCK" : "NON_STOCK";
                    // Product-level station override (null = inherit from category)
                    prod.ProductionStation = el.TryGetProperty("productionStation", out var pps) && pps.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? pps.GetString() : null;
                    
                    if (el.TryGetProperty("modifiers", out var mods) && mods.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        prod.HasModifiers = mods.GetArrayLength() > 0;
                        var modIds = new HashSet<string>();
                        foreach (var m in mods.EnumerateArray())
                        {
                            var mId = m.TryGetProperty("id", out var mid) && mid.ValueKind != System.Text.Json.JsonValueKind.Null ? mid.GetString() : null;
                            if (string.IsNullOrEmpty(mId)) continue;
                            modIds.Add(mId);

                            var localMod = await dbContext.PosProductModifiers.FirstOrDefaultAsync(x => x.Id == mId, stoppingToken);
                            if (localMod == null)
                            {
                                localMod = new LodgeCore.Desktop.Data.Entities.LocalPosProductModifier { Id = mId, ProductId = id };
                                dbContext.PosProductModifiers.Add(localMod);
                            }
                            localMod.Name = m.TryGetProperty("name", out var mn) && mn.ValueKind != System.Text.Json.JsonValueKind.Null ? mn.GetString() ?? "" : "";
                            localMod.Price = m.TryGetProperty("price", out var mpr) 
                                ? (mpr.ValueKind == System.Text.Json.JsonValueKind.Number ? mpr.GetDecimal() : (mpr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(mpr.GetString(), out var mdp) ? mdp : 0m)) 
                                : 0m;
                            localMod.IsActive = m.TryGetProperty("isActive", out var mia) ? mia.GetBoolean() : true;
                            localMod.StockItemId = m.TryGetProperty("stockItemId", out var msi) && msi.ValueKind != System.Text.Json.JsonValueKind.Null ? msi.GetString() : null;
                            localMod.Quantity = m.TryGetProperty("quantity", out var mq) ? ReadDecimal(m, "quantity") : 1m;
                            localMod.UnitOfMeasure = m.TryGetProperty("unitOfMeasure", out var mu) && mu.ValueKind != System.Text.Json.JsonValueKind.Null ? mu.GetString() : null;
                            localMod.GroupName = m.TryGetProperty("groupName", out var mgn) && mgn.ValueKind != System.Text.Json.JsonValueKind.Null ? mgn.GetString() : null;
                            localMod.GroupRequired = m.TryGetProperty("groupRequired", out var mgr) && mgr.ValueKind == System.Text.Json.JsonValueKind.True;
                            localMod.GroupMaxSelect = m.TryGetProperty("groupMaxSelect", out var mgm) && mgm.ValueKind != System.Text.Json.JsonValueKind.Null && mgm.TryGetInt32(out var maxSelect) ? maxSelect : null;
                        }

                        // The product payload contains the complete
                        // authoritative modifier set. This must also run for
                        // incremental pulls: modifier-only updates are the
                        // reason this product was included, and retaining a
                        // deleted modifier leaves the offline till able to
                        // create an order the cloud will reject.
                        var staleMods = await dbContext.PosProductModifiers.Where(m => m.ProductId == id && !modIds.Contains(m.Id)).ToListAsync(stoppingToken);
                        if (staleMods.Any()) dbContext.PosProductModifiers.RemoveRange(staleMods);
                    }
                    else
                    {
                        prod.HasModifiers = false;
                    }
                }
                
                if (posProductsArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.PosProducts.Where(p => p.PropertyId == propertyId && !incomingIds.Contains(p.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.PosProducts.RemoveRange(stale);
                }
            }

            // 8b. Laundry Items
            // 8a. Inventory quantities and active recipe versions used by the
            // offline POS. These are deliberately applied before the menu is
            // consumed so stock availability is calculated from one snapshot.
            if (root.TryGetProperty("stockItems", out var stockItemsArray) && stockItemsArray.ValueKind == JsonValueKind.Array)
            {
                foreach (var el in stockItemsArray.EnumerateArray())
                {
                    var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                    var itemPropertyId = el.TryGetProperty("propertyId", out var propertyEl) ? propertyEl.GetString() : null;
                    if (string.IsNullOrWhiteSpace(id) || itemPropertyId != propertyId) continue;

                    var item = await dbContext.StockItems.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (item == null)
                    {
                        item = new LocalStockItem { Id = id, PropertyId = propertyId };
                        dbContext.StockItems.Add(item);
                    }
                    item.Name = el.TryGetProperty("name", out var nameEl) ? nameEl.GetString() ?? "" : "";
                    item.Sku = el.TryGetProperty("sku", out var skuEl) && skuEl.ValueKind != JsonValueKind.Null ? skuEl.GetString() : null;
                    item.Barcode = el.TryGetProperty("barcode", out var barcodeEl) && barcodeEl.ValueKind != JsonValueKind.Null ? barcodeEl.GetString() : null;
                    item.StockType = el.TryGetProperty("stockType", out var stockTypeEl) && stockTypeEl.ValueKind != JsonValueKind.Null ? stockTypeEl.GetString() ?? "CONSUMABLE" : "CONSUMABLE";
                    item.BaseUnit = el.TryGetProperty("baseUnit", out var unitEl) ? unitEl.GetString() ?? "" : "";
                    item.StockUnitsJson = el.TryGetProperty("stockUnits", out var stockUnitsEl) && stockUnitsEl.ValueKind == JsonValueKind.Array
                        ? stockUnitsEl.GetRawText()
                        : null;
                    item.CostPrice = ReadDecimal(el, "costPrice");
                    item.QuantityOnHand = ReadDecimal(el, "quantityOnHand");
                    item.ReorderLevel = el.TryGetProperty("reorderLevel", out var reorderEl) && reorderEl.ValueKind != JsonValueKind.Null ? ReadDecimal(reorderEl) : null;
                    item.IsActive = !el.TryGetProperty("isActive", out var activeEl) || activeEl.ValueKind == JsonValueKind.True;
                    item.WarehouseId = el.TryGetProperty("warehouseId", out var whi) && whi.ValueKind != JsonValueKind.Null ? whi.GetString() : null;
                    item.UpdatedAt = el.TryGetProperty("updatedAt", out var updatedEl) && DateTime.TryParse(updatedEl.GetString(), out var updatedAt) ? updatedAt : DateTime.UtcNow;
                }
            }

            if (root.TryGetProperty("recipes", out var recipesArray) && recipesArray.ValueKind == JsonValueKind.Array)
            {
                var incomingIngredientIds = new HashSet<string>();
                var incomingIngredientIdsByProduct = new Dictionary<string, HashSet<string>>();
                foreach (var recipe in recipesArray.EnumerateArray())
                {
                    var productId = recipe.TryGetProperty("posProductId", out var productEl) ? productEl.GetString() : null;
                    if (string.IsNullOrWhiteSpace(productId)) continue;
                    if (!recipe.TryGetProperty("versions", out var versions) || versions.ValueKind != JsonValueKind.Array) continue;
                    if (!incomingIngredientIdsByProduct.ContainsKey(productId))
                        incomingIngredientIdsByProduct[productId] = new HashSet<string>();
                    foreach (var version in versions.EnumerateArray())
                    {
                        var versionId = version.TryGetProperty("id", out var versionIdEl) ? versionIdEl.GetString() : null;
                        if (string.IsNullOrWhiteSpace(versionId) || !version.TryGetProperty("ingredients", out var ingredients) || ingredients.ValueKind != JsonValueKind.Array) continue;
                        foreach (var ingredient in ingredients.EnumerateArray())
                        {
                            var ingredientId = ingredient.TryGetProperty("id", out var ingredientIdEl) ? ingredientIdEl.GetString() : null;
                            var stockItemId = ingredient.TryGetProperty("stockItemId", out var stockIdEl) ? stockIdEl.GetString() : null;
                            if (string.IsNullOrWhiteSpace(ingredientId) || string.IsNullOrWhiteSpace(stockItemId)) continue;
                            incomingIngredientIds.Add(ingredientId);
                            incomingIngredientIdsByProduct[productId].Add(ingredientId);
                            var local = await dbContext.RecipeIngredients.FirstOrDefaultAsync(x => x.Id == ingredientId, stoppingToken);
                            if (local == null)
                            {
                                local = new LocalRecipeIngredient { Id = ingredientId };
                                dbContext.RecipeIngredients.Add(local);
                            }
                            local.ProductId = productId;
                            local.RecipeVersionId = versionId;
                            local.StockItemId = stockItemId;
                            local.Quantity = ReadDecimal(ingredient, "quantity");
                            local.UnitOfMeasure = ingredient.TryGetProperty("unitOfMeasure", out var measureEl) ? measureEl.GetString() ?? "" : "";
                        }
                    }
                }

                // The pull endpoint sends only active recipe versions. Remove
                // ingredients that belong to older versions for every product
                // represented in this sync page, including incremental pulls.
                // Keeping those rows makes offline sales combine stale unit
                // mappings with the current recipe (for example KG -> PORTION).
                foreach (var productIngredients in incomingIngredientIdsByProduct)
                {
                    var staleProductIngredients = await dbContext.RecipeIngredients
                        .Where(i => i.ProductId == productIngredients.Key && !productIngredients.Value.Contains(i.Id))
                        .ToListAsync(stoppingToken);
                    if (staleProductIngredients.Count > 0)
                        dbContext.RecipeIngredients.RemoveRange(staleProductIngredients);
                }
                if (!isIncremental && incomingIngredientIds.Count > 0)
                {
                    var staleIngredients = await dbContext.RecipeIngredients.Where(i => !incomingIngredientIds.Contains(i.Id)).ToListAsync(stoppingToken);
                    if (staleIngredients.Count > 0) dbContext.RecipeIngredients.RemoveRange(staleIngredients);
                }
            }

            // 8b. Laundry Items
            if (root.TryGetProperty("laundryItems", out var laundryItemsArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in laundryItemsArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    var elPropertyId = el.TryGetProperty("propertyId", out var pid) && pid.ValueKind != System.Text.Json.JsonValueKind.Null ? pid.GetString() : "";
                    
                    if (string.IsNullOrEmpty(id) || elPropertyId != propertyId) continue;
                    incomingIds.Add(id);

                    var prod = await dbContext.LaundryItems.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (prod == null)
                    {
                        prod = new LodgeCore.Desktop.Data.Entities.LocalLaundryItem { Id = id, PropertyId = propertyId };
                        dbContext.LaundryItems.Add(prod);
                    }
                    prod.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    prod.Category = el.TryGetProperty("category", out var cid) && cid.ValueKind != System.Text.Json.JsonValueKind.Null ? cid.GetString() ?? "" : "";
                    prod.Description = el.TryGetProperty("description", out var desc) && desc.ValueKind != System.Text.Json.JsonValueKind.Null ? desc.GetString() ?? "" : "";
                    
                    prod.BasePrice = el.TryGetProperty("basePrice", out var pr) 
                        ? (pr.ValueKind == System.Text.Json.JsonValueKind.Number ? pr.GetDecimal() : (pr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(pr.GetString(), out var dp) ? dp : 0m)) 
                        : 0m;
                        
                    prod.Currency = el.TryGetProperty("currency", out var curr) && curr.ValueKind != System.Text.Json.JsonValueKind.Null ? curr.GetString() ?? "NGN" : "NGN";
                    prod.IsActive = !el.TryGetProperty("isActive", out var ia) || ia.GetBoolean();
                    
                    if (el.TryGetProperty("servicePricingRules", out var rules) && rules.ValueKind != System.Text.Json.JsonValueKind.Null)
                    {
                        prod.ServicePricingRules = rules.GetRawText();
                    }
                    if (el.TryGetProperty("createdAt", out var crt) && crt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(crt.GetString(), out var crtd)) prod.CreatedAt = crtd;
                    if (el.TryGetProperty("updatedAt", out var upd) && upd.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(upd.GetString(), out var updd)) prod.UpdatedAt = updd;
                }
                
                if (laundryItemsArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.LaundryItems.Where(p => p.PropertyId == propertyId && !incomingIds.Contains(p.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.LaundryItems.RemoveRange(stale);
                }
            }

            // 8c. Laundry Orders
            if (root.TryGetProperty("laundryOrders", out var laundryOrdersArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in laundryOrdersArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    var elPropertyId = el.TryGetProperty("propertyId", out var pid) && pid.ValueKind != System.Text.Json.JsonValueKind.Null ? pid.GetString() : "";
                    
                    if (string.IsNullOrEmpty(id) || elPropertyId != propertyId) continue;
                    incomingIds.Add(id);

                    var order = await dbContext.LaundryOrders.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (order == null)
                    {
                        order = new LodgeCore.Desktop.Data.Entities.LocalLaundryOrder { Id = id, PropertyId = propertyId };
                        dbContext.LaundryOrders.Add(order);
                    }
                    order.CustomerType = el.TryGetProperty("customerType", out var ct) && ct.ValueKind != System.Text.Json.JsonValueKind.Null ? ct.GetString() ?? "IN_HOUSE" : "IN_HOUSE";
                    order.ReservationId = el.TryGetProperty("reservationId", out var rid) && rid.ValueKind != System.Text.Json.JsonValueKind.Null ? rid.GetString() : null;
                    order.RoomId = el.TryGetProperty("roomId", out var rmId) && rmId.ValueKind != System.Text.Json.JsonValueKind.Null ? rmId.GetString() : null;
                    order.GuestId = el.TryGetProperty("guestId", out var gid) && gid.ValueKind != System.Text.Json.JsonValueKind.Null ? gid.GetString() ?? "" : "";
                    order.FolioItemId = el.TryGetProperty("folioItemId", out var fid) && fid.ValueKind != System.Text.Json.JsonValueKind.Null ? fid.GetString() ?? "" : "";
                    order.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "PENDING" : "PENDING";
                    order.ServiceType = el.TryGetProperty("serviceType", out var svt) && svt.ValueKind != System.Text.Json.JsonValueKind.Null ? svt.GetString() ?? "STANDARD" : "STANDARD";
                    order.TotalAmount = el.TryGetProperty("totalAmount", out var ta) ? (ta.ValueKind == System.Text.Json.JsonValueKind.Number ? ta.GetDecimal() : (ta.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(ta.GetString(), out var dta) ? dta : 0m)) : 0m;
                    order.Currency = el.TryGetProperty("currency", out var curr) && curr.ValueKind != System.Text.Json.JsonValueKind.Null ? curr.GetString() ?? "NGN" : "NGN";
                    order.SpecialNotes = el.TryGetProperty("specialNotes", out var sn) && sn.ValueKind != System.Text.Json.JsonValueKind.Null ? sn.GetString() ?? "" : "";
                    
                    if (el.TryGetProperty("requestedAt", out var ra) && ra.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(ra.GetString(), out var rad)) order.RequestedAt = rad;
                    if (el.TryGetProperty("expectedReadyAt", out var era) && era.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(era.GetString(), out var erad)) order.ExpectedReadyAt = erad;
                    if (el.TryGetProperty("collectedAt", out var ca) && ca.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(ca.GetString(), out var cad)) order.CollectedAt = cad;
                    order.CollectedBy = el.TryGetProperty("collectedBy", out var cb) && cb.ValueKind != System.Text.Json.JsonValueKind.Null ? cb.GetString() ?? "" : "";
                    if (el.TryGetProperty("readyAt", out var rda) && rda.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(rda.GetString(), out var rdad)) order.ReadyAt = rdad;
                    if (el.TryGetProperty("deliveredAt", out var dla) && dla.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(dla.GetString(), out var dlad)) order.DeliveredAt = dlad;
                    order.DeliveredBy = el.TryGetProperty("deliveredBy", out var db) && db.ValueKind != System.Text.Json.JsonValueKind.Null ? db.GetString() ?? "" : "";
                    
                    order.Version = el.TryGetProperty("version", out var ver) && ver.ValueKind == System.Text.Json.JsonValueKind.Number ? ver.GetInt32() : 1;
                    if (el.TryGetProperty("createdAt", out var crt) && crt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(crt.GetString(), out var crtd)) order.CreatedAt = crtd;
                    if (el.TryGetProperty("updatedAt", out var upd) && upd.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(upd.GetString(), out var updd)) order.UpdatedAt = updd;

                    if (el.TryGetProperty("items", out var itemsArray) && itemsArray.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var itemIds = new HashSet<string>();
                        foreach (var itemEl in itemsArray.EnumerateArray())
                        {
                            var itemId = itemEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(itemId)) continue;
                            itemIds.Add(itemId);

                            var localItem = await dbContext.LaundryOrderItems.FirstOrDefaultAsync(x => x.Id == itemId, stoppingToken);
                            if (localItem == null)
                            {
                                localItem = new LodgeCore.Desktop.Data.Entities.LocalLaundryOrderItem { Id = itemId, LaundryOrderId = id };
                                dbContext.LaundryOrderItems.Add(localItem);
                            }
                            localItem.ItemId = itemEl.TryGetProperty("itemId", out var lIid) && lIid.ValueKind != System.Text.Json.JsonValueKind.Null ? lIid.GetString() ?? "" : "";
                            localItem.Quantity = itemEl.TryGetProperty("quantity", out var qty) ? qty.GetInt32() : 0;
                            localItem.UnitPrice = itemEl.TryGetProperty("unitPrice", out var upr) ? (upr.ValueKind == System.Text.Json.JsonValueKind.Number ? upr.GetDecimal() : (upr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(upr.GetString(), out var dupr) ? dupr : 0m)) : 0m;
                            localItem.TotalPrice = itemEl.TryGetProperty("totalPrice", out var tpr) ? (tpr.ValueKind == System.Text.Json.JsonValueKind.Number ? tpr.GetDecimal() : (tpr.ValueKind == System.Text.Json.JsonValueKind.String && decimal.TryParse(tpr.GetString(), out var dtpr) ? dtpr : 0m)) : 0m;
                        }
                        
                        var staleItems = await dbContext.LaundryOrderItems.Where(i => i.LaundryOrderId == id && !itemIds.Contains(i.Id)).ToListAsync(stoppingToken);
                        if (staleItems.Any() && !isIncremental) dbContext.LaundryOrderItems.RemoveRange(staleItems);
                    }

                    if (el.TryGetProperty("statusHistory", out var historyArray) && historyArray.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        foreach (var histEl in historyArray.EnumerateArray())
                        {
                            var histId = histEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(histId)) continue;
                            
                            var localHist = await dbContext.LaundryOrderStatusHistory.FirstOrDefaultAsync(x => x.Id == histId, stoppingToken);
                            if (localHist == null)
                            {
                                localHist = new LodgeCore.Desktop.Data.Entities.LocalLaundryOrderStatusHistory { Id = histId, LaundryOrderId = id };
                                dbContext.LaundryOrderStatusHistory.Add(localHist);
                                
                                localHist.PreviousStatus = histEl.TryGetProperty("previousStatus", out var phst) && phst.ValueKind != System.Text.Json.JsonValueKind.Null ? phst.GetString() ?? "" : "";
                                localHist.NewStatus = histEl.TryGetProperty("newStatus", out var nhst) && nhst.ValueKind != System.Text.Json.JsonValueKind.Null ? nhst.GetString() ?? "" : "";
                                localHist.ChangedBy = histEl.TryGetProperty("changedBy", out var opid) && opid.ValueKind != System.Text.Json.JsonValueKind.Null ? opid.GetString() ?? "" : "";
                                localHist.DeviceId = histEl.TryGetProperty("deviceId", out var did) && did.ValueKind != System.Text.Json.JsonValueKind.Null ? did.GetString() ?? "" : "";
                                localHist.Notes = histEl.TryGetProperty("notes", out var hn) && hn.ValueKind != System.Text.Json.JsonValueKind.Null ? hn.GetString() ?? "" : "";
                                if (histEl.TryGetProperty("changedAt", out var hcrt) && hcrt.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(hcrt.GetString(), out var hcrtd)) localHist.ChangedAt = hcrtd;
                            }
                        }
                    }
                }
                
                if (laundryOrdersArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.LaundryOrders.Where(o => o.PropertyId == propertyId && !incomingIds.Contains(o.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.LaundryOrders.RemoveRange(stale);
                }
            }

            // 9. POS Floor Plans
            if (root.TryGetProperty("posFloorPlans", out var posFloorPlansArray))
            {
                var incomingIds = new HashSet<string>();
                var outletIds = await dbContext.PosOutlets.Where(o => o.PropertyId == propertyId).Select(o => o.Id).ToListAsync(stoppingToken);

                foreach (var el in posFloorPlansArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    var outletId = el.TryGetProperty("outletId", out var oid) && oid.ValueKind != System.Text.Json.JsonValueKind.Null ? oid.GetString() : "";

                    if (string.IsNullOrEmpty(id) || string.IsNullOrEmpty(outletId) || !outletIds.Contains(outletId)) continue;
                    incomingIds.Add(id);

                    var fp = await dbContext.PosFloorPlans.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (fp == null)
                    {
                        fp = new LodgeCore.Desktop.Data.Entities.LocalPosFloorPlan { Id = id, OutletId = outletId };
                        dbContext.PosFloorPlans.Add(fp);
                    }
                    fp.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    fp.IsActive = el.TryGetProperty("isActive", out var ia) ? ia.GetBoolean() : true;
                }

                if (posFloorPlansArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.PosFloorPlans.Where(f => outletIds.Contains(f.OutletId) && !incomingIds.Contains(f.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.PosFloorPlans.RemoveRange(stale);
                }

                await dbContext.SaveChangesAsync(stoppingToken);
            }

            // 10. POS Tables
            if (root.TryGetProperty("posTables", out var posTablesArray))
            {
                var incomingIds = new HashSet<string>();
                var outletIds = await dbContext.PosOutlets.Where(o => o.PropertyId == propertyId).Select(o => o.Id).ToListAsync(stoppingToken);
                var validFloorPlanIds = await dbContext.PosFloorPlans.Where(f => outletIds.Contains(f.OutletId)).Select(f => f.Id).ToListAsync(stoppingToken);

                foreach (var el in posTablesArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    var fpId = el.TryGetProperty("floorPlanId", out var fpid) && fpid.ValueKind != System.Text.Json.JsonValueKind.Null ? fpid.GetString() : "";

                    if (string.IsNullOrEmpty(id) || string.IsNullOrEmpty(fpId) || !validFloorPlanIds.Contains(fpId)) continue;
                    incomingIds.Add(id);

                    var table = await dbContext.PosTables.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (table == null)
                    {
                        table = new LodgeCore.Desktop.Data.Entities.LocalPosTable { Id = id, FloorPlanId = fpId };
                        dbContext.PosTables.Add(table);
                    }
                    table.Name = el.TryGetProperty("name", out var n) && n.ValueKind != System.Text.Json.JsonValueKind.Null ? n.GetString() ?? "" : "";
                    table.Capacity = el.TryGetProperty("capacity", out var cap) && cap.ValueKind == System.Text.Json.JsonValueKind.Number ? cap.GetInt32() : 4;
                    table.PositionX = el.TryGetProperty("positionX", out var px) && px.ValueKind == System.Text.Json.JsonValueKind.Number ? px.GetInt32() : 0;
                    table.PositionY = el.TryGetProperty("positionY", out var py) && py.ValueKind == System.Text.Json.JsonValueKind.Number ? py.GetInt32() : 0;
                    table.CurrentOrderId = el.TryGetProperty("currentOrderId", out var currentOrder)
                        && currentOrder.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? currentOrder.GetString()
                        : null;
                    table.IsActive = el.TryGetProperty("isActive", out var ia) ? ia.GetBoolean() : true;
                }

                if (posTablesArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.PosTables.Where(t => validFloorPlanIds.Contains(t.FloorPlanId) && !incomingIds.Contains(t.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.PosTables.RemoveRange(stale);
                }
            }

            
            // 10.5 POS Sessions
            if (root.TryGetProperty("posSessions", out var posSessionsArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in posSessionsArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    incomingIds.Add(id);

                    var posSession = await dbContext.PosSessions.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    
                    var incomingUpdatedAt = el.TryGetProperty("updatedAt", out var u) ? u.GetDateTime() : DateTime.MinValue;
                    var incomingControlStatus = el.TryGetProperty("controlStatus", out var incomingControl)
                        && incomingControl.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? incomingControl.GetString()
                        : null;
                    var incomingIsAuthoritativeFinal = incomingControlStatus is
                        "APPROVED" or "APPROVED_WITH_VARIANCE" or "HANDOVER_PENDING" or
                        "DEPOSIT_PENDING" or "DEPOSITED" or "HANDED_OVER" or "RECONCILED";
                    var incomingReason = el.TryGetProperty("reason", out var incomingReasonElement)
                        && incomingReasonElement.ValueKind != JsonValueKind.Null
                        ? incomingReasonElement.GetString()
                        : null;
                    var isCloudBusinessDateReconciliation = incomingReason?.StartsWith(
                        "Offline business date reconciled from ",
                        StringComparison.OrdinalIgnoreCase) == true;
                    var isCloudShiftRelease = incomingReason?.StartsWith(
                        "Cloud Night Audit approved offline shift for ",
                        StringComparison.OrdinalIgnoreCase) == true;
                    var hasPendingLocalEvent = posSession != null && await HasPendingPosEventAsync(id);

                    // Local events normally win while they are being pushed, but
                    // an approval/deposit/reconciliation from the server is an
                    // authoritative control-state transition. If it is newer
                    // than the local projection, apply it so an old SUBMITTED
                    // snapshot cannot block the next waiter login forever.
                    // A controlled server decision must be able to repair a
                    // stale local SUBMITTED projection. Comparing timestamps
                    // here is unsafe because local clocks and offline event
                    // timestamps can be ahead of the cloud record. The cloud
                    // control state is authoritative once it has left OPEN.
                    var localIsBlocking = posSession != null &&
                        posSession.ControlStatus is "SUBMITTED" or "UNDER_REVIEW" or "RETURNED" or "HANDOVER_PENDING";
                    var canApplyAuthoritativeFinal = incomingIsAuthoritativeFinal
                        && posSession != null
                        && (incomingUpdatedAt > posSession.UpdatedAt || localIsBlocking);
                    if (posSession != null && !canApplyAuthoritativeFinal
                        && !isCloudBusinessDateReconciliation
                        && !isCloudShiftRelease
                        && (posSession.UpdatedAt >= incomingUpdatedAt || hasPendingLocalEvent)) continue;

                    if (posSession == null)
                    {
                        posSession = new LodgeCore.Desktop.Data.Entities.LocalPosSession { Id = id };
                        dbContext.PosSessions.Add(posSession);
                    }
                    posSession.PropertyId = propertyId;
                    posSession.OutletId = el.TryGetProperty("outletId", out var oid) && oid.ValueKind != System.Text.Json.JsonValueKind.Null ? oid.GetString() ?? "" : "";
                    posSession.DeviceId = el.TryGetProperty("deviceId", out var did) && did.ValueKind != System.Text.Json.JsonValueKind.Null ? did.GetString() : null;
                    var incomingUserId = el.TryGetProperty("userId", out var uid) && uid.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? uid.GetString()
                        : null;
                    var incomingPrimaryOperatorId = el.TryGetProperty("primaryOperatorId", out var primaryOperator) && primaryOperator.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? primaryOperator.GetString()
                        : null;
                    // Waiter/server sessions are owned by primaryOperatorId.
                    // The server PosSession does not always have a userId, so
                    // project the owner into the legacy local fields as a
                    // fallback to survive offline restarts.
                    posSession.UserId = incomingUserId ?? incomingPrimaryOperatorId ?? posSession.UserId;
                    posSession.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "" : "";
                    posSession.ControlStatus = el.TryGetProperty("controlStatus", out var csStatus) && csStatus.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? csStatus.GetString() ?? posSession.ControlStatus
                        : posSession.Status switch
                        {
                            "RECONCILED" => "RECONCILED",
                            "CLOSED" => "SUBMITTED",
                            _ => posSession.ControlStatus
                        };
                    if (el.TryGetProperty("varianceStatus", out var vsStatus))
                        posSession.VarianceStatus = vsStatus.ValueKind == System.Text.Json.JsonValueKind.Null ? null : vsStatus.GetString();
                    posSession.BankingModel = el.TryGetProperty("bankingModel", out var bm) && bm.ValueKind != System.Text.Json.JsonValueKind.Null ? bm.GetString() ?? "CENTRAL_CASHIER" : "CENTRAL_CASHIER";
                    posSession.BankType = el.TryGetProperty("bankType", out var bt) && bt.ValueKind != System.Text.Json.JsonValueKind.Null ? bt.GetString() ?? "CENTRAL" : "CENTRAL";
                    posSession.PrimaryOperatorId = incomingPrimaryOperatorId ?? posSession.PrimaryOperatorId;
                    posSession.StaffId = incomingPrimaryOperatorId ?? posSession.StaffId;
                    posSession.AuthorizedBy = el.TryGetProperty("authorizedBy", out var auth) && auth.ValueKind != System.Text.Json.JsonValueKind.Null ? auth.GetString() : null;
                    posSession.Reason = el.TryGetProperty("reason", out var rs) && rs.ValueKind != System.Text.Json.JsonValueKind.Null ? rs.GetString() : null;
                    
                    if (el.TryGetProperty("openedAt", out var oa) && oa.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.OpenedAt = oa.GetDateTime();
                    if (el.TryGetProperty("closedAt", out var ca) && ca.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.ClosedAt = ca.GetDateTime();
                    
                    posSession.OpeningCash = el.TryGetProperty("openingCash", out var oc) ? (oc.ValueKind == System.Text.Json.JsonValueKind.Number ? oc.GetDecimal() : 0m) : 0m;
                    posSession.CashSales = el.TryGetProperty("cashSales", out var cs) ? (cs.ValueKind == System.Text.Json.JsonValueKind.Number ? cs.GetDecimal() : 0m) : 0m;
                    posSession.CashRefunds = el.TryGetProperty("cashRefunds", out var cr) ? (cr.ValueKind == System.Text.Json.JsonValueKind.Number ? cr.GetDecimal() : 0m) : 0m;
                    posSession.CashIn = el.TryGetProperty("cashIn", out var ci) ? (ci.ValueKind == System.Text.Json.JsonValueKind.Number ? ci.GetDecimal() : 0m) : 0m;
                    posSession.CashOut = el.TryGetProperty("cashOut", out var co) ? (co.ValueKind == System.Text.Json.JsonValueKind.Number ? co.GetDecimal() : 0m) : 0m;
                    posSession.ExpectedCash = el.TryGetProperty("expectedCash", out var ec) ? (ec.ValueKind == System.Text.Json.JsonValueKind.Number ? ec.GetDecimal() : 0m) : 0m;
                    if (el.TryGetProperty("actualCash", out var ac))
                    {
                        if (ac.ValueKind == System.Text.Json.JsonValueKind.Null) posSession.ActualCash = null;
                        else if (ac.ValueKind == System.Text.Json.JsonValueKind.Number) posSession.ActualCash = ac.GetDecimal();
                    }
                    if (el.TryGetProperty("variance", out var va))
                    {
                        if (va.ValueKind == System.Text.Json.JsonValueKind.Null) posSession.Variance = null;
                        else if (va.ValueKind == System.Text.Json.JsonValueKind.Number) posSession.Variance = va.GetDecimal();
                    }
                    
                    posSession.ApprovedBy = el.TryGetProperty("approvedBy", out var ap) && ap.ValueKind != System.Text.Json.JsonValueKind.Null ? ap.GetString() : null;
                    if (el.TryGetProperty("approvedAt", out var apa) && apa.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.ApprovedAt = apa.GetDateTime();
                    posSession.SubmittedBy = el.TryGetProperty("submittedBy", out var submittedByPos) && submittedByPos.ValueKind != System.Text.Json.JsonValueKind.Null ? submittedByPos.GetString() : posSession.SubmittedBy;
                    posSession.ReviewStartedBy = el.TryGetProperty("reviewStartedBy", out var reviewStartedByPos) && reviewStartedByPos.ValueKind != System.Text.Json.JsonValueKind.Null ? reviewStartedByPos.GetString() : posSession.ReviewStartedBy;
                    posSession.ApprovalDecision = el.TryGetProperty("approvalDecision", out var approvalDecisionPos) && approvalDecisionPos.ValueKind != System.Text.Json.JsonValueKind.Null ? approvalDecisionPos.GetString() : posSession.ApprovalDecision;
                    posSession.ApprovalNotes = el.TryGetProperty("approvalNotes", out var approvalNotesPos) && approvalNotesPos.ValueKind != System.Text.Json.JsonValueKind.Null ? approvalNotesPos.GetString() : posSession.ApprovalNotes;
                    if (el.TryGetProperty("submittedAt", out var submittedAtPos) && submittedAtPos.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.SubmittedAt = submittedAtPos.GetDateTime();
                    if (el.TryGetProperty("reviewStartedAt", out var reviewStartedAtPos) && reviewStartedAtPos.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.ReviewStartedAt = reviewStartedAtPos.GetDateTime();
                    if (el.TryGetProperty("handoverAt", out var handoverAtPos) && handoverAtPos.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.HandoverAt = handoverAtPos.GetDateTime();
                    if (el.TryGetProperty("depositedAt", out var depositedAtPos) && depositedAtPos.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.DepositedAt = depositedAtPos.GetDateTime();
                    
                    if (el.TryGetProperty("businessDate", out var bd) && bd.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.BusinessDate = bd.GetDateTime();

                    // Accountant-created cash drops are pulled with the POS
                    // session so offline settlement screens remain aligned
                    // after the device reconnects. Upsert by immutable ID for
                    // idempotent replay.
                    if (el.TryGetProperty("cashMovements", out var posMovements) && posMovements.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var movementEl in posMovements.EnumerateArray())
                        {
                            var movementId = movementEl.TryGetProperty("id", out var mid) ? mid.GetString() : null;
                            if (string.IsNullOrWhiteSpace(movementId)) continue;
                            var movement = await dbContext.PosCashMovements.FirstOrDefaultAsync(m => m.Id == movementId, stoppingToken);
                            if (movement == null)
                            {
                                movement = new LodgeCore.Desktop.Data.Entities.LocalPosCashMovement { Id = movementId };
                                dbContext.PosCashMovements.Add(movement);
                            }
                            movement.PropertyId = propertyId;
                            movement.PosSessionId = id;
                            movement.FrontdeskSessionId = null;
                            movement.DeviceId = movementEl.TryGetProperty("deviceId", out var movementDevice) ? movementDevice.GetString() ?? "" : movement.DeviceId;
                            movement.UserId = movementEl.TryGetProperty("userId", out var movementUser) ? movementUser.GetString() ?? "" : movement.UserId;
                            movement.Amount = movementEl.TryGetProperty("amount", out var movementAmount) && decimal.TryParse(movementAmount.ToString(), out var parsedAmount) ? parsedAmount : movement.Amount;
                            movement.Currency = movementEl.TryGetProperty("currency", out var movementCurrency) ? movementCurrency.GetString() ?? "NGN" : movement.Currency;
                            movement.Type = movementEl.TryGetProperty("type", out var movementType) ? movementType.ToString() : movement.Type;
                            movement.SourceAccountId = movementEl.TryGetProperty("sourceAccountId", out var sourceAccount) ? sourceAccount.GetString() ?? "" : movement.SourceAccountId;
                            movement.DestinationAccountId = movementEl.TryGetProperty("destinationAccountId", out var destinationAccount) ? destinationAccount.GetString() ?? "" : movement.DestinationAccountId;
                            movement.ReasonCode = movementEl.TryGetProperty("reasonCode", out var reasonCode) ? reasonCode.GetString() ?? "" : movement.ReasonCode;
                            movement.Notes = movementEl.TryGetProperty("notes", out var movementNotes) && movementNotes.ValueKind != JsonValueKind.Null ? movementNotes.GetString() : movement.Notes;
                            movement.ReceiptReference = movementEl.TryGetProperty("receiptReference", out var receiptReference) && receiptReference.ValueKind != JsonValueKind.Null ? receiptReference.GetString() : movement.ReceiptReference;
                            movement.OperationId = movementEl.TryGetProperty("operationId", out var operationId) ? operationId.GetString() ?? "" : movement.OperationId;
                            movement.BusinessDate = movementEl.TryGetProperty("businessDate", out var movementDate) && movementDate.ValueKind != JsonValueKind.Null && DateTime.TryParse(movementDate.GetString(), out var parsedMovementDate) ? parsedMovementDate : movement.BusinessDate;
                            movement.AuthorizedBy = movementEl.TryGetProperty("authorizedBy", out var authorizedBy) && authorizedBy.ValueKind != JsonValueKind.Null ? authorizedBy.GetString() : movement.AuthorizedBy;
                            movement.CreatedAt = movementEl.TryGetProperty("createdAt", out var movementCreatedAt) && DateTime.TryParse(movementCreatedAt.GetString(), out var parsedMovementCreatedAt) ? parsedMovementCreatedAt : movement.CreatedAt;
                        }
                    }

                    // Pulling a closed/submitted shift is also a security
                    // boundary: invalidate the desktop operator context so
                    // the next POS use cannot continue under the old waiter.
                    var sessionIsOpen = string.Equals(posSession.Status, "OPEN", StringComparison.OrdinalIgnoreCase)
                        && (string.IsNullOrWhiteSpace(posSession.ControlStatus)
                            || string.Equals(posSession.ControlStatus, "OPEN", StringComparison.OrdinalIgnoreCase));
                    if (!sessionIsOpen)
                    {
                        var staleContexts = await dbContext.OperatorContexts
                            .Where(c => c.IsActive && c.SessionId == id)
                            .ToListAsync(stoppingToken);
                        foreach (var staleContext in staleContexts)
                        {
                            staleContext.IsActive = false;
                            staleContext.ExpiresAt = DateTime.UtcNow;
                        }
                    }
                    posSession.OpenedBy = el.TryGetProperty("openedBy", out var ob) && ob.ValueKind != System.Text.Json.JsonValueKind.Null ? ob.GetString() : null;
                    posSession.ClosedBy = el.TryGetProperty("closedBy", out var cb) && cb.ValueKind != System.Text.Json.JsonValueKind.Null ? cb.GetString() : null;
                    
                    posSession.Version = el.TryGetProperty("version", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number ? v.GetInt32() : 1;
                    if (el.TryGetProperty("createdAt", out var crt) && crt.ValueKind != System.Text.Json.JsonValueKind.Null) posSession.CreatedAt = crt.GetDateTime();
                    posSession.UpdatedAt = incomingUpdatedAt;
                }
            }

            // 10.6 POS Orders
            if (root.TryGetProperty("posOrders", out var posOrdersArray))
            {
                foreach (var el in posOrdersArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;

                    var order = await dbContext.PosOrders
                        .Include(o => o.Items).ThenInclude(i => i.Modifiers)
                        .Include(o => o.Payments)
                        .Include(o => o.Checks)
                        .Include(o => o.Kots)
                        .FirstOrDefaultAsync(x => x.Id == id, stoppingToken);

                    var incomingUpdatedAt = el.TryGetProperty("updatedAt", out var u) && u.ValueKind != System.Text.Json.JsonValueKind.Null ? u.GetDateTime() : DateTime.MinValue;
                    var incomingStatus = el.TryGetProperty("status", out var incomingStatusElement) && incomingStatusElement.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? incomingStatusElement.GetString() ?? ""
                        : "";
                    var isAuthoritativeTerminalStatus = incomingStatus.Equals("CANCELLED", StringComparison.OrdinalIgnoreCase)
                        || incomingStatus.Equals("VOIDED", StringComparison.OrdinalIgnoreCase)
                        || incomingStatus.Equals("CLOSED", StringComparison.OrdinalIgnoreCase);
                    
                    // Dirty protection! Check if local has been updated more recently or has changes pending sync
                    // Wait, we don't have IsDirty on PosOrders yet? LocalPosOrder does not have IsDirty.
                    // But if it was updated locally, its UpdatedAt might be > incomingUpdatedAt.
                    // A cloud cancellation/void/close is authoritative, however. If it is
                    // blocked by a pending local event, the waiter can remain stuck with
                    // an order that is already resolved on the manager's dashboard.
                    if (order != null && !isAuthoritativeTerminalStatus
                        && (order.UpdatedAt >= incomingUpdatedAt || await HasPendingPosEventAsync(id))) continue;

                    if (order == null)
                    {
                        order = new LodgeCore.Desktop.Data.Entities.LocalPosOrder { Id = id };
                        dbContext.PosOrders.Add(order);
                    }
                    order.PropertyId = propertyId;
                    order.OutletId = el.TryGetProperty("outletId", out var oid) && oid.ValueKind != System.Text.Json.JsonValueKind.Null ? oid.GetString() ?? "" : "";
                    order.SessionId = el.TryGetProperty("sessionId", out var sid) && sid.ValueKind != System.Text.Json.JsonValueKind.Null ? sid.GetString() : null;
                    order.FolioId = el.TryGetProperty("folioId", out var fid) && fid.ValueKind != System.Text.Json.JsonValueKind.Null ? fid.GetString() : null;
                    order.OrderNumber = el.TryGetProperty("orderNumber", out var on) && on.ValueKind != System.Text.Json.JsonValueKind.Null ? on.GetString() ?? "" : "";
                    order.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "" : "";
                    if (el.TryGetProperty("businessDate", out var bd) && bd.ValueKind != System.Text.Json.JsonValueKind.Null) order.BusinessDate = bd.GetDateTime();
                    order.Subtotal = ReadDecimal(el, "subtotal");
                    order.TaxAmount = ReadDecimal(el, "taxAmount");
                    order.Total = ReadDecimal(el, "total");
                    order.Notes = el.TryGetProperty("notes", out var no) && no.ValueKind != System.Text.Json.JsonValueKind.Null ? no.GetString() : null;
                    order.TableNumber = el.TryGetProperty("tableNumber", out var tn) && tn.ValueKind != System.Text.Json.JsonValueKind.Null ? tn.GetString() : null;
                    order.TableId = el.TryGetProperty("tableId", out var ti) && ti.ValueKind != System.Text.Json.JsonValueKind.Null ? ti.GetString() : null;
                    order.GuestCount = el.TryGetProperty("guestCount", out var gc) && gc.ValueKind == System.Text.Json.JsonValueKind.Number ? gc.GetInt32() : 1;
                    order.ServiceCharge = ReadDecimal(el, "serviceCharge");
                    order.RoomServiceFee = ReadDecimal(el, "roomServiceFee");
                    order.TipAmount = ReadDecimal(el, "tipAmount");
                    order.ServerStaffId = el.TryGetProperty("serverStaffId", out var ssi) && ssi.ValueKind != System.Text.Json.JsonValueKind.Null ? ssi.GetString() : null;
                    order.Version = el.TryGetProperty("version", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number ? v.GetInt32() : 1;
                    order.OrderType = el.TryGetProperty("orderType", out var ot) && ot.ValueKind != System.Text.Json.JsonValueKind.Null ? ot.GetString() ?? "TABLE" : "TABLE";
                    order.PaymentStatus = el.TryGetProperty("paymentStatus", out var ps) && ps.ValueKind != System.Text.Json.JsonValueKind.Null ? ps.GetString() ?? "UNPAID" : "UNPAID";
                    order.Discount = ReadDecimal(el, "discount");
                    order.DisplayName = el.TryGetProperty("displayName", out var dn) && dn.ValueKind != System.Text.Json.JsonValueKind.Null ? dn.GetString() ?? "" : "";
                    order.RoomId = el.TryGetProperty("roomId", out var rmid) && rmid.ValueKind != System.Text.Json.JsonValueKind.Null ? rmid.GetString() : null;
                    order.ReservationId = el.TryGetProperty("reservationId", out var resid) && resid.ValueKind != System.Text.Json.JsonValueKind.Null ? resid.GetString() : null;
                    if (el.TryGetProperty("closedAt", out var ca) && ca.ValueKind != System.Text.Json.JsonValueKind.Null) order.ClosedAt = ca.GetDateTime();
                    if (el.TryGetProperty("createdAt", out var crt) && crt.ValueKind != System.Text.Json.JsonValueKind.Null) order.CreatedAt = crt.GetDateTime();
                    order.UpdatedAt = incomingUpdatedAt;

                    // Items
                    if (el.TryGetProperty("items", out var items) && items.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var incomingItemIds = new HashSet<string>();
                        foreach (var itemEl in items.EnumerateArray())
                        {
                            var itemId = itemEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(itemId)) continue;
                            incomingItemIds.Add(itemId);
                            
                            var item = order.Items.FirstOrDefault(i => i.Id == itemId);
                            if (item == null)
                            {
                                item = new LodgeCore.Desktop.Data.Entities.LocalPosOrderItem { Id = itemId, OrderId = id };
                                order.Items.Add(item);
                            }
                            item.ProductId = itemEl.TryGetProperty("productId", out var pid) && pid.ValueKind != System.Text.Json.JsonValueKind.Null ? pid.GetString() : null;
                            item.ProductName = itemEl.TryGetProperty("productName", out var pn) && pn.ValueKind != System.Text.Json.JsonValueKind.Null ? pn.GetString() ?? "" : "";
                            item.Quantity = itemEl.TryGetProperty("quantity", out _) ? ReadDecimal(itemEl, "quantity") : 1m;
                            item.UnitPrice = ReadDecimal(itemEl, "unitPrice");
                            item.TaxRate = ReadDecimal(itemEl, "taxRate");
                            item.TaxAmount = ReadDecimal(itemEl, "taxAmount");
                            item.Total = ReadDecimal(itemEl, "total");
                            item.Subtotal = ReadDecimal(itemEl, "subtotal");
                            item.Discount = ReadDecimal(itemEl, "discount");
                            item.Course = itemEl.TryGetProperty("course", out var ico) && ico.ValueKind == System.Text.Json.JsonValueKind.Number ? ico.GetInt32() : null;
                            item.KitchenStatus = itemEl.TryGetProperty("kitchenStatus", out var iks) && iks.ValueKind != System.Text.Json.JsonValueKind.Null ? iks.GetString() : null;
                            if (itemEl.TryGetProperty("sentToKitchenAt", out var iska) && iska.ValueKind != System.Text.Json.JsonValueKind.Null) item.SentToKitchenAt = iska.GetDateTime();
                            item.VoidReason = itemEl.TryGetProperty("voidReason", out var ivr) && ivr.ValueKind != System.Text.Json.JsonValueKind.Null ? ivr.GetString() : null;
                            item.CheckId = itemEl.TryGetProperty("checkId", out var icid) && icid.ValueKind != System.Text.Json.JsonValueKind.Null ? icid.GetString() : null;
                            item.KotId = itemEl.TryGetProperty("kotId", out var ikot) && ikot.ValueKind != System.Text.Json.JsonValueKind.Null ? ikot.GetString() : null;
                            if (itemEl.TryGetProperty("createdAt", out var icrt) && icrt.ValueKind != System.Text.Json.JsonValueKind.Null) item.CreatedAt = icrt.GetDateTime();

                            if (itemEl.TryGetProperty("modifiers", out var mods) && mods.ValueKind == System.Text.Json.JsonValueKind.Array)
                            {
                                var incomingModIds = new HashSet<string>();
                                foreach (var mEl in mods.EnumerateArray())
                                {
                                    var mId = mEl.GetProperty("id").GetString();
                                    if (string.IsNullOrEmpty(mId)) continue;
                                    incomingModIds.Add(mId);

                                    var mod = item.Modifiers.FirstOrDefault(m => m.Id == mId);
                                    if (mod == null)
                                    {
                                        mod = new LodgeCore.Desktop.Data.Entities.LocalPosOrderItemModifier { Id = mId, OrderItemId = itemId };
                                        item.Modifiers.Add(mod);
                                    }
                                    mod.Name = mEl.TryGetProperty("name", out var mmn) && mmn.ValueKind != System.Text.Json.JsonValueKind.Null ? mmn.GetString() ?? "" : "";
                                    mod.Price = ReadDecimal(mEl, "price");
                                    mod.StockItemId = mEl.TryGetProperty("stockItemId", out var msi) && msi.ValueKind != System.Text.Json.JsonValueKind.Null ? msi.GetString() : null;
                                    mod.Quantity = mEl.TryGetProperty("quantity", out _) ? ReadDecimal(mEl, "quantity") : 0m;
                                    mod.UnitOfMeasure = mEl.TryGetProperty("unitOfMeasure", out var mu) && mu.ValueKind != System.Text.Json.JsonValueKind.Null ? mu.GetString() : null;
                                }
                                var modsToRemove = item.Modifiers.Where(m => !incomingModIds.Contains(m.Id)).ToList();
                                foreach (var m in modsToRemove) item.Modifiers.Remove(m);
                            }
                        }
                        var itemsToRemove = order.Items.Where(i => !incomingItemIds.Contains(i.Id)).ToList();
                        foreach(var i in itemsToRemove) order.Items.Remove(i);
                    }

                    // Checks
                    if (el.TryGetProperty("checks", out var checks) && checks.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var incomingCheckIds = new HashSet<string>();
                        foreach (var checkEl in checks.EnumerateArray())
                        {
                            var checkId = checkEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(checkId)) continue;
                            incomingCheckIds.Add(checkId);

                            var check = order.Checks.FirstOrDefault(c => c.Id == checkId);
                            if (check == null)
                            {
                                check = new LodgeCore.Desktop.Data.Entities.LocalPosCheck { Id = checkId, OrderId = id };
                                order.Checks.Add(check);
                            }
                            check.CheckNumber = checkEl.TryGetProperty("checkNumber", out var cn) && cn.ValueKind != System.Text.Json.JsonValueKind.Null ? cn.GetString() ?? "" : "";
                            check.Total = checkEl.TryGetProperty("total", out var ct) && ct.ValueKind == System.Text.Json.JsonValueKind.Number ? ct.GetDecimal() : 0m;
                            check.Status = checkEl.TryGetProperty("status", out var cs) && cs.ValueKind != System.Text.Json.JsonValueKind.Null ? cs.GetString() ?? "OPEN" : "OPEN";
                            if (checkEl.TryGetProperty("businessDate", out var cbd) && cbd.ValueKind != System.Text.Json.JsonValueKind.Null) check.BusinessDate = cbd.GetDateTime();
                            if (checkEl.TryGetProperty("createdAt", out var ccrt) && ccrt.ValueKind != System.Text.Json.JsonValueKind.Null) check.CreatedAt = ccrt.GetDateTime();
                            if (checkEl.TryGetProperty("updatedAt", out var cupd) && cupd.ValueKind != System.Text.Json.JsonValueKind.Null) check.UpdatedAt = cupd.GetDateTime();
                        }
                        var checksToRemove = order.Checks.Where(c => !incomingCheckIds.Contains(c.Id)).ToList();
                        foreach(var c in checksToRemove) order.Checks.Remove(c);
                    }

                    // Payments nested under checks are supported for older
                    // payloads. Do not clear the local payment collection when
                    // the current server shape returns root-level payments.
                    if (el.TryGetProperty("checks", out var checksPayments) && checksPayments.ValueKind == System.Text.Json.JsonValueKind.Array &&
                        checksPayments.EnumerateArray().Any(c => c.TryGetProperty("payments", out var p) && p.ValueKind == System.Text.Json.JsonValueKind.Array))
                    {
                        var incomingPaymentIds = new HashSet<string>();
                        foreach (var checkEl in checksPayments.EnumerateArray())
                        {
                            if (checkEl.TryGetProperty("payments", out var payments) && payments.ValueKind == System.Text.Json.JsonValueKind.Array)
                            {
                                foreach (var payEl in payments.EnumerateArray())
                                {
                                    var payId = payEl.GetProperty("id").GetString();
                                    if (string.IsNullOrEmpty(payId)) continue;
                                    incomingPaymentIds.Add(payId);

                                    var payment = order.Payments.FirstOrDefault(p => p.Id == payId);
                                    if (payment == null)
                                    {
                                        payment = new LodgeCore.Desktop.Data.Entities.LocalPosPayment { Id = payId, OrderId = id };
                                        order.Payments.Add(payment);
                                    }
                                    payment.Method = payEl.TryGetProperty("method", out var pm) && pm.ValueKind != System.Text.Json.JsonValueKind.Null ? pm.GetString() ?? "" : "";
                                    payment.Status = payEl.TryGetProperty("status", out var pst) && pst.ValueKind != System.Text.Json.JsonValueKind.Null ? pst.GetString() ?? "" : "";
                                    payment.Amount = ReadDecimal(payEl, "amount");
                                    payment.Currency = payEl.TryGetProperty("currency", out var pcu) && pcu.ValueKind != System.Text.Json.JsonValueKind.Null ? pcu.GetString() ?? "NGN" : "NGN";
                                    payment.CheckId = payEl.TryGetProperty("checkId", out var pci) && pci.ValueKind != System.Text.Json.JsonValueKind.Null ? pci.GetString() : null;
                                    payment.SessionId = payEl.TryGetProperty("sessionId", out var psi) && psi.ValueKind != System.Text.Json.JsonValueKind.Null ? psi.GetString() : null;
                                    if (payEl.TryGetProperty("businessDate", out var pbd) && pbd.ValueKind != System.Text.Json.JsonValueKind.Null) payment.BusinessDate = pbd.GetDateTime();
                                    if (payEl.TryGetProperty("createdAt", out var pcrt) && pcrt.ValueKind != System.Text.Json.JsonValueKind.Null) payment.CreatedAt = pcrt.GetDateTime();
                                    if (payEl.TryGetProperty("updatedAt", out var pupd) && pupd.ValueKind != System.Text.Json.JsonValueKind.Null) payment.UpdatedAt = pupd.GetDateTime();
                                }
                            }
                        }
                        var paysToRemove = order.Payments.Where(p => !incomingPaymentIds.Contains(p.Id)).ToList();
                        foreach (var p in paysToRemove) order.Payments.Remove(p);
                    }

                    // Current API shape returns payments directly on PosOrder.
                    if (el.TryGetProperty("payments", out var rootPayments) && rootPayments.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        foreach (var payEl in rootPayments.EnumerateArray())
                        {
                            var payId = payEl.TryGetProperty("id", out var pid) ? pid.GetString() : null;
                            if (string.IsNullOrWhiteSpace(payId)) continue;
                            var payment = order.Payments.FirstOrDefault(p => p.Id == payId);
                            if (payment == null)
                            {
                                payment = new LodgeCore.Desktop.Data.Entities.LocalPosPayment { Id = payId, OrderId = id };
                                order.Payments.Add(payment);
                            }
                            payment.Method = payEl.TryGetProperty("method", out var pm) && pm.ValueKind != JsonValueKind.Null ? pm.GetString() ?? "" : payment.Method;
                            payment.Status = payEl.TryGetProperty("status", out var pst) && pst.ValueKind != JsonValueKind.Null ? pst.GetString() ?? "" : payment.Status;
                            if (payEl.TryGetProperty("amount", out _)) payment.Amount = ReadDecimal(payEl, "amount");
                            payment.Currency = payEl.TryGetProperty("currency", out var pcu) && pcu.ValueKind != JsonValueKind.Null ? pcu.GetString() ?? "NGN" : payment.Currency;
                            payment.CheckId = payEl.TryGetProperty("checkId", out var pci) && pci.ValueKind != JsonValueKind.Null ? pci.GetString() : payment.CheckId;
                            payment.SessionId = payEl.TryGetProperty("sessionId", out var psi) && psi.ValueKind != JsonValueKind.Null ? psi.GetString() : payment.SessionId;
                            if (payEl.TryGetProperty("businessDate", out var pbd) && pbd.ValueKind != JsonValueKind.Null) payment.BusinessDate = pbd.GetDateTime();
                            if (payEl.TryGetProperty("createdAt", out var pcrt) && pcrt.ValueKind != JsonValueKind.Null) payment.CreatedAt = pcrt.GetDateTime();
                            if (payEl.TryGetProperty("updatedAt", out var pupd) && pupd.ValueKind != JsonValueKind.Null) payment.UpdatedAt = pupd.GetDateTime();
                        }
                    }

                    // Kots
                    if (el.TryGetProperty("kots", out var kots) && kots.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var incomingKotIds = new HashSet<string>();
                        foreach (var kotEl in kots.EnumerateArray())
                        {
                            var kotId = kotEl.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(kotId)) continue;
                            incomingKotIds.Add(kotId);

                            var kot = order.Kots.FirstOrDefault(k => k.Id == kotId);
                            if (kot == null)
                            {
                                kot = new LodgeCore.Desktop.Data.Entities.LocalPosKot { Id = kotId, OrderId = id };
                                order.Kots.Add(kot);
                            }
                            kot.OutletId = kotEl.TryGetProperty("outletId", out var koid) && koid.ValueKind != System.Text.Json.JsonValueKind.Null ? koid.GetString() ?? "" : "";
                            kot.CreatedBy = kotEl.TryGetProperty("createdBy", out var kcb) && kcb.ValueKind != System.Text.Json.JsonValueKind.Null ? kcb.GetString() ?? "" : "";
                            kot.KotNumber = kotEl.TryGetProperty("kotNumber", out var kkn) && kkn.ValueKind != System.Text.Json.JsonValueKind.Null ? kkn.GetString() ?? "" : "";
                            kot.Status = kotEl.TryGetProperty("status", out var ks) && ks.ValueKind != System.Text.Json.JsonValueKind.Null ? ks.GetString() ?? "PENDING" : "PENDING";
                            kot.PrintStatus = kotEl.TryGetProperty("printStatus", out var kps) && kps.ValueKind != System.Text.Json.JsonValueKind.Null ? kps.GetString() ?? "QUEUED" : "QUEUED";
                            var incomingStation = kotEl.TryGetProperty("productionStation", out var kstation) && kstation.ValueKind != System.Text.Json.JsonValueKind.Null
                                ? kstation.GetString()
                                : null;
                            kot.ProductionStation = NormalizeProductionStation(incomingStation);
                            kot.OrderNumber = kotEl.TryGetProperty("orderNumber", out var kon) && kon.ValueKind != System.Text.Json.JsonValueKind.Null ? kon.GetString() ?? "" : kot.OrderNumber;
                            kot.TableNumber = kotEl.TryGetProperty("tableNumber", out var ktn) && ktn.ValueKind != System.Text.Json.JsonValueKind.Null ? ktn.GetString() : kot.TableNumber;
                            kot.DeviceId = kotEl.TryGetProperty("deviceId", out var kdi) && kdi.ValueKind != System.Text.Json.JsonValueKind.Null ? kdi.GetString() ?? "" : kot.DeviceId;
                            kot.OperationId = kotEl.TryGetProperty("operationId", out var koi) && koi.ValueKind != System.Text.Json.JsonValueKind.Null ? koi.GetString() : kot.OperationId;
                            if (kotEl.TryGetProperty("firedAt", out var kfa) && kfa.ValueKind != System.Text.Json.JsonValueKind.Null) kot.FiredAt = kfa.GetDateTime();
                            if (kotEl.TryGetProperty("items", out var kotItems) && kotItems.ValueKind == System.Text.Json.JsonValueKind.Array)
                            {
                                kot.ItemIdsJson = JsonSerializer.Serialize(kotItems.EnumerateArray()
                                    .Select(item => item.TryGetProperty("id", out var itemId) ? itemId.GetString() : null)
                                    .Where(itemId => !string.IsNullOrWhiteSpace(itemId)));
                            }
                            if (kotEl.TryGetProperty("businessDate", out var kbd) && kbd.ValueKind != System.Text.Json.JsonValueKind.Null) kot.BusinessDate = kbd.GetDateTime();
                            if (kotEl.TryGetProperty("createdAt", out var kcrt) && kcrt.ValueKind != System.Text.Json.JsonValueKind.Null) kot.CreatedAt = kcrt.GetDateTime();
                            
                            // Prevent duplicate prints for KOTs that sync down by forcing print status to completed
                            // if they are already printed on the server, unless they were just fired
                            if (kot.PrintStatus == "QUEUED" && kot.Status != "PENDING") {
                                kot.PrintStatus = "COMPLETED";
                            }
                        }
                        var kotsToRemove = order.Kots.Where(k => !incomingKotIds.Contains(k.Id)).ToList();
                        foreach(var k in kotsToRemove) order.Kots.Remove(k);
                    }

                    // Current cloud POS writes production batches, while the
                    // offline database exposes the legacy KOT projection. Keep
                    // both shapes available locally so offline KDS and printer
                    // routing see the same station (especially BAR vs KITCHEN).
                    if (el.TryGetProperty("productionBatches", out var productionBatches) && productionBatches.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        foreach (var batchEl in productionBatches.EnumerateArray())
                        {
                            var batchId = batchEl.TryGetProperty("id", out var bid) ? bid.GetString() : null;
                            if (string.IsNullOrWhiteSpace(batchId)) continue;

                            var batchKot = order.Kots.FirstOrDefault(k => k.Id == batchId);
                            if (batchKot == null)
                            {
                                batchKot = new LodgeCore.Desktop.Data.Entities.LocalPosKot
                                {
                                    Id = batchId,
                                    OrderId = id,
                                    OutletId = order.OutletId,
                                    OrderNumber = order.OrderNumber,
                                    TableNumber = order.TableNumber,
                                    CreatedAt = order.CreatedAt,
                                };
                                order.Kots.Add(batchKot);
                            }

                            batchKot.ProductionStation = NormalizeProductionStation(
                                batchEl.TryGetProperty("station", out var stationEl) ? stationEl.GetString() : null);
                            batchKot.Status = batchEl.TryGetProperty("status", out var batchStatus) && batchStatus.ValueKind != System.Text.Json.JsonValueKind.Null
                                ? batchStatus.GetString() ?? "PENDING"
                                : "PENDING";
                            batchKot.KotNumber = batchEl.TryGetProperty("batchNumber", out var batchNumber) && batchNumber.ValueKind != System.Text.Json.JsonValueKind.Null
                                ? batchNumber.ToString()
                                : batchKot.KotNumber;
                            batchKot.FiredAt = batchEl.TryGetProperty("firedAt", out var firedAt) && firedAt.ValueKind != System.Text.Json.JsonValueKind.Null
                                ? firedAt.GetDateTime()
                                : batchKot.FiredAt;
                            batchKot.BusinessDate = order.BusinessDate;
                            batchKot.PrintStatus = "COMPLETED";

                            if (batchEl.TryGetProperty("items", out var batchItems) && batchItems.ValueKind == System.Text.Json.JsonValueKind.Array)
                            {
                                batchKot.ItemIdsJson = JsonSerializer.Serialize(batchItems.EnumerateArray()
                                    .Select(item => item.TryGetProperty("orderItemId", out var itemId) ? itemId.GetString() : null)
                                    .Where(itemId => !string.IsNullOrWhiteSpace(itemId)));
                            }
                        }
                    }
                }
            }


            // 11. Housekeeping Tasks
            if (root.TryGetProperty("housekeepingTasks", out var housekeepingTasksArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in housekeepingTasksArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    incomingIds.Add(id);

                    var task = await dbContext.HousekeepingTasks.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (task != null && task.IsDirty) continue;

                    if (task == null)
                    {
                        task = new LodgeCore.Desktop.Data.Entities.LocalHousekeepingTask { Id = id, PropertyId = propertyId };
                        dbContext.HousekeepingTasks.Add(task);
                    }
                    task.PropertyId = propertyId;
                    task.RoomId = el.TryGetProperty("roomId", out var rid) && rid.ValueKind != System.Text.Json.JsonValueKind.Null ? rid.GetString() ?? "" : "";
                    task.TaskType = el.TryGetProperty("type", out var typ) && typ.ValueKind != System.Text.Json.JsonValueKind.Null ? typ.GetString() ?? "" : (el.TryGetProperty("taskType", out var taskType) ? taskType.GetString() ?? "" : "");
                    task.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "" : "";
                    if (task.Status is "PENDING" or "ASSIGNED" or "CLEAN") task.Status = "CLEANING";
                    var room = await dbContext.Rooms.FirstOrDefaultAsync(r => r.Id == task.RoomId, stoppingToken);
                    if (room != null)
                    {
                        task.RoomNumber = room.Number ?? "";
                    }
                }

                if (housekeepingTasksArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.HousekeepingTasks.Where(t => !incomingIds.Contains(t.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.HousekeepingTasks.RemoveRange(stale);
                }
            }

            // 12. Maintenance Tickets
            if (root.TryGetProperty("maintenanceTickets", out var maintenanceTicketsArray))
            {
                var incomingIds = new HashSet<string>();
                foreach (var el in maintenanceTicketsArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    incomingIds.Add(id);

                    var ticket = await dbContext.MaintenanceTickets.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (ticket != null && ticket.IsDirty) continue;

                    if (ticket == null)
                    {
                        ticket = new LodgeCore.Desktop.Data.Entities.LocalMaintenanceTicket { Id = id, PropertyId = propertyId };
                        dbContext.MaintenanceTickets.Add(ticket);
                    }
                    ticket.PropertyId = propertyId;
                    ticket.RoomId = el.TryGetProperty("roomId", out var rid) && rid.ValueKind != System.Text.Json.JsonValueKind.Null ? rid.GetString() ?? "" : "";
                    ticket.RoomNumber = el.TryGetProperty("roomNumber", out var roomNumber) && roomNumber.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? roomNumber.GetString() ?? ""
                        : el.TryGetProperty("location", out var location) && location.ValueKind != System.Text.Json.JsonValueKind.Null
                            ? location.GetString() ?? ""
                            : "";
                    if (string.IsNullOrWhiteSpace(ticket.RoomNumber) && !string.IsNullOrWhiteSpace(ticket.RoomId))
                    {
                        ticket.RoomNumber = await dbContext.Rooms
                            .Where(room => room.Id == ticket.RoomId)
                            .Select(room => room.Number)
                            .FirstOrDefaultAsync(stoppingToken) ?? "";
                    }
                    var title = el.TryGetProperty("title", out var tEl) && tEl.ValueKind != System.Text.Json.JsonValueKind.Null ? tEl.GetString() ?? "" : "";
                    var desc = el.TryGetProperty("description", out var dEl) && dEl.ValueKind != System.Text.Json.JsonValueKind.Null ? dEl.GetString() ?? "" : "";
                    ticket.IssueDescription = $"{title} - {desc}".Trim();
                    ticket.Status = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() ?? "" : "";
                    
                    ticket.Priority = el.TryGetProperty("priority", out var pri) && pri.ValueKind != System.Text.Json.JsonValueKind.Null ? pri.GetString() ?? "NORMAL" : "NORMAL";
                    
                    ticket.RequiresRoomRestriction = ticket.Status == "IN_PROGRESS" || ticket.Status == "OPEN"; 
                }

            if (maintenanceTicketsArray.GetArrayLength() > 0)
                {
                    var stale = await dbContext.MaintenanceTickets.Where(t => t.PropertyId == propertyId && !incomingIds.Contains(t.Id)).ToListAsync(stoppingToken);
                    if (stale.Any() && !isIncremental) dbContext.MaintenanceTickets.RemoveRange(stale);
                }
            }

            // 13. City Ledger Entries (Guest Credits)
            if (root.TryGetProperty("cityLedgerEntries", out var cityLedgerEntriesArray))
            {
                foreach (var el in cityLedgerEntriesArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var entry = await dbContext.CityLedgerEntries.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (entry == null)
                    {
                        entry = new LodgeCore.Desktop.Data.Entities.LocalCityLedgerEntry { Id = id, PropertyId = propertyId };
                        dbContext.CityLedgerEntries.Add(entry);
                    }
                    
                    entry.PropertyId = propertyId;
                    entry.OrganizationId = el.TryGetProperty("organizationId", out var org) && org.ValueKind != System.Text.Json.JsonValueKind.Null ? org.GetString() ?? "" : "";
                    entry.AccountId = el.TryGetProperty("accountId", out var acc) && acc.ValueKind != System.Text.Json.JsonValueKind.Null ? acc.GetString() ?? "" : "";
                    entry.Type = el.TryGetProperty("type", out var typ) && typ.ValueKind != System.Text.Json.JsonValueKind.Null ? typ.GetString() ?? "TRANSFER_IN" : "TRANSFER_IN";
                    entry.Amount = ReadDecimal(el, "amount");
                    entry.Currency = el.TryGetProperty("currency", out var curr) && curr.ValueKind != System.Text.Json.JsonValueKind.Null ? curr.GetString() ?? "NGN" : "NGN";
                    entry.ReservationId = el.TryGetProperty("reservationId", out var resId) && resId.ValueKind != System.Text.Json.JsonValueKind.Null ? resId.GetString() : null;
                    entry.GuestId = el.TryGetProperty("guestId", out var gId) && gId.ValueKind != System.Text.Json.JsonValueKind.Null ? gId.GetString() : null;
                    entry.FolioId = el.TryGetProperty("folioId", out var fId) && fId.ValueKind != System.Text.Json.JsonValueKind.Null ? fId.GetString() : null;
                    entry.InvoiceId = el.TryGetProperty("invoiceId", out var invoiceId) && invoiceId.ValueKind != System.Text.Json.JsonValueKind.Null ? invoiceId.GetString() : null;
                    entry.PosTransactionId = el.TryGetProperty("posTransactionId", out var posId) && posId.ValueKind != System.Text.Json.JsonValueKind.Null ? posId.GetString() : null;
                    // Guard: if this entry has already been settled locally by an offline
                    // guest-credit application whose outbox event is still PENDING, do NOT
                    // let the server's stale "OPEN" status overwrite our local truth.
                    // Once the server processes the GUEST_CREDIT_APPLICATION event it will
                    // return "SETTLED" and we will write that here on the next pull.
                    var serverStatus = el.TryGetProperty("status", out var st) && st.ValueKind != System.Text.Json.JsonValueKind.Null ? st.GetString() : "OPEN";
                    var isLocallySettledByPendingEvent = entry.Status == "SETTLED"
                        && serverStatus != "SETTLED"
                        && dbContext.OutboxEvents.Any(ev =>
                            ev.AggregateId == id &&
                            ev.EventType == "GUEST_CREDIT_APPLICATION" &&
                            (ev.Status == "PENDING" || ev.Status == "PROCESSING" || ev.Status == "FAILED"));
                    if (!isLocallySettledByPendingEvent)
                    {
                        entry.Status = serverStatus;
                    }

                    entry.Description = el.TryGetProperty("description", out var desc) && desc.ValueKind != System.Text.Json.JsonValueKind.Null
                        ? desc.GetString()
                        : el.TryGetProperty("reference", out var reference) && reference.ValueKind != System.Text.Json.JsonValueKind.Null
                            ? reference.GetString()
                            : el.TryGetProperty("reason", out var reason) && reason.ValueKind != System.Text.Json.JsonValueKind.Null
                                ? reason.GetString()
                                : null;
                    entry.OperatorId = el.TryGetProperty("createdBy", out var opId) && opId.ValueKind != System.Text.Json.JsonValueKind.Null ? opId.GetString() : null; // Cloud uses createdBy
                    entry.IdempotencyKey = el.TryGetProperty("idempotencyKey", out var idem) && idem.ValueKind != System.Text.Json.JsonValueKind.Null ? idem.GetString() : null;
                    if (el.TryGetProperty("businessDate", out var bd) && bd.ValueKind != System.Text.Json.JsonValueKind.Null) entry.BusinessDate = bd.GetDateTime();
                    if (el.TryGetProperty("createdAt", out var crt) && crt.ValueKind != System.Text.Json.JsonValueKind.Null) entry.CreatedAt = crt.GetDateTime();
                }
            }

            // 14. City Ledger Allocations
            if (root.TryGetProperty("cityLedgerAllocations", out var cityLedgerAllocationsArray))
            {
                foreach (var el in cityLedgerAllocationsArray.EnumerateArray())
                {
                    var id = el.GetProperty("id").GetString();
                    if (string.IsNullOrEmpty(id)) continue;
                    
                    var alloc = await dbContext.CityLedgerAllocations.FirstOrDefaultAsync(x => x.Id == id, stoppingToken);
                    if (alloc == null)
                    {
                        alloc = new LodgeCore.Desktop.Data.Entities.LocalCityLedgerAllocation { Id = id, PropertyId = propertyId, SyncStatus = "SYNCED" };
                        dbContext.CityLedgerAllocations.Add(alloc);
                    }
                    else
                    {
                        if (alloc.SyncStatus == "PENDING")
                        {
                            alloc.SyncStatus = "SYNCED";
                            alloc.ConflictReason = null;
                            alloc.ServerMessage = null;
                        }
                    }
                    
                    alloc.PropertyId = propertyId;
                    alloc.CreditEntryId = el.TryGetProperty("paymentId", out var pId) && pId.ValueKind != System.Text.Json.JsonValueKind.Null ? pId.GetString() ?? "" : ""; // Cloud uses paymentId
                    alloc.FolioId = el.TryGetProperty("folioId", out var fId) && fId.ValueKind != System.Text.Json.JsonValueKind.Null ? fId.GetString() ?? "" : "";
                    alloc.InvoiceId = el.TryGetProperty("invoiceId", out var invoiceId) && invoiceId.ValueKind != System.Text.Json.JsonValueKind.Null ? invoiceId.GetString() : null;
                    alloc.Amount = ReadDecimal(el, "amount");
                    alloc.Currency = el.TryGetProperty("currency", out var curr) && curr.ValueKind != System.Text.Json.JsonValueKind.Null ? curr.GetString() ?? "NGN" : "NGN";
                    alloc.AppliedBy = el.TryGetProperty("createdBy", out var cb) && cb.ValueKind != System.Text.Json.JsonValueKind.Null ? cb.GetString() ?? "" : "";
                    if (el.TryGetProperty("createdAt", out var crt) && crt.ValueKind != System.Text.Json.JsonValueKind.Null) alloc.CreatedAt = crt.GetDateTime();
                    
                    if (el.TryGetProperty("businessDate", out var bd) && bd.ValueKind != System.Text.Json.JsonValueKind.Null) {
                        alloc.BusinessDate = bd.GetDateTime();
                    } else {
                        alloc.BusinessDate = alloc.CreatedAt.Date;
                    }
                }
            }

            var meta = await dbContext.SyncMetadata.FirstOrDefaultAsync(stoppingToken);
            if (meta == null)
            {
                meta = new LodgeCore.Desktop.Data.Entities.LocalSyncMetadata { Id = "singleton", SchemaVersion = "1.0" };
                dbContext.SyncMetadata.Add(meta);
            }
            meta.LastSuccessfulSyncAt = DateTime.UtcNow;


                await dbContext.SaveChangesAsync(stoppingToken);

                if (!string.IsNullOrEmpty(nextCursor))
                {
                    Preferences.Set(pullCursorKey, nextCursor);
                }
            }
            catch (Exception ex)
            {
                var fullError = ex.Message;
                var inner = ex.InnerException;
                while (inner != null)
                {
                    fullError += " -> " + inner.Message;
                    inner = inner.InnerException;
                }
                
                if (ex is Microsoft.EntityFrameworkCore.DbUpdateException dbEx && dbEx.Entries.Any())
                {
                    var entityTypes = string.Join(", ", dbEx.Entries.Select(e => e.Entity.GetType().Name));
                    fullError += $" [Failing Entities: {entityTypes}]";
                }
                else if (ex.InnerException is Microsoft.EntityFrameworkCore.DbUpdateException innerDbEx && innerDbEx.Entries.Any())
                {
                    var entityTypes = string.Join(", ", innerDbEx.Entries.Select(e => e.Entity.GetType().Name));
                    fullError += $" [Failing Entities: {entityTypes}]";
                }
                
                throw new Exception($"Failed to apply sync page {pageCount}: {fullError}");
            }
        }
        
        // Reservation history is retained locally. The operational Front Desk
        // list filters to active stays, while the reservation history view
        // remains searchable after checkout, cancellation, or no-show.
    }

    /// <summary>
    /// Offline use is bounded by the server-issued deadline. A cached
    /// validation may survive a network outage, but it can never extend past
    /// LicenseExpiresAt and is not valid when the snapshot is missing/revoked.
    /// </summary>
    private static async Task<bool> HasUsableLocalLicenseAsync(
        LocalDbContext dbContext,
        CancellationToken stoppingToken)
    {
        var terminal = await dbContext.PosTerminals.FirstOrDefaultAsync(stoppingToken);
        return terminal != null
            && terminal.RegistrationState == "REGISTERED"
            && terminal.LicenseState == "VALID"
            && terminal.RevokedAt == null
            && ((terminal.LicenseExpiresAt.HasValue
                    && terminal.LicenseExpiresAt.Value.ToUniversalTime() > DateTime.UtcNow)
                || (terminal.LicenseMigrationGraceUntil.HasValue
                    && terminal.LicenseMigrationGraceUntil.Value.ToUniversalTime() > DateTime.UtcNow))
            && (!terminal.OfflineLicenseGraceUntil.HasValue || terminal.OfflineLicenseGraceUntil.Value.ToUniversalTime() > DateTime.UtcNow);
    }

    private async Task RefreshTerminalLicenseAsync(
        LocalDbContext dbContext,
        SyncIdentity identity,
        string token,
        CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(identity.TerminalId)) return;

        try
        {
            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                $"pos/terminals/{Uri.EscapeDataString(identity.TerminalId)}/validate");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await _httpClient.SendAsync(request, stoppingToken);
            if (!response.IsSuccessStatusCode)
            {
                string? code = null;
                try
                {
                    using var errorDocument = JsonDocument.Parse(await response.Content.ReadAsStringAsync(stoppingToken));
                    if (errorDocument.RootElement.TryGetProperty("code", out var codeElement))
                        code = codeElement.GetString();
                }
                catch (JsonException) { }

                if (code == "TERMINAL_REVOKED" || code == "SUBSCRIPTION_EXPIRED" || code == "PROPERTY_PMS_ENTITLEMENT_MISSING")
                {
                    var expiredTerminal = await dbContext.PosTerminals
                        .FirstOrDefaultAsync(value => value.Id == identity.TerminalId, stoppingToken);
                    if (expiredTerminal != null)
                    {
                        expiredTerminal.LicenseState = code == "TERMINAL_REVOKED" ? "RESTRICTED" : "EXPIRED";
                        expiredTerminal.LicenseMigrationGraceUntil = null;
                        if (code != "TERMINAL_REVOKED") expiredTerminal.LicenseExpiresAt = DateTime.UtcNow;
                        await dbContext.SaveChangesAsync(stoppingToken);
                    }
                }
                return;
            }

            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(stoppingToken));
            var terminalJson = document.RootElement
                .GetProperty("data")
                .GetProperty("terminal");
            var terminal = await dbContext.PosTerminals
                .FirstOrDefaultAsync(value => value.Id == identity.TerminalId, stoppingToken);
            if (terminal == null) return;

            if (terminalJson.TryGetProperty("licenseState", out var state) && state.ValueKind != JsonValueKind.Null)
                terminal.LicenseState = state.GetString() ?? terminal.LicenseState;

            terminal.LicenseExpiresAt = terminalJson.TryGetProperty("licenseExpiresAt", out var expiry)
                && expiry.ValueKind != JsonValueKind.Null
                && DateTime.TryParse(expiry.GetString(), out var parsedExpiry)
                ? parsedExpiry.ToUniversalTime()
                : null;
            terminal.OfflineLicenseGraceUntil = terminal.LicenseExpiresAt.HasValue
                ? new[] { DateTime.UtcNow.AddHours(72), terminal.LicenseExpiresAt.Value.ToUniversalTime() }.Min()
                : null;
            terminal.LicenseMigrationGraceUntil = null;

            terminal.RevokedAt = terminalJson.TryGetProperty("revokedAt", out var revoked)
                && revoked.ValueKind != JsonValueKind.Null
                && DateTime.TryParse(revoked.GetString(), out var parsedRevoked)
                ? parsedRevoked.ToUniversalTime()
                : null;

            await dbContext.SaveChangesAsync(stoppingToken);
        }
        catch (Exception ex) when (ex is HttpRequestException || ex is TaskCanceledException || ex is JsonException)
        {
            _logger.LogWarning("Unable to refresh terminal license; retaining the last local license snapshot. {Message}", ex.Message);
        }
    }

    private async Task RefreshTerminalEntitlementsAsync(
        LocalDbContext dbContext,
        SyncIdentity identity,
        string token,
        CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(identity.TerminalId)) return;

        try
        {
            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                $"pos/terminals/{Uri.EscapeDataString(identity.TerminalId)}/entitlements");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await _httpClient.SendAsync(request, stoppingToken);
            if (!response.IsSuccessStatusCode) return;

            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(stoppingToken));
            var data = document.RootElement.GetProperty("data");
            var terminal = await dbContext.PosTerminals
                .FirstOrDefaultAsync(value => value.Id == identity.TerminalId, stoppingToken);
            if (terminal == null) return;

            terminal.EnabledModulesJson = data.TryGetProperty("enabledModules", out var modules)
                ? modules.GetRawText()
                : "[]";
            terminal.EntitlementsJson = data.TryGetProperty("entitlements", out var entitlements)
                ? entitlements.GetRawText()
                : "[]";
            terminal.EntitlementsCapturedAt = data.TryGetProperty("capturedAt", out var capturedAt)
                && DateTime.TryParse(capturedAt.GetString(), out var parsedCapturedAt)
                ? parsedCapturedAt.ToUniversalTime()
                : DateTime.UtcNow;
            terminal.OnlineOrdersEnabled = data.TryGetProperty("onlineOrdersEnabled", out var onlineOrdersEnabled)
                && onlineOrdersEnabled.ValueKind == JsonValueKind.True;

            await dbContext.SaveChangesAsync(stoppingToken);
        }
        catch (Exception ex) when (ex is HttpRequestException || ex is TaskCanceledException || ex is JsonException)
        {
            _logger.LogWarning("Unable to refresh terminal entitlements; retaining the last local snapshot. {Message}", ex.Message);
        }
    }

    private async Task SyncRefundStatusesAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) return;
        var token = await GetActiveTokenAsync();
        if (string.IsNullOrEmpty(token)) return;
        _httpClient.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        var response = await _httpClient.GetAsync($"refund-requests?propertyId={Uri.EscapeDataString(identity.PropertyId)}", stoppingToken);
        if (!response.IsSuccessStatusCode) return;
        using var document = System.Text.Json.JsonDocument.Parse(await response.Content.ReadAsStringAsync(stoppingToken));
        if (!document.RootElement.TryGetProperty("data", out var data) || data.ValueKind != System.Text.Json.JsonValueKind.Array) return;
        var statuses = new List<LocalRefundRequest>();
        foreach (var item in data.EnumerateArray())
        {
            decimal.TryParse(item.GetProperty("requestedAmount").ToString(), out var requestedAmount);
            decimal? approvedAmountValue = null;
            if (item.TryGetProperty("approvedAmount", out var approvedAmountElement) && approvedAmountElement.ValueKind != System.Text.Json.JsonValueKind.Null && decimal.TryParse(approvedAmountElement.ToString(), out var parsedApprovedAmount)) approvedAmountValue = parsedApprovedAmount;
            statuses.Add(new LocalRefundRequest
            {
                Id = item.GetProperty("id").GetString() ?? string.Empty,
                PropertyId = item.GetProperty("propertyId").GetString() ?? identity.PropertyId,
                ReservationId = item.TryGetProperty("reservationId", out var reservationId) && reservationId.ValueKind != System.Text.Json.JsonValueKind.Null ? reservationId.GetString() ?? string.Empty : string.Empty,
                FolioId = item.TryGetProperty("folioId", out var folioId) && folioId.ValueKind != System.Text.Json.JsonValueKind.Null ? folioId.GetString() ?? string.Empty : string.Empty,
                PaymentId = item.TryGetProperty("paymentId", out var paymentId) && paymentId.ValueKind != System.Text.Json.JsonValueKind.Null ? paymentId.GetString() ?? string.Empty : string.Empty,
                CityLedgerEntryId = item.TryGetProperty("cityLedgerEntryId", out var entryId) && entryId.ValueKind != System.Text.Json.JsonValueKind.Null ? entryId.GetString() ?? string.Empty : string.Empty,
                GuestId = item.TryGetProperty("guestId", out var guestId) && guestId.ValueKind != System.Text.Json.JsonValueKind.Null ? guestId.GetString() ?? string.Empty : string.Empty,
                RequestedAmount = requestedAmount,
                ApprovedAmount = approvedAmountValue,
                Currency = item.GetProperty("currency").GetString() ?? "NGN",
                RequestedMethod = item.TryGetProperty("requestedMethod", out var requestedMethod) ? requestedMethod.GetString() ?? "ORIGINAL_PAYMENT" : "ORIGINAL_PAYMENT",
                ApprovedMethod = item.TryGetProperty("approvedMethod", out var approvedMethod) && approvedMethod.ValueKind != System.Text.Json.JsonValueKind.Null ? approvedMethod.GetString() : null,
                BankAccountName = item.TryGetProperty("bankAccountName", out var bankAccountName) && bankAccountName.ValueKind != System.Text.Json.JsonValueKind.Null ? bankAccountName.GetString() : null,
                BankAccountNumber = item.TryGetProperty("bankAccountNumber", out var bankAccountNumber) && bankAccountNumber.ValueKind != System.Text.Json.JsonValueKind.Null ? bankAccountNumber.GetString() : null,
                BankName = item.TryGetProperty("bankName", out var bankName) && bankName.ValueKind != System.Text.Json.JsonValueKind.Null ? bankName.GetString() : null,
                Category = item.GetProperty("category").GetString() ?? string.Empty,
                Reason = item.GetProperty("reason").GetString() ?? string.Empty,
                Status = item.GetProperty("status").GetString() ?? "PENDING_APPROVAL",
                CurrentApprovalStep = item.TryGetProperty("currentApprovalStep", out var step) ? step.GetInt32() : 1,
                CreatedAt = item.TryGetProperty("createdAt", out var created) && DateTime.TryParse(created.GetString(), out var createdAt) ? createdAt : DateTime.UtcNow,
                UpdatedAt = item.TryGetProperty("updatedAt", out var updated) && DateTime.TryParse(updated.GetString(), out var updatedAt) ? updatedAt : DateTime.UtcNow
            });
            var incomingRequest = statuses[^1];
            if (item.TryGetProperty("idempotencyKey", out var incomingKey)) incomingRequest.IdempotencyKey = incomingKey.GetString() ?? incomingRequest.Id;
        }
        await new LocalRepository(dbContext).UpsertRefundRequestsAsync(statuses, identity.PropertyId);
    }

    private async Task PushFrontDeskOutboxAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        if (!await HasUsableLocalLicenseAsync(dbContext, stoppingToken))
        {
            _logger.LogWarning("[PUSH-FD] Skipping queued operations because the locally cached license is expired, revoked, or unavailable.");
            return;
        }

        await PromoteLocalSyncIncidentsAsync(dbContext, "FRONTDESK", stoppingToken);

        var staleProcessingCutoff = DateTime.UtcNow.AddMinutes(-2);
        var staleProcessing = await dbContext.OutboxEvents
            .Where(e => e.Status == "PROCESSING" && (e.LastAttemptAt == null || e.LastAttemptAt < staleProcessingCutoff))
            .ToListAsync(stoppingToken);
        if (staleProcessing.Any())
        {
            foreach (var evt in staleProcessing)
            {
                evt.Status = "FAILED";
                evt.LastError = "Recovered a stale processing attempt; retry scheduled.";
                evt.NextAttemptAt = DateTime.UtcNow;
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            _logger.LogWarning("[PUSH-FD] Recovered {StaleCount} stale PROCESSING event(s).", staleProcessing.Count);
        }

        // Older builds retried stale extensions until they became exhausted.
        // Give those specific events one controlled replay so the cloud can
        // convert them into a reinstatement approval under the new workflow.
        var staleExtensionRecoveries = await dbContext.OutboxEvents
            .Where(e => e.Status == "RETRY_EXHAUSTED"
                && e.EventType == "EXTEND_STAY"
                && (e.LastError ?? "").Contains("Cannot extend a CHECKED_OUT reservation"))
            .ToListAsync(stoppingToken);
        staleExtensionRecoveries = staleExtensionRecoveries
            .Where(e => (e.LastAttemptAt ?? e.CreatedAt) <= DateTime.UtcNow.AddMinutes(-DeadLetterRetryCooldownMinutes))
            .ToList();
        if (staleExtensionRecoveries.Any())
        {
            foreach (var evt in staleExtensionRecoveries)
            {
                evt.Status = "PENDING";
                evt.LastError = "Replaying stale extension for controlled reinstatement approval.";
                evt.NextAttemptAt = DateTime.UtcNow;
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            _logger.LogInformation("[PUSH-FD] Requeued {Count} stale checked-out extension(s) for approval recovery.", staleExtensionRecoveries.Count);
        }

        // Retry cooled transient Front Desk failures automatically. Permanent
        // payment, approval, authorization, and reservation-state rejections
        // stay visible for intervention instead of being replayed forever.
        var frontDeskRetryCutoff = DateTime.UtcNow.AddMinutes(-DeadLetterRetryCooldownMinutes);
        var cooledFrontDeskFailures = await dbContext.OutboxEvents
            .Where(e => e.Status == "DEAD_LETTER" || e.Status == "RETRY_EXHAUSTED")
            .ToListAsync(stoppingToken);
        var requeuedFrontDeskFailures = cooledFrontDeskFailures
            .Where(e => (e.LastAttemptAt ?? e.CreatedAt) <= frontDeskRetryCutoff)
            .Where(e => IsAutomaticallyRetryableError(e.LastError, null))
            .ToList();
        if (requeuedFrontDeskFailures.Any())
        {
            foreach (var evt in requeuedFrontDeskFailures)
            {
                evt.Status = "FAILED";
                evt.AttemptCount = 0;
                evt.LastAttemptAt = null;
                evt.NextAttemptAt = DateTime.UtcNow;
                evt.LastError = $"TRANSIENT: Automatic retry after {DeadLetterRetryCooldownMinutes}-minute cooldown. Previous error: {FormatPushError(evt.LastError)}";
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            _logger.LogInformation("[PUSH-FD] Requeued {Count} cooled transient failure(s).", requeuedFrontDeskFailures.Count);
        }

        var allPending = await dbContext.OutboxEvents
            .Where(e => e.AggregateType != "SPA" && (e.Status == "PENDING" || e.Status == "FAILED" || e.Status == "CONFLICT"
                || (e.Status == "DEAD_LETTER"
                    && e.EventType == "CHECK_OUT")))
            .ToListAsync(stoppingToken);

        // SQLite cannot translate the StringComparison overload of Contains
        // inside an EF query. Keep the database predicate simple, then apply
        // the narrowly scoped recovery filter in memory. A translation error
        // here would prevent every Front Desk event from being pushed.
        allPending = allPending
            .Where(e => e.Status != "DEAD_LETTER"
                || (e.EventType == "CHECK_OUT"
                    && (e.LastError?.Contains("PAYMENT_REQUIRED", StringComparison.OrdinalIgnoreCase) == true
                        || e.LastError?.Contains("REFUND_REQUIRED", StringComparison.OrdinalIgnoreCase) == true)))
            .ToList();

        // Older builds stored Night-Audit pauses as permanent CONFLICT rows.
        // Requeue those rows once so the new retryable classification can take
        // over after the audit finishes.
        foreach (var evt in allPending.Where(e =>
            e.Status == "CONFLICT" &&
            e.LastError?.Contains("Financial synchronization is temporarily paused", StringComparison.OrdinalIgnoreCase) == true))
        {
            evt.Status = "FAILED";
            evt.LastError = "Requeued deferred front-desk financial event after Night Audit pause.";
            evt.NextAttemptAt = DateTime.UtcNow;
        }

        // These CITY_LEDGER operations are append-only and older clients
        // emitted every event with aggregateVersion=1. They could be recorded
        // as false OCC conflicts by older cloud schemas. Once the cloud
        // handler has the append-only fix, safely retry them. The cloud
        // idempotency checks make a previously accepted operation a no-op.
        foreach (var evt in allPending.Where(e =>
            e.Status == "CONFLICT" &&
            e.AggregateType == "CITY_LEDGER" &&
            (e.EventType == "CITY_LEDGER_PAYMENT" || e.EventType == "GUEST_CREDIT_APPLICATION") &&
            (e.LastError?.Contains("Optimistic Concurrency", StringComparison.OrdinalIgnoreCase) == true ||
             e.LastError?.Contains("Concurrency conflict", StringComparison.OrdinalIgnoreCase) == true ||
             e.LastError?.Contains("HTTP 409", StringComparison.OrdinalIgnoreCase) == true)))
        {
            evt.Status = "FAILED";
            evt.LastError = "Retrying city-ledger operation after append-only concurrency fix.";
            evt.NextAttemptAt = DateTime.UtcNow;
        }

        // A previous server version classified stale offline checkout credit
        // transfers as conflicts. Recheck those events against the authoritative
        // folio: the current server acknowledges zero-balance transfers as safe
        // no-ops and reconciles amount mismatches when the matching reservation
        // is already checked out. Unrelated guest/currency mismatches remain
        // protected by the server's fail-closed validation.
        foreach (var evt in allPending.Where(e =>
            e.Status == "CONFLICT" &&
            e.AggregateType == "FOLIO" &&
            e.EventType == "GUEST_CREDIT_TRANSFER" &&
            e.LastError?.Contains("GUEST_CREDIT_TRANSFER_REJECTED:", StringComparison.OrdinalIgnoreCase) == true))
        {
            evt.Status = "FAILED";
            evt.LastError = "Rechecking stale guest-credit transfer against the authoritative folio.";
            evt.NextAttemptAt = DateTime.UtcNow;
        }

        // Older cloud versions classified stale checkout credit transfers as
        // generic OCC conflicts. Recheck those legacy rows through the current
        // authoritative transfer handler. It will either safely reconcile the
        // completed checkout, accept an idempotent no-op, or preserve a real
        // guest/currency/amount mismatch as a financial conflict.
        foreach (var evt in allPending.Where(e =>
            e.Status == "CONFLICT" &&
            e.AggregateType == "FOLIO" &&
            e.EventType == "GUEST_CREDIT_TRANSFER" &&
            (e.LastError?.Contains("Concurrency conflict", StringComparison.OrdinalIgnoreCase) == true ||
             e.LastError?.Contains("Optimistic Concurrency", StringComparison.OrdinalIgnoreCase) == true ||
             e.LastError?.Contains("HTTP 409", StringComparison.OrdinalIgnoreCase) == true)))
        {
            evt.Status = "FAILED";
            evt.LastError = "Rechecking legacy guest-credit transfer against the authoritative cloud folio.";
            evt.NextAttemptAt = DateTime.UtcNow;
        }

        foreach (var evt in allPending.Where(e =>
            e.Status == "FAILED" &&
            e.AggregateType == "CITY_LEDGER" &&
            e.EventType == "GUEST_CREDIT_APPLICATION" &&
            e.LastError?.Contains("append-only concurrency fix", StringComparison.OrdinalIgnoreCase) == true))
        {
            await ResetGuestCreditAllocationForRetryAsync(evt.IdempotencyKey, stoppingToken);
        }

        _logger.LogInformation("[PUSH-FD] Queue inspection found {PendingCount} pending/failed/conflict event(s).", allPending.Count);
        if (!allPending.Any()) return;
        
        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) 
        {
            _logger.LogWarning("[PUSH-FD] Skipping push: identity is null (no propertyId or session).");
            await MarkFrontDeskEventsRetryableAsync(dbContext, allPending, "Desktop identity is not ready; sign in or provision the terminal.", stoppingToken);
            return;
        }
        _logger.LogInformation($"[PUSH-FD] Identity resolved. PropertyId={identity.PropertyId} DeviceId={identity.DeviceId} TerminalId={identity.TerminalId}");
        
        var token = await GetActiveTokenAsync();
        if (string.IsNullOrEmpty(token)) 
        {
            _logger.LogWarning("[PUSH-FD] Skipping push: no device credential token found. Device may need to be re-provisioned.");
            await MarkFrontDeskEventsRetryableAsync(dbContext, allPending, "No device credential token available; re-provision the terminal.", stoppingToken);
            await QueueFrontDeskSyncSupportTicketAsync(dbContext, identity, allPending, "No device credential token available; Front Desk synchronization could not start.", stoppingToken);
            return;
        }
        _logger.LogInformation($"[PUSH-FD] Token acquired. Length={token.Length}, Prefix={token.Substring(0, Math.Min(8, token.Length))}...");

        var eventsToPush = new List<LocalOutboxEvent>();
        await RefreshResolvedFrontDeskConflictsAsync(dbContext, identity, token, allPending, stoppingToken);
        allPending.RemoveAll(e => e.Status == "RESOLVED");

        // Reservation children use different aggregate IDs (folio, room,
        // reservation, or keycard), so grouping only by AggregateId allowed a
        // child to reach the cloud while its reservation CREATE was still
        // pending/conflicted. Keep that child queued, but do not block any
        // unrelated reservation or other offline work.
        var unresolvedReservationCreates = allPending
            .Where(e => e.AggregateType == "RESERVATION"
                && e.EventType == "CREATE"
                && e.Status != "SYNCED"
                && e.Status != "CLOUD_WON"
                && e.Status != "PENDING_APPROVAL")
            .Select(e => e.AggregateId)
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        // Reservation children can use different aggregate IDs. Build the
        // earliest unresolved event for each reservation across all outbox
        // statuses, including dead-lettered and conflicted rows. Later events
        // for the same reservation must wait so a CHECK_OUT cannot sync while
        // its CHECK_IN/CREATE is still pending or unresolved.
        var unresolvedReservationEvents = await dbContext.OutboxEvents
            .Where(e => e.AggregateType != "SPA"
                && e.Status != "SYNCED"
                && e.Status != "CLOUD_WON"
                && e.Status != "PENDING_APPROVAL"
                && e.Status != "RESOLVED")
            .ToListAsync(stoppingToken);
        var earliestUnresolvedByReservation = new Dictionary<string, LocalOutboxEvent>(StringComparer.OrdinalIgnoreCase);
        var earliestUnresolvedByAggregate = new Dictionary<string, LocalOutboxEvent>(StringComparer.OrdinalIgnoreCase);
        var unresolvedCheckoutReservations = unresolvedReservationEvents
            .Where(e => e.AggregateType == "RESERVATION"
                && e.EventType == "CHECK_OUT"
                && !string.IsNullOrWhiteSpace(e.AggregateId))
            .Select(e => e.AggregateId)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var unresolvedEvent in unresolvedReservationEvents)
        {
            var aggregateKey = $"{unresolvedEvent.AggregateType}:{unresolvedEvent.AggregateId}";
            if (!string.IsNullOrWhiteSpace(unresolvedEvent.AggregateId)
                && (!earliestUnresolvedByAggregate.TryGetValue(aggregateKey, out var earliestAggregate)
                    || unresolvedEvent.Sequence < earliestAggregate.Sequence
                    || (unresolvedEvent.Sequence == earliestAggregate.Sequence && unresolvedEvent.CreatedAt < earliestAggregate.CreatedAt)))
            {
                earliestUnresolvedByAggregate[aggregateKey] = unresolvedEvent;
            }

            // A checkout emits GUEST_CREDIT_TRANSFER before CHECK_OUT in the same
            // operation. Never let that transfer block its own CHECK_OUT: the
            // server requires CHECK_OUT to settle the folio first before
            // reconciling the credit transfer amount.
            if (unresolvedEvent.AggregateType == "FOLIO" && unresolvedEvent.EventType == "GUEST_CREDIT_TRANSFER")
                continue;

            var reservationId = GetReservationOrderingId(unresolvedEvent);
            if (string.IsNullOrWhiteSpace(reservationId)) continue;
            if (!earliestUnresolvedByReservation.TryGetValue(reservationId, out var earliest)
                || unresolvedEvent.Sequence < earliest.Sequence
                || (unresolvedEvent.Sequence == earliest.Sequence && unresolvedEvent.CreatedAt < earliest.CreatedAt))
            {
                earliestUnresolvedByReservation[reservationId] = unresolvedEvent;
            }
        }

        foreach (var group in allPending.GroupBy(e => e.AggregateId))
        {
             var orderedGroup = group.OrderBy(e => e.Sequence).ThenBy(e => e.CreatedAt).ToList();
             var sessionOpenEvent = orderedGroup.FirstOrDefault(e =>
                 e.AggregateType == "FRONTDESK_SESSION" &&
                 e.EventType == "FRONTDESK_SESSION_OPENED");

             foreach (var evt in orderedGroup)
             {
                 if (evt.Status == "CONFLICT") break; // Aggregate is blocked requiring manager resolution
                 if (evt.NextAttemptAt != null && evt.NextAttemptAt > DateTime.UtcNow) break; // Aggregate is in backoff

                 // A close or review is meaningless until the matching open
                 // event exists in the cloud. Keep it queued locally even if
                 // an older desktop has already marked the open event as a
                 // retry-exhausted/dead-letter item; this prevents a child
                 // event from becoming a misleading permanent failure.
                 if (sessionOpenEvent != null
                     && evt.AggregateType == "FRONTDESK_SESSION"
                     && (evt.EventType is "FRONTDESK_SESSION_CLOSED" or "FRONTDESK_SESSION_REVIEWED")
                     && !IsAcknowledgedSyncStatus(sessionOpenEvent.Status))
                 {
                     _logger.LogInformation(
                         "[PUSH-FD] Deferring {EventType} {EventId}; Front Desk session open event {OpenEventId} is not synchronized yet.",
                         evt.EventType, evt.Id, sessionOpenEvent.Id);
                     break;
                 }

                 var dependencyReservationId = GetReservationDependencyId(evt);
                 if (dependencyReservationId != null
                     && unresolvedReservationCreates.Contains(dependencyReservationId))
                 {
                     _logger.LogInformation(
                         "[PUSH-FD] Deferring {AggregateType}/{EventType} {EventId}; reservation {ReservationId} CREATE is not resolved yet.",
                         evt.AggregateType, evt.EventType, evt.Id, dependencyReservationId);

                     continue;
                 }

                 var orderingReservationId = GetReservationOrderingId(evt);
                 if (evt.AggregateType == "FOLIO"
                     && evt.EventType == "GUEST_CREDIT_TRANSFER"
                     && !string.IsNullOrWhiteSpace(orderingReservationId)
                     && unresolvedCheckoutReservations.Contains(orderingReservationId))
                 {
                     _logger.LogInformation(
                         "[PUSH-FD] Deferring FOLIO/GUEST_CREDIT_TRANSFER {EventId}; matching CHECK_OUT for reservation {ReservationId} is not synchronized yet.",
                         evt.Id, orderingReservationId);
                     continue;
                 }

                 if (!string.IsNullOrWhiteSpace(orderingReservationId)
                     && earliestUnresolvedByReservation.TryGetValue(orderingReservationId, out var earliestReservationEvent)
                     && !string.Equals(earliestReservationEvent.Id, evt.Id, StringComparison.Ordinal)
                     && (earliestReservationEvent.Sequence < evt.Sequence
                         || (earliestReservationEvent.Sequence == evt.Sequence && earliestReservationEvent.CreatedAt < evt.CreatedAt)))
                 {
                     _logger.LogInformation(
                         "[PUSH-FD] Deferring {AggregateType}/{EventType} {EventId}; earlier reservation event {EarlierEventType} {EarlierEventId} for {ReservationId} is not synchronized yet.",
                         evt.AggregateType, evt.EventType, evt.Id, earliestReservationEvent.EventType, earliestReservationEvent.Id, orderingReservationId);
                     continue;
                 }

                 var orderingAggregateKey = $"{evt.AggregateType}:{evt.AggregateId}";
                 if (!string.IsNullOrWhiteSpace(evt.AggregateId)
                     && earliestUnresolvedByAggregate.TryGetValue(orderingAggregateKey, out var earliestAggregateEvent)
                     && !string.Equals(earliestAggregateEvent.Id, evt.Id, StringComparison.Ordinal)
                     && (earliestAggregateEvent.Sequence < evt.Sequence
                         || (earliestAggregateEvent.Sequence == evt.Sequence && earliestAggregateEvent.CreatedAt < evt.CreatedAt)))
                 {
                     _logger.LogInformation(
                         "[PUSH-FD] Deferring {AggregateType}/{EventType} {EventId}; earlier {EarlierAggregateType}/{EarlierEventType} {EarlierEventId} for {AggregateId} is not synchronized yet.",
                         evt.AggregateType, evt.EventType, evt.Id, earliestAggregateEvent.AggregateType, earliestAggregateEvent.EventType, earliestAggregateEvent.Id, evt.AggregateId);
                     continue;
                 }
                 
                 eventsToPush.Add(evt);
             }
        }

        var orderedEventsToPush = eventsToPush
            .OrderBy(e => e.Sequence)
            .ThenBy(e => e.CreatedAt)
            .ToList();
        // Preserve the original outbox order. A session-open event is sent as
        // a short prerequisite request so cloud session creation is committed
        // before the following financial events and cannot be hidden behind a
        // slow batch operation.
        var firstEvent = orderedEventsToPush.FirstOrDefault();
        var isolateFinancialEvent = firstEvent != null && (
            firstEvent.AggregateType == "FRONTDESK_SESSION"
            || firstEvent.EventType is "ROOM_CHARGE"
                or "POST_CHARGE"
                or "POST_PAYMENT"
                or "ADVANCE_DEPOSIT"
                or "ADVANCE_DEPOSIT_REQUEST"
                or "PAYMENT_CORRECTION_REQUESTED"
                or "CREDIT_ADJUSTMENT_REQUEST"
                or "ROOM_CREDIT"
                or "REFUND_REQUESTED"
                or "CITY_LEDGER_SETTLEMENT"
                or "CITY_LEDGER_PAYMENT"
                or "EXTEND_STAY");
        var pendingEvents = isolateFinancialEvent
            ? new List<LocalOutboxEvent> { firstEvent }
            : orderedEventsToPush.Take(10).ToList();

        if (!pendingEvents.Any()) 
        {
            _logger.LogInformation("[PUSH-FD] No eligible outbox events to push. QueueCount={QueueCount}", allPending.Count);
            return;
        }
        
        _logger.LogInformation($"[PUSH-FD] {pendingEvents.Count} events ready to push. Types: {string.Join(", ", pendingEvents.Select(e => $"{e.AggregateType}/{e.EventType}").Distinct())}");
        foreach (var e in pendingEvents)
        {
            _logger.LogDebug($"[PUSH-FD-EVENT] id={e.Id} idempotencyKey={e.IdempotencyKey} type={e.AggregateType}/{e.EventType} aggregateId={e.AggregateId} attempts={e.AttemptCount} status={e.Status} lastError={e.LastError}");
        }

        _lastPushAttemptAt = DateTime.UtcNow;
        _lastPushEndpoint = $"{_httpClient.BaseAddress}sync/push/frontdesk";
        _lastPushBatchSize = pendingEvents.Count;
        _lastPushHttpStatus = null;
        foreach (var e in pendingEvents)
        {
            e.Status = "PROCESSING";
            e.AttemptCount++;
            e.LastAttemptAt = _lastPushAttemptAt;
            e.LastError = null;
        }
        // Persist before network I/O so a crash or timeout cannot appear as Attempts: 0.
        await dbContext.SaveChangesAsync(stoppingToken);

        _logger.LogInformation($"Pushing {pendingEvents.Count} Front Desk outbox events to cloud...");
        BroadcastHealth(SyncState.SYNCING, null, "PUSH_FD", 0, pendingEvents.Count, "Pushing Front Desk events...");

        try
        {
            var requestUrl = "sync/push/frontdesk";
            using var request = new HttpRequestMessage(HttpMethod.Post, requestUrl);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Headers.Add("Idempotency-Key", $"batch_{Guid.NewGuid()}");

            _logger.LogInformation($"[PUSH-FD] Sending POST to {_httpClient.BaseAddress}{requestUrl} with {pendingEvents.Count} events");

            var payload = new
            {
                propertyId = identity.PropertyId,
                deviceId = identity.DeviceId,
                events = pendingEvents.Select(e => new
                {
                    id = e.Id,
                    idempotencyKey = e.IdempotencyKey,
                    aggregateType = e.AggregateType,
                    aggregateId = e.AggregateId,
                    aggregateVersion = e.AggregateVersion,
                    eventType = e.EventType,
                    occurredAt = e.OccurredAt,
                    sequence = e.Sequence,
                    payloadJson = e.PayloadJson,
                    operatorId = e.OperatorId
                }).ToList()
            };

            request.Content = JsonContent.Create(payload);
            using var requestTimeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            requestTimeout.CancelAfter(TimeSpan.FromSeconds(30));
            var response = await _httpClient.SendAsync(request, requestTimeout.Token);
            _lastPushHttpStatus = (int)response.StatusCode;
            _logger.LogInformation($"[PUSH-FD] Server responded: HTTP {(int)response.StatusCode} {response.StatusCode}");
            
            if (response.IsSuccessStatusCode)
            {
                var rawBody = await response.Content.ReadAsStringAsync(stoppingToken);
                _logger.LogDebug($"[PUSH-FD] Success response body: {rawBody}");
                SyncPushFrontDeskResponse? result = null;
                try { result = System.Text.Json.JsonSerializer.Deserialize<SyncPushFrontDeskResponse>(rawBody, new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true }); }
                catch (Exception parseEx) { _logger.LogError(parseEx, "[PUSH-FD] Failed to parse server response JSON."); }
                if (result != null && result.Status == "SUCCESS" && result.Results != null)
                {
                    _logger.LogInformation($"[PUSH-FD] Server accepted batch. Processing {result.Results.Count} result(s).");
                    var resultIds = result.Results.Select(res => res.Id).ToHashSet();
                    foreach (var res in result.Results)
                    {
                        var evt = pendingEvents.FirstOrDefault(e => e.Id == res.Id);
                        if (evt != null)
                        {
                            _logger.LogInformation($"[PUSH-FD-RESULT] event={evt.AggregateType}/{evt.EventType} id={evt.Id} → status={res.Status} error={res.Error}");
                            evt.Status = res.Status; 
                            evt.LastError = res.Error;
                            
                            if (res.Status == "SYNCED" || res.Status == "CLOUD_WON" || res.Status == "PENDING_APPROVAL")
                            {
                                if (res.Status == "SYNCED" || res.Status == "CLOUD_WON") evt.SyncedAt = DateTime.UtcNow;
                                evt.NextAttemptAt = null;
                                ClearIsDirtyIfSafe(dbContext, evt);
                                if (res.Status == "SYNCED"
                                    && evt.EventType == "GUEST_CREDIT_TRANSFER"
                                    && res.Error?.StartsWith("GUEST_CREDIT_TRANSFER_IGNORED:", StringComparison.OrdinalIgnoreCase) == true)
                                {
                                    using var reconciliationScope = _serviceProvider.CreateScope();
                                    var repo = reconciliationScope.ServiceProvider.GetRequiredService<LocalRepository>();
                                    await repo.ReconcileIgnoredGuestCreditTransferAsync(evt.IdempotencyKey);
                                }
                                if (res.Status == "SYNCED" && evt.EventType == "CITY_LEDGER_PAYMENT")
                                {
                                    using var innerScope = _serviceProvider.CreateScope();
                                    var repo = innerScope.ServiceProvider.GetRequiredService<LocalRepository>();
                                    await repo.MarkCityLedgerPaymentSyncedAsync(evt.IdempotencyKey);
                                }
                            }
                            else if (res.Status == "CONFLICT")
                            {
                                evt.NextAttemptAt = null; // Requires manager resolution
                                // If this is a GUEST_CREDIT_APPLICATION, mark the local
                                // CityLedgerAllocation as CONFLICTED so the UI can warn staff.
                                if (evt.EventType == "GUEST_CREDIT_APPLICATION")
                                {
                                    await MarkGuestCreditAllocationConflictedIfNeededAsync(
                                        evt.IdempotencyKey,
                                        res.Error ?? "Cloud rejected: credit already applied or insufficient.",
                                        stoppingToken);
                                }
                                else if (evt.EventType == "GUEST_CREDIT_REFUND_REQUESTED")
                                {
                                    using var innerScope = _serviceProvider.CreateScope();
                                    var repo = innerScope.ServiceProvider.GetRequiredService<LocalRepository>();
                                    await repo.MarkRefundRequestRejectedAsync(evt.IdempotencyKey, res.Error ?? "Cloud rejected refund request.");
                                }
                                else if (evt.EventType == "CITY_LEDGER_PAYMENT")
                                {
                                    using var innerScope = _serviceProvider.CreateScope();
                                    var repo = innerScope.ServiceProvider.GetRequiredService<LocalRepository>();
                                    await repo.ReopenCityLedgerPaymentAsync(evt.IdempotencyKey);
                                }
                            }
                            else if (res.Status == "RETRY" || res.Status == "RETRYABLE")
                            {
                                // Dependency-not-ready is expected during
                                // ordered offline replay. Keep it retryable
                                // with backoff instead of converting it into a
                                // dead letter or manager conflict.
                                evt.Status = "FAILED";
                                evt.LastAttemptAt = DateTime.UtcNow;
                                evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(
                                    IsDependencyNotReadyError(res.Error)
                                        ? 60
                                        : Math.Min(300, Math.Max(15, (int)Math.Pow(2, Math.Min(evt.AttemptCount, 5)) * 5)));
                            }
                            else if (res.Status == "FAILED" && IsNonRetryableFrontDeskError(res.Error))
                            {
                                // Business-rule rejections are not transient transport
                                // failures. Retrying a rejected extension or checkout
                                // cannot change the underlying business decision and
                                // can leave the terminal showing an endless retry loop.
                                evt.Status = "DEAD_LETTER";
                                evt.NextAttemptAt = null;
                            }
                            else if (res.Status == "FAILED")
                            {
                                evt.LastAttemptAt = DateTime.UtcNow;
                                if (evt.AttemptCount >= 5)
                                {
                                    evt.Status = "RETRY_EXHAUSTED";
                                    evt.NextAttemptAt = null;
                                }
                                else
                                {
                                    int delaySeconds = Math.Min(3600, (int)Math.Pow(2, evt.AttemptCount) * 5);
                                    evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(delaySeconds);
                                }
                            }
                        }
                    }

                    // Apply checkout compensation only after every result in the
                    // batch has been recorded. The matching credit-transfer
                    // result may appear after CHECK_OUT in the response, and
                    // its GUEST_CREDIT_TRANSFER_IGNORED diagnostic is needed to
                    // remove the optimistic local transfer mirror safely.
                    foreach (var evt in pendingEvents.Where(evt =>
                        evt.EventType == "CHECK_OUT"
                        && evt.Status == "DEAD_LETTER"
                        && (evt.LastError?.Contains("PAYMENT_REQUIRED", StringComparison.OrdinalIgnoreCase) == true
                            || evt.LastError?.Contains("REFUND_REQUIRED", StringComparison.OrdinalIgnoreCase) == true)))
                    {
                        using var innerScope = _serviceProvider.CreateScope();
                        var repo = innerScope.ServiceProvider.GetRequiredService<LocalRepository>();
                        await repo.RevertRejectedOfflineCheckoutAsync(
                            evt.AggregateId,
                            evt.PayloadJson,
                            evt.LastError);
                        var requiresRefund = evt.LastError?.Contains("REFUND_REQUIRED", StringComparison.OrdinalIgnoreCase) == true;
                        OnCheckoutRestored?.Invoke(
                            evt.AggregateId,
                            requiresRefund
                                ? "Cloud checkout found a guest credit requiring refund approval, so the reservation was restored to checked-in status. Process the refund, then retry checkout."
                                : "Cloud checkout validation required payment, so the reservation was restored to checked-in status. Settle the folio, then retry checkout.");
                    }

                    // An offline extension changes the local checkout date before
                    // the cloud validates availability. If the cloud rejects it
                    // because the room is occupied, restore the prior date before
                    // leaving the event in controlled resolution.
                    foreach (var evt in pendingEvents.Where(evt =>
                        evt.EventType == "EXTEND_STAY"
                        && (evt.Status == "DEAD_LETTER" || evt.Status == "CONFLICT")
                        && evt.LastError?.Contains("Room is not available for the extended period", StringComparison.OrdinalIgnoreCase) == true))
                    {
                        using var innerScope = _serviceProvider.CreateScope();
                        var repo = innerScope.ServiceProvider.GetRequiredService<LocalRepository>();
                        await repo.RevertRejectedOfflineExtensionAsync(evt.AggregateId, evt.PayloadJson);
                    }

                    foreach (var evt in pendingEvents.Where(evt => !resultIds.Contains(evt.Id)))
                    {
                        evt.Status = "FAILED";
                        evt.LastError = "Cloud accepted the request but did not return a result for this event.";
                        evt.LastAttemptAt = DateTime.UtcNow;
                        evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(30);
                        _logger.LogWarning("[PUSH-FD] Response omitted result for event {EventId}.", evt.Id);
                    }
                    await dbContext.SaveChangesAsync(stoppingToken);
                    await QueueFrontDeskSyncSupportTicketAsync(
                        dbContext,
                        identity,
                        pendingEvents.Where(evt =>
                            (evt.Status is "FAILED" or "DEAD_LETTER" or "RETRY_EXHAUSTED" or "CONFLICT")
                            && !IsDependencyNotReadyError(evt.LastError)),
                        "Cloud returned a failed or conflicted Front Desk synchronization result.",
                        stoppingToken);
                }
                else
                {
                    var responseSummary = FormatPushError(rawBody);
                    _logger.LogWarning($"[PUSH-FD] Server returned success but response had unexpected shape: Status={result?.Status} ResultCount={result?.Results?.Count ?? -1}. Raw: {responseSummary}");
                    foreach (var evt in pendingEvents)
                    {
                        evt.Status = "FAILED";
                        evt.LastError = $"Cloud returned an unexpected push response: {responseSummary}";
                        evt.LastAttemptAt = DateTime.UtcNow;
                        evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(30);
                    }
                    await dbContext.SaveChangesAsync(stoppingToken);
                }
            }
            else
            {
                var errorBody = await response.Content.ReadAsStringAsync(stoppingToken);
                int statusCode = (int)response.StatusCode;
                _logger.LogWarning($"[PUSH-FD] Push FAILED. HTTP {statusCode}. Response body: {errorBody}");
                
                // Specific HTTP Failure Classifications
                if (statusCode == 401 || statusCode == 403)
                {
                    if (await TryRefreshDeviceTokenAsync(stoppingToken))
                    {
                        foreach (var evt in pendingEvents)
                        {
                            evt.Status = "FAILED";
                            evt.LastError = $"HTTP {statusCode}: device token refreshed; retry scheduled. {FormatPushError(errorBody)}";
                            evt.LastAttemptAt = DateTime.UtcNow;
                            evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(30);
                        }
                        await dbContext.SaveChangesAsync(stoppingToken);
                        return; // Retry on next loop
                    }
                    // Authentication/Authorization: Pause sync loop, don't increment attempt count
                    BroadcastHealth(SyncState.ERROR, null, "AUTH_ERROR", 0, 1, $"Auth failed: {statusCode}. Please re-authenticate.");
                    throw new Exception($"Auth failed: {statusCode}. Please re-authenticate. {FormatPushError(errorBody)}");
                }

                foreach (var evt in pendingEvents) 
                { 
                    if (statusCode == 400 || statusCode == 422)
                    {
                        // Malformed Event / Invalid Schema
                        evt.Status = "DEAD_LETTER";
                        evt.LastError = $"HTTP {statusCode}: Malformed or invalid event payload. {FormatPushError(errorBody)}";
                        evt.NextAttemptAt = null;
                        if (evt.EventType == "GUEST_CREDIT_REFUND_REQUESTED")
                        {
                            await MarkRefundRequestRejectedAsync(evt.IdempotencyKey, evt.LastError, stoppingToken);
                        }
                        else if (evt.EventType == "CITY_LEDGER_PAYMENT")
                        {
                            await ReopenCityLedgerPaymentAsync(evt.IdempotencyKey, stoppingToken);
                        }
                    }
                    else if (statusCode == 409 && errorBody.Contains("Financial synchronization is temporarily paused", StringComparison.OrdinalIgnoreCase))
                    {
                        // Night Audit pauses the sync endpoint temporarily. It
                        // is not an optimistic-concurrency conflict; keep the
                        // offline operation retryable until the audit finishes.
                        evt.Status = "FAILED";
                        evt.LastError = $"HTTP 409: Night Audit is in progress; synchronization deferred. {FormatPushError(errorBody)}";
                        evt.LastAttemptAt = DateTime.UtcNow;
                        evt.NextAttemptAt = DateTime.UtcNow.AddMinutes(2);
                    }
                    else if (statusCode == 409)
                    {
                        // Version Conflict / Optimistic Concurrency Failure
                        evt.Status = "CONFLICT";
                        evt.LastError = $"HTTP 409: Concurrency conflict. {FormatPushError(errorBody)}";
                        evt.NextAttemptAt = null;
                        // If this is a GUEST_CREDIT_APPLICATION, mark the allocation
                        // CONFLICTED so the UI surfaces a warning to the receptionist.
                        if (evt.EventType == "GUEST_CREDIT_APPLICATION")
                        {
                            await MarkGuestCreditAllocationConflictedIfNeededAsync(
                                evt.IdempotencyKey,
                                $"HTTP 409: {FormatPushError(errorBody)}",
                                stoppingToken);
                        }
                        else if (evt.EventType == "GUEST_CREDIT_REFUND_REQUESTED")
                        {
                            await MarkRefundRequestRejectedAsync(evt.IdempotencyKey, $"HTTP 409: {FormatPushError(errorBody)}", stoppingToken);
                        }
                        else if (evt.EventType == "CITY_LEDGER_PAYMENT")
                        {
                            await ReopenCityLedgerPaymentAsync(evt.IdempotencyKey, stoppingToken);
                        }
                    }
                    else 
                    {
                        // 429, 500, 502, 503, 504: Transient Network or Server Error -> Retry
                        evt.LastError = $"HTTP {statusCode}: {FormatPushError(errorBody)}";
                        evt.LastAttemptAt = DateTime.UtcNow;
                        
                        if (evt.AttemptCount >= 5) 
                        {
                            evt.Status = "RETRY_EXHAUSTED";
                            evt.NextAttemptAt = null;
                        } 
                        else 
                        {
                            evt.Status = "FAILED";
                            // Exponential backoff
                            int delaySeconds = Math.Min(3600, (int)Math.Pow(2, evt.AttemptCount) * 5);
                            evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(delaySeconds);
                        }
                    }
                }
                await dbContext.SaveChangesAsync(stoppingToken);
                await QueueFrontDeskSyncSupportTicketAsync(
                    dbContext,
                    identity,
                    pendingEvents.Where(evt =>
                        (evt.Status is "FAILED" or "DEAD_LETTER" or "RETRY_EXHAUSTED" or "CONFLICT")
                        && !IsDependencyNotReadyError(evt.LastError)),
                    $"Front Desk sync endpoint returned HTTP {statusCode}: {FormatPushError(errorBody)}",
                    stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException ex)
        {
            var retryAt = DateTime.UtcNow.AddSeconds(30);
            var error = "Front Desk cloud request timed out or was interrupted; retry scheduled."
                + $" {FormatPushError(ex.Message)}";
            _logger.LogWarning(ex,
                "[PUSH-FD] Cloud request cancellation. Events remain retryable; retryAt={RetryAt}",
                retryAt);

            foreach (var evt in pendingEvents)
            {
                evt.Status = "FAILED";
                evt.LastError = error;
                evt.LastAttemptAt = DateTime.UtcNow;
                evt.NextAttemptAt = retryAt;
            }

            await dbContext.SaveChangesAsync(stoppingToken);
            await QueueFrontDeskSyncSupportTicketAsync(dbContext, identity, pendingEvents, error, stoppingToken);
            BroadcastHealth(SyncState.ERROR, error, "PUSH_FD", 0, pendingEvents.Count, error);
            return;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error pushing Front Desk outbox events.");
            var error = FormatPushError(ex.ToString());
            foreach (var evt in pendingEvents) 
            { 
                evt.Status = "FAILED"; 
                evt.LastError = error;
                evt.LastAttemptAt = DateTime.UtcNow;
                
                if (evt.AttemptCount >= 5) 
                {
                    evt.Status = "RETRY_EXHAUSTED";
                    evt.NextAttemptAt = null;
                } 
                else 
                {
                    int delaySeconds = Math.Min(3600, (int)Math.Pow(2, evt.AttemptCount) * 5);
                    evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(delaySeconds);
                }
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            await QueueFrontDeskSyncSupportTicketAsync(dbContext, identity, pendingEvents, error, stoppingToken);
            throw;
        }
    }

    private static async Task QueueFrontDeskSyncSupportTicketAsync(
        LocalDbContext dbContext,
        SyncIdentity? identity,
        IEnumerable<LocalOutboxEvent> failedEvents,
        string error,
        CancellationToken stoppingToken)
    {
        if (identity == null) return;
        var events = failedEvents.Where(evt =>
            evt.EventType != "SUPPORT_SYNC_ERROR"
            && !IsDependencyNotReadyError(evt.LastError)).Take(20).ToList();
        if (events.Count == 0) return;
        var detailedError = string.Join("\n", new[] { error }.Concat(events.Select(evt => evt.LastError).Where(message => !string.IsNullOrWhiteSpace(message))).Distinct());
        // Transport wording is not identity. Keep repeated DNS, timeout, and
        // gateway failures for the same events in one consolidated incident.
        var seed = $"{identity.PropertyId}|{identity.TerminalId ?? identity.DeviceId}|FRONTDESK|{string.Join(',', events.Select(evt => evt.Id).OrderBy(id => id))}";
        var digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(seed))).ToLowerInvariant();
        var idempotencyKey = $"SUPPORT_SYNC_ERROR:FRONTDESK:{digest}";
        if (await dbContext.OutboxEvents.AnyAsync(evt => evt.IdempotencyKey == idempotencyKey, stoppingToken)) return;
        var first = events[0];
        dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            IdempotencyKey = idempotencyKey,
            PropertyId = identity.PropertyId,
            DeviceId = identity.TerminalId ?? identity.DeviceId,
            OperatorId = first.OperatorId,
            AggregateType = "SUPPORT",
            AggregateId = identity.PropertyId,
            EventType = "SUPPORT_SYNC_ERROR",
            PayloadJson = JsonSerializer.Serialize(new
            {
                failedEventType = first.EventType,
                failedAggregateType = first.AggregateType,
                failedAggregateId = first.AggregateId,
                error = detailedError.Length > 4000 ? detailedError[..4000] : detailedError,
                attemptCount = first.AttemptCount,
                occurredAt = first.CreatedAt,
                eventCount = events.Count,
                eventIds = events.Select(evt => evt.Id).ToArray(),
            }),
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
        });
        await dbContext.SaveChangesAsync(stoppingToken);
    }

    /// <summary>
    /// Converts pre-queue persistence failures into the same diagnostic events
    /// used for post-queue sync failures. The incident is marked QUEUED in the
    /// same local transaction, and the diagnostic event is sent only after the
    /// original business operation has been preserved (or failed) locally.
    /// </summary>
    private static async Task PromoteLocalSyncIncidentsAsync(
        LocalDbContext dbContext,
        string channel,
        CancellationToken stoppingToken)
    {
        try
        {
            var incidents = await dbContext.SyncIncidents
                .Where(incident => incident.Status == "PENDING" && incident.Channel == channel && incident.PropertyId != "")
                .OrderBy(incident => incident.CreatedAt)
                .Take(25)
                .ToListAsync(stoppingToken);
            if (incidents.Count == 0) return;

            foreach (var incident in incidents)
            {
                var operationId = $"SUPPORT_LOCAL_FAILURE:{incident.Id}";
                var payload = JsonSerializer.Serialize(new
                {
                    failedEventType = incident.OperationType,
                    failedAggregateType = incident.AggregateType,
                    failedAggregateId = incident.AggregateId,
                    error = incident.ErrorMessage,
                    errorType = incident.ErrorType,
                    entityTypes = incident.EntityTypes,
                    occurredAt = incident.OccurredAt,
                    incidentId = incident.Id,
                    preQueueFailure = true,
                });

                if (channel == "POS")
                {
                    if (!await dbContext.SyncEvents.AnyAsync(evt => evt.OperationId == operationId, stoppingToken))
                    {
                        dbContext.SyncEvents.Add(new LocalSyncEvent
                        {
                            OperationId = operationId,
                            TerminalId = incident.DeviceId ?? string.Empty,
                            OperatorId = incident.OperatorId ?? string.Empty,
                            EntityType = "SUPPORT",
                            EntityId = incident.PropertyId,
                            OperationType = "SUPPORT_SYNC_ERROR",
                            PayloadJson = payload,
                            PayloadHash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(payload))).ToLowerInvariant(),
                            Status = "PENDING",
                            CreatedAt = incident.CreatedAt,
                        });
                    }
                }
                else if (!await dbContext.OutboxEvents.AnyAsync(evt => evt.IdempotencyKey == operationId, stoppingToken))
                {
                    dbContext.OutboxEvents.Add(new LocalOutboxEvent
                    {
                        IdempotencyKey = operationId,
                        PropertyId = incident.PropertyId,
                        DeviceId = incident.DeviceId,
                        OperatorId = incident.OperatorId,
                        AggregateType = "SUPPORT",
                        AggregateId = incident.PropertyId,
                        EventType = "SUPPORT_SYNC_ERROR",
                        PayloadJson = payload,
                        Status = "PENDING",
                        CreatedAt = incident.CreatedAt,
                    });
                }

                incident.Status = "QUEUED";
                incident.IdempotencyKey = operationId;
            }

            await dbContext.SaveChangesAsync(stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            // A diagnostic promotion failure must never stop ordinary offline
            // POS or Front Desk synchronization. The incident remains PENDING.
        }
    }

    /// <summary>
    /// Called whenever a GUEST_CREDIT_APPLICATION outbox event is marked CONFLICT
    /// (either via a per-event result from the cloud or a bulk 409 HTTP response).
    /// Looks up the local CityLedgerAllocation by its offlineOperationId (stored as
    /// IdempotencyKey on the outbox event) and marks it CONFLICTED so the Front Desk
    /// UI can surface a warning and prompt staff to reconcile manually.
    /// </summary>
    private async Task MarkGuestCreditAllocationConflictedIfNeededAsync(
        string idempotencyKey,
        string serverMessage,
        CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey)) return;
        try
        {
            using var scope = _serviceProvider.CreateScope();
            var repo = scope.ServiceProvider.GetRequiredService<LocalRepository>();
            await repo.MarkCreditAllocationConflictedAsync(idempotencyKey, serverMessage);
            _logger.LogWarning(
                "[SYNC-CREDIT] Marked CityLedgerAllocation CONFLICTED. " +
                "OfflineOperationId={OperationId} Reason={Reason}",
                idempotencyKey, serverMessage);
        }
        catch (Exception ex)
        {
            // Non-fatal: log and continue. The outbox event is already marked CONFLICT;
            // next sync cycle can re-attempt the allocation marking.
            _logger.LogError(ex,
                "[SYNC-CREDIT] Failed to mark CityLedgerAllocation CONFLICTED for OperationId={OperationId}.",
                idempotencyKey);
        }
    }

    private async Task MarkRefundRequestRejectedAsync(string idempotencyKey, string message, CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey)) return;
        using var scope = _serviceProvider.CreateScope();
        var repo = scope.ServiceProvider.GetRequiredService<LocalRepository>();
        await repo.MarkRefundRequestRejectedAsync(idempotencyKey, message);
    }

    private async Task ReopenCityLedgerPaymentAsync(string idempotencyKey, CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey)) return;
        using var scope = _serviceProvider.CreateScope();
        var repo = scope.ServiceProvider.GetRequiredService<LocalRepository>();
        await repo.ReopenCityLedgerPaymentAsync(idempotencyKey);
    }

    private async Task ResetGuestCreditAllocationForRetryAsync(
        string idempotencyKey,
        CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey)) return;
        try
        {
            using var scope = _serviceProvider.CreateScope();
            var repo = scope.ServiceProvider.GetRequiredService<LocalRepository>();
            await repo.MarkCreditAllocationRetryingAsync(
                idempotencyKey,
                "Retrying after false optimistic-concurrency conflict.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex,
                "[SYNC-CREDIT] Failed to reset allocation for retry. OfflineOperationId={OperationId}.",
                idempotencyKey);
        }
    }

    private async Task RefreshResolvedFrontDeskConflictsAsync(
        LocalDbContext dbContext,
        SyncIdentity identity,
        string token,
        List<LocalOutboxEvent> events,
        CancellationToken stoppingToken)
    {
        var conflictedEvents = events.Where(e => e.Status == "CONFLICT").ToList();
        if (!conflictedEvents.Any()) return;

        var eventIds = string.Join(",", conflictedEvents.Select(e => Uri.EscapeDataString(e.Id)));
        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            $"sync/conflicts/status?propertyId={Uri.EscapeDataString(identity.PropertyId)}&eventIds={eventIds}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        using var response = await _httpClient.SendAsync(request, stoppingToken);
        if (!response.IsSuccessStatusCode) return;

        var body = await response.Content.ReadAsStringAsync(stoppingToken);
        using var document = JsonDocument.Parse(body);
        if (!document.RootElement.TryGetProperty("resolutions", out var resolutions)) return;

        bool anyResolved = false;
        foreach (var resolution in resolutions.EnumerateArray())
        {
            var eventId = resolution.GetProperty("eventId").GetString();
            var evt = conflictedEvents.FirstOrDefault(e => e.Id == eventId);
            if (evt == null) continue;

            evt.Status = "RESOLVED";
            evt.NextAttemptAt = null;
            evt.SyncedAt = DateTime.UtcNow;
            evt.LastError = $"Resolved on server: {resolution.GetProperty("resolution").GetString() ?? "MANAGER_REVIEW"}";
            ClearIsDirtyIfSafe(dbContext, evt);
            anyResolved = true;
        }

        // Persist the RESOLVED status to local SQLite so the event does not
        // re-appear as CONFLICT on the next sync cycle.
        if (anyResolved)
            await dbContext.SaveChangesAsync(stoppingToken);
    }


    private async Task MarkFrontDeskEventsRetryableAsync(
        LocalDbContext dbContext,
        IEnumerable<LocalOutboxEvent> events,
        string reason,
        CancellationToken stoppingToken)
    {
        var now = DateTime.UtcNow;
        foreach (var evt in events.Where(e => e.Status != "CONFLICT"))
        {
            evt.Status = "FAILED";
            evt.AttemptCount++;
            evt.LastAttemptAt = now;
            evt.NextAttemptAt = now.AddSeconds(30);
            evt.LastError = reason;
        }

        await dbContext.SaveChangesAsync(stoppingToken);
        BroadcastHealth(SyncState.ERROR, reason, "PUSH_FD", 0, events.Count(), reason);
    }

    private static string FormatPushError(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "No additional error details returned.";

        var normalized = value.Replace("\r", " ").Replace("\n", " ").Trim();
        return normalized.Length <= 1000 ? normalized : normalized[..1000] + "...";
    }

    private static bool IsDependencyNotReadyError(string? error)
    {
        return !string.IsNullOrWhiteSpace(error)
            && error.StartsWith("DEPENDENCY_NOT_READY:", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsAcknowledgedSyncStatus(string? status)
    {
        return status is "SYNCED" or "CLOUD_WON" or "PENDING_APPROVAL";
    }

    private static bool IsNonRetryableFrontDeskError(string? error)
    {
        if (string.IsNullOrWhiteSpace(error)) return false;

        return error.Contains("PAYMENT_REQUIRED", StringComparison.OrdinalIgnoreCase)
            || error.Contains("REFUND_REQUIRED", StringComparison.OrdinalIgnoreCase)
            || error.Contains("CREDIT_LIMIT_EXCEEDED", StringComparison.OrdinalIgnoreCase)
            || error.Contains("FORBIDDEN_SKIPPER_CHECKOUT", StringComparison.OrdinalIgnoreCase)
            || error.Contains("NO_SKIPPER_ACCOUNT", StringComparison.OrdinalIgnoreCase)
            || error.Contains("NO_OUTSTANDING_BALANCE", StringComparison.OrdinalIgnoreCase)
            || error.Contains("SKIPPER_REQUEST_INVALID_STATE", StringComparison.OrdinalIgnoreCase)
            || error.Contains("SKIPPER_CURRENCY_MISMATCH", StringComparison.OrdinalIgnoreCase)
            // A manager rejection of the offline shift recovery is final.
            // Stop auto-retrying so the operator can resolve the shift locally.
            || error.Contains("FRONTDESK_SESSION_RECOVERY_REJECTED", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Cannot extend a CHECKED_OUT reservation", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Cannot extend a CANCELLED reservation", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Room is not available for the extended period", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsAutomaticallyRetryableError(string? error, string? errorCode)
    {
        if (IsNonRetryableFrontDeskError(error)) return false;

        var value = $"{errorCode} {error}";
        if (string.IsNullOrWhiteSpace(value)) return false;

        return value.Contains("TRANSIENT", StringComparison.OrdinalIgnoreCase)
            // A stale Front Desk session is recoverable by the cloud recovery
            // shift path. Keep old failed/dead-lettered events retryable so
            // they are not stranded after that path is deployed.
            || value.Contains("FRONTDESK_SHIFT_CLOSED", StringComparison.OrdinalIgnoreCase)
            || value.Contains("Cashier session is missing, closed, or belongs to another receptionist", StringComparison.OrdinalIgnoreCase)
            // Night Audit rollover is a recoverable control-state dependency.
            // The cloud either corrects the exact stale-cache date on retry or
            // accepts the event after the property advances; do not strand the
            // original offline session-open event in DEAD_LETTER.
            || value.Contains("NIGHT_AUDIT_REQUIRED", StringComparison.OrdinalIgnoreCase)
            || value.Contains("NIGHT_AUDIT_IN_PROGRESS", StringComparison.OrdinalIgnoreCase)
            // The till is busy on another open shift. Retry after the cooldown
            // so the queued shift applies once that shift is closed or handed over.
            || value.Contains("FRONTDESK_TILL_IN_USE", StringComparison.OrdinalIgnoreCase)
            || value.Contains("RETRYABLE", StringComparison.OrdinalIgnoreCase)
            || value.Contains("REDEMPTION_DENIED:INVALID_DATE", StringComparison.OrdinalIgnoreCase)
            || value.Contains("SHIFT_LOCKED", StringComparison.OrdinalIgnoreCase)
            || value.Contains("SHIFT_REOPEN_PENDING", StringComparison.OrdinalIgnoreCase)
            || value.Contains("timed out", StringComparison.OrdinalIgnoreCase)
            || value.Contains("timeout", StringComparison.OrdinalIgnoreCase)
            || value.Contains("connection", StringComparison.OrdinalIgnoreCase)
            || value.Contains("network", StringComparison.OrdinalIgnoreCase)
            || value.Contains("DNS", StringComparison.OrdinalIgnoreCase)
            || value.Contains("No such host", StringComparison.OrdinalIgnoreCase)
            || value.Contains("host not found", StringComparison.OrdinalIgnoreCase)
            || value.Contains("name or service not known", StringComparison.OrdinalIgnoreCase)
            || value.Contains("EAI_AGAIN", StringComparison.OrdinalIgnoreCase)
            || value.Contains("temporarily unavailable", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 408", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 425", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 429", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 500", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 502", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 503", StringComparison.OrdinalIgnoreCase)
            || value.Contains("HTTP 504", StringComparison.OrdinalIgnoreCase);
    }

    private static string? GetReservationOrderingId(LocalOutboxEvent evt)
    {
        // CREATE events use the reservation aggregate ID as their ordering key
        // so children cannot jump ahead while the create is unresolved.
        if (evt.AggregateType == "RESERVATION" && !string.IsNullOrWhiteSpace(evt.AggregateId))
            return evt.AggregateId;
        return GetReservationDependencyId(evt);
    }

    private static IReadOnlyCollection<string> GetPosDependencyKeys(LocalSyncEvent evt)
    {
        var keys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (!string.IsNullOrWhiteSpace(evt.EntityType) && !string.IsNullOrWhiteSpace(evt.EntityId))
        {
            keys.Add($"entity:{evt.EntityType}:{evt.EntityId}");
        }
        if (string.Equals(evt.EntityType, "POS_ORDER", StringComparison.OrdinalIgnoreCase)
            && !string.IsNullOrWhiteSpace(evt.EntityId))
        {
            keys.Add($"pos-order:{evt.EntityId}");
        }
        var orderId = ExtractPayloadString(evt.PayloadJson, "orderId");
        if (!string.IsNullOrWhiteSpace(orderId))
            keys.Add($"pos-order:{orderId}");
        var reservationId = ExtractPayloadString(evt.PayloadJson, "reservationId");
        if (!string.IsNullOrWhiteSpace(reservationId))
            keys.Add($"reservation:{reservationId}");
        return keys;
    }

    private static string? ExtractPayloadString(string? payloadJson, string propertyName)
    {
        if (string.IsNullOrWhiteSpace(payloadJson)) return null;
        try
        {
            using var document = JsonDocument.Parse(payloadJson);
            return FindStringProperty(document.RootElement, propertyName, 0);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? FindStringProperty(JsonElement element, string propertyName, int depth)
    {
        if (depth > 3) return null;
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in element.EnumerateObject())
            {
                if (string.Equals(property.Name, propertyName, StringComparison.OrdinalIgnoreCase)
                    && property.Value.ValueKind == JsonValueKind.String)
                {
                    var value = property.Value.GetString();
                    if (!string.IsNullOrWhiteSpace(value)) return value;
                }
            }
            foreach (var property in element.EnumerateObject())
            {
                var found = FindStringProperty(property.Value, propertyName, depth + 1);
                if (found != null) return found;
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in element.EnumerateArray())
            {
                var found = FindStringProperty(item, propertyName, depth + 1);
                if (found != null) return found;
            }
        }
        return null;
    }

    private static string? GetReservationDependencyId(LocalOutboxEvent evt)
    {
        if (evt.AggregateType == "RESERVATION" && evt.EventType != "CREATE")
            return string.IsNullOrWhiteSpace(evt.AggregateId) ? null : evt.AggregateId;

        // Keycard events commonly use the reservation as their aggregate. The
        // payload fallback also covers older desktop builds and folio events.
        if (evt.EventType == "KEYCARD_ENCODE")
            return string.IsNullOrWhiteSpace(evt.AggregateId) ? null : evt.AggregateId;

        try
        {
            using var document = JsonDocument.Parse(evt.PayloadJson ?? "{}");
            var root = document.RootElement;
            foreach (var name in new[] { "reservationId", "ReservationId" })
            {
                if (root.TryGetProperty(name, out var value)
                    && value.ValueKind == JsonValueKind.String
                    && !string.IsNullOrWhiteSpace(value.GetString()))
                    return value.GetString();
            }
        }
        catch (JsonException)
        {
            // The cloud will return the normal payload error; do not let a
            // malformed diagnostic payload stop unrelated queue events.
        }

        return null;
    }

    private class SyncPushFrontDeskResponse
    {
        public string Status { get; set; } = string.Empty;
        public List<SyncPushFrontDeskResult>? Results { get; set; }
    }
    
    private class SyncPushFrontDeskResult
    {
        public string Id { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public string IdempotencyKey { get; set; } = string.Empty;
        public string? Error { get; set; }
    }

    private async Task<bool> TryRefreshDeviceTokenAsync(CancellationToken stoppingToken)
    {
        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) return false;
        
        var token = _credentialStorage.LoadCredential("deviceCredential");
        if (string.IsNullOrEmpty(token)) return false;

        try
        {
            var request = new HttpRequestMessage(HttpMethod.Post, "device/refresh");
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            request.Content = JsonContent.Create(new { propertyId = identity.PropertyId });
            
            var response = await _httpClient.SendAsync(request, stoppingToken);
            if (response.IsSuccessStatusCode)
            {
                var result = await response.Content.ReadFromJsonAsync<DeviceRefreshResponse>(cancellationToken: stoppingToken);
                if (result != null && result.Success && !string.IsNullOrEmpty(result.DeviceToken))
                {
                    _credentialStorage.SaveCredential("deviceCredential", result.DeviceToken);
                    _logger.LogInformation("Successfully refreshed device token.");
                    return true;
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to refresh device token.");
        }
        return false;
    }

    private class DeviceRefreshResponse
    {
        public bool Success { get; set; }
        public string? DeviceToken { get; set; }
        public string? Error { get; set; }
    }
    private async Task SyncGuestsIncrementalAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        var localRepo = scope.ServiceProvider.GetRequiredService<LocalRepository>();
        
        var identity = await GetSyncIdentityAsync(stoppingToken);
        if (identity == null) return;
        
        var token = await GetActiveTokenAsync();
        if (string.IsNullOrEmpty(token)) return;

        bool hasMore = true;
        int pageCount = 0;
        var checkpoint = await dbContext.GuestSyncCheckpoints
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.PropertyId == identity.PropertyId, stoppingToken);
        string? cursor = checkpoint?.Cursor;
        if (!string.IsNullOrWhiteSpace(cursor))
        {
            try
            {
                using var cursorDoc = JsonDocument.Parse(cursor);
                if (!cursorDoc.RootElement.TryGetProperty("mode", out var mode) ||
                    !string.Equals(mode.GetString(), "id-v1", StringComparison.Ordinal))
                {
                    // Discard cursors from the previous timestamp protocol.
                    cursor = null;
                }
            }
            catch (JsonException)
            {
                cursor = null;
            }
        }
        
        while (hasMore && !stoppingToken.IsCancellationRequested)
        {
            var url = $"sync/guests?propertyId={identity.PropertyId}&limit=500";
            if (!string.IsNullOrEmpty(cursor))
            {
                url += $"&cursor={Uri.EscapeDataString(cursor)}";
            }

            var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            try
            {
                var response = await _httpClient.SendAsync(request, stoppingToken);
                if (!response.IsSuccessStatusCode)
                {
                    var body = await response.Content.ReadAsStringAsync(stoppingToken);
                    throw new Exception($"Guest sync failed with HTTP {(int)response.StatusCode}: {body}");
                }

                var resultStr = await response.Content.ReadAsStringAsync(stoppingToken);
                var resultJson = System.Text.Json.JsonDocument.Parse(resultStr);
                
                if (resultJson.RootElement.TryGetProperty("data", out var dataEl))
                {
                    if (dataEl.TryGetProperty("items", out var itemsEl) && itemsEl.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        var guestsToUpsert = new List<LodgeCore.Desktop.Data.Entities.LocalGuest>();
                        foreach (var el in itemsEl.EnumerateArray())
                        {
                            var id = el.GetProperty("id").GetString();
                            if (string.IsNullOrEmpty(id)) continue;
                            
                            var g = new LodgeCore.Desktop.Data.Entities.LocalGuest
                            {
                                Id = id,
                                OrganizationId = el.TryGetProperty("organizationId", out var org) && org.ValueKind != System.Text.Json.JsonValueKind.Null ? org.GetString() ?? "" : "",
                                PropertyId = el.TryGetProperty("propertyId", out var prop) && prop.ValueKind != System.Text.Json.JsonValueKind.Null ? prop.GetString() ?? "" : "",
                                FirstName = el.TryGetProperty("firstName", out var fn) && fn.ValueKind != System.Text.Json.JsonValueKind.Null ? fn.GetString() ?? "" : "",
                                LastName = el.TryGetProperty("lastName", out var ln) && ln.ValueKind != System.Text.Json.JsonValueKind.Null ? ln.GetString() ?? "" : "",
                                Email = el.TryGetProperty("email", out var em) && em.ValueKind != System.Text.Json.JsonValueKind.Null ? em.GetString() : null,
                                Phone = el.TryGetProperty("phone", out var ph) && ph.ValueKind != System.Text.Json.JsonValueKind.Null ? ph.GetString() : null,
                                Gender = el.TryGetProperty("gender", out var gender) && gender.ValueKind != System.Text.Json.JsonValueKind.Null ? gender.GetString() : null,
                                DateOfBirth = ReadNullableDate(el, "dateOfBirth"),
                                Nationality = ReadNullableString(el, "nationality"),
                                AddressLine1 = ReadNullableString(el, "addressLine1"),
                                City = ReadNullableString(el, "city"),
                                State = ReadNullableString(el, "state"),
                                Country = ReadNullableString(el, "country"),
                                IdType = ReadNullableString(el, "idType"),
                                CompanyName = el.TryGetProperty("companyName", out var cn) && cn.ValueKind != System.Text.Json.JsonValueKind.Null ? cn.GetString() : null,
                                IsVip = el.TryGetProperty("isVip", out var vip) && vip.ValueKind != System.Text.Json.JsonValueKind.Null && vip.GetBoolean(),
                                Notes = ReadNullableString(el, "notes"),
                                PreferencesJson = el.TryGetProperty("preferences", out var prefs) && prefs.ValueKind == System.Text.Json.JsonValueKind.Object ? prefs.GetRawText() : null,
                                Version = el.TryGetProperty("version", out var ver) && ver.ValueKind == System.Text.Json.JsonValueKind.Number ? ver.GetInt32() : 1
                            };
                            
                            if (el.TryGetProperty("updatedAt", out var ua) && ua.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(ua.GetString(), out var uad)) g.UpdatedAt = uad;
                            if (el.TryGetProperty("deletedAt", out var da) && da.ValueKind != System.Text.Json.JsonValueKind.Null && DateTime.TryParse(da.GetString(), out var dad)) g.DeletedAt = dad;
                            
                            guestsToUpsert.Add(g);
                        }

                        hasMore = dataEl.TryGetProperty("hasMore", out var hm) && hm.GetBoolean();
                        var nextCursor = dataEl.TryGetProperty("nextCursor", out var nc) && nc.ValueKind != System.Text.Json.JsonValueKind.Null
                            ? nc.ValueKind == System.Text.Json.JsonValueKind.String ? nc.GetString() : nc.GetRawText()
                            : null;

                        if (hasMore && string.IsNullOrWhiteSpace(nextCursor))
                        {
                            throw new InvalidOperationException("Guest sync returned more pages without a next cursor.");
                        }

                        if (hasMore && string.Equals(cursor, nextCursor, StringComparison.Ordinal))
                        {
                            throw new InvalidOperationException("Guest sync cursor did not advance; stopping repeated page requests.");
                        }

                        if (guestsToUpsert.Any())
                        {
                            pageCount++;
                            BroadcastHealth(SyncState.SYNCING, null, "GUESTS_PAGED", pageCount, -1, $"Syncing guests page {pageCount}...");
                            await localRepo.UpsertGuestPageTransactionAsync(identity.PropertyId, guestsToUpsert, nextCursor);
                            // Advance the current cycle from the cursor that
                            // was just committed. The next iteration must not
                            // depend on EF re-reading a tracked metadata row.
                            cursor = nextCursor;
                        }
                        else
                        {
                            hasMore = false; // No items returned
                        }
                    }
                    else
                    {
                        hasMore = false;
                    }
                }
                else
                {
                    hasMore = false;
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error syncing guests.");
                throw new Exception($"Guest sync failed on page {pageCount + 1}: {ex.Message}", ex);
            }
        }

        // This protocol is a complete guest sweep. Clear the checkpoint only
        // after every page has completed so the next cycle captures updates
        // from the beginning without carrying a stale boundary forward.
        if (!stoppingToken.IsCancellationRequested)
        {
            await localRepo.UpsertGuestPageTransactionAsync(
                identity.PropertyId,
                new List<LodgeCore.Desktop.Data.Entities.LocalGuest>(),
                null);
        }
    }

    private static decimal ReadDecimal(JsonElement element, string propertyName)
    {
        return element.TryGetProperty(propertyName, out var value) ? ReadDecimal(value) : 0m;
    }

    private static string? ReadNullableString(JsonElement element, string propertyName)
    {
        return element.TryGetProperty(propertyName, out var value) &&
               value.ValueKind != JsonValueKind.Null &&
               value.ValueKind != JsonValueKind.Undefined
            ? value.GetString()
            : null;
    }

    private static DateTime? ReadNullableDate(JsonElement element, string propertyName)
    {
        var value = ReadNullableString(element, propertyName);
        return value != null && DateTime.TryParse(value, out var parsed) ? parsed : null;
    }

    private static decimal ReadDecimal(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out var number)) return number;
        return value.ValueKind == JsonValueKind.String && decimal.TryParse(value.GetString(), out var parsed) ? parsed : 0m;
    }

    private static async Task<string> MergePendingFolioTransactionsAsync(
        LocalDbContext dbContext,
        LodgeCore.Desktop.Data.Entities.LocalFolio folio,
        string serverJson,
        CancellationToken stoppingToken)
    {
        try
        {
            var pendingKeys = await dbContext.OutboxEvents
                .Where(e => e.AggregateType == "FOLIO" &&
                            e.AggregateId == folio.Id &&
                            e.Status != "SYNCED")
                .Select(e => e.IdempotencyKey)
                .ToListAsync(stoppingToken);
            if (pendingKeys.Count == 0) return serverJson;

            var serverRoot = System.Text.Json.Nodes.JsonNode.Parse(serverJson) as System.Text.Json.Nodes.JsonObject;
            var localRoot = System.Text.Json.Nodes.JsonNode.Parse(folio.TransactionsJson ?? "{}");
            if (serverRoot == null || localRoot is not System.Text.Json.Nodes.JsonObject localObject)
                return serverJson;

            var pendingKeySet = pendingKeys.ToHashSet(StringComparer.Ordinal);
            foreach (var arrayName in new[] { "items", "payments", "credits" })
            {
                if (localObject[arrayName] is not System.Text.Json.Nodes.JsonArray localArray)
                    continue;

                if (serverRoot[arrayName] is not System.Text.Json.Nodes.JsonArray serverArray)
                {
                    serverArray = new System.Text.Json.Nodes.JsonArray();
                    serverRoot[arrayName] = serverArray;
                }

                var serverKeys = serverArray
                    .OfType<System.Text.Json.Nodes.JsonObject>()
                    .Select(item => item["idempotencyKey"]?.GetValue<string>())
                    .Where(key => !string.IsNullOrWhiteSpace(key))
                    .ToHashSet(StringComparer.Ordinal);

                foreach (var localItem in localArray.OfType<System.Text.Json.Nodes.JsonObject>())
                {
                    var key = localItem["idempotencyKey"]?.GetValue<string>();
                    var isPending = !string.IsNullOrWhiteSpace(key) && (
                        pendingKeySet.Contains(key) ||
                        (key.StartsWith("dep_pay_", StringComparison.Ordinal) && pendingKeySet.Contains(key.Substring("dep_pay_".Length))));
                    if (isPending && !serverKeys.Contains(key!))
                        serverArray.Add(localItem.DeepClone());
                }
            }

            return serverRoot.ToJsonString();
        }
        catch
        {
            // A malformed local transaction snapshot must never prevent the
            // authoritative server folio from syncing.
            return serverJson;
        }
    }

    private async Task ReconcileApprovedExtensionEventsAsync(
        LocalDbContext dbContext,
        string propertyId,
        CancellationToken stoppingToken)
    {
        var awaitingApproval = await dbContext.OutboxEvents
            .Where(evt => evt.PropertyId == propertyId
                && evt.AggregateType == "RESERVATION"
                && evt.EventType == "EXTEND_STAY"
                && evt.Status == "PENDING_APPROVAL")
            .ToListAsync(stoppingToken);

        foreach (var evt in awaitingApproval)
        {
            var reservation = await dbContext.Reservations
                .FirstOrDefaultAsync(item => item.Id == evt.AggregateId, stoppingToken);
            if (reservation == null || reservation.Status != "CHECKED_IN") continue;

            DateTime requestedCheckOut;
            try
            {
                using var payload = JsonDocument.Parse(evt.PayloadJson ?? "{}");
                if (!payload.RootElement.TryGetProperty("newCheckOutDate", out var checkout)
                    || !DateTime.TryParse(checkout.GetString(), out requestedCheckOut))
                {
                    continue;
                }
            }
            catch (JsonException)
            {
                continue;
            }

            // The reservation pull is authoritative. Requiring the approved
            // checkout date to match the original request prevents an older
            // or unrelated reservation update from completing this event.
            if (Math.Abs((reservation.CheckOutDate.ToUniversalTime() - requestedCheckOut.ToUniversalTime()).TotalSeconds) > 1)
                continue;

            evt.Status = "SYNCED";
            evt.SyncedAt = DateTime.UtcNow;
            evt.NextAttemptAt = null;
            evt.LastError = "Approved and applied in cloud; reservation restored and extension synchronized.";
            ClearIsDirtyIfSafe(dbContext, evt);

            _logger.LogInformation(
                "[PULL] Reconciled approved checked-out extension {EventId} for reservation {ReservationId}.",
                evt.Id,
                evt.AggregateId);
        }
    }

    private void ClearIsDirtyIfSafe(LocalDbContext dbContext, LodgeCore.Desktop.Data.Entities.LocalOutboxEvent evt)
    {
        if (evt.EventType == "GUEST_CREDIT_REFUND_REQUESTED")
        {
            var refundRequest = dbContext.RefundRequests.Local.FirstOrDefault(x => x.IdempotencyKey == evt.IdempotencyKey)
                                ?? dbContext.RefundRequests.FirstOrDefault(x => x.IdempotencyKey == evt.IdempotencyKey);
            if (refundRequest != null) refundRequest.IsDirty = false;
        }
        else if (evt.AggregateType == "RESERVATION")
        {
            var res = dbContext.Reservations.Local.FirstOrDefault(x => x.Id == evt.AggregateId)
                      ?? dbContext.Reservations.FirstOrDefault(x => x.Id == evt.AggregateId);
            if (res != null && res.LocalSequence == evt.Sequence) res.IsDirty = false;
        }
        else if (evt.AggregateType == "FOLIO")
        {
            var folio = dbContext.Folios.Local.FirstOrDefault(x => x.Id == evt.AggregateId)
                        ?? dbContext.Folios.FirstOrDefault(x => x.Id == evt.AggregateId);
            if (folio != null && folio.LocalSequence == evt.Sequence) folio.IsDirty = false;
        }
        else if (evt.AggregateType == "HOUSEKEEPING_TASK")
        {
            var task = dbContext.HousekeepingTasks.Local.FirstOrDefault(x => x.Id == evt.AggregateId)
                       ?? dbContext.HousekeepingTasks.FirstOrDefault(x => x.Id == evt.AggregateId);
            if (task != null && task.Version == evt.Sequence) task.IsDirty = false;
        }
        else if (evt.AggregateType == "MAINTENANCE_TICKET")
        {
            var ticket = dbContext.MaintenanceTickets.Local.FirstOrDefault(x => x.Id == evt.AggregateId)
                         ?? dbContext.MaintenanceTickets.FirstOrDefault(x => x.Id == evt.AggregateId);
            if (ticket != null && ticket.Version == evt.Sequence) ticket.IsDirty = false;
        }
        else if (evt.AggregateType == "GUEST")
        {
            var guest = dbContext.Guests.Local.FirstOrDefault(x => x.Id == evt.AggregateId)
                        ?? dbContext.Guests.FirstOrDefault(x => x.Id == evt.AggregateId);
            if (guest != null && guest.Version == evt.Sequence) guest.IsDirty = false;
        }
    }

    private async Task ApplyFrontDeskOpsPullAsync(
        LocalDbContext dbContext,
        JsonElement root,
        string propertyId,
        CancellationToken stoppingToken)
    {
        await dbContext.ApplyFrontDeskOpsSchemaAsync();

        if (root.TryGetProperty("roomBlocks", out var blocksEl) && blocksEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in blocksEl.EnumerateArray())
            {
                var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(id)) continue;
                var existing = await dbContext.RoomBlocks.FirstOrDefaultAsync(b => b.Id == id, stoppingToken);
                if (existing != null && existing.IsDirty) continue;
                if (existing == null)
                {
                    existing = new LocalRoomBlock { Id = id, PropertyId = propertyId };
                    dbContext.RoomBlocks.Add(existing);
                }
                existing.RoomId = el.TryGetProperty("roomId", out var rId) ? rId.GetString() ?? "" : existing.RoomId;
                existing.Type = el.TryGetProperty("type", out var t) ? t.GetString() ?? "OUT_OF_ORDER" : existing.Type;
                if (el.TryGetProperty("startDate", out var sd) && DateTime.TryParse(sd.GetString(), out var sDate)) existing.StartDate = sDate.Date;
                if (el.TryGetProperty("endDate", out var ed) && DateTime.TryParse(ed.GetString(), out var eDate)) existing.EndDate = eDate.Date;
                existing.Reason = el.TryGetProperty("reason", out var rs) ? rs.GetString() ?? "" : existing.Reason;
                existing.Notes = el.TryGetProperty("notes", out var nt) && nt.ValueKind == JsonValueKind.String ? nt.GetString() : null;
                existing.AuthorizedBy = el.TryGetProperty("authorizedBy", out var ab) ? ab.GetString() ?? "" : existing.AuthorizedBy;
                existing.Status = el.TryGetProperty("status", out var st) ? st.GetString() ?? "ACTIVE" : existing.Status;
                existing.UpdatedAt = DateTime.UtcNow;
                existing.IsDirty = false;
            }
        }

        if (root.TryGetProperty("guestServiceRequests", out var reqsEl) && reqsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in reqsEl.EnumerateArray())
            {
                var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(id)) continue;
                var existing = await dbContext.GuestServiceRequests.FirstOrDefaultAsync(r => r.Id == id, stoppingToken);
                if (existing != null && existing.IsDirty) continue;
                if (existing == null)
                {
                    existing = new LocalGuestServiceRequest { Id = id, PropertyId = propertyId };
                    dbContext.GuestServiceRequests.Add(existing);
                }
                existing.ReservationId = el.TryGetProperty("reservationId", out var resId) ? resId.GetString() ?? "" : existing.ReservationId;
                existing.GuestId = el.TryGetProperty("guestId", out var gId) ? gId.GetString() ?? "" : existing.GuestId;
                existing.RoomId = el.TryGetProperty("roomId", out var rId) && rId.ValueKind == JsonValueKind.String ? rId.GetString() : null;
                existing.Type = el.TryGetProperty("type", out var t) ? t.GetString() ?? "SPECIAL_REQUEST" : existing.Type;
                existing.Status = el.TryGetProperty("status", out var st) ? st.GetString() ?? "PENDING" : existing.Status;
                existing.Description = el.TryGetProperty("description", out var desc) && desc.ValueKind == JsonValueKind.String ? desc.GetString() : null;
                if (el.TryGetProperty("charge", out var ch) && ch.ValueKind == JsonValueKind.Number) existing.Charge = ch.GetDecimal();
                else if (el.TryGetProperty("charge", out var chs) && chs.ValueKind == JsonValueKind.String && decimal.TryParse(chs.GetString(), out var chd)) existing.Charge = chd;
                if (el.TryGetProperty("requestedAt", out var ra) && DateTime.TryParse(ra.GetString(), out var rad)) existing.RequestedAt = rad.ToUniversalTime();
                if (el.TryGetProperty("scheduledFor", out var sf) && sf.ValueKind == JsonValueKind.String && DateTime.TryParse(sf.GetString(), out var sfd)) existing.ScheduledFor = sfd.ToUniversalTime();
                if (el.TryGetProperty("completedAt", out var ca) && ca.ValueKind == JsonValueKind.String && DateTime.TryParse(ca.GetString(), out var cad)) existing.CompletedAt = cad.ToUniversalTime();
                if (el.TryGetProperty("details", out var det) && det.ValueKind == JsonValueKind.Object) existing.DetailsJson = det.GetRawText();
                existing.IsActive = !el.TryGetProperty("isActive", out var ia) || ia.GetBoolean();
                existing.UpdatedAt = DateTime.UtcNow;
                existing.IsDirty = false;
            }
        }

        if (root.TryGetProperty("frontdeskShiftLogs", out var logsEl) && logsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in logsEl.EnumerateArray())
            {
                var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(id)) continue;
                var existing = await dbContext.FrontdeskShiftLogs.FirstOrDefaultAsync(l => l.Id == id, stoppingToken);
                if (existing != null && existing.IsDirty) continue;
                if (existing == null)
                {
                    existing = new LocalFrontdeskShiftLog { Id = id, PropertyId = propertyId };
                    dbContext.FrontdeskShiftLogs.Add(existing);
                }
                existing.OrganizationId = el.TryGetProperty("organizationId", out var oId) ? oId.GetString() ?? "" : existing.OrganizationId;
                existing.AuthorStaffId = el.TryGetProperty("authorStaffId", out var aId) ? aId.GetString() ?? "" : existing.AuthorStaffId;
                existing.AuthorName = el.TryGetProperty("authorName", out var aName) ? aName.GetString() ?? "Staff" : existing.AuthorName;
                existing.Category = el.TryGetProperty("category", out var cat) ? cat.GetString() ?? "GENERAL" : existing.Category;
                existing.Priority = el.TryGetProperty("priority", out var pri) ? pri.GetString() ?? "NORMAL" : existing.Priority;
                existing.IsPinned = el.TryGetProperty("isPinned", out var pin) && pin.ValueKind == JsonValueKind.True;
                existing.Message = el.TryGetProperty("message", out var msg) ? msg.GetString() ?? "" : existing.Message;
                existing.RoomNumber = el.TryGetProperty("roomNumber", out var rn) && rn.ValueKind == JsonValueKind.String ? rn.GetString() : null;
                existing.ReservationId = el.TryGetProperty("reservationId", out var resId) && resId.ValueKind == JsonValueKind.String ? resId.GetString() : null;
                if (el.TryGetProperty("businessDate", out var bd) && DateTime.TryParse(bd.GetString(), out var bdd)) existing.BusinessDate = bdd.Date;
                existing.AcknowledgedByStaffId = el.TryGetProperty("acknowledgedByStaffId", out var abId) && abId.ValueKind == JsonValueKind.String ? abId.GetString() : null;
                existing.AcknowledgedByName = el.TryGetProperty("acknowledgedByName", out var abn) && abn.ValueKind == JsonValueKind.String ? abn.GetString() : null;
                if (el.TryGetProperty("acknowledgedAt", out var aa) && aa.ValueKind == JsonValueKind.String && DateTime.TryParse(aa.GetString(), out var aad)) existing.AcknowledgedAt = aad.ToUniversalTime();
                existing.ResolvedByStaffId = el.TryGetProperty("resolvedByStaffId", out var rbId) && rbId.ValueKind == JsonValueKind.String ? rbId.GetString() : null;
                existing.ResolvedByName = el.TryGetProperty("resolvedByName", out var rbn) && rbn.ValueKind == JsonValueKind.String ? rbn.GetString() : null;
                if (el.TryGetProperty("resolvedAt", out var rsv) && rsv.ValueKind == JsonValueKind.String && DateTime.TryParse(rsv.GetString(), out var rsvd)) existing.ResolvedAt = rsvd.ToUniversalTime();
                existing.OperationId = el.TryGetProperty("operationId", out var op) && op.ValueKind == JsonValueKind.String ? op.GetString() : null;
                if (el.TryGetProperty("version", out var v) && v.ValueKind == JsonValueKind.Number) existing.Version = v.GetInt32();
                existing.UpdatedAt = DateTime.UtcNow;
                existing.IsDirty = false;
            }
        }

        if (root.TryGetProperty("lostAndFoundItems", out var lfEl) && lfEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in lfEl.EnumerateArray())
            {
                var id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(id)) continue;
                var existing = await dbContext.LostAndFoundItems.FirstOrDefaultAsync(l => l.Id == id, stoppingToken);
                if (existing != null && existing.IsDirty) continue;
                if (existing == null)
                {
                    existing = new LocalLostAndFoundItem { Id = id, PropertyId = propertyId };
                    dbContext.LostAndFoundItems.Add(existing);
                }
                existing.OrganizationId = el.TryGetProperty("organizationId", out var oId) && oId.ValueKind == JsonValueKind.String ? oId.GetString() ?? "" : existing.OrganizationId;
                existing.ReferenceCode = el.TryGetProperty("referenceCode", out var rc) && rc.ValueKind == JsonValueKind.String ? rc.GetString() ?? "" : existing.ReferenceCode;
                existing.ItemName = el.TryGetProperty("itemName", out var nm) && nm.ValueKind == JsonValueKind.String ? nm.GetString() ?? "" : existing.ItemName;
                existing.Category = el.TryGetProperty("category", out var cat) && cat.ValueKind == JsonValueKind.String ? cat.GetString() ?? "OTHER" : existing.Category;
                existing.Description = el.TryGetProperty("description", out var desc) && desc.ValueKind == JsonValueKind.String ? desc.GetString() : null;
                existing.PhotoUrl = el.TryGetProperty("photoUrl", out var pu) && pu.ValueKind == JsonValueKind.String ? pu.GetString() : null;
                existing.FoundLocation = el.TryGetProperty("foundLocation", out var fl) && fl.ValueKind == JsonValueKind.String ? fl.GetString() ?? "" : existing.FoundLocation;
                existing.RoomNumber = el.TryGetProperty("roomNumber", out var rn) && rn.ValueKind == JsonValueKind.String ? rn.GetString() : null;
                existing.FoundByStaffId = el.TryGetProperty("foundByStaffId", out var fbId) && fbId.ValueKind == JsonValueKind.String ? fbId.GetString() ?? "" : existing.FoundByStaffId;
                existing.FoundByName = el.TryGetProperty("foundByName", out var fbn) && fbn.ValueKind == JsonValueKind.String ? fbn.GetString() ?? "Staff" : existing.FoundByName;
                if (el.TryGetProperty("foundAt", out var fa) && fa.ValueKind == JsonValueKind.String && DateTime.TryParse(fa.GetString(), out var fad)) existing.FoundAt = fad.ToUniversalTime();
                existing.StorageLocation = el.TryGetProperty("storageLocation", out var sl) && sl.ValueKind == JsonValueKind.String ? sl.GetString() : null;
                existing.Status = el.TryGetProperty("status", out var st) && st.ValueKind == JsonValueKind.String ? st.GetString() ?? "FOUND" : existing.Status;
                existing.GuestName = el.TryGetProperty("guestName", out var gn) && gn.ValueKind == JsonValueKind.String ? gn.GetString() : null;
                existing.GuestPhone = el.TryGetProperty("guestPhone", out var gp) && gp.ValueKind == JsonValueKind.String ? gp.GetString() : null;
                existing.ReservationId = el.TryGetProperty("reservationId", out var resId) && resId.ValueKind == JsonValueKind.String ? resId.GetString() : null;
                existing.ReturnedToName = el.TryGetProperty("returnedToName", out var rtn) && rtn.ValueKind == JsonValueKind.String ? rtn.GetString() : null;
                existing.ReturnedToPhone = el.TryGetProperty("returnedToPhone", out var rtp) && rtp.ValueKind == JsonValueKind.String ? rtp.GetString() : null;
                existing.ReturnedIdType = el.TryGetProperty("returnedIdType", out var rti) && rti.ValueKind == JsonValueKind.String ? rti.GetString() : null;
                existing.ReturnedNotes = el.TryGetProperty("returnedNotes", out var rtnt) && rtnt.ValueKind == JsonValueKind.String ? rtnt.GetString() : null;
                existing.ReturnedByStaffId = el.TryGetProperty("returnedByStaffId", out var rbId) && rbId.ValueKind == JsonValueKind.String ? rbId.GetString() : null;
                existing.ReturnedByName = el.TryGetProperty("returnedByName", out var rbn) && rbn.ValueKind == JsonValueKind.String ? rbn.GetString() : null;
                if (el.TryGetProperty("returnedAt", out var ra) && ra.ValueKind == JsonValueKind.String && DateTime.TryParse(ra.GetString(), out var rad)) existing.ReturnedAt = rad.ToUniversalTime();
                existing.DisposedReason = el.TryGetProperty("disposedReason", out var dr) && dr.ValueKind == JsonValueKind.String ? dr.GetString() : null;
                if (el.TryGetProperty("disposedAt", out var da) && da.ValueKind == JsonValueKind.String && DateTime.TryParse(da.GetString(), out var dad)) existing.DisposedAt = dad.ToUniversalTime();
                existing.OperationId = el.TryGetProperty("operationId", out var op) && op.ValueKind == JsonValueKind.String ? op.GetString() : null;
                if (el.TryGetProperty("version", out var v) && v.ValueKind == JsonValueKind.Number) existing.Version = v.GetInt32();
                existing.UpdatedAt = DateTime.UtcNow;
                existing.IsDirty = false;
            }
        }

        await dbContext.SaveChangesAsync(stoppingToken);
    }

    private async Task ApplyOfflineBookingNotificationsAsync(
        LocalDbContext dbContext,
        JsonElement root,
        string propertyId,
        CancellationToken stoppingToken)
    {
        if (!root.TryGetProperty("onlineBookingNotifications", out var incoming) || incoming.ValueKind != JsonValueKind.Array)
            return;

        await OfflineNotificationStore.Gate.WaitAsync(stoppingToken);
        try
        {

        var metadata = await dbContext.SyncMetadata.FirstOrDefaultAsync(m => m.Id == "singleton", stoppingToken);
        if (metadata == null)
        {
            metadata = new LodgeCore.Desktop.Data.Entities.LocalSyncMetadata { Id = "singleton", SchemaVersion = "1.0" };
            dbContext.SyncMetadata.Add(metadata);
        }

        List<LodgeCore.Desktop.Data.Entities.LocalOfflineNotification> cached;
        try
        {
            cached = JsonSerializer.Deserialize<List<LodgeCore.Desktop.Data.Entities.LocalOfflineNotification>>(metadata.OfflineNotificationsJson ?? "[]")
                ?? new List<LodgeCore.Desktop.Data.Entities.LocalOfflineNotification>();
        }
        catch
        {
            cached = new List<LodgeCore.Desktop.Data.Entities.LocalOfflineNotification>();
        }

        foreach (var item in incoming.EnumerateArray())
        {
            var id = item.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(id) || cached.Any(n => n.Id == id)) continue;

            var metadataEl = item.TryGetProperty("metadata", out var notificationMetadata)
                ? notificationMetadata
                : default;
            var notificationType = metadataEl.ValueKind == JsonValueKind.Object && metadataEl.TryGetProperty("notificationType", out var typeEl)
                ? typeEl.GetString() ?? string.Empty
                : string.Empty;
            var createdAt = item.TryGetProperty("createdAt", out var createdEl) && DateTime.TryParse(createdEl.GetString(), out var parsedCreatedAt)
                ? parsedCreatedAt
                : DateTime.UtcNow;

            cached.Add(new LodgeCore.Desktop.Data.Entities.LocalOfflineNotification
            {
                Id = id,
                PropertyId = item.TryGetProperty("propertyId", out var propertyEl) ? propertyEl.GetString() ?? propertyId : propertyId,
                NotificationType = notificationType,
                Subject = item.TryGetProperty("subject", out var subjectEl) ? subjectEl.GetString() ?? "Online booking update" : "Online booking update",
                Body = item.TryGetProperty("body", out var bodyEl) ? bodyEl.GetString() ?? string.Empty : string.Empty,
                Category = item.TryGetProperty("category", out var categoryEl) ? categoryEl.GetString() ?? string.Empty : string.Empty,
                Priority = item.TryGetProperty("priority", out var priorityEl) ? priorityEl.GetString() ?? string.Empty : string.Empty,
                MetadataJson = metadataEl.ValueKind == JsonValueKind.Object ? metadataEl.GetRawText() : "{}",
                CreatedAt = createdAt,
            });
        }

        // Keep the local cache bounded while retaining every unacknowledged alert.
        metadata.OfflineNotificationsJson = JsonSerializer.Serialize(
            cached.Where(n => !n.Acknowledged || n.CreatedAt >= DateTime.UtcNow.AddDays(-7)).OrderBy(n => n.CreatedAt).TakeLast(200).ToList());
        // Persist the notification merge while holding the same gate used by
        // acknowledgement. This prevents a stale sync snapshot from winning
        // over a user acknowledgement.
        await dbContext.SaveChangesAsync(stoppingToken);
        }
        finally
        {
            OfflineNotificationStore.Gate.Release();
        }
    }

    private async Task PushSpaOutboxAsync(CancellationToken stoppingToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        if (!await HasUsableLocalLicenseAsync(dbContext, stoppingToken))
        {
            return;
        }

        var pending = await dbContext.OutboxEvents
            .Where(e =>
                (e.AggregateType == "SPA" ||
                 (e.AggregateType == "SUPPORT" && e.EventType == "SUPPORT_SYNC_ERROR" && e.IdempotencyKey.StartsWith("SUPPORT_SYNC_ERROR:SPA:"))) &&
                (e.Status == "PENDING" || e.Status == "FAILED"))
            .OrderBy(e => e.CreatedAt)
            .Take(5)
            .ToListAsync(stoppingToken);

        if (!pending.Any()) return;

        var identity = await GetSyncIdentityAsync(stoppingToken);
        var token = await GetActiveTokenAsync();
        if (identity == null || string.IsNullOrEmpty(token))
        {
            await QueueSpaSyncSupportTicketAsync(
                dbContext,
                identity,
                pending,
                "No device credential token available; Spa synchronization could not start.",
                stoppingToken);
            return;
        }

        foreach (var evt in pending)
        {
            evt.Status = "PROCESSING";
            evt.AttemptCount++;
            evt.LastAttemptAt = DateTime.UtcNow;
            evt.LastError = null;
        }
        await dbContext.SaveChangesAsync(stoppingToken);

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "sync/push/spa");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Headers.Add("Idempotency-Key", $"spa_batch_{Guid.NewGuid()}");
            request.Content = JsonContent.Create(new
            {
                propertyId = identity.PropertyId,
                deviceId = identity.DeviceId,
                events = pending.Select(e => new
                {
                    id = e.Id,
                    eventId = e.Id,
                    operationId = e.IdempotencyKey,
                    eventType = e.EventType,
                    aggregateId = e.AggregateId,
                    operatorId = e.OperatorId,
                    payloadJson = e.PayloadJson
                }).ToList()
            });

            using var requestTimeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            requestTimeout.CancelAfter(TimeSpan.FromSeconds(90));
            var response = await _httpClient.SendAsync(request, requestTimeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                var statusError = $"HTTP {(int)response.StatusCode}";
                foreach (var evt in pending)
                {
                    evt.Status = evt.AttemptCount >= 5 ? "DEAD_LETTER" : "FAILED";
                    evt.LastError = statusError;
                    evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Min(300, 15 * evt.AttemptCount));
                }
                await dbContext.SaveChangesAsync(stoppingToken);
                var escalated = pending.Where(e => e.Status == "DEAD_LETTER").ToList();
                if (escalated.Count > 0)
                {
                    await QueueSpaSyncSupportTicketAsync(dbContext, identity, escalated, statusError, stoppingToken);
                }
                return;
            }

            var rawBody = await response.Content.ReadAsStringAsync(stoppingToken);
            using var doc = JsonDocument.Parse(rawBody);
            var ticketCandidates = new List<LocalOutboxEvent>();
            if (doc.RootElement.TryGetProperty("results", out var resultsEl) && resultsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var res in resultsEl.EnumerateArray())
                {
                    var eventId = res.TryGetProperty("eventId", out var eid) ? eid.GetString() : null;
                    var status = res.TryGetProperty("status", out var st) ? st.GetString() : "FAILED";
                    var err = res.TryGetProperty("error", out var er) ? er.GetString() : null;
                    var evt = pending.FirstOrDefault(e => e.Id == eventId);
                    if (evt == null) continue;

                    if (status == "APPLIED")
                    {
                        evt.Status = "SYNCED";
                        evt.SyncedAt = DateTime.UtcNow;
                        evt.LastError = null;
                        evt.NextAttemptAt = null;
                    }
                    else if (status == "CONFLICT")
                    {
                        evt.Status = "CONFLICT";
                        evt.LastError = err;
                        evt.NextAttemptAt = null;
                        ticketCandidates.Add(evt);
                    }
                    else
                    {
                        evt.Status = evt.AttemptCount >= 5 ? "DEAD_LETTER" : "FAILED";
                        evt.LastError = err;
                        evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Min(300, 15 * evt.AttemptCount));
                        if (evt.Status == "DEAD_LETTER")
                        {
                            ticketCandidates.Add(evt);
                        }
                    }
                }
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            if (ticketCandidates.Count > 0)
            {
                await QueueSpaSyncSupportTicketAsync(
                    dbContext,
                    identity,
                    ticketCandidates,
                    "One or more Spa offline sync events encountered a conflict or exceeded maximum retries.",
                    stoppingToken);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "[PUSH-SPA] Network or serialization failure while syncing Spa outbox.");
            foreach (var evt in pending)
            {
                evt.Status = evt.AttemptCount >= 5 ? "DEAD_LETTER" : "FAILED";
                evt.LastError = ex.Message;
                evt.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Min(300, 30 * evt.AttemptCount));
            }
            await dbContext.SaveChangesAsync(stoppingToken);
            var escalated = pending.Where(e => e.Status == "DEAD_LETTER").ToList();
            if (escalated.Count > 0)
            {
                await QueueSpaSyncSupportTicketAsync(dbContext, identity, escalated, ex.Message, stoppingToken);
            }
        }
    }

    private static async Task QueueSpaSyncSupportTicketAsync(
        LocalDbContext dbContext,
        SyncIdentity? identity,
        IEnumerable<LocalOutboxEvent> failedEvents,
        string error,
        CancellationToken stoppingToken)
    {
        if (identity == null) return;
        var events = failedEvents
            .Where(evt => evt.EventType != "SUPPORT_SYNC_ERROR")
            .Take(20)
            .ToList();
        if (events.Count == 0) return;

        var detailedError = string.Join(
            "\n",
            new[] { error }
                .Concat(events.Select(evt => evt.LastError).Where(message => !string.IsNullOrWhiteSpace(message)))
                .Distinct());

        var seed = $"{identity.PropertyId}|{identity.TerminalId ?? identity.DeviceId}|SPA|{string.Join(',', events.Select(evt => evt.Id).OrderBy(id => id, StringComparer.Ordinal))}";
        var digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(seed))).ToLowerInvariant();
        var idempotencyKey = $"SUPPORT_SYNC_ERROR:SPA:{digest}";
        if (await dbContext.OutboxEvents.AnyAsync(evt => evt.IdempotencyKey == idempotencyKey, stoppingToken)) return;

        var first = events[0];
        dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            IdempotencyKey = idempotencyKey,
            PropertyId = identity.PropertyId,
            DeviceId = identity.TerminalId ?? identity.DeviceId,
            OperatorId = first.OperatorId,
            AggregateType = "SUPPORT",
            AggregateId = identity.PropertyId,
            EventType = "SUPPORT_SYNC_ERROR",
            PayloadJson = JsonSerializer.Serialize(new
            {
                failedEventType = first.EventType,
                failedAggregateType = first.AggregateType,
                failedAggregateId = first.AggregateId,
                error = detailedError.Length > 4000 ? detailedError[..4000] : detailedError,
                attemptCount = first.AttemptCount,
                occurredAt = first.CreatedAt,
                eventCount = events.Count,
                eventIds = events.Select(evt => evt.Id).ToArray(),
            }),
            Status = "PENDING",
            CreatedAt = DateTime.UtcNow,
        });
        await dbContext.SaveChangesAsync(stoppingToken);
    }
}
