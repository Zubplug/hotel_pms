using System;
using Microsoft.Extensions.DependencyInjection;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using LodgeCore.Desktop.Services;

namespace LodgeCore.Desktop;

public partial class MainPage : ContentPage
{
    public MainPage()
    {
        InitializeComponent();

#if DEBUG
        // In debug mode, connect to the local Next.js development server
        MainWebView.Source = new UrlWebViewSource { Url = "http://localhost:3000/desktop" };
#endif
    }

    protected override void OnHandlerChanged()
    {
        base.OnHandlerChanged();
#if WINDOWS
        if (MainWebView.Handler?.PlatformView is Microsoft.UI.Xaml.Controls.WebView2 webView2)
        {
            InitializeWebView2(webView2);
        }
#endif
    }

#if WINDOWS
    private async void InitializeWebView2(Microsoft.UI.Xaml.Controls.WebView2 webView2)
    {
        await webView2.EnsureCoreWebView2Async();
        
        // Listen for postMessage JSON-RPC from the React frontend
        webView2.CoreWebView2.WebMessageReceived -= CoreWebView2_WebMessageReceived;
        webView2.CoreWebView2.WebMessageReceived += CoreWebView2_WebMessageReceived;

#if !DEBUG
        webView2.CoreWebView2.AddWebResourceRequestedFilter("http://lodgecore.local/*", Microsoft.Web.WebView2.Core.CoreWebView2WebResourceContext.All);
        webView2.CoreWebView2.WebResourceRequested -= CoreWebView2_WebResourceRequested;
        webView2.CoreWebView2.WebResourceRequested += CoreWebView2_WebResourceRequested;
        
        // Navigate to the isolated Desktop route
        webView2.CoreWebView2.Navigate("http://lodgecore.local/desktop");
#endif

        LodgeCore.Desktop.Services.SyncEngine.OnSyncHealthChanged += (health) =>
        {
            var evtJson = JsonSerializer.Serialize(new
            {
                @event = "sync.status_changed",
                status = health.Sync.ToString(),
                network = health.Network.ToString()
            });

            MainThread.BeginInvokeOnMainThread(() =>
            {
                try
                {
                    webView2.CoreWebView2.PostWebMessageAsString(evtJson);
                }
                catch { }
            });
        };

        LodgeCore.Desktop.Services.SyncEngine.OnCheckoutRestored += (reservationId, reason) =>
        {
            var evtJson = JsonSerializer.Serialize(new
            {
                @event = "checkout.restored",
                reservationId,
                reason
            });

            MainThread.BeginInvokeOnMainThread(() =>
            {
                try { webView2.CoreWebView2.PostWebMessageAsString(evtJson); }
                catch { }
            });
        };
    }

    private void CoreWebView2_WebResourceRequested(object sender, Microsoft.Web.WebView2.Core.CoreWebView2WebResourceRequestedEventArgs e)
    {
        var uri = new Uri(e.Request.Uri);
        if (uri.Host == "lodgecore.local")
        {
            string localPath = uri.LocalPath.TrimStart('/');
            if (string.IsNullOrEmpty(localPath)) localPath = "index.html";
            else if (!System.IO.Path.HasExtension(localPath)) localPath += ".html";
            
            string fullPath = System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, "wwwroot", localPath);
            
            if (!System.IO.File.Exists(fullPath))
            {
                string fallback = System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, "wwwroot", "404.html");
                if (System.IO.File.Exists(fallback)) fullPath = fallback;
            }

