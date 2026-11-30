using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using LodgeCore.Desktop.Data;
using LodgeCore.Desktop.Data.Entities;
using System.Security.Cryptography;
using System.Text;

namespace LodgeCore.Desktop.Security;

public class SessionManager
{
    private const string DeviceIdKey = "LodgeCore_DeviceId";
    private readonly LocalDbContext _dbContext;

    public SessionManager(LocalDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    /// <summary>
    /// Authenticates a POS operator using their PIN, establishes a trusted local context, 
    /// and persists it to SQLite so it survives offline restarts.
    /// </summary>
    public async Task<LocalOperatorContext> AuthenticateOperatorAsync(string staffId, string pin, string? preferredSessionId = null)
    {
        var staff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == staffId && s.IsActive && s.HasPosAccess);
        if (staff == null)
            throw new Exception("Staff member not found or inactive.");

        // Simple Hash check (in production, use bcrypt/argon2 if not already done)
        if (!VerifyPin(pin, staff.PosPinHash))
            throw new Exception("Invalid PIN.");

        // The provisioned terminal is the source of truth for the POS scope.
        // Never fall back to the first property/outlet: that can attach a
        // restarted terminal to another outlet and make a valid shift appear
        // to be missing.
        var terminal = await GetProvisionedTerminalAsync();
        if (terminal == null || string.IsNullOrWhiteSpace(terminal.PropertyId) || string.IsNullOrWhiteSpace(terminal.OutletId))
            throw new InvalidOperationException("This terminal is not fully configured. Re-provision the desktop terminal before using POS.");
        var deviceId = terminal.Id;

        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == terminal.PropertyId);
        if (property == null)
            throw new Exception("Device is not configured to a property.");

        var outlet = await _dbContext.PosOutlets.FirstOrDefaultAsync(o =>
            o.Id == terminal.OutletId && o.PropertyId == property.Id && o.IsActive);
        if (outlet == null)
            throw new Exception("The provisioned POS outlet is unavailable. Re-provision the desktop terminal or activate its outlet.");

        // Invalidate previous contexts
        var oldContexts = await _dbContext.OperatorContexts.Where(c => c.IsActive).ToListAsync();
        foreach (var c in oldContexts)
        {
            c.IsActive = false;
        }

        // Create new trusted context
        var newContext = new LocalOperatorContext
        {
            Id = Guid.NewGuid().ToString(),
            DeviceId = deviceId,
            PropertyId = property.Id,
            OutletId = outlet.Id,
            StaffId = staff.Id,
            // Authentication establishes identity only. A shift must be
            // selected/opened explicitly after the switch screen; never
            // restore the last waiter's shift from local storage.
            SessionId = string.Empty,
            OperatorTokenVersion = Guid.NewGuid().ToString(),
            AuthenticatedAt = DateTime.UtcNow,
            ExpiresAt = DateTime.MaxValue,
            IsActive = true
        };

        _dbContext.OperatorContexts.Add(newContext);
        await _dbContext.SaveChangesAsync();

