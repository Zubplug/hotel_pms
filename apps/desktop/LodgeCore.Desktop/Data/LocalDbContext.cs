using Microsoft.EntityFrameworkCore;
using LodgeCore.Desktop.Data.Entities;
using LodgeCore.Desktop.Services;

namespace LodgeCore.Desktop.Data;

public class LocalDbContext : DbContext
{
    private static readonly object SyncEventSequenceLock = new();
    public DbSet<LocalReservation> Reservations { get; set; } = null!;
    public DbSet<LocalReservationParty> ReservationParties { get; set; } = null!;
    public DbSet<LocalReservationRoom> ReservationRooms { get; set; } = null!;
    public DbSet<LocalGuest> Guests { get; set; } = null!;
    public DbSet<LocalCorporateAccount> CorporateAccounts { get; set; } = null!;
    public DbSet<LocalRatePlan> RatePlans { get; set; } = null!;
    public DbSet<LocalRate> Rates { get; set; } = null!;
    public DbSet<LocalCityLedgerEntry> CityLedgerEntries { get; set; } = null!;
    public DbSet<LocalCityLedgerAllocation> CityLedgerAllocations { get; set; } = null!;
    public DbSet<LocalFolio> Folios { get; set; } = null!;
    public DbSet<LocalEventInvoice> EventInvoices { get; set; } = null!;
    public DbSet<LocalEventScheduleItem> EventScheduleItems { get; set; } = null!;
    public DbSet<LocalEventHall> EventHalls { get; set; } = null!;
    public DbSet<LocalSyncEvent> SyncEvents { get; set; } = null!;
    public DbSet<LocalOutboxEvent> OutboxEvents { get; set; } = null!;
    public DbSet<LocalHousekeepingTask> HousekeepingTasks { get; set; } = null!;
    public DbSet<LocalMaintenanceTicket> MaintenanceTickets { get; set; } = null!;
    public DbSet<LocalLockCredential> LockCredentials { get; set; } = null!;
    public DbSet<LocalLockOperation> LockOperations { get; set; } = null!;
    public DbSet<LocalRoom> Rooms { get; set; } = null!;
    public DbSet<LocalRoomType> RoomTypes { get; set; } = null!;
    public DbSet<LocalProperty> Properties { get; set; } = null!;
    public DbSet<LocalRefundRequest> RefundRequests { get; set; } = null!;
    public DbSet<LocalRoomBlock> RoomBlocks { get; set; } = null!;
    public DbSet<LocalGuestServiceRequest> GuestServiceRequests { get; set; } = null!;
    public DbSet<LocalFrontdeskShiftLog> FrontdeskShiftLogs { get; set; } = null!;
    public DbSet<LocalLostAndFoundItem> LostAndFoundItems { get; set; } = null!;

    public DbSet<LocalPosOutlet> PosOutlets { get; set; } = null!;
    public DbSet<LocalProductCategory> ProductCategories { get; set; } = null!;
    public DbSet<LocalPosProduct> PosProducts { get; set; } = null!;
    public DbSet<LocalStockItem> StockItems { get; set; } = null!;
    public DbSet<LocalRecipeIngredient> RecipeIngredients { get; set; } = null!;
    public DbSet<LocalPosSession> PosSessions { get; set; } = null!;
    public DbSet<LocalFrontdeskSession> FrontdeskSessions { get; set; } = null!;
    public DbSet<LocalPosOrder> PosOrders { get; set; } = null!;
    public DbSet<LocalPosOrderItem> PosOrderItems { get; set; } = null!;
    public DbSet<LocalPosPayment> PosPayments { get; set; } = null!;
    public DbSet<LocalStaff> Staff { get; set; } = null!;
    public DbSet<LocalLoginAttempt> LoginAttempts { get; set; } = null!;
    public DbSet<LocalStockTransaction> StockTransactions { get; set; } = null!;
    public DbSet<LocalPosOperatorSession> PosOperatorSessions { get; set; } = null!;
    public DbSet<LocalPosTerminal> PosTerminals { get; set; } = null!;
    public DbSet<LocalOperatorContext> OperatorContexts { get; set; } = null!;
    public DbSet<LocalPosAuthorizationAudit> PosAuthorizationAudits { get; set; } = null!;
    public DbSet<LocalPosFloorPlan> PosFloorPlans { get; set; } = null!;
    public DbSet<LocalPosTable> PosTables { get; set; } = null!;
    public DbSet<LocalPosCheck> PosChecks { get; set; } = null!;
    public DbSet<LocalPosKot> PosKots { get; set; } = null!;
    public DbSet<LocalPosProductModifier> PosProductModifiers { get; set; } = null!;
    public DbSet<LocalPosOrderItemModifier> PosOrderItemModifiers { get; set; } = null!;
    public DbSet<LocalPosCashMovement> PosCashMovements { get; set; } = null!;
    public DbSet<LocalCashAccount> CashAccounts { get; set; } = null!;
    public DbSet<LocalPosSettlement> PosSettlements { get; set; } = null!;
    public DbSet<LocalPosVoid> PosVoids { get; set; } = null!;
    public DbSet<LocalPosVoidPrintJob> PosVoidPrintJobs { get; set; } = null!;
    public DbSet<LocalPosReceiptAudit> PosReceiptAudits { get; set; } = null!;
    public DbSet<LocalPosDiscount> PosDiscounts { get; set; } = null!;
    public DbSet<LocalKeycardAudit> KeycardAudits { get; set; } = null!;
    public DbSet<LocalHardwareAuditLog> HardwareAuditLogs { get; set; } = null!;
    public DbSet<LocalPrinterConfig> PrinterConfigs { get; set; } = null!;
    public DbSet<LocalSyncMetadata> SyncMetadata { get; set; } = null!;
    public DbSet<LocalGuestSyncCheckpoint> GuestSyncCheckpoints { get; set; } = null!;
    public DbSet<LocalPosProductionBatch> PosProductionBatches { get; set; } = null!;
    public DbSet<LocalPosProductionBatchItem> PosProductionBatchItems { get; set; } = null!;

    public DbSet<LocalLaundryItem> LaundryItems { get; set; } = null!;
    public DbSet<LocalLaundryOrder> LaundryOrders { get; set; } = null!;
    public DbSet<LocalLaundryOrderItem> LaundryOrderItems { get; set; } = null!;
    public DbSet<LocalLaundryOrderStatusHistory> LaundryOrderStatusHistory { get; set; } = null!;
    public DbSet<LocalOverrideAudit> OverrideAudits { get; set; } = null!;
    public DbSet<LocalBreakfastRedemption> BreakfastRedemptions { get; set; } = null!;
    public DbSet<LocalBreakfastEligibilitySnapshot> BreakfastEligibilitySnapshots { get; set; } = null!;
    public DbSet<LocalPoolEntry> PoolEntries { get; set; } = null!;
    public DbSet<LocalCommerceInboundOrder> CommerceInboundOrders { get; set; } = null!;
    public DbSet<LocalSyncIncident> SyncIncidents { get; set; } = null!;

    private readonly DbContextOptions<LocalDbContext> _contextOptions;

    public LocalDbContext(DbContextOptions<LocalDbContext> options) : base(options)
    {
        _contextOptions = options;
    }

