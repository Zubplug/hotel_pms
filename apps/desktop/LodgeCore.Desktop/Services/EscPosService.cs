using System;
using System.Collections.Generic;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Linq;
using LodgeCore.Desktop.Data;
using LodgeCore.Desktop.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LodgeCore.Desktop.Services;

// ─────────────────────────────────────────────────────────────────
//  Printer config model (stored in LocalPrinterConfig table)
// ─────────────────────────────────────────────────────────────────
public class LocalPrinterConfig
{
    [System.ComponentModel.DataAnnotations.Key]
    public string Id { get; set; } = Guid.NewGuid().ToString();

    public string Name { get; set; } = string.Empty;
    public string PrinterRole { get; set; } = "RECEIPT";
    public string ConnectionType { get; set; } = "NETWORK";
    public string IpAddress { get; set; } = string.Empty;
    public int Port { get; set; } = 9100;
    public string? DevicePath { get; set; }
    public int BaudRate { get; set; } = 9600;
    public int PaperWidth { get; set; } = 48;
    public string? HotelName { get; set; }
    public string? HotelAddress { get; set; }
    public bool IsActive { get; set; } = true;
    public string? OutletId { get; set; }
    public bool OpenCashDrawer { get; set; } = false;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class BreakfastEntitlementPrintData
{
    public string? PropertyName { get; set; }
    public string? BusinessDate { get; set; }
    public string? AuditedBusinessDate { get; set; }
    public List<BreakfastEntitlementPrintRow> Rows { get; set; } = new();
    public string? OperatorName { get; set; }
}

public class BreakfastEntitlementPrintRow
{
    public string? RoomNumber { get; set; }
    public string? GuestName { get; set; }
    public int MaxCoversAllowed { get; set; }
    public int CoversRedeemed { get; set; }
    public int RemainingCovers { get; set; }
}

// ─────────────────────────────────────────────────────────────────
//  EscPosService – the actual driver
// ─────────────────────────────────────────────────────────────────
public class EscPosService
{
    private readonly IServiceProvider _serviceProvider;
    private readonly ILogger<EscPosService> _logger;

    public EscPosService(IServiceProvider serviceProvider, ILogger<EscPosService> logger)
    {
        _serviceProvider = serviceProvider;
        _logger = logger;
    }

    public async Task<List<LocalPrinterConfig>> GetPrintersAsync(string? outletId = null)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

        var query = db.PrinterConfigs.Where(p => p.IsActive);
        if (outletId != null)
            query = query.Where(p => p.OutletId == null || p.OutletId == outletId);

        return await query.OrderBy(p => p.PrinterRole).ToListAsync();
    }

    public async Task<LocalPrinterConfig?> GetPrinterByRoleAsync(string role, string? outletId = null)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

        var printer = await db.PrinterConfigs
            .Where(p => p.IsActive && p.PrinterRole == role &&
                        (p.OutletId == null || p.OutletId == outletId))
            .FirstOrDefaultAsync();