        return newContext;
    }

    public async Task<LocalOperatorContext> EstablishOperatorContextAsync(string staffId)
    {
        var staff = await _dbContext.Staff.FirstOrDefaultAsync(s => s.Id == staffId && s.IsActive && s.HasPosAccess);
        if (staff == null)
            throw new Exception("Staff member not found or inactive.");

        var terminal = await GetProvisionedTerminalAsync();
        if (terminal == null || string.IsNullOrWhiteSpace(terminal.PropertyId) || string.IsNullOrWhiteSpace(terminal.OutletId))
            throw new InvalidOperationException("This terminal is not fully configured. Re-provision the desktop terminal before using POS.");
        var deviceId = terminal.Id;

        var property = await _dbContext.Properties.FirstOrDefaultAsync(p => p.Id == terminal.PropertyId);
        if (property == null)
            throw new Exception("Device is not configured to a property.");

        var outlet = await _dbContext.PosOutlets.FirstOrDefaultAsync(o =>
            o.Id == terminal.OutletId && o.PropertyId == property.Id && o.IsActive);
        if (outlet == null)
            throw new Exception("The provisioned POS outlet is unavailable. Re-provision the desktop terminal or activate its outlet.");
        var oldContexts = await _dbContext.OperatorContexts.Where(c => c.IsActive).ToListAsync();
        foreach (var context in oldContexts)
            context.IsActive = false;

        var newContext = new LocalOperatorContext
        {
            Id = Guid.NewGuid().ToString(),
            DeviceId = deviceId,
            PropertyId = property.Id,
            OutletId = outlet.Id,
            StaffId = staff.Id,
            SessionId = string.Empty,
            OperatorTokenVersion = Guid.NewGuid().ToString(),
            AuthenticatedAt = DateTime.UtcNow,
            ExpiresAt = DateTime.MaxValue,
            IsActive = true
        };

        _dbContext.OperatorContexts.Add(newContext);
        await _dbContext.SaveChangesAsync();
        return newContext;
    }

    /// <summary>
    /// Resolves the provisioned terminal and migrates installations created
    /// before terminal identity was persisted to secure storage. Older builds
    /// generated a local device ID, while the terminal row uses the cloud
    /// terminal ID; there is only one terminal in the local desktop database.
    /// </summary>
    private async Task<LocalPosTerminal?> GetProvisionedTerminalAsync()
    {
        var deviceId = await Microsoft.Maui.Storage.SecureStorage.Default.GetAsync(DeviceIdKey);
        var terminal = !string.IsNullOrWhiteSpace(deviceId)
            ? await _dbContext.PosTerminals.FirstOrDefaultAsync(t => t.Id == deviceId)
            : null;

        if (terminal != null) return terminal;

        var terminals = await _dbContext.PosTerminals.Take(2).ToListAsync();
        if (terminals.Count == 1)
        {
            terminal = terminals[0];
            if (!string.IsNullOrWhiteSpace(terminal.Id))
            {
                await Microsoft.Maui.Storage.SecureStorage.Default.SetAsync(DeviceIdKey, terminal.Id);
            }
            return terminal;
        }

        return null;
    }

    /// <summary>
    /// Retrieves the current trusted operator context independently of React IPC payload.
    /// </summary>
    public async Task<LocalOperatorContext> GetActiveContextAsync()
    {
        var context = await _dbContext.OperatorContexts
            .FirstOrDefaultAsync(c => c.IsActive);

        if (context == null)
            throw new UnauthorizedAccessException("No active operator session found on this terminal.");

        // An empty SessionId is intentional after login. Do not discover and
        // attach an arbitrary open shift; AttachSessionAsync is the explicit
        // transition used by the shift screen. If a previously attached shift
        // is no longer open, invalidate the context instead of switching it
        // to another operator's or terminal's shift.
        if (!string.IsNullOrWhiteSpace(context.SessionId))
        {
            var attachedSession = await _dbContext.PosSessions.FirstOrDefaultAsync(s =>
                s.Id == context.SessionId
                && s.PropertyId == context.PropertyId
                && s.OutletId == context.OutletId
                && s.Status == PosConstants.SessionStatus.Open
                && (string.IsNullOrEmpty(s.ControlStatus) || s.ControlStatus == "OPEN"));
            if (attachedSession == null)
            {
                context.SessionId = string.Empty;
                await _dbContext.SaveChangesAsync();
            }
        }

        return context;
    }

    private async Task<LocalPosSession?> FindBankingSessionAsync(LocalProperty property, LocalStaff staff, string deviceId, string outletId)
    {
        var query = _dbContext.PosSessions
            .Where(s => s.PropertyId == property.Id
                && s.OutletId == outletId
                && s.Status == PosConstants.SessionStatus.Open
                && (string.IsNullOrEmpty(s.ControlStatus) || s.ControlStatus == "OPEN"));

        var serverBank = await query
            .Where(s => s.BankType == "SERVER" && (s.UserId == staff.Id || s.PrimaryOperatorId == staff.Id || s.StaffId == staff.Id))
            .OrderByDescending(s => s.OpenedAt)
            .FirstOrDefaultAsync();

        if (serverBank != null) return serverBank;

        if (string.Equals(property.BankingModel, PosConstants.BankingModels.ServerBanking, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        if (string.Equals(property.BankingModel, PosConstants.BankingModels.StationBanking, StringComparison.OrdinalIgnoreCase))
        {
            return await query
                .Where(s => s.DeviceId == deviceId && s.BankType == PosConstants.BankTypes.Station)
                .OrderByDescending(s => s.OpenedAt)
                .FirstOrDefaultAsync();
        }

        if (string.Equals(staff.Role, "WAITER", StringComparison.OrdinalIgnoreCase)) return null;

        return await query
            .Where(s => s.DeviceId == deviceId && s.BankType != "SERVER")
            .OrderByDescending(s => s.OpenedAt)
            .FirstOrDefaultAsync();
    }
    
    public async Task LogoutAsync()
    {
        var context = await _dbContext.OperatorContexts.FirstOrDefaultAsync(c => c.IsActive);
        if (context != null)
        {
            context.IsActive = false;
            await _dbContext.SaveChangesAsync();
        }
    }

    public async Task KeepAliveAsync()
    {
        await Task.CompletedTask;
    }

    /// <summary>
    /// Binds the active trusted operator to an open session after shift start.
    /// This prevents the next protected IPC call from seeing the operator as
    /// authenticated but sessionless.
    /// </summary>
    public async Task AttachSessionAsync(string sessionId)
    {
        var context = await _dbContext.OperatorContexts.FirstOrDefaultAsync(c => c.IsActive)
            ?? throw new UnauthorizedAccessException("No active operator session found on this terminal.");
        var session = await _dbContext.PosSessions.FirstOrDefaultAsync(s =>
            s.Id == sessionId
            && s.PropertyId == context.PropertyId
            && s.OutletId == context.OutletId
            && s.Status == PosConstants.SessionStatus.Open
            && (string.IsNullOrEmpty(s.ControlStatus) || s.ControlStatus == "OPEN"));
        if (session == null)
            throw new InvalidOperationException("The selected POS shift is not open for this terminal.");

        if (string.Equals(session.BankType, "SERVER", StringComparison.OrdinalIgnoreCase)
            && session.PrimaryOperatorId != context.StaffId
            && session.StaffId != context.StaffId
            && session.UserId != context.StaffId)
            throw new UnauthorizedAccessException("This POS shift belongs to another operator.");

        if (string.Equals(session.BankType, PosConstants.BankTypes.Station, StringComparison.OrdinalIgnoreCase)
            && !string.Equals(session.DeviceId, context.DeviceId, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("This station bank belongs to another terminal.");

        context.SessionId = session.Id;
        await _dbContext.SaveChangesAsync();
    }

    /// <summary>
    /// Clears the active operator session — called after settlement or explicit logout.
    /// Forces a fresh PIN authentication before the next shift begins.
    /// </summary>
    public async Task ClearOperatorSessionAsync()
    {
        var contexts = await _dbContext.OperatorContexts.Where(c => c.IsActive).ToListAsync();
        foreach (var c in contexts)
        {
            c.IsActive = false;
            c.ExpiresAt = DateTime.UtcNow; // Immediately expire
        }
        await _dbContext.SaveChangesAsync();
    }

    private bool VerifyPin(string pin, string hash)
    {
        if (string.IsNullOrEmpty(hash)) return false;
        
        try
        {
            return BCrypt.Net.BCrypt.Verify(pin, hash);
        }
        catch
        {
            return false; // In case hash is somehow invalid BCrypt format
        }
    }
}