    /// <summary>
    /// A few legacy callers create SyncEvents directly instead of going through
    /// LocalRepository.AppendSyncEvent. SQLite rejects those rows because their
    /// default sequence is zero (and several events can be created in one save).
    /// Allocate missing sequences immediately before persistence so every event
    /// has a unique, monotonic cursor per terminal.
    /// </summary>
    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        AllocateMissingSyncEventSequences();
        var pending = CapturePendingChangeSummary();
        try
        {
            return base.SaveChanges(acceptAllChangesOnSuccess);
        }
        catch (Exception ex)
        {
            if (!HasOnlySyncIncidentChanges()) PersistSyncIncidentBestEffort(pending, ex);
            throw;
        }
    }

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        AllocateMissingSyncEventSequences();
        var pending = CapturePendingChangeSummary();
        try
        {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }
        catch (Exception ex)
        {
            if (!HasOnlySyncIncidentChanges())
                await PersistSyncIncidentBestEffortAsync(pending, ex, cancellationToken);
            throw;
        }
    }

    private bool HasOnlySyncIncidentChanges()
    {
        var changedTypes = ChangeTracker.Entries()
            .Where(entry => entry.State is EntityState.Added or EntityState.Modified or EntityState.Deleted)
            .Select(entry => entry.Metadata.ClrType)
            .Distinct()
            .ToList();
        return changedTypes.Count > 0 && changedTypes.All(type => type == typeof(LocalSyncIncident));
    }

    private sealed record PendingChangeSummary(
        string Channel,
        string EntityTypes,
        string? AggregateType,
        string? AggregateId,
        string? OperationType,
        string? PropertyId,
        string? DeviceId,
        string? OperatorId);

    private PendingChangeSummary CapturePendingChangeSummary()
    {
        var entries = ChangeTracker.Entries()
            .Where(entry => entry.State is EntityState.Added or EntityState.Modified or EntityState.Deleted)
            .ToList();
        var names = entries.Select(entry => entry.Metadata.ClrType.Name).Distinct().ToArray();
        var outbox = entries.Select(entry => entry.Entity).OfType<LocalOutboxEvent>().FirstOrDefault();
        var sync = entries.Select(entry => entry.Entity).OfType<LocalSyncEvent>().FirstOrDefault();
        var first = entries.FirstOrDefault()?.Entity;

        string? ReadString(object? entity, params string[] propertyNames)
        {
            if (entity == null) return null;
            foreach (var propertyName in propertyNames)
            {
                var property = entity.GetType().GetProperty(propertyName);
                var value = property?.GetValue(entity)?.ToString();
                if (!string.IsNullOrWhiteSpace(value)) return value;
            }
            return null;
        }

        var channel = sync != null ? "POS" : outbox != null ? "FRONTDESK" : "UNKNOWN";
        var propertyId = outbox?.PropertyId
            ?? entries.Select(entry => ReadString(entry.Entity, "PropertyId"))
                .FirstOrDefault(value => !string.IsNullOrWhiteSpace(value));
        return new PendingChangeSummary(
            channel,
            string.Join(',', names),
            sync?.EntityType ?? outbox?.AggregateType ?? ReadString(first, "EntityType", "AggregateType"),
            sync?.EntityId ?? outbox?.AggregateId ?? ReadString(first, "EntityId", "AggregateId", "Id"),
            sync?.OperationType ?? outbox?.EventType ?? ReadString(first, "OperationType", "EventType"),
            propertyId,
            sync?.TerminalId ?? outbox?.DeviceId,
            sync?.OperatorId ?? outbox?.OperatorId);
    }

    private void PersistSyncIncidentBestEffort(PendingChangeSummary summary, Exception exception)
        => PersistSyncIncidentBestEffortAsync(summary, exception, CancellationToken.None).GetAwaiter().GetResult();

    private async Task PersistSyncIncidentBestEffortAsync(PendingChangeSummary summary, Exception exception, CancellationToken cancellationToken)
    {
        try
        {
            await using var incidentContext = new LocalDbContext(_contextOptions);
            var message = exception.GetBaseException().Message;
            incidentContext.SyncIncidents.Add(new LocalSyncIncident
            {
                Channel = summary.Channel,
                PropertyId = summary.PropertyId ?? string.Empty,
                DeviceId = summary.DeviceId,
                OperatorId = summary.OperatorId,
                AggregateType = summary.AggregateType,
                AggregateId = summary.AggregateId,
                OperationType = summary.OperationType,
                ErrorMessage = message.Length > 4000 ? message[..4000] : message,
                EntityTypes = summary.EntityTypes,
                OccurredAt = DateTime.UtcNow,
                CreatedAt = DateTime.UtcNow,
            });
            await incidentContext.Database.ExecuteSqlRawAsync(
                "CREATE TABLE IF NOT EXISTS SyncIncidents (Id TEXT PRIMARY KEY, Channel TEXT NOT NULL, PropertyId TEXT NOT NULL, DeviceId TEXT NULL, OperatorId TEXT NULL, AggregateType TEXT NULL, AggregateId TEXT NULL, OperationType TEXT NULL, ErrorType TEXT NOT NULL, ErrorMessage TEXT NOT NULL, EntityTypes TEXT NULL, IdempotencyKey TEXT NULL, OccurredAt TEXT NOT NULL, CreatedAt TEXT NOT NULL, Status TEXT NOT NULL)",
                cancellationToken);
            await incidentContext.SaveChangesAsync(cancellationToken);
        }
        catch
        {
            // Diagnostics must never mask the original local operation error.
        }
    }

    private void AllocateMissingSyncEventSequences()
    {
        lock (SyncEventSequenceLock)
        {
            var added = ChangeTracker.Entries<LocalSyncEvent>()
                .Where(entry => entry.State == EntityState.Added)
                .Select(entry => entry.Entity)
                .ToList();

            foreach (var group in added.GroupBy(evt => evt.TerminalId ?? string.Empty))
            {
                var next = SyncEvents
                    .Where(evt => evt.TerminalId == group.Key)
                    .Select(evt => (long?)evt.SequenceNumber)
                    .Max() ?? 0;

                next = Math.Max(next, group
                    .Where(evt => evt.SequenceNumber > 0)
                    .Select(evt => evt.SequenceNumber)
                    .DefaultIfEmpty(0)
                    .Max());

                foreach (var evt in group.Where(evt => evt.SequenceNumber <= 0))
                    evt.SequenceNumber = ++next;
            }
        }
    }

    public async Task ApplyMigrationsSafelyAsync()
    {
        var dbPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LodgeCoreOffline.db");
        
        if (System.IO.File.Exists(dbPath))
        {
            var timestamp = DateTime.UtcNow.ToString("yyyy-MM-dd-HHmmss");
            var backupPath = $"{dbPath}.backup-{timestamp}";
            
            // Ensure connection is closed before backing up/migrating
            await Database.CloseConnectionAsync();
            System.IO.File.Copy(dbPath, backupPath, true);

            try
            {
                await Database.MigrateAsync();
            }
            catch (Exception ex)
            {
                await Database.CloseConnectionAsync();
                System.IO.File.Copy(backupPath, dbPath, true);
                throw new Exception($"Database migration failed. Rolled back safely to {backupPath}.", ex);
            }
        }
        else
        {
            await Database.MigrateAsync();
        }
    }

    public async Task ApplyNoShowSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE Reservations ADD COLUMN LateArrivalExpected INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE Reservations ADD COLUMN LateArrivalNotes TEXT",
            "ALTER TABLE Reservations ADD COLUMN LateArrivalAt TEXT",
            "ALTER TABLE Reservations ADD COLUMN LateArrivalBy TEXT",
            "ALTER TABLE Reservations ADD COLUMN NoShowAssessedAt TEXT",
            "ALTER TABLE Reservations ADD COLUMN NoShowChargeAmount TEXT",
            "ALTER TABLE Reservations ADD COLUMN NoShowRefundableAmount TEXT",
            "ALTER TABLE Reservations ADD COLUMN ReinstatedAt TEXT",
            "ALTER TABLE Reservations ADD COLUMN ReinstatedBy TEXT",
            "ALTER TABLE Reservations ADD COLUMN ReinstatementReason TEXT",
            "ALTER TABLE Reservations ADD COLUMN ReferralToken TEXT",
            "ALTER TABLE Guests ADD COLUMN PropertyId TEXT NOT NULL DEFAULT ''"
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    /// <summary>
    /// Adds guest profile columns introduced after the original desktop
    /// database was created. EnsureCreated does not alter existing SQLite
    /// tables, so this must run during startup for upgraded terminals.
    /// </summary>
    public async Task ApplyGuestProfileSchemaAsync()
    {
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Guests ADD COLUMN Gender TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex)
            when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }

        // EnsureCreated does not add columns to an existing desktop database.
        // Older terminals may therefore have SyncMetadata without the guest
        // cursor column used by incremental guest sync.
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE SyncMetadata ADD COLUMN LastGuestSyncCursor TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex)
            when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    /// <summary>
    /// Adds payer-led party storage to existing terminals without recreating
    /// the SQLite database. New installations receive the same shape through
    /// EnsureCreated and this method remains idempotent.
    /// </summary>
    public async Task ApplyReservationPartySchemaAsync()
    {
        await Database.ExecuteSqlRawAsync("CREATE TABLE IF NOT EXISTS ReservationParties (Id TEXT PRIMARY KEY, PropertyId TEXT NOT NULL, Reference TEXT NOT NULL, PayerGuestId TEXT NOT NULL, PayerReservationId TEXT NULL, BillingMode TEXT NOT NULL DEFAULT 'LEAD_PAYER', Status TEXT NOT NULL DEFAULT 'OPEN', CreatedBy TEXT NULL, CreatedAt TEXT NOT NULL, UpdatedAt TEXT NOT NULL);");
        await Database.ExecuteSqlRawAsync("CREATE UNIQUE INDEX IF NOT EXISTS IX_ReservationParties_PropertyId_Reference ON ReservationParties(PropertyId, Reference);");
        await Database.ExecuteSqlRawAsync("CREATE INDEX IF NOT EXISTS IX_ReservationParties_PropertyId_PayerReservationId ON ReservationParties(PropertyId, PayerReservationId);");

        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Reservations ADD COLUMN PartyId TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Reservations ADD COLUMN PartyRole TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        await Database.ExecuteSqlRawAsync("CREATE INDEX IF NOT EXISTS IX_Reservations_PartyId ON Reservations(PartyId);");
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Folios ADD COLUMN BillingFolioId TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyGuestSyncCheckpointSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS GuestSyncCheckpoints (
                PropertyId TEXT PRIMARY KEY,
                Cursor TEXT NULL,
                UpdatedAt TEXT NOT NULL
            );
            """);
    }

    /// <summary>
    /// Adds retry scheduling to the immutable sync-event queue for terminals
    /// created before retry backoff was introduced. New databases receive the
    /// column from the EF model; upgraded terminals need the additive change.
    /// </summary>
    public async Task ApplySyncEventSchemaAsync()
    {
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE SyncEvents ADD COLUMN NextAttemptAt TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex)
            when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplySyncIncidentSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS SyncIncidents (
                Id TEXT PRIMARY KEY,
                Channel TEXT NOT NULL,
                PropertyId TEXT NOT NULL,
                DeviceId TEXT NULL,
                OperatorId TEXT NULL,
                AggregateType TEXT NULL,
                AggregateId TEXT NULL,
                OperationType TEXT NULL,
                ErrorType TEXT NOT NULL,
                ErrorMessage TEXT NOT NULL,
                EntityTypes TEXT NULL,
                IdempotencyKey TEXT NULL,
                OccurredAt TEXT NOT NULL,
                CreatedAt TEXT NOT NULL,
                Status TEXT NOT NULL DEFAULT 'PENDING'
            );
            CREATE INDEX IF NOT EXISTS IX_SyncIncidents_Status_Channel ON SyncIncidents(Status, Channel);
            """);
    }

    public async Task ApplyReachRoomTypeSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE RoomTypes ADD COLUMN ReferralEnabled INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE RoomTypes ADD COLUMN ReferralCommissionMode TEXT NOT NULL DEFAULT 'PERCENT'",
            "ALTER TABLE RoomTypes ADD COLUMN ReferralCommissionValue TEXT NOT NULL DEFAULT '0'",
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex)
                when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    public async Task ApplyPosProductImageSchemaAsync()
    {
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE PosProducts ADD COLUMN ImageUrl TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex)
            when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyPosTaxPolicySchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE PosOutlets ADD COLUMN TaxMode TEXT NOT NULL DEFAULT 'INCLUSIVE'",
            "ALTER TABLE PosOutlets ADD COLUMN ServiceChargeRate TEXT NOT NULL DEFAULT '0'",
            "ALTER TABLE PosOutlets ADD COLUMN RoomServiceFee TEXT NOT NULL DEFAULT '0'",
            "ALTER TABLE PosProducts ADD COLUMN TaxTreatment TEXT NOT NULL DEFAULT 'STANDARD'",
            "ALTER TABLE PosOrders ADD COLUMN RoomServiceFee TEXT NOT NULL DEFAULT '0'",
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex)
                when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    public async Task ApplyEntitlementSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE PosTerminals ADD COLUMN EnabledModulesJson TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE PosTerminals ADD COLUMN EntitlementsJson TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE PosTerminals ADD COLUMN EntitlementsCapturedAt TEXT",
            "ALTER TABLE PosTerminals ADD COLUMN OnlineOrdersEnabled INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE PosTerminals ADD COLUMN OfflineLicenseGraceUntil TEXT",
            "ALTER TABLE PosTerminals ADD COLUMN LicenseMigrationGraceUntil TEXT"
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }

        await Database.ExecuteSqlRawAsync(
            "UPDATE PosTerminals SET LicenseMigrationGraceUntil = datetime('now', '+72 hours') " +
            "WHERE LicenseMigrationGraceUntil IS NULL " +
            "AND RegistrationState = 'REGISTERED' " +
            "AND RevokedAt IS NULL " +
            "AND RegisteredAt < '2026-12-01T00:00:00Z'"
        );
    }

    public async Task ApplyFinancialControlSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE Properties ADD COLUMN Address TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE Properties ADD COLUMN State TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE Properties ADD COLUMN Phone TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE Properties ADD COLUMN Email TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE Properties ADD COLUMN AuditStatus TEXT NOT NULL DEFAULT 'OPEN'",
            "ALTER TABLE Properties ADD COLUMN DepositApprovalThreshold TEXT NOT NULL DEFAULT '250000'",
            "ALTER TABLE Properties ADD COLUMN CreditAdjustmentApprovalThreshold TEXT NOT NULL DEFAULT '1'",
            "ALTER TABLE Properties ADD COLUMN RefundApprovalThreshold TEXT NOT NULL DEFAULT '1'",
            "ALTER TABLE Properties ADD COLUMN OfflineHighValueDepositPolicy TEXT NOT NULL DEFAULT 'ALLOW_WITH_APPROVAL'",
            "ALTER TABLE Properties ADD COLUMN NoShowCutoffTime TEXT NOT NULL DEFAULT '02:00'",
            "ALTER TABLE Properties ADD COLUMN NoShowGracePeriodMinutes INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE Properties ADD COLUMN NoShowChargeType TEXT NOT NULL DEFAULT 'FIRST_NIGHT'",
            "ALTER TABLE Properties ADD COLUMN NoShowChargeValue TEXT NOT NULL DEFAULT '0'",
            "ALTER TABLE Properties ADD COLUMN NoShowRefundableUnusedNights INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE Properties ADD COLUMN NoShowAllowReinstatement INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE Properties ADD COLUMN NoShowReinstatementRequiresApproval INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE PosSessions ADD COLUMN ControlStatus TEXT NOT NULL DEFAULT 'OPEN'",
            "ALTER TABLE PosSessions ADD COLUMN VarianceStatus TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN SubmittedAt TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN SubmittedBy TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN ReviewStartedAt TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN ReviewStartedBy TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN ApprovalDecision TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN ApprovalNotes TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN HandoverAt TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN DepositedAt TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN ControlStatus TEXT NOT NULL DEFAULT 'OPEN'",
            "ALTER TABLE FrontdeskSessions ADD COLUMN VarianceStatus TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN SubmittedAt TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN SubmittedBy TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN ReviewStartedAt TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN ReviewStartedBy TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN ApprovalDecision TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN ApprovalNotes TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN HandoverAt TEXT NULL",
            "ALTER TABLE FrontdeskSessions ADD COLUMN DepositedAt TEXT NULL"
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    public async Task ApplyGuestAccessSchemaAsync()
    {
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Properties ADD COLUMN KeyAccessMode TEXT NOT NULL DEFAULT 'HARDWARE_ENCODER'"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        await Database.ExecuteSqlRawAsync("UPDATE Properties SET KeyAccessMode = 'HARDWARE_ENCODER' WHERE KeyAccessMode IS NULL OR KeyAccessMode NOT IN ('HARDWARE_ENCODER', 'MANUAL_KEY')");
    }

    public async Task ApplyManagerOverrideSchemaAsync()
    {
        var sql = @"
            CREATE TABLE IF NOT EXISTS OverrideAudits (
                Id TEXT NOT NULL PRIMARY KEY,
                PropertyId TEXT NOT NULL,
                OperatorStaffId TEXT NOT NULL,
                ManagerStaffId TEXT NOT NULL,
                Action TEXT NOT NULL,
                EntityType TEXT NOT NULL,
                EntityId TEXT NOT NULL,
                Reason TEXT NULL,
                Amount TEXT NULL,
                Metadata TEXT NULL,
                CreatedAt TEXT NOT NULL,
                SyncStatus TEXT NOT NULL DEFAULT 'PENDING'
            );
        ";
        await Database.ExecuteSqlRawAsync(sql);
    }

    public async Task ApplyPosRoutingSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE PosKots ADD COLUMN ProductionStation TEXT NOT NULL DEFAULT 'KITCHEN'",
            "ALTER TABLE PosKots ADD COLUMN WaiterSlipPrintedAt TEXT NULL",
            "ALTER TABLE ProductCategories ADD COLUMN ProductionStation TEXT NOT NULL DEFAULT 'KITCHEN'",
            "ALTER TABLE PosProducts ADD COLUMN ProductionStation TEXT NULL"
            ,"ALTER TABLE PosProducts ADD COLUMN InventoryMode TEXT NOT NULL DEFAULT 'NON_STOCK'"
            ,"ALTER TABLE PosProducts ADD COLUMN StaffPricePercent TEXT NOT NULL DEFAULT '100'"
            ,"ALTER TABLE PosOutlets ADD COLUMN WarehouseId TEXT NULL"
            ,"ALTER TABLE PosOutlets ADD COLUMN BankingModel TEXT NULL"
            ,"ALTER TABLE Properties ADD COLUMN KitchenServiceOutletId TEXT NULL"
            ,"ALTER TABLE StockItems ADD COLUMN QuantityOnHand TEXT NOT NULL DEFAULT '0'"
            ,"ALTER TABLE StockItems ADD COLUMN ReorderLevel TEXT NULL"
            ,"ALTER TABLE StockItems ADD COLUMN IsActive INTEGER NOT NULL DEFAULT 1"
            ,"ALTER TABLE StockItems ADD COLUMN UpdatedAt TEXT NOT NULL DEFAULT '1970-01-01T00:00:00Z'"
            ,"ALTER TABLE StockItems ADD COLUMN PosProductId TEXT NULL"
            ,"ALTER TABLE StockItems ADD COLUMN WarehouseId TEXT NULL"
            ,"ALTER TABLE StockItems ADD COLUMN Sku TEXT NULL"
            ,"ALTER TABLE StockItems ADD COLUMN Barcode TEXT NULL"
            ,"ALTER TABLE StockItems ADD COLUMN StockType TEXT NOT NULL DEFAULT 'CONSUMABLE'"
            ,"ALTER TABLE StockItems ADD COLUMN StockUnitsJson TEXT NULL"
            ,"ALTER TABLE PosProductModifiers ADD COLUMN StockItemId TEXT NULL"
            ,"ALTER TABLE PosProductModifiers ADD COLUMN Quantity TEXT NOT NULL DEFAULT '1'"
            ,"ALTER TABLE PosProductModifiers ADD COLUMN UnitOfMeasure TEXT NULL"
            ,"ALTER TABLE PosProductModifiers ADD COLUMN GroupName TEXT NULL"
            ,"ALTER TABLE PosProductModifiers ADD COLUMN GroupRequired INTEGER NOT NULL DEFAULT 0"
            ,"ALTER TABLE PosProductModifiers ADD COLUMN GroupMaxSelect INTEGER NULL"
            ,"ALTER TABLE PosOrderItemModifiers ADD COLUMN StockItemId TEXT NULL"
            ,"ALTER TABLE PosOrderItemModifiers ADD COLUMN Quantity TEXT NOT NULL DEFAULT '0'"
            ,"ALTER TABLE PosOrderItemModifiers ADD COLUMN UnitOfMeasure TEXT NULL"
            ,"ALTER TABLE RecipeIngredients ADD COLUMN RecipeVersionId TEXT NULL"
            ,"ALTER TABLE StockTransactions ADD COLUMN OperationId TEXT NULL"
            ,"ALTER TABLE StockTransactions ADD COLUMN UserId TEXT NULL"
            ,"ALTER TABLE StockTransactions ADD COLUMN Notes TEXT NULL"
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    public async Task ApplyPosVoidPrintSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS PosVoidPrintJobs (
                Id TEXT NOT NULL PRIMARY KEY,
                OrderId TEXT NOT NULL,
                NoticeBatchId TEXT NOT NULL,
                Station TEXT NOT NULL DEFAULT 'KITCHEN',
                OrderNumber TEXT NOT NULL,
                TableNumber TEXT NULL,
                ServerName TEXT NULL,
                Reason TEXT NOT NULL,
                AuthorizerId TEXT NULL,
                ItemsJson TEXT NOT NULL DEFAULT '[]',
                BusinessDate TEXT NOT NULL,
                PrintStatus TEXT NOT NULL DEFAULT 'QUEUED',
                AttemptCount INTEGER NOT NULL DEFAULT 0,
                NextAttemptAt TEXT NULL,
                PrintedAt TEXT NULL,
                CreatedAt TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS IX_PosVoidPrintJobs_NoticeBatch_Station
                ON PosVoidPrintJobs(NoticeBatchId, Station);
            CREATE INDEX IF NOT EXISTS IX_PosVoidPrintJobs_Status_NextAttempt
                ON PosVoidPrintJobs(PrintStatus, NextAttemptAt);
        ");
    }

    public async Task ApplyDiscountSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE ReservationRooms ADD COLUMN DiscountApprovingManagerId TEXT NULL",
            "ALTER TABLE ReservationRooms ADD COLUMN RateAmount NUMERIC NOT NULL DEFAULT 0",
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    public async Task ApplyCorporateFolioSchemaAsync()
    {
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Folios ADD COLUMN Type TEXT NOT NULL DEFAULT 'ROOM'"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Folios ADD COLUMN CorporateAccountId TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyFolioBalanceSchemaAsync()
    {
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE Folios ADD COLUMN CloudBalance TEXT NULL"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyBreakfastRateBreakdownSchemaAsync()
    {
        var columns = new[]
        {
            "ALTER TABLE Properties ADD COLUMN RateBreakdownJson TEXT NULL",
            "ALTER TABLE Properties ADD COLUMN RateBreakdownConfigVersion INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE Properties ADD COLUMN FnbInventoryControlMode TEXT NOT NULL DEFAULT 'DEDUCT'",
            "ALTER TABLE Properties ADD COLUMN BreakfastEligibilitySnapshotDate TEXT NULL",
            "ALTER TABLE RatePlans ADD COLUMN IncludeFoodAllocation INTEGER NOT NULL DEFAULT 0",
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex)
                when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }

        await Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS BreakfastRedemptions (
                Id TEXT NOT NULL PRIMARY KEY,
                PropertyId TEXT NOT NULL,
                ReservationId TEXT NOT NULL,
                RoomNumber TEXT NOT NULL,
                BusinessDate TEXT NOT NULL,
                CoversRedeemed INTEGER NOT NULL DEFAULT 1,
                PosOrderId TEXT NULL,
                Method TEXT NOT NULL DEFAULT 'POS_TICKET',
                ServerStaffId TEXT NULL,
                MenuItemId TEXT NULL,
                MenuItemName TEXT NULL,
                OperationId TEXT NOT NULL UNIQUE,
                CreatedAt TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_BreakfastRedemptions_PropertyId_ReservationId_BusinessDate
                ON BreakfastRedemptions(PropertyId, ReservationId, BusinessDate);
            CREATE TABLE IF NOT EXISTS BreakfastEligibilitySnapshots (
                Id TEXT NOT NULL PRIMARY KEY,
                PropertyId TEXT NOT NULL,
                BusinessDate TEXT NOT NULL,
                RedeemableBusinessDate TEXT NOT NULL,
                ReservationId TEXT NOT NULL,
                ReservationRoomId TEXT NOT NULL,
                GuestId TEXT NOT NULL,
                RoomId TEXT NULL,
                RoomNumber TEXT NOT NULL,
                GuestName TEXT NOT NULL,
                MaxCoversAllowed INTEGER NOT NULL DEFAULT 1,
                Status TEXT NOT NULL DEFAULT 'ELIGIBLE',
                Reason TEXT NULL,
                CreatedAt TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS IX_BreakfastEligibilitySnapshots_Property_Date_Room
                ON BreakfastEligibilitySnapshots(PropertyId, RedeemableBusinessDate, ReservationRoomId);
            CREATE INDEX IF NOT EXISTS IX_BreakfastEligibilitySnapshots_Property_Date
                ON BreakfastEligibilitySnapshots(PropertyId, RedeemableBusinessDate);
        ");
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE BreakfastRedemptions ADD COLUMN MenuItemId TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE BreakfastRedemptions ADD COLUMN MenuItemName TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    /// <summary>
    /// Creates the CityLedgerAllocations table if it does not already exist.
    /// Call this during app start alongside other schema upgrade methods.
    /// </summary>
    public async Task ApplyGuestCreditAllocationSchemaAsync()
    {
        var sql = @"
            CREATE TABLE IF NOT EXISTS CityLedgerAllocations (
                Id                  TEXT NOT NULL PRIMARY KEY,
                CreditEntryId       TEXT NOT NULL,
                FolioId             TEXT NOT NULL,
                GuestId             TEXT NOT NULL,
                PropertyId          TEXT NOT NULL,
                Amount              TEXT NOT NULL,
                Currency            TEXT NOT NULL DEFAULT 'NGN',
                OfflineOperationId  TEXT NOT NULL UNIQUE,
                AppliedBy           TEXT NOT NULL DEFAULT '',
                DeviceId            TEXT NOT NULL DEFAULT '',
                BusinessDate        TEXT NOT NULL,
                CreatedAt           TEXT NOT NULL,
                SyncStatus          TEXT NOT NULL DEFAULT 'PENDING',
                ConflictReason      TEXT NULL,
                ServerMessage       TEXT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_CityLedgerAllocations_CreditEntryId ON CityLedgerAllocations(CreditEntryId);
            CREATE INDEX IF NOT EXISTS IX_CityLedgerAllocations_GuestId ON CityLedgerAllocations(GuestId);
            CREATE INDEX IF NOT EXISTS IX_CityLedgerAllocations_FolioId ON CityLedgerAllocations(FolioId);
        ";
        await Database.ExecuteSqlRawAsync(sql);
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE CityLedgerEntries ADD COLUMN InvoiceId TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE CityLedgerAllocations ADD COLUMN InvoiceId TEXT NULL"); } catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyEventInvoiceSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS EventInvoices (
                Id TEXT NOT NULL PRIMARY KEY,
                PropertyId TEXT NOT NULL,
                EventId TEXT NULL,
                FolioId TEXT NULL,
                CityLedgerEntryId TEXT NULL,
                CityLedgerAccountId TEXT NULL,
                CityLedgerInvoiceId TEXT NULL,
                EventInvoiceWorkflowStatus TEXT NULL,
                EventName TEXT NOT NULL DEFAULT '',
                ClientName TEXT NOT NULL DEFAULT '',
                Status TEXT NOT NULL DEFAULT 'UNPAID',
                TotalAmount TEXT NOT NULL DEFAULT '0',
                PaidAmount TEXT NOT NULL DEFAULT '0',
                Currency TEXT NOT NULL DEFAULT 'NGN',
                UpdatedAt TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_EventInvoices_PropertyId ON EventInvoices(PropertyId);
            CREATE INDEX IF NOT EXISTS IX_EventInvoices_FolioId ON EventInvoices(FolioId);
            CREATE TABLE IF NOT EXISTS EventScheduleItems (
                Id TEXT NOT NULL PRIMARY KEY, PropertyId TEXT NOT NULL, EventId TEXT NOT NULL,
                EventName TEXT NOT NULL, EventStatus TEXT NOT NULL, ContactName TEXT NOT NULL,
                ExpectedGuests INTEGER NOT NULL, HallId TEXT NOT NULL, HallName TEXT NOT NULL, HallCode TEXT NOT NULL DEFAULT '',
                HallCapacity INTEGER NOT NULL, StartTime TEXT NOT NULL, EndTime TEXT NOT NULL,
                SetupBufferMinutes INTEGER NOT NULL, TeardownBufferMinutes INTEGER NOT NULL,
                Status TEXT NOT NULL, UpdatedAt TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_EventScheduleItems_PropertyId ON EventScheduleItems(PropertyId);
            CREATE INDEX IF NOT EXISTS IX_EventScheduleItems_StartTime ON EventScheduleItems(StartTime);
            CREATE TABLE IF NOT EXISTS EventHalls (
                Id TEXT NOT NULL PRIMARY KEY, PropertyId TEXT NOT NULL, Name TEXT NOT NULL,
                Code TEXT NOT NULL, Capacity INTEGER NOT NULL, IsActive INTEGER NOT NULL DEFAULT 1,
                UpdatedAt TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_EventHalls_PropertyId ON EventHalls(PropertyId);
        ");
        foreach (var column in new[] { "CityLedgerEntryId", "CityLedgerAccountId", "CityLedgerInvoiceId", "EventInvoiceWorkflowStatus" })
        {
            try { await Database.ExecuteSqlRawAsync($"ALTER TABLE EventInvoices ADD COLUMN {column} TEXT NULL"); }
            catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
        try { await Database.ExecuteSqlRawAsync("ALTER TABLE EventScheduleItems ADD COLUMN HallCode TEXT NOT NULL DEFAULT ''"); }
        catch (Microsoft.Data.Sqlite.SqliteException ex) when (ex.SqliteErrorCode == 1 && ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyPoolOperationsSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS PoolEntries (
                Id TEXT NOT NULL PRIMARY KEY,
                PropertyId TEXT NOT NULL,
                FacilityId TEXT NOT NULL,
                PassTypeId TEXT NOT NULL,
                GuestId TEXT NULL,
                ReservationId TEXT NULL,
                FolioId TEXT NULL,
                PosOrderId TEXT NULL,
                EntryNumber TEXT NOT NULL,
                Identifier TEXT NULL,
                Status TEXT NOT NULL DEFAULT 'ACTIVE',
                EntryDate TEXT NOT NULL,
                AdmittedAt TEXT NULL,
                ExitedAt TEXT NULL,
                GuestCount INTEGER NOT NULL DEFAULT 1,
                WaiverAccepted INTEGER NOT NULL DEFAULT 0,
                Notes TEXT NULL,
                OperationId TEXT NULL,
                DeviceId TEXT NULL,
                CreatedBy TEXT NULL,
                CheckedInBy TEXT NULL,
                CreatedAt TEXT NOT NULL,
                UpdatedAt TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS IX_PoolEntries_OperationId ON PoolEntries(OperationId) WHERE OperationId IS NOT NULL;
            CREATE INDEX IF NOT EXISTS IX_PoolEntries_PropertyDateStatus ON PoolEntries(PropertyId, EntryDate, Status);
            CREATE INDEX IF NOT EXISTS IX_PoolEntries_IdentifierStatus ON PoolEntries(Identifier, Status);
        ");
    }

    /// <summary>
    /// Adds columns required for the POS shift-settlement and cash-movement workflow.
    /// Safe to call repeatedly — duplicate-column errors are silently swallowed.
    /// </summary>
    public async Task ApplySettlementSchemaAsync()
    {
        var columns = new[]
        {
            // ── PosCashMovements ───────────────────────────────────────────────
            // Currency was added after initial schema creation
            "ALTER TABLE PosCashMovements ADD COLUMN Currency TEXT NOT NULL DEFAULT 'NGN'",
            // Accounting columns — required by entity but not in old DBs
            "ALTER TABLE PosCashMovements ADD COLUMN SourceAccountId TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE PosCashMovements ADD COLUMN DestinationAccountId TEXT NOT NULL DEFAULT ''",
            // FrontdeskSession link is optional
            "ALTER TABLE PosCashMovements ADD COLUMN FrontdeskSessionId TEXT NULL",
            // AuthorizedBy reference
            "ALTER TABLE PosCashMovements ADD COLUMN AuthorizedBy TEXT NULL",

            // ── PosSessions ───────────────────────────────────────────────────
            // Additional session-ownership fields added in the service-banking model
            "ALTER TABLE PosSessions ADD COLUMN PrimaryOperatorId TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN AuthorizedBy TEXT NULL",
            "ALTER TABLE PosSessions ADD COLUMN Reason TEXT NULL",

            // ── PosSettlements ────────────────────────────────────────────────
            // Full table creation is handled by EnsureCreated on new installs;
            // for upgrades we only need to ensure newer optional columns exist.
            "ALTER TABLE PosSettlements ADD COLUMN AuthorizerId TEXT NULL",
        };
        foreach (var sql in columns)
        {
            try { await Database.ExecuteSqlRawAsync(sql); }
            catch (Microsoft.Data.Sqlite.SqliteException ex)
                when (ex.SqliteErrorCode == 1 &&
                      ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
        }
    }

    /// <summary>
    /// Creates the CommerceInboundOrders table on upgraded terminals.
    /// New installs receive it via EnsureCreated; existing installs need this call.
    /// </summary>
    public async Task ApplyCommerceInboundOrderSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS CommerceInboundOrders (
                SyncEventId      TEXT NOT NULL PRIMARY KEY,
                CommerceOrderId  TEXT NOT NULL,
                OrderRef         TEXT NOT NULL,
                LocalPosOrderId  TEXT NULL,
                LocalKotIdsJson  TEXT NULL,
                OrderType        TEXT NOT NULL DEFAULT 'PICKUP',
                CustomerName     TEXT NOT NULL DEFAULT '',
                CustomerPhone    TEXT NULL,
                ItemsJson        TEXT NOT NULL DEFAULT '[]',
                TotalAmount      TEXT NOT NULL DEFAULT '0',
                InjectionStatus  TEXT NOT NULL DEFAULT 'PENDING',
                RetryCount       INTEGER NOT NULL DEFAULT 0,
                LastError        TEXT NULL,
                ReceivedAt       TEXT NOT NULL,
                InjectedAt       TEXT NULL,
                CloudAcknowledgedAt TEXT NULL,
                KotPrintedAt     TEXT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_CommerceInboundOrders_Status
                ON CommerceInboundOrders(InjectionStatus);
        ");
        try
        {
            await Database.ExecuteSqlRawAsync(
                "ALTER TABLE CommerceInboundOrders ADD COLUMN CloudAcknowledgedAt TEXT NULL");
        }
        catch (Microsoft.Data.Sqlite.SqliteException ex)
            when (ex.SqliteErrorCode == 1 &&
                  ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    public async Task ApplyPosOrderFulfillmentSchemaAsync()
    {
        try
        {
            await Database.ExecuteSqlRawAsync(
                "ALTER TABLE PosOrders ADD COLUMN FulfillmentStatus TEXT NOT NULL DEFAULT 'NONE'");
        }
        catch (Microsoft.Data.Sqlite.SqliteException ex)
            when (ex.SqliteErrorCode == 1 &&
                  ex.Message.Contains("duplicate column", StringComparison.OrdinalIgnoreCase)) { }
    }

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
    {
        if (!optionsBuilder.IsConfigured)
        {
            string dbPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LodgeCoreOffline.db");
            var secureKey = SecureKeyStorage.GetOrGenerateDatabaseKey();
            var connectionString = new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder
            {
                DataSource = dbPath,
                Mode = Microsoft.Data.Sqlite.SqliteOpenMode.ReadWriteCreate,
                Password = secureKey,
                ForeignKeys = false
            }.ToString();
            optionsBuilder.UseSqlite(connectionString);
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        
        // GuestId is nullable — a reservation can arrive before its guest during
        // incremental sync without causing a FK violation.
        modelBuilder.Entity<LocalReservation>()
            .HasOne(r => r.Guest)
            .WithMany(g => g.Reservations)
            .HasForeignKey(r => r.GuestId)
            .IsRequired(false);

        modelBuilder.Entity<LocalReservation>()
            .HasOne(r => r.CorporateAccount)
            .WithMany()
            .HasForeignKey(r => r.CorporateAccountId)
            .IsRequired(false);

        modelBuilder.Entity<LocalReservation>()
            .HasOne(r => r.Party)
            .WithMany(p => p.Reservations)
            .HasForeignKey(r => r.PartyId)
            .IsRequired(false);

        modelBuilder.Entity<LocalReservationParty>(entity =>
        {
            entity.HasKey(p => p.Id);
            entity.HasIndex(p => new { p.PropertyId, p.Reference }).IsUnique();
            entity.HasIndex(p => new { p.PropertyId, p.PayerReservationId });
        });

        modelBuilder.Entity<LocalReservationRoom>()
            .HasOne(rr => rr.Reservation)
            .WithMany(r => r.Rooms)
            .HasForeignKey(rr => rr.ReservationId);

        modelBuilder.Entity<LocalFolio>()
            .HasOne(f => f.Reservation)
            .WithOne(r => r.Folio)
            .HasForeignKey<LocalFolio>(f => f.ReservationId)
            .IsRequired(false);

        modelBuilder.Entity<LocalFolio>()
            .HasOne(f => f.CorporateAccount)
            .WithOne(c => c.CorporateFolio)
            .HasForeignKey<LocalFolio>(f => f.CorporateAccountId)
            .IsRequired(false);

        modelBuilder.Entity<LocalLockCredential>()
            .HasOne(c => c.Reservation)
            .WithMany(r => r.LockCredentials)
            .HasForeignKey(c => c.ReservationId);
            
        modelBuilder.Entity<LocalLockOperation>()
            .HasOne(o => o.Reservation)
            .WithMany(r => r.LockOperations)
            .HasForeignKey(o => o.ReservationId);

        modelBuilder.Entity<LocalPosOrder>()
            .HasMany(o => o.Items)
            .WithOne()
            .HasForeignKey(i => i.OrderId);

        modelBuilder.Entity<LocalPosOrder>()
            .HasMany(o => o.Payments)
            .WithOne()
            .HasForeignKey(p => p.OrderId);

        modelBuilder.Entity<LocalPosSession>()
            .HasMany(s => s.CashMovements)
            .WithOne()
            .HasForeignKey(c => c.PosSessionId);
        modelBuilder.Entity<LocalPosOrder>()
            .HasMany(o => o.Voids)
            .WithOne()
            .HasForeignKey(v => v.OrderId);

        modelBuilder.Entity<LocalPosOrder>()
            .HasMany(o => o.Kots)
            .WithOne()
            .HasForeignKey(k => k.OrderId);

        modelBuilder.Entity<LocalPosOrder>()
            .HasMany(o => o.Checks)
            .WithOne()
            .HasForeignKey(c => c.OrderId);

        modelBuilder.Entity<LocalPosOrder>()
            .HasMany(o => o.Discounts)
            .WithOne()
            .HasForeignKey(d => d.OrderId);

        modelBuilder.Entity<LocalPosOrderItem>()
            .HasMany(i => i.Modifiers)
            .WithOne()
            .HasForeignKey(m => m.OrderItemId);
            
        modelBuilder.Entity<LocalSyncEvent>()
            .HasIndex(e => new { e.TerminalId, e.SequenceNumber })
            .IsUnique();

        modelBuilder.Entity<LocalSyncIncident>()
            .HasKey(e => e.Id);
        modelBuilder.Entity<LocalSyncIncident>()
            .HasIndex(e => new { e.Status, e.Channel });

        modelBuilder.Entity<LocalCityLedgerEntry>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.AccountId);
            entity.HasIndex(e => e.PropertyId);
        });

        modelBuilder.Entity<LocalCityLedgerAllocation>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.CreditEntryId);
            entity.HasIndex(e => e.GuestId);
            entity.HasIndex(e => e.FolioId);
            entity.HasIndex(e => e.OfflineOperationId).IsUnique();
        });

        modelBuilder.Entity<LocalRatePlan>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PropertyId);
        });

        modelBuilder.Entity<LocalRate>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.RatePlanId, e.RoomTypeId });
            entity.HasIndex(e => e.PropertyId);
        });

        modelBuilder.Entity<LocalPosProductionBatch>()
            .HasMany(b => b.Items)
            .WithOne()
            .HasForeignKey(i => i.BatchId);

        modelBuilder.Entity<LocalLaundryOrder>()
            .HasMany(o => o.Items)
            .WithOne()
            .HasForeignKey(i => i.LaundryOrderId);
            
        modelBuilder.Entity<LocalLaundryOrder>()
            .HasMany(o => o.StatusHistory)
            .WithOne()
            .HasForeignKey(h => h.LaundryOrderId);

        modelBuilder.Entity<LocalBreakfastRedemption>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.PropertyId, e.ReservationId, e.BusinessDate });
            entity.HasIndex(e => e.OperationId).IsUnique();
        });

        modelBuilder.Entity<LocalBreakfastEligibilitySnapshot>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.PropertyId, e.RedeemableBusinessDate, e.ReservationRoomId }).IsUnique();
            entity.HasIndex(e => new { e.PropertyId, e.RedeemableBusinessDate });
        });

        modelBuilder.Entity<LocalPoolEntry>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.OperationId).IsUnique();
            entity.HasIndex(e => new { e.PropertyId, e.EntryDate, e.Status });
            entity.HasIndex(e => new { e.Identifier, e.Status });
        });

        modelBuilder.Entity<LocalRoomBlock>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.PropertyId, e.RoomId, e.Status });
        });

        modelBuilder.Entity<LocalGuestServiceRequest>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.PropertyId, e.Status, e.ScheduledFor });
            entity.HasIndex(e => e.ReservationId);
        });

        modelBuilder.Entity<LocalFrontdeskShiftLog>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.PropertyId, e.BusinessDate });
            entity.HasIndex(e => new { e.PropertyId, e.IsPinned, e.ResolvedAt });
            entity.HasIndex(e => e.OperationId).IsUnique();
        });
    }

    public async Task ApplyFrontDeskOpsSchemaAsync()
    {
        await Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS RoomBlocks (
                Id           TEXT NOT NULL PRIMARY KEY,
                RoomId       TEXT NOT NULL,
                PropertyId   TEXT NOT NULL,
                Type         TEXT NOT NULL DEFAULT 'OUT_OF_ORDER',
                StartDate    TEXT NOT NULL,
                EndDate      TEXT NOT NULL,
                Reason       TEXT NOT NULL DEFAULT '',
                Notes        TEXT NULL,
                AuthorizedBy TEXT NOT NULL DEFAULT '',
                Status       TEXT NOT NULL DEFAULT 'ACTIVE',
                CreatedAt    TEXT NOT NULL,
                UpdatedAt    TEXT NOT NULL,
                IsDirty      INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS IX_RoomBlocks_Property_Room_Status
                ON RoomBlocks(PropertyId, RoomId, Status);

            CREATE TABLE IF NOT EXISTS GuestServiceRequests (
                Id            TEXT NOT NULL PRIMARY KEY,
                PropertyId    TEXT NOT NULL,
                ReservationId TEXT NOT NULL,
                GuestId       TEXT NOT NULL,
                RoomId        TEXT NULL,
                Type          TEXT NOT NULL DEFAULT 'SPECIAL_REQUEST',
                Status        TEXT NOT NULL DEFAULT 'PENDING',
                Description   TEXT NULL,
                Charge        TEXT NULL,
                RequestedAt   TEXT NOT NULL,
                ScheduledFor  TEXT NULL,
                CompletedAt   TEXT NULL,
                AssignedTo    TEXT NULL,
                DetailsJson   TEXT NULL,
                IsActive      INTEGER NOT NULL DEFAULT 1,
                CreatedAt     TEXT NOT NULL,
                UpdatedAt     TEXT NOT NULL,
                IsDirty       INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS IX_GuestServiceRequests_Property_Status
                ON GuestServiceRequests(PropertyId, Status, ScheduledFor);
            CREATE INDEX IF NOT EXISTS IX_GuestServiceRequests_Reservation
                ON GuestServiceRequests(ReservationId);

            CREATE TABLE IF NOT EXISTS FrontdeskShiftLogs (
                Id                    TEXT NOT NULL PRIMARY KEY,
                OrganizationId        TEXT NOT NULL DEFAULT '',
                PropertyId            TEXT NOT NULL,
                AuthorStaffId         TEXT NOT NULL DEFAULT '',
                AuthorName            TEXT NOT NULL DEFAULT '',
                Category              TEXT NOT NULL DEFAULT 'GENERAL',
                Priority              TEXT NOT NULL DEFAULT 'NORMAL',
                IsPinned              INTEGER NOT NULL DEFAULT 0,
                Message               TEXT NOT NULL DEFAULT '',
                RoomNumber            TEXT NULL,
                ReservationId         TEXT NULL,
                BusinessDate          TEXT NOT NULL,
                AcknowledgedByStaffId TEXT NULL,
                AcknowledgedByName    TEXT NULL,
                AcknowledgedAt        TEXT NULL,
                ResolvedByStaffId     TEXT NULL,
                ResolvedByName        TEXT NULL,
                ResolvedAt            TEXT NULL,
                OperationId           TEXT NULL,
                Version               INTEGER NOT NULL DEFAULT 1,
                CreatedAt             TEXT NOT NULL,
                UpdatedAt             TEXT NOT NULL,
                IsDirty               INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS IX_FrontdeskShiftLogs_Property_Date
                ON FrontdeskShiftLogs(PropertyId, BusinessDate);
            CREATE INDEX IF NOT EXISTS IX_FrontdeskShiftLogs_Property_Pinned
                ON FrontdeskShiftLogs(PropertyId, IsPinned, ResolvedAt);

            CREATE TABLE IF NOT EXISTS LostAndFoundItems (
                Id                TEXT NOT NULL PRIMARY KEY,
                OrganizationId    TEXT NOT NULL DEFAULT '',
                PropertyId        TEXT NOT NULL,
                ReferenceCode     TEXT NOT NULL DEFAULT '',
                ItemName          TEXT NOT NULL DEFAULT '',
                Category          TEXT NOT NULL DEFAULT 'OTHER',
                Description       TEXT NULL,
                PhotoUrl          TEXT NULL,
                FoundLocation     TEXT NOT NULL DEFAULT '',
                RoomNumber        TEXT NULL,
                FoundByStaffId    TEXT NOT NULL DEFAULT '',
                FoundByName       TEXT NOT NULL DEFAULT '',
                FoundAt           TEXT NOT NULL,
                StorageLocation   TEXT NULL,
                Status            TEXT NOT NULL DEFAULT 'FOUND',
                GuestName         TEXT NULL,
                GuestPhone        TEXT NULL,
                ReservationId     TEXT NULL,
                ReturnedToName    TEXT NULL,
                ReturnedToPhone   TEXT NULL,
                ReturnedIdType    TEXT NULL,
                ReturnedNotes     TEXT NULL,
                ReturnedByStaffId TEXT NULL,
                ReturnedByName    TEXT NULL,
                ReturnedAt        TEXT NULL,
                DisposedReason    TEXT NULL,
                DisposedAt        TEXT NULL,
                OperationId       TEXT NULL,
                Version           INTEGER NOT NULL DEFAULT 1,
                CreatedAt         TEXT NOT NULL,
                UpdatedAt         TEXT NOT NULL,
                IsDirty           INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS IX_LostAndFoundItems_Property_Status
                ON LostAndFoundItems(PropertyId, Status, FoundAt);
        ");
        foreach (var sql in new[]
        {
            "ALTER TABLE Properties ADD COLUMN CheckInTime TEXT NOT NULL DEFAULT '14:00'",
            "ALTER TABLE Properties ADD COLUMN CheckOutTime TEXT NOT NULL DEFAULT '12:00'",
            "ALTER TABLE Properties ADD COLUMN StayTimingPolicyJson TEXT NULL",
            "ALTER TABLE Properties ADD COLUMN GuestServiceCatalogJson TEXT NULL",
            "ALTER TABLE Guests ADD COLUMN PreferencesJson TEXT NULL",
            "ALTER TABLE Reservations ADD COLUMN PrioritiesJson TEXT NULL",
        })
        {
            try { await Database.ExecuteSqlRawAsync(sql); } catch { /* column already exists */ }
        }
    }
}
