using Microsoft.Extensions.Logging;
using LodgeCore.HardwareAgent.Locks;
using LodgeCore.Desktop.Data;
using Microsoft.EntityFrameworkCore;

namespace LodgeCore.Desktop;

public static class MauiProgram
{
    public static MauiApp CreateMauiApp()
    {
        var builder = MauiApp.CreateBuilder();
        builder
            .UseMauiApp<App>()
            .ConfigureFonts(fonts =>
            {
                fonts.AddFont("OpenSans-Regular.ttf", "OpenSansRegular");
            });

        // Register Hardware Agent dependencies
        builder.Services.AddSingleton<ILockProvider>(sp =>
        {
            var loggerFactory = sp.GetRequiredService<ILoggerFactory>();
            // Retrieve configured provider, defaulting to the Deluns encoder.
            var providerType = Microsoft.Maui.Storage.Preferences.Default.Get("LockProviderType", "deluns");
            
            return providerType.ToLowerInvariant() switch
            {
                "hslock"  => new HsLockProvider(loggerFactory.CreateLogger<HsLockProvider>()),
                "rfv2016" => new Rfv2016LockProvider(loggerFactory.CreateLogger<Rfv2016LockProvider>()),
                "xeeder"  => new XeederLockProvider(
                    loggerFactory.CreateLogger<XeederLockProvider>(),
                    Microsoft.Maui.Storage.Preferences.Default.Get("XeederHost", "127.0.0.1"),
                    Microsoft.Maui.Storage.Preferences.Default.Get("XeederPort", 7800),
                    Microsoft.Maui.Storage.Preferences.Default.Get("XeederConnectTimeoutMs", 3000),
                    Microsoft.Maui.Storage.Preferences.Default.Get("XeederCommandTimeoutMs", 5000)
                ),
                "prousb"  => new ProUsbLockProvider(
                    loggerFactory.CreateLogger<ProUsbLockProvider>(),
                    Microsoft.Extensions.Options.Options.Create(new LodgeCore.HardwareAgent.AgentSettings
                    {
                        Provider = "PROUSB",
                        ExtendedSettings = new Dictionary<string, string>
                        {
                            ["ProUsbHotelCode"] = Microsoft.Maui.Storage.Preferences.Default.Get("ProUsbHotelCode", ""),
                            ["ProUsbPort"]      = Microsoft.Maui.Storage.Preferences.Default.Get("ProUsbPort", "1"),
                        }
                    })
                ),
                _         => new DelunsLockProvider(loggerFactory.CreateLogger<DelunsLockProvider>())
            };
        });
        builder.Services.AddSingleton<HardwareInterop>();

        // Register Offline SQLite DB Context & Auto-Backup
        string dbPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LodgeCoreOffline.db");
        string backupPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LodgeCoreOffline_Backup.db");
        
        try 
        {
            if (File.Exists(dbPath))
            {
                File.Copy(dbPath, backupPath, overwrite: true);
            }
        }
        catch (Exception ex)
        {
            // Log backup failure but allow app to start
            System.Diagnostics.Debug.WriteLine($"DB Backup failed: {ex.Message}");
        }

        builder.Services.AddDbContext<LocalDbContext>(options => options.UseSqlite($"Data Source={dbPath};Foreign Keys=False"));
        
        // Register Local Services & Sync Engine
        builder.Services.AddSingleton<LodgeCore.Desktop.Services.AuthManager>();
        builder.Services.AddTransient<LodgeCore.Desktop.Security.SessionManager>();
        builder.Services.AddTransient<LodgeCore.Desktop.Services.LocalRepository>();
        builder.Services.AddTransient<LodgeCore.Desktop.Services.ConflictResolver>();
        builder.Services.AddHostedService<LodgeCore.Desktop.Services.SyncEngine>();
        builder.Services.AddSingleton<LodgeCore.Desktop.Services.EscPosService>();
        builder.Services.AddHostedService<LodgeCore.Desktop.Services.KotPrintService>();
        builder.Services.AddHostedService<LodgeCore.Desktop.Services.VoidPrintService>();
        builder.Services.AddHostedService<LodgeCore.Desktop.Services.CommerceOrderSyncService>();
        builder.Services.AddSingleton<LodgeCore.Desktop.Services.DesktopServiceManager>();
        builder.Services.AddTransient<OfflinePMSInterop>();
        builder.Services.AddSingleton(sp => 
        {
            var baseUrl = Environment.GetEnvironmentVariable("LODGECORE_API_URL") 
                          ?? Microsoft.Maui.Storage.Preferences.Default.Get("ApiBaseUrl", "https://pms.zubplug.com.ng/api/v1/");

#if !DEBUG
            if (baseUrl.Contains("localhost") || baseUrl.Contains("127.0.0.1") || baseUrl.Contains("0.0.0.0"))
            {
                throw new Exception("Production builds cannot use development endpoints (localhost/127.0.0.1) for API URLs.");
            }
#endif

            // Ensure trailing slash for base address
            if (!baseUrl.EndsWith("/")) baseUrl += "/";

            return new HttpClient { BaseAddress = new Uri(baseUrl) };
        });
        builder.Services.AddSingleton<LodgeCore.Desktop.Services.ICredentialStorageService, LodgeCore.Desktop.Services.DpapiCredentialStorageService>();
        builder.Services.AddSingleton<LodgeCore.Desktop.Services.TerminalBootstrapService>();
        builder.Services.AddSingleton<LodgeCore.Desktop.Services.CustomerDisplayManager>();

#if DEBUG
        builder.Logging.AddDebug();
#endif

        var app = builder.Build();

        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
            db.Database.EnsureCreated();
            db.ApplyNoShowSchemaAsync().GetAwaiter().GetResult();
            db.ApplyGuestProfileSchemaAsync().GetAwaiter().GetResult();
            db.ApplyReservationPartySchemaAsync().GetAwaiter().GetResult();
            db.ApplyGuestSyncCheckpointSchemaAsync().GetAwaiter().GetResult();
            db.ApplySyncEventSchemaAsync().GetAwaiter().GetResult();
            db.ApplySyncIncidentSchemaAsync().GetAwaiter().GetResult();
            db.ApplyReachRoomTypeSchemaAsync().GetAwaiter().GetResult();
            db.ApplyPosProductImageSchemaAsync().GetAwaiter().GetResult();
            db.ApplyPosTaxPolicySchemaAsync().GetAwaiter().GetResult();
            db.ApplyEntitlementSchemaAsync().GetAwaiter().GetResult();
            db.ApplyFinancialControlSchemaAsync().GetAwaiter().GetResult();
            db.ApplyGuestAccessSchemaAsync().GetAwaiter().GetResult();
            db.ApplyManagerOverrideSchemaAsync().GetAwaiter().GetResult();
            db.ApplyPosRoutingSchemaAsync().GetAwaiter().GetResult();   // was defined but never called
            db.ApplyPosVoidPrintSchemaAsync().GetAwaiter().GetResult();
            db.ApplyDiscountSchemaAsync().GetAwaiter().GetResult();
            db.ApplyCorporateFolioSchemaAsync().GetAwaiter().GetResult();
            db.ApplyFolioBalanceSchemaAsync().GetAwaiter().GetResult();
            db.ApplyBreakfastRateBreakdownSchemaAsync().GetAwaiter().GetResult();
            db.ApplySettlementSchemaAsync().GetAwaiter().GetResult();   // fixes shift-submit DbUpdateException
            db.ApplyGuestCreditAllocationSchemaAsync().GetAwaiter().GetResult(); // offline credit allocation table
            db.ApplyEventInvoiceSchemaAsync().GetAwaiter().GetResult();
            db.ApplyPoolOperationsSchemaAsync().GetAwaiter().GetResult();
            db.ApplyPosOrderFulfillmentSchemaAsync().GetAwaiter().GetResult();
            db.ApplyCommerceInboundOrderSchemaAsync().GetAwaiter().GetResult(); // Food Commerce online order injection
            db.ApplyFrontDeskOpsSchemaAsync().GetAwaiter().GetResult(); // Room blocks, wake-up/guest requests, shift logbook
        }

        return app;
    }
}