        return printer;
    }

    /// <summary>
    /// Resolves a printer for an operational role. The receipt printer is the
    /// terminal's universal POS fallback, so a terminal can operate with only
    /// one configured printer (for example, a club POS with no separate bar or
    /// kitchen printer).
    /// </summary>
    private async Task<LocalPrinterConfig?> GetOperationalPrinterAsync(string role, string? outletId = null)
    {
        var printer = await GetPrinterByRoleAsync(role, outletId);
        if (printer != null || string.Equals(role, "RECEIPT", StringComparison.OrdinalIgnoreCase))
            return printer;

        return await GetPrinterByRoleAsync("RECEIPT", outletId);
    }

    public async Task<LocalPrinterConfig> SavePrinterAsync(LocalPrinterConfig config)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

        var existing = await db.PrinterConfigs.FindAsync(config.Id);
        if (existing == null)
        {
            config.CreatedAt = DateTime.UtcNow;
            config.UpdatedAt = DateTime.UtcNow;
            db.PrinterConfigs.Add(config);
        }
        else
        {
            config.UpdatedAt = DateTime.UtcNow;
            db.Entry(existing).CurrentValues.SetValues(config);
        }

        await db.SaveChangesAsync();
        return config;
    }

    public async Task DeletePrinterAsync(string id)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LocalDbContext>();

        var printer = await db.PrinterConfigs.FindAsync(id);
        if (printer != null)
        {
            db.PrinterConfigs.Remove(printer);
            await db.SaveChangesAsync();
        }
    }

    public async Task<(bool success, string? error)> OpenCashDrawerAsync(string? outletId = null)
    {
        var printer = await GetPrinterByRoleAsync("RECEIPT", outletId) 
                      ?? await GetPrinterByRoleAsync("FRONTDESK", outletId);
        
        if (printer == null)
            return (false, "No active RECEIPT or FRONTDESK printer configured for this terminal to open cash drawer.");

        var builder = new EscPosBuilder(new PrinterProfile { PaperWidth = printer.PaperWidth });
        builder.AddCommand(EscPosBuilder.OpenDrawer);
        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintRegistrationCardAsync(RegistrationCardData card, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("FRONTDESK", outletId);
        
        if (printer == null)
            return (false, "No active FRONTDESK or RECEIPT printer configured.");

        var profile = new PrinterProfile {
            PaperWidth = printer.PaperWidth,
            HotelName = printer.HotelName ?? card.PropertyName,
            HotelAddress = printer.HotelAddress ?? card.PropertyAddress
        };
        var builder = new EscPosBuilder(profile);

        builder.PrintHeader("GUEST REGISTRATION CARD");

        builder.AddRow("Name:", card.GuestName);
        if (!string.IsNullOrEmpty(card.Email)) builder.AddRow("Email:", card.Email);
        if (!string.IsNullOrEmpty(card.Phone)) builder.AddRow("Phone:", card.Phone);
        builder.AddDivider('-');

        builder.AddRow("Conf #:", card.ConfirmationNumber);
        builder.AddRow("Room  :", card.RoomNumber ?? "TBA");
        builder.AddRow("Arrival:", card.ArrivalDate.ToString("dd/MM/yyyy HH:mm"));
        builder.AddRow("Depart :", card.DepartureDate.ToString("dd/MM/yyyy"));
        builder.AddRow("Guests :", $"{card.Adults}A {card.Children}C");
        builder.AddDivider('=');

        builder.AddLineFeed(2);
        builder.AddLine("I agree to the hotel terms and conditions.");
        builder.AddLineFeed(3);
        builder.AddLine("Signature: _______________________");
        AddPrintFooter(builder, "Please retain this document", DateTime.UtcNow);
        builder.AddCommand(EscPosBuilder.CutPartial);

        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintGuestFolioAsync(GuestFolioData folio, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("FRONTDESK", outletId);
        
        if (printer == null)
            return (false, "No active FRONTDESK or RECEIPT printer configured.");

        var profile = new PrinterProfile {
            PaperWidth = printer.PaperWidth,
            HotelName = printer.HotelName ?? folio.PropertyName,
            HotelAddress = printer.HotelAddress ?? folio.PropertyAddress
        };
        int w = profile.PaperWidth;
        byte[] BuildCopy(string copyLabel)
        {
            var builder = new EscPosBuilder(profile);
            builder.PrintHeader($"GUEST FOLIO - {copyLabel}");

            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddLine(folio.GuestName);
            builder.AddCommand(EscPosBuilder.BoldOff);
            builder.AddRow("Copy:", copyLabel);
            builder.AddRow("Room:", folio.RoomNumber);
            builder.AddRow("Folio:", folio.FolioNumber);
            builder.AddRow("Arrival:", folio.ArrivalDate.ToString("dd MMM yyyy"));
            builder.AddRow("Depart:", folio.DepartureDate.ToString("dd MMM yyyy"));
        
            builder.AddDivider('-');

        // Dynamic columns based on width
        int dateW = 7;
        int descW = w - 21; // 7 + 7 + 7 = 21 for DR and CR and space
        int amtW = 7;
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.Add4ColRow("DATE", "DESCRIPTION", "DR", "CR", dateW, descW, amtW, amtW);
            builder.AddCommand(EscPosBuilder.BoldOff);
            builder.AddDivider('-');

            foreach (var t in folio.Transactions)
            {
                string dateStr = t.Date.ToString("dd MMM");
                string drStr = t.DebitAmount > 0 ? t.DebitAmount.ToString("N0") : "";
                string crStr = t.CreditAmount > 0 ? t.CreditAmount.ToString("N0") : "";
            
                builder.Add4ColRow(dateStr, t.Description, drStr, crStr, dateW, descW, amtW, amtW);
            }

            builder.AddDivider('-');
        
            builder.AddRow("Total Charges", $"{folio.Currency} {folio.TotalCharges:N0}");
            builder.AddRow("Total Payments", $"{folio.Currency} {folio.TotalPayments:N0}");
            builder.AddLineFeed();
        
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddCommand(EscPosBuilder.DoubleSize);
            if (folio.BalanceDue == 0)
                builder.AddRow("BALANCE", "0", true);
            else if (folio.BalanceDue < 0)
                builder.AddRow("CREDIT", $"{folio.Currency} {Math.Abs(folio.BalanceDue):N0}", true);
            else
                builder.AddRow("BALANCE DUE", $"{folio.Currency} {folio.BalanceDue:N0}", true);
            builder.AddCommand(EscPosBuilder.NormalSize);
            builder.AddCommand(EscPosBuilder.BoldOff);
        
            builder.AddDivider('=');
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("Thank you for staying with us!");
            AddPrintFooter(builder, "Thank you for staying with us", folio.PrintedAt);
            builder.AddCommand(EscPosBuilder.CutPartial);
            return builder.Build();
        }

        var customerCopy = await SendToPrinterAsync(printer, BuildCopy("CUSTOMER COPY"));
        if (!customerCopy.success)
            return customerCopy;
        return await SendToPrinterAsync(printer, BuildCopy("STAFF COPY"));
    }

    public async Task<(bool success, string? error)> PrintPaymentReceiptAsync(PaymentReceiptData payment, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("FRONTDESK", outletId);
        
        if (printer == null)
            return (false, "No active FRONTDESK or RECEIPT printer configured.");

        var profile = new PrinterProfile {
            PaperWidth = printer.PaperWidth,
            HotelName = printer.HotelName ?? payment.PropertyName,
            HotelAddress = printer.HotelAddress ?? payment.PropertyAddress
        };
        byte[] BuildCopy(string copyLabel, bool openCashDrawer)
        {
            var builder = new EscPosBuilder(profile);
            builder.PrintHeader($"PAYMENT RECEIPT - {copyLabel}");

            builder.AddRow("Receipt #:", payment.ReceiptNumber);
            builder.AddRow("Date:", payment.PrintedAt.ToString("dd/MM/yyyy HH:mm"));
            builder.AddRow("Guest:", payment.GuestName);
            builder.AddRow("Room:", payment.RoomNumber);
            builder.AddRow("Folio #:", payment.FolioNumber);
            builder.AddRow("Cashier:", payment.CashierName);
            builder.AddRow("Copy:", copyLabel);
            builder.AddDivider('-');

            builder.AddRow("Payment Method:", payment.PaymentMethod);
            if (!string.IsNullOrEmpty(payment.PaymentReference))
                builder.AddRow("Reference:", payment.PaymentReference);
        
            builder.AddLineFeed();
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddCommand(EscPosBuilder.DoubleSize);
            builder.AddRow("AMOUNT PAID", $"{payment.Currency} {payment.AmountPaid:N0}", true);
            builder.AddCommand(EscPosBuilder.NormalSize);
            builder.AddCommand(EscPosBuilder.BoldOff);
            builder.AddLineFeed();
        
            builder.AddDivider('-');
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("Folio Summary");
            builder.AddCommand(EscPosBuilder.AlignLeft);
            builder.AddRow("Previous Balance:", $"{payment.Currency} {payment.PreviousBalance:N0}");
            builder.AddRow("Amount Paid:", $"{payment.Currency} {payment.AmountPaid:N0}");
            builder.AddRow("Remaining Balance:", $"{payment.Currency} {payment.RemainingBalance:N0}");
        
            builder.AddDivider('=');
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("Thank you!");
            if (openCashDrawer)
                builder.AddCommand(EscPosBuilder.OpenDrawer);
            AddPrintFooter(builder, "Payment recorded successfully", payment.PrintedAt);
            builder.AddCommand(EscPosBuilder.CutPartial);
            return builder.Build();
        }

        var customerCopy = await SendToPrinterAsync(printer, BuildCopy("CUSTOMER COPY", printer.OpenCashDrawer));
        // A POS customer-receipt request represents one physical receipt.
        // Staff copies, when required, must be requested through a separate
        // reprint/operations flow rather than being printed automatically.
        return customerCopy;
    }

    public async Task<(bool success, string? error)> PrintShiftReportAsync(ShiftReportData report, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("RECEIPT", outletId);
        if (printer == null)
            return (false, "No active RECEIPT printer configured.");

        var profile = new PrinterProfile { PaperWidth = printer.PaperWidth, HotelName = printer.HotelName, HotelAddress = printer.HotelAddress };
        byte[] BuildReport(string? copyLabel)
        {
        var builder = new EscPosBuilder(profile);

        var title = report.ReportTitle ?? (report.ShiftReference == null ? "SHIFT SALES REPORT" : "FRONT DESK SHIFT REPORT");
        builder.PrintHeader(string.IsNullOrWhiteSpace(copyLabel) ? title : $"{title} - {copyLabel}");
        builder.AddRow("Staff:", report.StaffName);
        builder.AddRow("Date:", report.PrintedAt.ToString("dd/MM/yyyy HH:mm"));
        if (!string.IsNullOrWhiteSpace(report.ShiftReference)) builder.AddRow("Shift:", report.ShiftReference);
        if (!string.IsNullOrWhiteSpace(report.Till)) builder.AddRow("Till:", report.Till);
        builder.AddDivider('-');

        builder.AddRow(report.ShiftReference == null ? "Total Orders" : "Payments", report.ShiftReference == null ? report.OrdersCount.ToString() : report.PaymentsCount.ToString());
        if (report.ShiftReference != null) builder.AddRow("Charges", report.ChargesCount.ToString());
        builder.AddDivider('-');
        
        string cur = report.Currency;
        builder.AddRow("Gross Sales", $"{cur} {report.GrossSales:N2}");
        builder.AddRow("Discounts", $"-{cur} {report.TotalDiscounts:N2}");
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddRow("Net Sales", $"{cur} {report.NetSales:N2}");
        builder.AddCommand(EscPosBuilder.BoldOff);
        
        builder.AddDivider('-');
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddLine("PAYMENT BREAKDOWN");
        builder.AddCommand(EscPosBuilder.AlignLeft);
        
        builder.AddRow("Cash", $"{cur} {report.CashSales:N2}");
        builder.AddRow("Card", $"{cur} {report.CardSales:N2}");
        if (report.ShiftReference != null) builder.AddRow("Bank Transfer", $"{cur} {report.BankTransferSales:N2}");
        if (report.ShiftReference != null) builder.AddRow("Other Payments", $"{cur} {report.OtherPayments:N2}");
        builder.AddRow("Room Charges", $"{cur} {report.RoomCharges:N2}");
        if (report.ShiftReference != null) builder.AddRow("Laundry Charges", $"{cur} {report.LaundryCharges:N2}");
        if (report.ShiftReference != null) builder.AddRow("Other Charges", $"{cur} {report.OtherCharges:N2}");

        if (report.ShiftReference != null)
        {
            builder.AddDivider('-');
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("CASH RECONCILIATION");
            builder.AddCommand(EscPosBuilder.AlignLeft);
            builder.AddRow("Opening Float", $"{cur} {report.ExpectedCash - report.CashSales - report.CashIn + report.CashDrops + report.PaidOuts + report.TransfersOut + report.CashRefunds:N2}");
            builder.AddRow("Expected Cash", $"{cur} {report.ExpectedCash:N2}");
            if (report.DeclaredCash.HasValue) builder.AddRow("Declared Cash", $"{cur} {report.DeclaredCash.Value:N2}");
            if (report.Variance.HasValue) builder.AddRow("Variance", $"{cur} {report.Variance.Value:N2}");
            builder.AddRow("Cash In", $"{cur} {report.CashIn:N2}");
            builder.AddRow("Drops / Paid Out", $"{cur} {(report.CashDrops + report.PaidOuts + report.TransfersOut + report.CashRefunds):N2}");
            builder.AddDivider('-');
        }

        if (report.FolioPayments is { Count: > 0 })
        {
            builder.AddDivider('-');
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("FOLIO PAYMENTS");
            builder.AddCommand(EscPosBuilder.AlignLeft);
            decimal totalFolioPayments = 0;
            foreach (var payment in report.FolioPayments)
            {
                builder.AddLine($"Room {payment.RoomNumber}  {payment.GuestName}");
                if (!string.IsNullOrWhiteSpace(payment.ReceiptNumber) && payment.ReceiptNumber != "-") builder.AddLine($"Ref: {payment.ReceiptNumber}");
                builder.AddRow(payment.Method ?? "Payment", $"{payment.Currency} {payment.Amount:N2}");
                totalFolioPayments += payment.Amount;
            }
            builder.AddDivider('-');
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddRow("Total Payments Collected", $"{cur} {totalFolioPayments:N2}");
            builder.AddCommand(EscPosBuilder.BoldOff);
        }

        if (report.PaymentSummary is { Count: > 0 })
        {
            builder.AddDivider('-');
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("PAYMENT TYPE SUMMARY");
            builder.AddCommand(EscPosBuilder.AlignLeft);
            foreach (var payment in report.PaymentSummary)
                builder.AddRow($"{payment.Method} ({payment.Count})", $"{cur} {payment.Amount:N2}");
        }

        if (report.ShiftReference != null)
        {
            builder.AddDivider('-');
            builder.AddLine("Cashier signature: __________________");
            builder.AddLine("Manager signature: __________________");
        }
        
        AddPrintFooter(builder, "Confidential shift accountability report", report.PrintedAt);
        builder.AddCommand(EscPosBuilder.CutPartial);

        return builder.Build();
        }

        var firstCopy = await SendToPrinterAsync(printer, BuildReport(report.ReportTitle == "FRONT DESK END-OF-DAY REPORT" ? "FRONT DESK COPY" : null));
        if (!firstCopy.success || report.ReportTitle != "FRONT DESK END-OF-DAY REPORT") return firstCopy;

        var auditorCopy = await SendToPrinterAsync(printer, BuildReport("AUDITOR COPY"));
        if (!auditorCopy.success) return auditorCopy;
        return await SendToPrinterAsync(printer, BuildReport("GENERAL CASHIER COPY"));
    }

    public async Task<(bool success, string? error)> PrintReceiptAsync(ReceiptData receipt, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("RECEIPT", outletId);
        if (printer == null)
            return (false, "No active RECEIPT printer configured for this terminal.");

        var profile = new PrinterProfile {
            PaperWidth = printer.PaperWidth,
            HotelName = printer.HotelName ?? receipt.PropertyName,
            HotelAddress = printer.HotelAddress ?? receipt.PropertyAddress
        };
        byte[] BuildCopy(string copyLabel, bool openCashDrawer)
        {
            var builder = new EscPosBuilder(profile);
            builder.PrintHeader(receipt.IsReprint ? $"*** REPRINT - {copyLabel} ***" : $"SALES RECEIPT - {copyLabel}");

            builder.AddRow("Receipt #:", receipt.OrderNumber);
            var outletDisplay = (receipt.OutletName ?? "").Trim();
            var propName = (profile.HotelName ?? "").Trim();
            if (!string.IsNullOrEmpty(propName) && outletDisplay.StartsWith(propName, StringComparison.OrdinalIgnoreCase))
            {
                var suffix = outletDisplay.Substring(propName.Length).Trim(' ', '-', '|', '/');
                outletDisplay = string.IsNullOrWhiteSpace(suffix) ? "Main Terminal" : suffix;
            }
            if (!string.IsNullOrWhiteSpace(outletDisplay))
                builder.AddRow("Outlet:", outletDisplay);
            builder.AddRow("Copy:", copyLabel);
            if (!string.IsNullOrEmpty(receipt.TableNumber)) builder.AddRow("Table:", receipt.TableNumber);
            if (!string.IsNullOrEmpty(receipt.ServerName)) builder.AddRow("Server:", receipt.ServerName);
            if (!string.IsNullOrEmpty(receipt.GuestName)) builder.AddRow("Guest:", receipt.GuestName);
            builder.AddRow("Date:", receipt.PrintedAt.ToString("dd/MM/yyyy HH:mm"));
            builder.AddDivider('-');

            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddRow("ITEM", "TOTAL");
            builder.AddCommand(EscPosBuilder.BoldOff);
            builder.AddDivider('-');

            foreach (var item in receipt.Items)
            {
                string itemLine = $"{item.Quantity:0.##}x {item.Name}";
                string totalStr = $"{receipt.Currency} {item.Total:N2}";
                builder.AddRow(itemLine, totalStr);

                if (item.Modifiers != null)
                    foreach (var mod in item.Modifiers)
                        builder.AddLine($"  + {mod}");
            }

            builder.AddDivider('-');

            string cur = receipt.Currency;
            builder.AddRow("Items total (incl.)", $"{cur} {receipt.Subtotal:N2}");
            if (receipt.TaxAmount > 0) builder.AddRow("VAT included", $"{cur} {receipt.TaxAmount:N2}");
            if (receipt.ServiceCharge > 0) builder.AddRow("F&B service included", $"{cur} {receipt.ServiceCharge:N2}");
            if (receipt.RoomServiceFee > 0) builder.AddRow("Room Service Fee", $"{cur} {receipt.RoomServiceFee:N2}");
            if (receipt.TipAmount > 0) builder.AddRow("Tip", $"{cur} {receipt.TipAmount:N2}");

            builder.AddLineFeed();
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddCommand(EscPosBuilder.DoubleSize);
            builder.AddRow("TOTAL", $"{cur} {receipt.Total:N2}", true);
            builder.AddCommand(EscPosBuilder.NormalSize);
            builder.AddCommand(EscPosBuilder.BoldOff);
        
            builder.AddRow("Payment", receipt.PaymentMethod);
            builder.AddDivider('=');

            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine("Thank you for your patronage!");

            if (openCashDrawer)
                builder.AddCommand(EscPosBuilder.OpenDrawer);

            AddPrintFooter(builder, "Thank you for your patronage", receipt.PrintedAt);
            builder.AddCommand(EscPosBuilder.CutPartial);
            return builder.Build();
        }

        return await SendToPrinterAsync(
            printer,
            BuildCopy(receipt.IsStaffCopy ? "STAFF COPY" : "CUSTOMER COPY", printer.OpenCashDrawer));
    }

    public async Task<(bool success, string? error)> PrintKotAsync(KotData kot, string? outletId = null)
    {
        var station = string.IsNullOrWhiteSpace(kot.Station) ? "KITCHEN" : kot.Station.Trim().ToUpperInvariant();
        var printer = await GetOperationalPrinterAsync(station, outletId);
        
        if (printer == null)
            return (false, $"No active {station} or RECEIPT printer configured.");

        var builder = new EscPosBuilder(new PrinterProfile { PaperWidth = printer.PaperWidth });

        // Big KOT header
        builder.AddCommand(EscPosBuilder.Init);
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddCommand(EscPosBuilder.InvertOn);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddCommand(EscPosBuilder.DoubleSize);
        builder.AddLine($"  {station} ORDER  ");
        builder.AddCommand(EscPosBuilder.NormalSize);
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddCommand(EscPosBuilder.InvertOff);
        builder.AddLineFeed();

        builder.AddCommand(EscPosBuilder.AlignLeft);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddLine($"KOT#   : {kot.KotNumber}");
        builder.AddLine($"Order# : {kot.OrderNumber}");
        builder.AddLine($"Type   : {kot.OrderType ?? "TABLE ORDER"}");
        
        builder.AddCommand(EscPosBuilder.DoubleSize);
        if (!string.IsNullOrEmpty(kot.TableNumber))
            builder.AddLine($"TABLE  : {kot.TableNumber}");
        builder.AddCommand(EscPosBuilder.NormalSize);
        builder.AddCommand(EscPosBuilder.BoldOff);
        
        if (!string.IsNullOrEmpty(kot.ServerName)) builder.AddLine($"Waiter : {kot.ServerName}");
        builder.AddLine($"Station: {station}");
        builder.AddLine($"Ticket : {(kot.IsIncremental ? "NEW ITEMS" : "ORIGINAL ORDER")}");
        builder.AddLine($"Time   : {kot.FiredAt:HH:mm:ss}");
        builder.AddDivider('=');

        // Group items by course
        foreach (var item in kot.Items)
        {
            if (item.Course.HasValue)
            {
                builder.AddCommand(EscPosBuilder.AlignCenter);
                builder.AddCommand(EscPosBuilder.InvertOn);
                builder.AddLine($" [COURSE {item.Course}] ");
                builder.AddCommand(EscPosBuilder.InvertOff);
                builder.AddCommand(EscPosBuilder.AlignLeft);
            }

            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddCommand(EscPosBuilder.DoubleSize);
            builder.AddLine($"{item.Quantity:0.##}x {item.Name}");
            builder.AddCommand(EscPosBuilder.NormalSize);
            builder.AddCommand(EscPosBuilder.BoldOff);

            if (item.Modifiers != null && item.Modifiers.Any())
            {
                builder.AddCommand(EscPosBuilder.BoldOn);
                foreach (var mod in item.Modifiers)
                    builder.AddLine($"    * {mod}");
                builder.AddCommand(EscPosBuilder.BoldOff);
            }

            if (!string.IsNullOrEmpty(item.Notes))
                builder.AddLine($"    > {item.Notes}");
                
            builder.AddLineFeed();
        }

        builder.AddDivider('=');
        AddPrintFooter(builder, "Production copy - do not duplicate", kot.FiredAt);
        builder.AddCommand(EscPosBuilder.CutPartial);

        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintVoidNoticeAsync(VoidNoticeData notice, string? outletId = null)
    {
        var station = string.IsNullOrWhiteSpace(notice.Station) ? "KITCHEN" : notice.Station.Trim().ToUpperInvariant();
        var printer = await GetOperationalPrinterAsync(station, outletId);
        if (printer == null)
            return (false, $"No active {station} or RECEIPT printer configured.");

        var builder = new EscPosBuilder(new PrinterProfile { PaperWidth = printer.PaperWidth });
        builder.AddCommand(EscPosBuilder.Init);
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddCommand(EscPosBuilder.InvertOn);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddCommand(EscPosBuilder.DoubleSize);
        builder.AddLine("  VOID NOTICE  ");
        builder.AddCommand(EscPosBuilder.NormalSize);
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddCommand(EscPosBuilder.InvertOff);
        builder.AddLine("NOT FOR PRODUCTION");
        builder.AddLineFeed();

        builder.AddCommand(EscPosBuilder.AlignLeft);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddLine($"Station: {station}");
        builder.AddLine($"Order# : {notice.OrderNumber}");
        if (!string.IsNullOrWhiteSpace(notice.TableNumber)) builder.AddLine($"Table  : {notice.TableNumber}");
        if (!string.IsNullOrWhiteSpace(notice.ServerName)) builder.AddLine($"Waiter : {notice.ServerName}");
        builder.AddLine($"Ref    : {notice.NoticeReference}");
        builder.AddLine($"Time   : {notice.VoidedAt:yyyy-MM-dd HH:mm:ss}");
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddDivider('=');

        foreach (var item in notice.Items)
        {
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddCommand(EscPosBuilder.DoubleSize);
            builder.AddLine($"VOID {item.Quantity:0.##}x {item.Name}");
            builder.AddCommand(EscPosBuilder.NormalSize);
            builder.AddCommand(EscPosBuilder.BoldOff);
        }

        builder.AddDivider('=');
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddLine($"Reason: {notice.Reason}");
        if (!string.IsNullOrWhiteSpace(notice.AuthorizerName)) builder.AddLine($"Approved by: {notice.AuthorizerName}");
        builder.AddCommand(EscPosBuilder.BoldOff);
        AddPrintFooter(builder, "Internal control copy - retain with station records", notice.VoidedAt);
        builder.AddCommand(EscPosBuilder.CutPartial);
        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintWaiterSlipAsync(KotData kot, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("RECEIPT", outletId);
        if (printer == null)
            return (false, "No active RECEIPT printer configured for waiter slip.");

        var builder = new EscPosBuilder(new PrinterProfile { PaperWidth = printer.PaperWidth });

        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddCommand(EscPosBuilder.InvertOn);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddCommand(EscPosBuilder.DoubleSize);
        builder.AddLine("  WAITER SLIP  ");
        builder.AddCommand(EscPosBuilder.NormalSize);
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddCommand(EscPosBuilder.InvertOff);
        builder.AddLineFeed();

        builder.AddCommand(EscPosBuilder.AlignLeft);
        builder.AddLine($"Table: {kot.TableNumber ?? "Walk-in"}   Order: {kot.OrderNumber}");
        builder.AddLine($"Waiter: {kot.ServerName}");
        if (!string.IsNullOrEmpty(kot.KotNumber)) builder.AddLine($"Batch: {kot.KotNumber}");
        builder.AddDivider('-');

        foreach (var item in kot.Items)
        {
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddLine($"{item.Quantity}x {item.Name}");
            builder.AddCommand(EscPosBuilder.BoldOff);

            if (item.Modifiers != null)
                foreach (var mod in item.Modifiers)
                    builder.AddLine($"    + {mod}");

            if (!string.IsNullOrEmpty(item.Notes))
                builder.AddLine($"    * {item.Notes}");
        }

        AddPrintFooter(builder, "Waiter copy - retain for service", kot.FiredAt);
        builder.AddCommand(EscPosBuilder.CutPartial);

        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintBreakfastEntitlementsAsync(
        BreakfastEntitlementPrintData data, string? outletId = null)
    {
        // The breakfast entitlement list belongs to POS operations. Never
        // route it to the FRONTDESK printer, even when the POS receipt printer
        // is not configured; the operator must fix the POS printer setup.
        var printer = await GetPrinterByRoleAsync("RECEIPT", outletId);
        if (printer == null)
            return (false, "No active POS receipt printer configured for this outlet.");

        var profile = new PrinterProfile {
            PaperWidth = printer.PaperWidth,
            HotelName = printer.HotelName ?? data.PropertyName,
            HotelAddress = printer.HotelAddress,
        };
        var builder = new EscPosBuilder(profile);
        builder.PrintHeader("COMPLIMENTARY BREAKFAST");
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddLine($"BUSINESS DATE: {data.BusinessDate ?? "—"}");
        builder.AddLine($"AUDIT SOURCE : {data.AuditedBusinessDate ?? "—"}");
        builder.AddCommand(EscPosBuilder.AlignLeft);
        builder.AddDivider('-');
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddLine("ROOM   GUEST");
        builder.AddLine("       REMAINING COVERS");
        builder.AddCommand(EscPosBuilder.BoldOff);

        foreach (var row in data.Rows)
        {
            var room = (row.RoomNumber ?? "—").Trim();
            var guest = (row.GuestName ?? "Guest").Trim();
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddLine($"{room}  {guest}");
            builder.AddCommand(EscPosBuilder.BoldOff);
            builder.AddLine($"       {row.RemainingCovers} remaining  (allowed {row.MaxCoversAllowed}, redeemed {row.CoversRedeemed})");
            builder.AddLineFeed();
        }

        var totalCovers = data.Rows.Sum(row => Math.Max(0, row.RemainingCovers));
        builder.AddDivider('=');
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddRow("ELIGIBLE GUESTS", data.Rows.Count.ToString());
        builder.AddRow("REMAINING COVERS", totalCovers.ToString());
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddLineFeed();
        builder.AddLine("Eligibility carried forward from Night Audit.");
        builder.AddLine($"Printed by: {data.OperatorName ?? "Operator"}");
        builder.AddLine($"Printed at : {DateTime.Now:yyyy-MM-dd HH:mm}");
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddLine("REDEMPTION MUST BE RECORDED AT SERVICE");
        builder.AddLineFeed(2);
        builder.AddCommand(EscPosBuilder.CutPartial);

        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintLaundryTicketAsync(LaundryTicketData ticket, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("LAUNDRY", outletId);
        if (printer == null)
            return (false, "No active LAUNDRY, FRONTDESK, or RECEIPT printer configured.");

        var builder = new EscPosBuilder(new PrinterProfile { PaperWidth = printer.PaperWidth });
        builder.AddCommand(EscPosBuilder.Init);
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddCommand(EscPosBuilder.DoubleSize);
        builder.AddLine(ticket.IsReprint ? "LAUNDRY REPRINT" : "LAUNDRY TICKET");
        builder.AddCommand(EscPosBuilder.NormalSize);
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddCommand(EscPosBuilder.AlignLeft);
        builder.AddLine($"Order  : {ticket.OrderNumber}");
        if (!string.IsNullOrWhiteSpace(ticket.GuestName)) builder.AddLine($"Guest  : {ticket.GuestName}");
        if (!string.IsNullOrWhiteSpace(ticket.RoomNumber)) builder.AddLine($"Room   : {ticket.RoomNumber}");
        builder.AddLine($"Service: {ticket.ServiceType}");
        builder.AddLine($"Time   : {ticket.RequestedAt:dd/MM/yyyy HH:mm}");
        builder.AddDivider('=');
        foreach (var item in ticket.Items)
            builder.AddLine($"{item.Quantity:0.##}x {item.Name}");
        builder.AddDivider('=');
        builder.AddRow("Total", $"{ticket.Currency} {ticket.Total:N2}");
        AddPrintFooter(builder, "Laundry operations copy", ticket.RequestedAt);
        builder.AddCommand(EscPosBuilder.CutPartial);
        return await SendToPrinterAsync(printer, builder.Build());
    }

    public async Task<(bool success, string? error)> PrintLaundryCustomerDocumentsAsync(LaundryTicketData ticket, string? outletId = null)
    {
        var printer = await GetOperationalPrinterAsync("RECEIPT", outletId)
                      ?? await GetPrinterByRoleAsync("FRONTDESK", outletId);
        if (printer == null)
            return (false, "No active RECEIPT or FRONTDESK printer configured for customer laundry documents.");

        var results = new List<(bool success, string? error)>();
        foreach (var title in new[] { "CUSTOMER RECEIPT", "COLLECTION SLIP" })
        {
            var builder = new EscPosBuilder(new PrinterProfile { PaperWidth = printer.PaperWidth });
            builder.AddCommand(EscPosBuilder.Init);
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddCommand(EscPosBuilder.BoldOn);
            builder.AddCommand(EscPosBuilder.DoubleSize);
            builder.AddLine(title);
            builder.AddCommand(EscPosBuilder.NormalSize);
            builder.AddCommand(EscPosBuilder.BoldOff);
            builder.AddCommand(EscPosBuilder.AlignLeft);
            builder.AddLine($"Order  : {ticket.OrderNumber}");
            if (!string.IsNullOrWhiteSpace(ticket.GuestName)) builder.AddLine($"Guest  : {ticket.GuestName}");
            if (!string.IsNullOrWhiteSpace(ticket.RoomNumber)) builder.AddLine($"Room   : {ticket.RoomNumber}");
            builder.AddLine($"Service: {ticket.ServiceType}");
            builder.AddDivider('=');
            foreach (var item in ticket.Items) builder.AddLine($"{item.Quantity:0.##}x {item.Name}");
            builder.AddDivider('=');
            builder.AddRow("Total", $"{ticket.Currency} {ticket.Total:N2}");
            builder.AddLineFeed();
            builder.AddCommand(EscPosBuilder.AlignCenter);
            builder.AddLine(title == "COLLECTION SLIP" ? "Present this slip when collecting." : "Keep this receipt for your records.");
            AddPrintFooter(builder, "Laundry customer copy", ticket.RequestedAt);
            builder.AddCommand(EscPosBuilder.CutPartial);
            results.Add(await SendToPrinterAsync(printer, builder.Build()));
            if (!results[^1].success) break;
        }

        var errors = string.Join(" | ", results.Select(r => r.error).Where(e => !string.IsNullOrWhiteSpace(e)));
        return (results.All(r => r.success), string.IsNullOrWhiteSpace(errors) ? null : errors);
    }

    public async Task<(bool success, string message)> TestConnectionAsync(string ip, int port = 9100)
    {
        try
        {
            using var client = new TcpClient();
            var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await client.ConnectAsync(ip, port, cts.Token);

            using var stream = client.GetStream();
            var b = new EscPosBuilder(new PrinterProfile());
            b.AddCommand(EscPosBuilder.CutPartial);
            await stream.WriteAsync(b.Build());

            return (true, $"Connected to {ip}:{port}");
        }
        catch (OperationCanceledException)
        {
            return (false, $"Timeout connecting to {ip}:{port}");
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    public async Task<(bool success, string? error)> TestPrintAsync(LocalPrinterConfig printer)
    {
        var profile = new PrinterProfile { PaperWidth = printer.PaperWidth, HotelName = printer.Name };
        var builder = new EscPosBuilder(profile);

        builder.PrintHeader("TEST PRINT");
        builder.AddRow("Printer :", printer.Name);
        builder.AddRow("Type    :", printer.ConnectionType);
        if (printer.ConnectionType == "NETWORK")
            builder.AddRow("Target  :", $"{printer.IpAddress}:{printer.Port}");
        else
            builder.AddRow("Target  :", printer.DevicePath ?? "N/A");
        
        builder.AddLineFeed(2);
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddLine("If you can read this, the printer is");
        builder.AddLine("successfully connected and working!");
        AddPrintFooter(builder, "LodgeCore printer test", DateTime.UtcNow);
        builder.AddCommand(EscPosBuilder.CutPartial);

        return await SendToPrinterAsync(printer, builder.Build());
    }

    private static void AddPrintFooter(EscPosBuilder builder, string purpose, DateTime printedAt)
    {
        builder.AddDivider('=');
        builder.AddCommand(EscPosBuilder.AlignCenter);
        builder.AddCommand(EscPosBuilder.BoldOn);
        builder.AddLine("LODGECORE PMS");
        builder.AddCommand(EscPosBuilder.BoldOff);
        builder.AddLine(purpose);
        builder.AddLine($"Printed {printedAt:dd/MM/yyyy HH:mm}");
        builder.AddLine("Computer-generated record");
        builder.AddCommand(EscPosBuilder.AlignLeft);
    }

    public Task<List<string>> GetAvailablePrintersAsync()
    {
        var list = new List<string>();
        try { list.AddRange(System.IO.Ports.SerialPort.GetPortNames()); } catch { }
        if (System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows))
        {
            try
            {
                foreach (var p in RawPrinterHelper.GetInstalledPrinterNames())
                    if (!list.Contains(p, StringComparer.OrdinalIgnoreCase)) list.Add(p);
            }
            catch { }

            // Keep the legacy provider as a fallback for older printer drivers.
            try
            {
                foreach (string p in System.Drawing.Printing.PrinterSettings.InstalledPrinters)
                    if (!list.Contains(p, StringComparer.OrdinalIgnoreCase)) list.Add(p);
            }
            catch { }
        }
        return Task.FromResult(list);
    }

    private async Task<(bool success, string? error)> SendToPrinterAsync(LocalPrinterConfig printer, byte[] data)
    {
        try
        {
            if (printer.ConnectionType == "SERIAL")
            {
                if (string.IsNullOrWhiteSpace(printer.DevicePath))
                    return (false, "Serial port path not configured.");

                using var serialPort = new System.IO.Ports.SerialPort(printer.DevicePath, printer.BaudRate);
                serialPort.Open();
                serialPort.Write(data, 0, data.Length);
                serialPort.Close();

                _logger.LogInformation("Printed to {Name} (SERIAL {Path})", printer.Name, printer.DevicePath);
                return (true, null);
            }
            else if (printer.ConnectionType == "USB")
            {
                if (string.IsNullOrWhiteSpace(printer.DevicePath))
                    return (false, "USB device path/printer name not configured.");

                bool isWindows = System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows);

                if (isWindows)
                {
                    bool ok = RawPrinterHelper.SendBytesToPrinter(printer.DevicePath, data, out string errMsg);
                    if (!ok) return (false, "Failed to send bytes to raw Windows printer: " + errMsg);
                }
                else
                {
                    using var stream = System.IO.File.OpenWrite(printer.DevicePath);
                    await stream.WriteAsync(data, 0, data.Length);
                    await stream.FlushAsync();
                }

                _logger.LogInformation("Printed to {Name} (USB {Path})", printer.Name, printer.DevicePath);
                return (true, null);
            }
            else
            {
                using var client = new TcpClient();
                var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
                try
                {
                    await client.ConnectAsync(printer.IpAddress, printer.Port, cts.Token);

                    using var stream = client.GetStream();
                    await stream.WriteAsync(data, 0, data.Length, cts.Token);
                    await stream.FlushAsync(cts.Token);

                    _logger.LogInformation("Printed to {Name} ({Ip}:{Port})", printer.Name, printer.IpAddress, printer.Port);
                    return (true, null);
                }
                catch (OperationCanceledException)
                {
                    return (false, $"Printer connection timed out ({printer.IpAddress}:{printer.Port}).");
                }
                catch (System.Net.Sockets.SocketException ex)
                {
                    return (false, $"Printer connection failed ({printer.IpAddress}:{printer.Port}): {ex.Message}");
                }
            }
        }
        catch (Exception ex)
        {
            var msg = $"Printer '{printer.Name}' error: {ex.Message}";
            _logger.LogError(ex, msg);
            return (false, msg);
        }
    }
}