            if (System.IO.File.Exists(fullPath))
            {
                var stream = System.IO.File.OpenRead(fullPath);
                string contentType = "application/octet-stream";
                if (fullPath.EndsWith(".html")) contentType = "text/html";
                else if (fullPath.EndsWith(".js")) contentType = "application/javascript";
                else if (fullPath.EndsWith(".css")) contentType = "text/css";
                else if (fullPath.EndsWith(".json")) contentType = "application/json";
                else if (fullPath.EndsWith(".svg")) contentType = "image/svg+xml";
                else if (fullPath.EndsWith(".png")) contentType = "image/png";
                else if (fullPath.EndsWith(".jpg") || fullPath.EndsWith(".jpeg")) contentType = "image/jpeg";
                else if (fullPath.EndsWith(".woff2")) contentType = "font/woff2";

                e.Response = ((Microsoft.Web.WebView2.Core.CoreWebView2)sender).Environment.CreateWebResourceResponse(
                    stream.AsRandomAccessStream(), 200, "OK", $"Content-Type: {contentType}\nAccess-Control-Allow-Origin: *");
            }
        }
    }

    private void CoreWebView2_WebMessageReceived(Microsoft.Web.WebView2.Core.CoreWebView2 sender, Microsoft.Web.WebView2.Core.CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            string messageStr = args.TryGetWebMessageAsString();
            if (string.IsNullOrEmpty(messageStr)) return;

            var request = JsonSerializer.Deserialize<JsonNode>(messageStr);
            if (request == null) return;

            string? id = request["id"]?.ToString();
            string? method = request["method"]?.ToString();

            if (string.IsNullOrEmpty(method) || string.IsNullOrEmpty(id)) return;

            // Dispatch immediately to a background thread to prevent UI freezing
            Task.Run(async () =>
            {
                try
                {
                    // Create a dedicated service scope for this IPC request to ensure thread safety for DbContext
                    var services = Application.Current?.Windows[0]?.Page?.Handler?.MauiContext?.Services;
                    if (services == null)
                    {
                        MainThread.BeginInvokeOnMainThread(() => SendError(sender, id, "Services not ready."));
                        return;
                    }
                    using var scope = services.CreateScope();
                    var pmsInterop = scope.ServiceProvider.GetService<OfflinePMSInterop>();
                    var hardwareInterop = scope.ServiceProvider.GetService<HardwareInterop>();

                    if (pmsInterop == null || hardwareInterop == null)
                    {
                        MainThread.BeginInvokeOnMainThread(() => SendError(sender, id, "Interop services not ready."));
                        return;
                    }

                    // Re-parse params safely on background thread
                    var requestNode = JsonSerializer.Deserialize<JsonNode>(messageStr);
                    var parameters = requestNode?["params"];

                    // Explicit Method Allowlist
                    string? responseData = null;

                    switch (method)
                    {
                case "customerDisplay.update":
                    if (parameters != null)
                    {
                        var projection = parameters.Deserialize<CustomerDisplayProjection>(new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                        if (projection != null)
                        {
                            services.GetRequiredService<CustomerDisplayManager>().Publish(projection);
                        }
                    }
                    responseData = JsonSerializer.Serialize(new { success = true });
                    break;
                case "customerDisplay.status":
                    var displayManager = services.GetRequiredService<CustomerDisplayManager>();
                    var terminalStatus = await services.GetRequiredService<TerminalBootstrapService>().GetTerminalStatusAsync();
                    var terminalNode = JsonSerializer.SerializeToNode(terminalStatus);
                    var modules = terminalNode?["enabledModules"]?.AsArray()
                        .Select(value => value?.GetValue<string>())
                        .Where(value => !string.IsNullOrWhiteSpace(value))
                        .ToHashSet(StringComparer.OrdinalIgnoreCase) ?? new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    var entitled = modules.Contains("MODULE_PMS") || modules.Contains("MODULE_OPERATIONS");
                    var hasSecondaryDisplay = displayManager.HasSecondaryDisplay;
                    responseData = JsonSerializer.Serialize(new
                    {
                        success = true,
                        enabled = displayManager.IsEnabled,
                        open = displayManager.IsOpen,
                        supported = OperatingSystem.IsWindows() && entitled && hasSecondaryDisplay,
                        entitled,
                        secondaryDisplayDetected = hasSecondaryDisplay,
                        reason = !OperatingSystem.IsWindows() ? "Windows desktop is required" : !entitled ? "This terminal plan does not include customer display" : !hasSecondaryDisplay ? "Connect a second monitor and choose Extend in Windows display settings" : null,
                        experience = modules.Contains("MODULE_OPERATIONS") ? "FULL" : "BASIC"
                    });
                    break;
                case "customerDisplay.setEnabled":
                    var manager = services.GetRequiredService<CustomerDisplayManager>();
                    var currentTerminalStatus = await services.GetRequiredService<TerminalBootstrapService>().GetTerminalStatusAsync();
                    var currentNode = JsonSerializer.SerializeToNode(currentTerminalStatus);
                    var currentModules = currentNode?["enabledModules"]?.AsArray()
                        .Select(value => value?.GetValue<string>())
                        .Where(value => !string.IsNullOrWhiteSpace(value))
                        .ToHashSet(StringComparer.OrdinalIgnoreCase) ?? new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    if (!currentModules.Contains("MODULE_PMS") && !currentModules.Contains("MODULE_OPERATIONS"))
                        throw new UnauthorizedAccessException("Customer display is not included in this terminal plan.");
                    manager.SetEnabled(parameters?["enabled"]?.GetValue<bool>() ?? false);
                    responseData = JsonSerializer.Serialize(new { success = true, enabled = manager.IsEnabled });
                    break;
                case "system.getTerminalStatus":
                    responseData = await pmsInterop.GetTerminalStatusAsync();
                    break;
                case "system.getAppVersion":
                    responseData = pmsInterop.GetAppVersion();
                    break;
                case "system.getDesktopUpdateStatus":
                    responseData = pmsInterop.GetDesktopUpdateStatus();
                    break;
                case "system.openDesktopUpdate":
                    responseData = await pmsInterop.OpenDesktopUpdateAsync();
                    break;
                case "system.prepareDesktopUpdate":
                    responseData = await pmsInterop.PrepareDesktopUpdateAsync();
                    break;
                case "system.restartDesktopForUpdate":
                    responseData = await pmsInterop.RestartDesktopForUpdateAsync();
                    break;
                case "system.forceSync":
                    var syncEngine = LodgeCore.Desktop.Services.SyncEngine.Instance;
                    syncEngine?.TriggerManualSync();
                    responseData = System.Text.Json.JsonSerializer.Serialize(
                        new { success = syncEngine != null, started = syncEngine != null },
                        new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
                    break;
                case "system.refreshControlState":
                    var controlSyncEngine = LodgeCore.Desktop.Services.SyncEngine.Instance;
                    var controlStateRefreshed = controlSyncEngine != null
                        && await controlSyncEngine.RefreshControlStateAsync();
                    responseData = System.Text.Json.JsonSerializer.Serialize(
                        new { success = controlStateRefreshed, synced = controlStateRefreshed },
                        new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
                    break;
                case "system.getSyncHealth":
                    responseData = await pmsInterop.GetSyncHealthAsync();
                    break;
                case "system.getServiceHealth":
                    responseData = await pmsInterop.GetServiceHealthAsync();
                    break;
                case "system.activateTerminal":
                    responseData = await pmsInterop.ActivateTerminalAsync(
                        parameters?["enrollmentKey"]?.ToString() ?? "",
                        parameters?["outletId"]?.ToString() ?? "",
                        parameters?["terminalName"]?.ToString() ?? "",
                        parameters?["terminalType"]?.ToString()
                    );
                    break;
                case "system.getTerminalActivationOptions":
                    responseData = await pmsInterop.GetTerminalActivationOptionsAsync(
                        parameters?["enrollmentKey"]?.ToString() ?? ""
                    );
                    break;
                case "auth.getSession":
                    responseData = await pmsInterop.GetSessionAsync();
                    break;
                case "auth.provisionDevice":
                    responseData = await pmsInterop.ProvisionDeviceAsync(
                        parameters?["deviceToken"]?.ToString() ?? ""
                    );
                    break;
                case "auth.getActiveStaff":
                    responseData = await pmsInterop.GetActiveStaffAsync(parameters?["roleScope"]?.ToString());
                    break;
                case "auth.login":
                    responseData = await pmsInterop.LoginAsync(
                        parameters?["staffId"]?.ToString() ?? "",
                        parameters?["pin"]?.ToString() ?? "",
                        parameters?["bankingModel"]?.ToString() ?? ""
                    );
                    break;
                case "auth.clearSession":
                case "auth.logout":
                    responseData = await pmsInterop.ClearSessionAsync();
                    break;
                case "auth.lock":
                    responseData = await pmsInterop.LockSessionAsync();
                    break;
                case "properties.list":
                    responseData = await pmsInterop.GetPropertiesAsync();
                    break;
                case "corporateAccounts.list":
                    responseData = await pmsInterop.GetCorporateAccountsAsync(
                        parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "cityLedger.list":
                    responseData = await pmsInterop.GetFrontDeskCityLedgerAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "cityLedger.settle":
                    responseData = await pmsInterop.SettleCityLedgerAsync(parameters?.ToJsonString() ?? "{}");
                    break;
                case "cityLedger.advance":
                    responseData = await pmsInterop.ReceiveCorporateAdvanceAsync(parameters?.ToJsonString() ?? "{}");
                    break;
                case "hardware.readCard":
                    responseData = await hardwareInterop.ReadCardAsync();
                    break;
                case "hardware.encodeCard": // Legacy route — kept for backward compat but uses same security path
                    responseData = await hardwareInterop.EncodeCardAsync(
                        parameters?["roomId"]?.ToString() ?? "",
                        parameters?["lockCode"]?.ToString() ?? "",
                        parameters?["reservationId"]?.ToString() ?? "");
                    break;
                case "hardware.encodeMasterCard":
                    responseData = await hardwareInterop.EncodeMasterCardAsync(
                        parameters?["startDate"]?.ToString(),
                        parameters?["endDate"]?.ToString(),
                        parameters?["acknowledgedByStaffId"]?.ToString(),
                        parameters?["reason"]?.ToString());
                    break;
                case "hardware.cancelCard":
                    responseData = await hardwareInterop.CancelCardAsync();
                    break;
                case "hardware.getLockProvider":
                    responseData = await hardwareInterop.GetLockProviderTypeAsync();
                    break;
                case "hardware.setLockProvider":
                    responseData = await hardwareInterop.SetLockProviderTypeAsync(parameters?["provider"]?.ToString() ?? "");
                    break;
                case "hardware.getExtendedSettings":
                    responseData = await hardwareInterop.GetExtendedSettingsAsync();
                    break;
                case "hardware.setExtendedSettings":
                    responseData = await hardwareInterop.SetExtendedSettingsAsync(
                        parameters?["proUsbHotelCode"]?.ToString(),
                        parameters?["proUsbPort"]?.ToString());
                    break;
                case "hardware.openCashDrawer":
                    responseData = await pmsInterop.OpenCashDrawerAsync();
                    break;
                case "hardware.printReceipt":
                    responseData = await pmsInterop.PrintReceiptAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["receipt"]));
                    break;
                case "hardware.printKitchenTicket":
                    responseData = await pmsInterop.PrintKitchenTicketAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["ticket"]));
                    break;
                case "hardware.printLaundryTicket":
                    responseData = await pmsInterop.PrintLaundryTicketAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["ticket"]));
                    break;
                case "hardware.printLaundryDocuments":
                    responseData = await pmsInterop.PrintLaundryDocumentsAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["ticket"]));
                    break;
                case "hardware.printRegistrationCard":
                    responseData = await pmsInterop.PrintRegistrationCardAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["data"]));
                    break;
                case "hardware.printGuestFolio":
                    responseData = await pmsInterop.PrintGuestFolioAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["data"]));
                    break;
                case "hardware.printPaymentReceipt":
                    responseData = await pmsInterop.PrintPaymentReceiptAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["data"]));
                    break;
                case "hardware.printShiftReport":
                    responseData = await pmsInterop.PrintShiftReportAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["data"]));
                    break;
                case "hardware.sendToKds":
                    responseData = await pmsInterop.SendToKdsAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["order"]));
                    break;
                case "hardware.updateKdsStatus":
                    responseData = await pmsInterop.UpdateKdsStatusAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["itemId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? "");
                    break;
                case "reservations.get":
                    responseData = await pmsInterop.GetReservationAsync(parameters?["id"]?.ToString() ?? "");
                    break;
                case "reservations.checkIn":
                    string resId = parameters?["id"]?.ToString() ?? "";
                    bool bypassKeycard = false;
                    if (parameters != null && parameters["bypassKeycard"] != null)
                    {
                        bool.TryParse(parameters["bypassKeycard"]?.ToString(), out bypassKeycard);
                    }
                    bool manualKey = false;
                    if (parameters != null && parameters["manualKey"] != null)
                    {
                        bool.TryParse(parameters["manualKey"]?.ToString(), out manualKey);
                    }
                    var encodedRoomId = parameters?["encodedRoomId"]?.ToString() ?? "";
                    var encodeData = parameters?["encodeData"]?.ToString();
                    bool overrideDeposit = false;
                    if (parameters != null && parameters["overrideDeposit"] != null)
                    {
                        bool.TryParse(parameters["overrideDeposit"]?.ToString(), out overrideDeposit);
                    }
                    string? acknowledgedByStaffId = parameters?["acknowledgedByStaffId"]?.ToString();
                    string? bypassReason = parameters?["reason"]?.ToString();
                    string? bypassOpId = parameters?["operationId"]?.ToString();
                    responseData = await pmsInterop.ProcessCheckInAsync(resId, bypassKeycard, encodedRoomId, encodeData, overrideDeposit, acknowledgedByStaffId, bypassReason, bypassOpId, manualKey);
                    break;
                case "reservations.checkOut":
                    string outResId = parameters?["id"]?.ToString() ?? "";
                    var checkOutManagerId = parameters?["managerId"]?.ToString();
                    var checkOutManagerPin = parameters?["managerPin"]?.ToString();
                    var checkOutReason = parameters?["reason"]?.ToString();
                    responseData = await pmsInterop.ProcessCheckOutAsync(outResId, checkOutManagerId, checkOutManagerPin, checkOutReason);
                    break;
                case "reservations.requestSkipperCheckoutApproval":
                    var skipperReservationId = parameters?["id"]?.ToString() ?? "";
                    var skipperReason = parameters?["reason"]?.ToString() ?? "";
                    responseData = await pmsInterop.RequestSkipperCheckoutApprovalAsync(skipperReservationId, skipperReason);
                    break;
                case "folios.requestGuestFolioTransfer":
                    var transferSourceFolioId = parameters?["sourceFolioId"]?.ToString() ?? "";
                    var transferTargetFolioId = parameters?["targetFolioId"]?.ToString() ?? "";
                    var transferAmount = decimal.TryParse(parameters?["amount"]?.ToString(), out var parsedTransferAmount) ? parsedTransferAmount : 0m;
                    var transferReason = parameters?["reason"]?.ToString() ?? "";
                    responseData = await pmsInterop.RequestGuestFolioTransferAsync(transferSourceFolioId, transferTargetFolioId, transferAmount, transferReason);
                    break;
                case "dashboard.get":
                    responseData = await pmsInterop.GetDashboardAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "sync.retryDeadLetters":
                    responseData = await pmsInterop.RetryDeadLetterEventsAsync();
                    break;
                case "guests.list":
                    responseData = await pmsInterop.GetGuestsAsync();
                    break;
                case "guests.search":
                    responseData = await pmsInterop.SearchGuestsAsync(parameters?["query"]?.ToString() ?? "");
                    break;
                case "laundry.getItems":
                    responseData = await pmsInterop.GetLaundryItemsAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "laundry.getOrders":
                    responseData = await pmsInterop.GetLaundryOrdersAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString()
                    );
                    break;
                case "laundry.createOrder":
                    responseData = await pmsInterop.CreateLaundryOrderAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "laundry.updateOrderStatus":
                    responseData = await pmsInterop.UpdateLaundryOrderStatusAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? ""
                    );
                    break;
                case "laundry.deliverOrder":
                    responseData = await pmsInterop.DeliverLaundryOrderAsync(parameters?["orderId"]?.ToString() ?? "");
                    break;
                case "guests.update":
                    responseData = await pmsInterop.UpdateGuestAsync(
                        parameters?["guestId"]?.ToString() ?? "",
                        System.Text.Json.JsonSerializer.Serialize(parameters?["guestData"])
                    );
                    break;
                case "roomTypes.list":
                    responseData = await pmsInterop.GetRoomTypesAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "reservations.lookupByRoom":
                    responseData = await pmsInterop.LookupReservationByRoomAsync(parameters?["roomNo"]?.ToString() ?? "", parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "reservations.create":
                    responseData = await pmsInterop.CreateReservationAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "reservationParties.create":
                    responseData = await pmsInterop.CreateReservationPartyAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "reservationParties.get":
                    responseData = await pmsInterop.GetReservationPartyAsync(parameters?["partyId"]?.ToString() ?? "");
                    break;
                case "reservationParties.addMember":
                    responseData = await pmsInterop.AddReservationPartyMemberAsync(parameters?["partyId"]?.ToString() ?? "", parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "rooms.list":
                    responseData = await pmsInterop.GetRoomsAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "rooms.getAvailable":
                    responseData = await pmsInterop.GetAvailableRoomsAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["roomTypeId"]?.ToString() ?? "",
                        parameters?["checkIn"]?.ToString() ?? "",
                        parameters?["checkOut"]?.ToString() ?? "");
                    break;
                case "rooms.getActiveReservation":
                    responseData = await pmsInterop.GetActiveReservationByRoomAsync(parameters?["roomId"]?.ToString() ?? "");
                    break;
                case "rooms.updateStatus":
                    responseData = await pmsInterop.UpdateRoomStatusAsync(
                        parameters?["roomId"]?.ToString() ?? "",
                        parameters?["newStatus"]?.ToString() ?? "",
                        parameters?["source"]?.ToString() ?? "");
                    break;
                case "reservations.list":
                    responseData = await pmsInterop.GetActiveReservationsAsync();
                    break;
                case "reservations.history":
                    responseData = await pmsInterop.GetActiveReservationsAsync(includeCancelled: true);
                    break;
                case "guestCredits.list":
                    responseData = await pmsInterop.GetGuestCreditsAsync();
                    break;
                case "guestCredits.apply":
                    responseData = await pmsInterop.ApplyGuestCreditAsync(
                        parameters?["payload"]?.ToString() ?? "{}");
                    break;
                case "guestCredits.requestApplication":
                    responseData = await pmsInterop.RequestGuestCreditApplicationAsync(
                        parameters?["payload"]?.ToString() ?? "{}");
                    break;
                case "sync.outbox":
                    responseData = await pmsInterop.GetOutboxEventsAsync();
                    break;
                case "sync.offlineBookingNotifications":
                    responseData = await pmsInterop.GetOfflineBookingNotificationsAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "sync.acknowledgeOfflineBookingNotification":
                    responseData = await pmsInterop.AcknowledgeOfflineBookingNotificationAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["notificationId"]?.ToString() ?? "");
                    break;
                case "sync.recoverPosShiftLocked":
                    responseData = await pmsInterop.RecoverPosShiftLockedAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "refunds.list":
                    responseData = await pmsInterop.GetRefundRequestsAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "refunds.request":
                    responseData = await pmsInterop.RequestRefundAsync(parameters?.ToJsonString() ?? "{}");
                    break;
                case "sync.events":
                    responseData = await pmsInterop.GetSyncEventsAsync();
                    break;
                case "reservations.extendStay":
                    responseData = await pmsInterop.ExtendStayAsync(
                        parameters?["reservationId"]?.ToString() ?? "",
                        parameters?["newCheckOutDate"]?.ToString() ?? "");
                    break;
                case "reservations.recordKeycardEncoding":
                    responseData = await pmsInterop.RecordKeycardEncodingAsync(
                        parameters?["reservationId"]?.ToString() ?? "",
                        parameters?["roomId"]?.ToString() ?? "",
                        parameters?["encodeData"]?.ToString());
                    break;
                case "reservations.previewExtendStay":
                    responseData = await pmsInterop.PreviewExtendStayAsync(
                        parameters?["reservationId"]?.ToString() ?? "",
                        parameters?["newCheckOutDate"]?.ToString() ?? "");
                    break;
                case "reservations.update":
                    responseData = await pmsInterop.EditReservationAsync(parameters?.ToString() ?? "{}");
                    break;
                case "reservations.cancel":
                    responseData = await pmsInterop.CancelReservationAsync(
                        parameters?["id"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "");
                    break;
                case "reservations.lateArrival":
                    responseData = await pmsInterop.MarkLateArrivalAsync(parameters?["id"]?.ToString() ?? "", parameters?["notes"]?.ToString() ?? "");
                    break;
                case "reservations.noShow":
                    responseData = await pmsInterop.AssessNoShowAsync(parameters?["id"]?.ToString() ?? "", parameters?["overrideLateArrival"]?.GetValue<bool>() ?? false, parameters?["reason"]?.ToString() ?? "");
                    break;
                case "reservations.reinstate":
                    responseData = await pmsInterop.ReinstateReservationAsync(parameters?["id"]?.ToString() ?? "", parameters?["reason"]?.ToString() ?? "", parameters?["newCheckInDate"]?.ToString() ?? "");
                    break;
                case "reservations.reassignRoom":
                    responseData = await pmsInterop.ReassignRoomAsync(parameters?.ToString() ?? "{}");
                    break;
                case "folios.get":
                    responseData = await pmsInterop.GetFolioAsync(parameters?["id"]?.ToString() ?? "");
                    break;
                case "eventInvoices.list":
                    responseData = await pmsInterop.GetEventInvoicesAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["search"]?.ToString());
                    break;
                case "eventSchedule.list":
                    responseData = await pmsInterop.GetEventScheduleAsync(
                        parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "eventHalls.list":
                    responseData = await pmsInterop.GetEventHallsAsync(
                        parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "reservations.getStayTimingPolicy":
                    responseData = await pmsInterop.GetStayTimingPolicyAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "reservations.updateStayTiming":
                    responseData = await pmsInterop.UpdateStayTimingAsync(parameters?.ToString() ?? "{}");
                    break;
                case "roomBlocks.list":
                    responseData = await pmsInterop.ListRoomBlocksAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["roomId"]?.ToString());
                    break;
                case "roomBlocks.create":
                    responseData = await pmsInterop.CreateRoomBlockAsync(parameters?.ToString() ?? "{}");
                    break;
                case "roomBlocks.cancel":
                    responseData = await pmsInterop.CancelRoomBlockAsync(parameters?["id"]?.ToString() ?? "");
                    break;
                case "guestRequests.getCatalog":
                    responseData = await pmsInterop.GetGuestServiceCatalogAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "guestRequests.list":
                    responseData = await pmsInterop.ListGuestRequestsAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString(),
                        parameters?["type"]?.ToString());
                    break;
                case "guestRequests.create":
                    responseData = await pmsInterop.CreateGuestRequestAsync(parameters?.ToString() ?? "{}");
                    break;
                case "guestRequests.updateStatus":
                    responseData = await pmsInterop.UpdateGuestRequestStatusAsync(
                        parameters?["id"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? "COMPLETED");
                    break;
                case "guestRequests.reply":
                    responseData = await pmsInterop.ReplyGuestRequestAsync(
                        parameters?["id"]?.ToString() ?? "",
                        parameters?["replyText"]?.ToString() ?? "",
                        parameters?["status"]?.ToString());
                    break;
                case "guests.updateAlert":
                    responseData = await pmsInterop.UpdateGuestAlertAsync(parameters?.ToString() ?? "{}");
                    break;
                case "reservations.updatePriorities":
                    responseData = await pmsInterop.UpdateReservationPrioritiesAsync(parameters?.ToString() ?? "{}");
                    break;
                case "lostAndFound.list":
                    responseData = await pmsInterop.ListLostAndFoundAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString(),
                        parameters?["category"]?.ToString());
                    break;
                case "lostAndFound.create":
                    responseData = await pmsInterop.CreateLostAndFoundAsync(parameters?.ToString() ?? "{}");
                    break;
                case "lostAndFound.update":
                    responseData = await pmsInterop.UpdateLostAndFoundAsync(parameters?.ToString() ?? "{}");
                    break;
                case "shiftLogs.list":
                    responseData = await pmsInterop.ListShiftLogsAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["filter"]?.ToString(),
                        parameters?["category"]?.ToString());
                    break;
                case "shiftLogs.create":
                    responseData = await pmsInterop.CreateShiftLogAsync(parameters?.ToString() ?? "{}");
                    break;
                case "shiftLogs.update":
                    responseData = await pmsInterop.UpdateShiftLogAsync(
                        parameters?["id"]?.ToString() ?? "",
                        parameters?["action"]?.ToString() ?? "ACKNOWLEDGE");
                    break;
                case "folios.addPayment":
                    responseData = await pmsInterop.RecordPaymentAsync(
                        parameters?["folioId"]?.ToString() ?? "",
                        parameters?["payment"]?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["payment"]?["method"]?.ToString() ?? "",
                        parameters?["payment"]?["idempotencyKey"]?.ToString() ?? parameters?["idempotencyKey"]?.ToString(),
                        parameters?["payment"]?["eventInvoiceId"]?.ToString(),
                        parameters?["payment"]?["notes"]?.ToString());
                    break;
                case "folios.addDeposit":
                    responseData = await pmsInterop.RecordAdvanceDepositAsync(
                        parameters?["folioId"]?.ToString() ?? "",
                        parameters?["deposit"]?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["deposit"]?["method"]?.ToString() ?? "",
                        parameters?["deposit"]?["reference"]?.ToString(),
                        parameters?["deposit"]?["notes"]?.ToString(),
                        parameters?["deposit"]?["idempotencyKey"]?.ToString() ?? parameters?["idempotencyKey"]?.ToString());
                    break;
                case "folios.requestPaymentCorrection":
                    responseData = await pmsInterop.RequestPaymentCorrectionAsync(
                        parameters?["paymentId"]?.ToString() ?? "",
                        parameters?["correction"]?.ToJsonString() ?? "{}");
                    break;
                case "folios.addCharge":
                    responseData = await pmsInterop.RecordChargeAsync(
                        parameters?["folioId"]?.ToString() ?? "",
                        parameters?["charge"]?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["charge"]?["description"]?.ToString() ?? "",
                        parameters?["charge"]?["idempotencyKey"]?.ToString() ?? parameters?["idempotencyKey"]?.ToString());
                    break;
                case "nightAudit.postRoomCharges":
                    responseData = await pmsInterop.PostNightAuditRoomChargesAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["businessDate"]?.ToString());
                    break;
                case "frontdesk.session.get":
                    responseData = await pmsInterop.GetFrontdeskSessionAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "frontdesk.session.summary":
                    responseData = await pmsInterop.GetFrontdeskSessionSummaryAsync(parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "frontdesk.cashAccounts.list":
                    responseData = await pmsInterop.GetFrontdeskCashAccountsAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "frontdesk.report.get":
                    responseData = await pmsInterop.GetFrontdeskReconciliationReportAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["startDate"]?.ToString() ?? "",
                        parameters?["endDate"]?.ToString() ?? "");
                    break;
                case "frontdesk.session.open":
                    responseData = await pmsInterop.OpenFrontdeskSessionAsync(parameters?["propertyId"]?.ToString() ?? "", parameters?["cashAccountId"]?.ToString() ?? "", parameters?["openingFloat"]?.GetValue<decimal>() ?? 0);
                    break;
                case "frontdesk.session.close":
                    {
                        var declaredNode = parameters?["declaredCash"];
                        if (declaredNode == null || string.IsNullOrWhiteSpace(declaredNode.ToString()))
                        {
                            responseData = JsonSerializer.Serialize(new { success = false, error = "Declared cash is required to close a Front Desk shift." });
                            break;
                        }
                        var declaredVal = declaredNode.GetValue<decimal>();
                        if (declaredVal < 0m)
                        {
                            responseData = JsonSerializer.Serialize(new { success = false, error = "Declared cash must be a non-negative amount." });
                            break;
                        }
                        responseData = await pmsInterop.CloseFrontdeskSessionAsync(parameters?["sessionId"]?.ToString() ?? "", declaredVal);
                        break;
                    }
                case "frontdesk.session.reconcile":
                    responseData = await pmsInterop.ReconcileFrontdeskSessionAsync(parameters?["sessionId"]?.ToString() ?? "", parameters?["decision"]?.ToString() ?? "", parameters?["notes"]?.ToString());
                    break;
                case "keycards.encode":
                    var hardwareResponse = await hardwareInterop.EncodeCardAsync(
                        parameters?["roomId"]?.ToString() ?? "",
                        parameters?["lockCode"]?.ToString() ?? "",
                        parameters?["reservationId"]?.ToString() ?? "");
                    var hardwareNode = JsonNode.Parse(hardwareResponse);
                    if (hardwareNode?["success"]?.GetValue<bool>() == true && !string.IsNullOrWhiteSpace(parameters?["reservationId"]?.ToString()))
                    {
                        var recordResponse = await pmsInterop.RecordKeycardEncodingAsync(
                            parameters?["reservationId"]?.ToString() ?? "",
                            parameters?["roomId"]?.ToString() ?? "",
                            hardwareNode["data"]?.ToJsonString());
                        var recordNode = JsonNode.Parse(recordResponse);
                        if (recordNode?["success"]?.GetValue<bool>() != true)
                        {
                            responseData = JsonSerializer.Serialize(new
                            {
                                success = false,
                                error = $"Card encoded, but local card record failed: {recordNode?["error"]?.ToString() ?? "Unknown local recording error."}",
                                data = hardwareNode["data"]
                            });
                            break;
                        }
                    }
                    responseData = hardwareResponse;
                    break;
                case "keycards.read":
                    responseData = await hardwareInterop.ReadCardAsync();
                    break;
                case "keycards.cancel":
                    responseData = await hardwareInterop.CancelCardAsync();
                    break;
                case "housekeeping.list":
                    responseData = await pmsInterop.GetHousekeepingTasksAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "housekeeping.updateTask":
                    responseData = await pmsInterop.UpdateHousekeepingTaskStatusAsync(
                        parameters?["taskId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? "");
                    break;
                case "maintenance.list":
                    responseData = await pmsInterop.GetMaintenanceTicketsAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "maintenance.createTicket":
                    responseData = await pmsInterop.CreateMaintenanceTicketAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "maintenance.resolveTicket":
                    responseData = await pmsInterop.ResolveMaintenanceTicketAsync(
                        parameters?["ticketId"]?.ToString() ?? "");
                    break;
                case "receipts.generate":
                    responseData = await pmsInterop.GenerateReceiptAsync(parameters?["folioId"]?.ToString() ?? "");
                    break;
                case "pos.getProducts":
                    responseData = await pmsInterop.GetPosProductsAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["outletId"]?.ToString() ?? "");
                    break;
                case "pos.createOrder":
                    responseData = await pmsInterop.CreatePosOrderAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "pool.createEntry":
                    responseData = await pmsInterop.CreatePoolEntryAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "pool.updateEntryStatus":
                    responseData = await pmsInterop.UpdatePoolEntryStatusAsync(parameters?["entryId"]?.ToString() ?? "", parameters?["status"]?.ToString() ?? "");
                    break;
                case "pool.createSale":
                    responseData = await pmsInterop.CreatePoolSaleAsync(parameters?["data"]?.ToString() ?? "");
                    break;
                case "pool.getEntries":
                    responseData = await pmsInterop.GetPoolEntriesAsync(parameters?["propertyId"]?.ToString() ?? "", parameters?["status"]?.ToString());
                    break;
                case "pool.getSnapshot":
                    responseData = await pmsInterop.GetPoolSnapshotAsync(parameters?["propertyId"]?.ToString() ?? "");
                    break;
                case "pool.searchGuests":
                    responseData = await pmsInterop.SearchPoolGuestsAsync(parameters?["query"]?.ToString() ?? "");
                    break;
                case "pool.applyOperation":
                    responseData = await pmsInterop.ApplyPoolOperationAsync(
                        parameters?["action"]?.ToString() ?? "",
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getSnapshot":
                    responseData = await pmsInterop.SpaGetSnapshotAsync(
                        parameters?["spaLocationId"]?.ToString(),
                        parameters?["date"]?.ToString());
                    break;
                case "spa.searchCustomers":
                    responseData = await pmsInterop.SpaSearchCustomersAsync(
                        parameters?["query"]?.ToString() ?? "",
                        parameters?["propertyId"]?.ToString());
                    break;
                case "spa.registerCustomer":
                    responseData = await pmsInterop.SpaRegisterCustomerAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.createAppointment":
                    responseData = await pmsInterop.SpaCreateAppointmentAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.updateAppointmentStatus":
                    responseData = await pmsInterop.SpaUpdateAppointmentStatusAsync(
                        parameters?["appointmentId"]?.ToString() ?? "",
                        parameters?["action"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString());
                    break;
                case "spa.rescheduleAppointment":
                    responseData = await pmsInterop.SpaRescheduleAppointmentAsync(
                        parameters?["appointmentId"]?.ToString() ?? "",
                        parameters?["scheduledStart"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString());
                    break;
                case "spa.assignAppointmentTherapist":
                    responseData = await pmsInterop.SpaAssignAppointmentTherapistAsync(
                        parameters?["appointmentId"]?.ToString() ?? "",
                        parameters?["itemId"]?.ToString() ?? "",
                        parameters?["therapistId"]?.ToString() ?? "",
                        parameters?["roomId"]?.ToString());
                    break;
                case "spa.transitionSession":
                    responseData = await pmsInterop.SpaTransitionSessionAsync(
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["action"]?.ToString() ?? "",
                        parameters?["payloadJson"]?.ToString() ?? "{}");
                    break;
                case "spa.updateRoomStatus":
                    responseData = await pmsInterop.SpaUpdateRoomStatusAsync(
                        parameters?["roomId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? "AVAILABLE");
                    break;
                case "spa.getInventory":
                    responseData = await pmsInterop.SpaGetInventoryAsync(
                        parameters?["spaLocationId"]?.ToString());
                    break;
                case "spa.upsertInventoryItem":
                    responseData = await pmsInterop.SpaUpsertInventoryItemAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.updateRetailBarcode":
                    responseData = await pmsInterop.SpaUpdateRetailBarcodeAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.receiveStockBatch":
                    responseData = await pmsInterop.SpaReceiveStockBatchAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.adjustStock":
                    responseData = await pmsInterop.SpaAdjustStockAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.saveServiceBom":
                    responseData = await pmsInterop.SpaSaveServiceBomAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getPosWorkspace":
                    responseData = await pmsInterop.SpaGetPosWorkspaceAsync(
                        parameters?["spaLocationId"]?.ToString());
                    break;
                case "spa.checkoutPosOrder":
                    responseData = await pmsInterop.SpaCheckoutPosOrderAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.refundPosOrder":
                    responseData = await pmsInterop.SpaRefundPosOrderAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.updateOrderFulfillment":
                    responseData = await pmsInterop.SpaUpdateOrderFulfillmentAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getShiftOverview":
                    responseData = await pmsInterop.SpaGetShiftOverviewAsync(
                        parameters?["spaLocationId"]?.ToString());
                    break;
                case "spa.manageShift":
                    responseData = await pmsInterop.SpaManageShiftAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getMemberships":
                    responseData = await pmsInterop.SpaGetMembershipsAsync(
                        parameters?["spaLocationId"]?.ToString());
                    break;
                case "spa.createMembershipAction":
                    responseData = await pmsInterop.SpaCreateMembershipActionAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.redeemCredit":
                    responseData = await pmsInterop.SpaRedeemCreditAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getLoyalty":
                    responseData = await pmsInterop.SpaGetLoyaltyAsync(
                        parameters?["guestId"]?.ToString());
                    break;
                case "spa.updateLoyaltyProgram":
                    responseData = await pmsInterop.SpaUpdateLoyaltyProgramAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.adjustLoyaltyPoints":
                    responseData = await pmsInterop.SpaAdjustLoyaltyPointsAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getGiftCards":
                    responseData = await pmsInterop.SpaGetGiftCardsAsync();
                    break;
                case "spa.redeemGiftCard":
                    responseData = await pmsInterop.SpaRedeemGiftCardAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "spa.getExpenses":
                    responseData = await pmsInterop.SpaGetExpensesAsync(
                        parameters?.ToString() ?? "{}");
                    break;
                case "spa.createExpense":
                    responseData = await pmsInterop.SpaCreateExpenseAsync(
                        parameters?["data"]?.ToString() ?? "{}");
                    break;
                case "pos.splitCheck":
                    var itemIdsNode = parameters?["itemIds"] as JsonArray;
                    var itemIdsList = itemIdsNode?.Select(x => x?.ToString() ?? "").Where(x => !string.IsNullOrEmpty(x)).ToList() ?? new List<string>();
                    responseData = await pmsInterop.SplitCheckAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        itemIdsList);
                    break;
                case "pos.undoSplitCheck":
                    responseData = await pmsInterop.UndoSplitCheckAsync(
                        parameters?["orderId"]?.ToString() ?? "");
                    break;
                case "pos.updateOrderStatus":
                    responseData = await pmsInterop.UpdateOrderStatusAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "");
                    break;
                case "pos.acknowledgeRoomServiceOrder":
                    responseData = await pmsInterop.AcknowledgeRoomServiceOrderAsync(
                        parameters?["orderId"]?.ToString() ?? "");
                    break;
                case "pos.rejectRoomServiceOrder":
                    responseData = await pmsInterop.RejectRoomServiceOrderAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "Order declined by kitchen staff.");
                    break;
                case "approvals.requestItemModification":
                    responseData = await pmsInterop.RequestItemModificationAsync(parameters?.ToJsonString() ?? "{}");
                    break;
                case "approvals.requestDiscount":
                    responseData = await pmsInterop.RequestDiscountAsync(parameters?.ToJsonString() ?? "{}");
                    break;
                case "approvals.requestComplimentary":
                    responseData = await pmsInterop.RequestComplimentaryAsync(parameters?.ToJsonString() ?? "{}");
                    break;
                case "pos.payOrder":
                    responseData = await pmsInterop.PayOrderAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["paymentData"]?.ToString() ?? "");
                    break;
                case "pos.getWaiterTickets":
                    responseData = await pmsInterop.GetWaiterTicketsAsync(
                        parameters?["outletId"]?.ToString() ?? "",
                        parameters?["operatorToken"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "pos.fireKot":
                    var kotItemIdsNode = parameters?["itemIds"] as System.Text.Json.Nodes.JsonArray;
                    var kotItemIdsList = kotItemIdsNode?.Select(x => x?.ToString() ?? "").Where(x => !string.IsNullOrEmpty(x)).ToList() ?? new List<string>();
                    responseData = await pmsInterop.FireKotAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        kotItemIdsList);
                    break;
                case "pos.fireItems":
                    responseData = await pmsInterop.FireItemsAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["items"]?.ToString() ?? "");
                    break;
                case "pos.getActiveOrders":
                    responseData = await pmsInterop.GetActiveOrdersAsync(
                        parameters?["filter"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString(),
                        int.TryParse(parameters?["page"]?.ToString(), out var activeOrdersPage) ? activeOrdersPage : 1,
                        int.TryParse(parameters?["pageSize"]?.ToString(), out var activeOrdersPageSize) ? activeOrdersPageSize : 50);
                    break;
                case "pos.pendingRoomServiceSummary":
                    responseData = await pmsInterop.GetPendingRoomServiceOrderSummaryAsync(
                        parameters?["propertyId"]?.ToString() ?? "");
                    break;

                case "pos.getOrder":
                    responseData = await pmsInterop.GetOrderAsync(parameters?["orderId"]?.ToString() ?? "");
                    break;
                case "pos.getReceipt":
                    responseData = await pmsInterop.GetReceiptAsync(parameters?["orderId"]?.ToString() ?? "");
                    break;
                case "pos.getServerOrders":
                    responseData = await pmsInterop.GetServerOrdersAsync(
                        parameters?["range"]?.ToString() ?? "today",
                        parameters?["statusFilter"]?.ToString() ?? "all",
                        parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "pos.getServerSales":
                    responseData = await pmsInterop.GetServerSalesAsync(
                        parameters?["range"]?.ToString() ?? "today",
                        parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "pos.getCashMovements":
                    responseData = await pmsInterop.GetCashMovementsAsync(parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "pos.createCashMovement":
                    responseData = await pmsInterop.CreateCashMovementAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["type"]?.ToString() ?? "",
                        parameters?["reasonCode"]?.ToString() ?? "",
                        parameters?["notes"]?.ToString() ?? "",
                        parameters?["receiptReference"]?.ToString() ?? "",
                        parameters?["managerId"]?.ToString() ?? "",
                        parameters?["managerPin"]?.ToString() ?? "");
                    break;
                case "pos.getSessionSettlementDetails":
                    responseData = await pmsInterop.GetSessionSettlementDetailsAsync(parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "pos.settleSession":
                    responseData = await pmsInterop.SettleSessionAsync(
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["actualCash"]?.GetValue<decimal>() ?? 0,
                        parameters?["operatorId"]?.ToString() ?? "",
                        parameters?["authorizerId"]?.ToString() ?? "");
                    break;
                case "pos.startSession":
                    responseData = await pmsInterop.OpenPosSessionAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["outletId"]?.ToString() ?? "",
                        parameters?["bankType"]?.ToString() ?? "SERVER",
                        parameters?["bankingModel"]?.ToString() ?? "SERVER_BANKING",
                        parameters?["openingCash"]?.GetValue<decimal>() ?? 0);
                    break;
                case "pos.closeSession":
                    responseData = await pmsInterop.ClosePosSessionAsync(
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["actualCash"]?.GetValue<decimal>() ?? 0,
                        parameters?["cashPaidOut"]?.GetValue<decimal>() ?? 0);
                    break;
                case "pos.getPendingOrdersForSession":
                    responseData = await pmsInterop.GetPendingOrdersForSessionAsync(
                        parameters?["sessionId"]?.ToString() ?? ""
                    );
                    break;

                case "pos.getPendingHandovers":
                    responseData = await pmsInterop.GetPendingHandoversAsync(
                        parameters?["propertyId"]?.ToString() ?? ""
                    );
                    break;
                case "pos.getCashOfficeOverview":
                    responseData = await pmsInterop.GetCashOfficeOverviewAsync(
                        parameters?["propertyId"]?.ToString() ?? ""
                    );
                    break;
                case "pos.openSafe":
                    responseData = await pmsInterop.OpenSafeAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["managerId"]?.ToString() ?? "",
                        parameters?["managerPin"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? ""
                    );
                    break;
                case "pos.getSafeLedger":
                    responseData = await pmsInterop.GetSafeLedgerAsync(
                        parameters?["propertyId"]?.ToString() ?? ""
                    );
                    break;
                case "pos.recordBankDeposit":
                    responseData = await pmsInterop.RecordBankDepositAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["reference"]?.ToString() ?? "",
                        parameters?["managerId"]?.ToString() ?? "",
                        parameters?["managerPin"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? ""
                    );
                    break;
                case "pos.voidWholeOrder":
                    responseData = await pmsInterop.VoidWholeOrderAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "Customer request",
                        parameters?["supervisorPin"]?.ToString() ?? "",
                        parameters?["isBarOrder"]?.GetValue<bool>() ?? false);
                    break;
                case "pos.authorizeVoid":
                    responseData = await pmsInterop.AuthorizeVoidAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["orderItemId"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "",
                        parameters?["supervisorPin"]?.ToString() ?? "");
                    break;
                case "pos.recordRefund":
                    responseData = await pmsInterop.RecordRefundAsync(
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["method"]?.ToString() ?? "",
                        parameters?["supervisorPin"]?.ToString() ?? "");
                    break;
                case "pos.authorizeCashMovement":
                    responseData = await pmsInterop.AuthorizeCashMovementAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["amount"]?.GetValue<decimal>() ?? 0,
                        parameters?["type"]?.ToString() ?? "",
                        parameters?["reasonCode"]?.ToString() ?? "",
                        parameters?["notes"]?.ToString() ?? "",
                        parameters?["supervisorPin"]?.ToString() ?? "");
                    break;
                case "pos.logReceipt":
                    responseData = await pmsInterop.LogReceiptPrintAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["orderId"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["type"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "",
                        parameters?["printCount"]?.GetValue<int>() ?? 1);
                    break;
                case "pos.authenticateOperator":
                    responseData = await pmsInterop.AuthenticateOperatorAsync(
                        parameters?["staffId"]?.ToString() ?? "",
                        parameters?["pin"]?.ToString() ?? "",
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["outletId"]?.ToString() ?? "",
                        parameters?["deviceId"]?.ToString() ?? "");
                    break;
                case "pos.startEmergencyBank":
                    responseData = await pmsInterop.StartEmergencyBankAsync(
                        parameters?["managerId"]?.ToString() ?? "",
                        parameters?["pin"]?.ToString() ?? "",
                        parameters?["reason"]?.ToString() ?? "",
                        parameters?["operatorToken"]?.ToString() ?? "");
                    break;
                case "pos.keepAlive":
                    responseData = await pmsInterop.KeepAliveAsync();
                    break;
                case "pos.validateSupervisorPin":
                    responseData = await pmsInterop.ValidateSupervisorPinAsync(
                        parameters?["pin"]?.ToString() ?? "");
                    break;
                case "pos.getCurrentOperator":
                    responseData = await pmsInterop.GetCurrentOperatorAsync(
                        parameters?["sessionId"]?.ToString() ?? "",
                        parameters?["operatorToken"]?.ToString() ?? "");
                    break;
                case "pos.getActiveStaff":
                    responseData = await pmsInterop.GetActiveStaffAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        null,
                        parameters?["outletId"]?.ToString());
                    break;
                case "pos.getCategories":
                    responseData = await pmsInterop.GetCategoriesAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["outletId"]?.ToString() ?? "");
                    break;
                case "pos.getFloorPlans":
                    responseData = await pmsInterop.GetFloorPlansAsync(parameters?["outletId"]?.ToString() ?? "");
                    break;
                case "pos.getTables":
                    responseData = await pmsInterop.GetTablesAsync(parameters?["floorPlanId"]?.ToString() ?? "");
                    break;
                case "pos.transferOrderToTable":
                    responseData = await pmsInterop.TransferOrderToTableAsync(parameters?["orderId"]?.ToString() ?? "", parameters?["targetTableId"]?.ToString() ?? "");
                    break;
                case "pos.mergeOpenOrders":
                    responseData = await pmsInterop.MergeOpenOrdersAsync(parameters?["sourceOrderId"]?.ToString() ?? "", parameters?["targetOrderId"]?.ToString() ?? "");
                    break;
                case "pos.getProductModifiers":
                    responseData = await pmsInterop.GetProductModifiersAsync(parameters?["productId"]?.ToString() ?? "");
                    break;
                case "pos.getProductionBatches":
                    responseData = await pmsInterop.GetProductionBatchesAsync(
                        parameters?["outletId"]?.ToString() ?? "",
                        parameters?["station"]?.ToString() ?? "KITCHEN");
                    break;
                case "pos.updateBatchStatus":
                    responseData = await pmsInterop.UpdateBatchStatusAsync(
                        parameters?["batchId"]?.ToString() ?? "",
                        parameters?["status"]?.ToString() ?? "");
                    break;
                case "pos.getSessionContext":
                    responseData = await pmsInterop.GetSessionContextAsync(parameters?["sessionId"]?.ToString() ?? "");
                    break;
                case "pos.getAuthorizedOutlets":
                    responseData = await pmsInterop.GetAuthorizedOutletsAsync(
                        parameters?["propertyId"]?.ToString() ?? "",
                        parameters?["deviceId"]?.ToString() ?? "");
                    break;

                case "pos.getInHouseGuests":
                    responseData = await pmsInterop.GetInHouseGuestsAsync(
                        parameters?["query"]?.ToString() ?? "");
                    break;
                case "pos.getBreakfastEntitlement":
                    responseData = await pmsInterop.GetBreakfastEntitlementAsync(
                        parameters?["reservationId"]?.ToString() ?? "",
                        parameters?["roomNumber"]?.ToString() ?? "");
                    break;
                case "pos.getBreakfastEntitlements":
                    responseData = await pmsInterop.GetBreakfastEntitlementsAsync();
                    break;
                case "pos.redeemBreakfast":
                    responseData = await pmsInterop.RedeemBreakfastAsync(System.Text.Json.JsonSerializer.Serialize(parameters));
                    break;
                case "hardware.printBreakfastEntitlements":
                    responseData = await pmsInterop.PrintBreakfastEntitlementsAsync(
                        System.Text.Json.JsonSerializer.Serialize(parameters?["data"]));
                    break;


                // ── Printer Management ────────────────────────────────────────
                case "hardware.getPrinters":
                    responseData = await pmsInterop.GetPrintersAsync();
                    break;
                case "hardware.savePrinter":
                    responseData = await pmsInterop.SavePrinterAsync(
                        parameters?["config"]?.ToString() ?? "{}");
                    break;
                case "hardware.deletePrinter":
                    responseData = await pmsInterop.DeletePrinterAsync(
                        parameters?["id"]?.ToString() ?? "");
                    break;
                case "hardware.testPrinter":
                    responseData = await pmsInterop.TestPrinterAsync(
                        parameters?["config"]?.ToString() ?? "{}");
                    break;
                case "hardware.getAvailableHardwarePrinters":
                    responseData = await pmsInterop.GetAvailableHardwarePrintersAsync();
                    break;

                default:
                            MainThread.BeginInvokeOnMainThread(() => SendError(sender, id, $"Method {method} not found in allowlist."));
                            return;
                    }

                    // Send success response back to React
                    var responseJson = JsonSerializer.Serialize(new 
                    { 
                        id, 
                        result = responseData != null ? JsonNode.Parse(responseData) : null 
                    });
                    MainThread.BeginInvokeOnMainThread(() => 
                    {
                        try
                        {
                            sender.PostWebMessageAsString(responseJson);
                        }
                        catch (Exception innerEx)
                        {
                            System.Diagnostics.Debug.WriteLine($"Failed to post message: {innerEx.Message}");
                        }
                    });
                }
                catch (Exception ex)
                {
                    System.Diagnostics.Debug.WriteLine($"IPC Task Error: {ex.Message}");
                    MainThread.BeginInvokeOnMainThread(() => SendError(sender, id, $"IPC Exception: {ex.Message}"));
                }
            });
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"IPC Error: {ex.Message}");
        }
    }

    private void SendError(Microsoft.Web.WebView2.Core.CoreWebView2 sender, string id, string errorMessage)
    {
        try
        {
            var errorJson = JsonSerializer.Serialize(new { id, error = errorMessage });
            sender.PostWebMessageAsString(errorJson);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Failed to send error: {ex.Message}");
        }
    }
#endif
}
