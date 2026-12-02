using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace LodgeCore.Desktop.Data.Entities;

public class LocalPosOutlet
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Type { get; set; } = string.Empty;
    public bool IsActive { get; set; }
    public string? BankingModel { get; set; }
    public string TaxMode { get; set; } = "INCLUSIVE";
    public decimal ServiceChargeRate { get; set; }
    public decimal RoomServiceFee { get; set; }
    public string InventoryMode { get; set; } = "NON_STOCK";
    public int? AutoLockSeconds { get; set; }
    public string? WarehouseId { get; set; }
}

public class LocalProductCategory
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; }
    public int SortOrder { get; set; }
    // KOT routing: KITCHEN | BAR | DIRECT | NONE (default KITCHEN)
    public string ProductionStation { get; set; } = "KITCHEN";
}

public class LocalPosProduct
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string CategoryId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    // Image is the local cached file path used by the offline POS.
    public string? Image { get; set; }
    // The cloud URL is retained separately so sync can detect replacements.
    public string? ImageUrl { get; set; }
    // Data URL supplied only to the embedded offline WebView.
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string? OfflineImage { get; set; }
    public decimal Price { get; set; }
    // Staff benefit rate as a percentage of the published price. The normal
    // POS price remains authoritative for orders and complimentary audit value.
    public decimal StaffPricePercent { get; set; } = 100m;
    public decimal TaxRate { get; set; }
    public string TaxTreatment { get; set; } = "STANDARD";
    public bool IsActive { get; set; }
    public bool HasModifiers { get; set; }
    public string InventoryMode { get; set; } = "NON_STOCK";
    // Product-level station override; null means inherit from Category.ProductionStation
    public string? ProductionStation { get; set; }

    // Effective station exposed to the desktop POS menu. This is derived from
    // the product override and category, so it is not persisted locally.
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string ResolvedStation { get; set; } = "KITCHEN";

    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string StockStatus { get; set; } = "NON_STOCK";
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public decimal? AvailableStock { get; set; }
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public bool HasInventoryMapping { get; set; }
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public List<Dictionary<string, object?>> AvailabilityIssues { get; set; } = new();
}

public class LocalStockItem
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string? WarehouseId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Sku { get; set; }
    public string? Barcode { get; set; }
    public string StockType { get; set; } = "CONSUMABLE";
    public string BaseUnit { get; set; } = string.Empty;
    // JSON array of StockItemUnit records received from cloud sync. Keeping
    // this lightweight avoids introducing another offline table while still
    // allowing POS deductions to use the same conversions as the cloud path.
    public string? StockUnitsJson { get; set; }
    public decimal CostPrice { get; set; }
    public decimal QuantityOnHand { get; set; }
    public decimal? ReorderLevel { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime UpdatedAt { get; set; }
}

public class LocalRecipeIngredient
{
    [Key] public string Id { get; set; } = string.Empty;
    public string ProductId { get; set; } = string.Empty;
    public string? RecipeVersionId { get; set; }
    public string StockItemId { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public string UnitOfMeasure { get; set; } = string.Empty;
}

public class LocalPosSession
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string? DeviceId { get; set; }
    public string UserId { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;

    // Additive control projection. Status remains for compatibility with the
    // legacy sync contract; these fields drive the controlled workflow.
    public string ControlStatus { get; set; } = "OPEN";
    public string? VarianceStatus { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public string? SubmittedBy { get; set; }
    public DateTime? ReviewStartedAt { get; set; }
    public string? ReviewStartedBy { get; set; }
    public string? ApprovalDecision { get; set; }
    public string? ApprovalNotes { get; set; }
    public DateTime? HandoverAt { get; set; }
    public DateTime? DepositedAt { get; set; }

    public string BankingModel { get; set; } = "CENTRAL_CASHIER";
    public string BankType { get; set; } = "CENTRAL";
    public string? PrimaryOperatorId { get; set; }
    public string? AuthorizedBy { get; set; }
    public string? Reason { get; set; }

    public DateTime OpenedAt { get; set; }
    public DateTime? ClosedAt { get; set; }

    public decimal OpeningCash { get; set; }
    public decimal CashSales { get; set; }
    public decimal CashRefunds { get; set; }
    public decimal CashIn { get; set; }
    public decimal CashOut { get; set; }
    public decimal ExpectedCash { get; set; }
    public decimal? ActualCash { get; set; }
    public decimal? Variance { get; set; }

    public string? ApprovedBy { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public string StaffId { get; set; } = string.Empty;

    public int Version { get; set; } = 1;
    public DateTime BusinessDate { get; set; }
    public string? OpenedBy { get; set; }
    public string? ClosedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    public ICollection<LocalPosCashMovement> CashMovements { get; set; } = new List<LocalPosCashMovement>();
}

public class LocalFrontdeskSession
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string StaffId { get; set; } = string.Empty;
    public string CashAccountId { get; set; } = string.Empty;
    public string ShiftReference { get; set; } = string.Empty;
    public DateTime BusinessDate { get; set; }
    public string Status { get; set; } = "OPEN";
    public string ControlStatus { get; set; } = "OPEN";
    public string? VarianceStatus { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public string? SubmittedBy { get; set; }
    public DateTime? ReviewStartedAt { get; set; }
    public string? ReviewStartedBy { get; set; }
    public string? ApprovalDecision { get; set; }
    public string? ApprovalNotes { get; set; }
    public DateTime? HandoverAt { get; set; }
    public DateTime? DepositedAt { get; set; }
    public decimal OpeningFloat { get; set; }
    public decimal SystemExpectedCash { get; set; }
    public decimal? DeclaredCash { get; set; }
    public decimal? Variance { get; set; }
    public DateTime OpenedAt { get; set; }
    public DateTime? ClosingAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public DateTime? ReconciledAt { get; set; }
    public string? ReconciledBy { get; set; }
    public string? ReconciliationDecision { get; set; }
    public string? ReconciliationNotes { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class LocalPosOrder
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string? SessionId { get; set; }
    public string? FolioId { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string FulfillmentStatus { get; set; } = "NONE";
    public DateTime BusinessDate { get; set; }
    public decimal Subtotal { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal Total { get; set; }
    public string? Notes { get; set; }
    public string? TableNumber { get; set; }
    public string? TableId { get; set; }
    public int GuestCount { get; set; } = 1;
    public decimal ServiceCharge { get; set; }
    public decimal RoomServiceFee { get; set; }
    public decimal TipAmount { get; set; }
    public string? ServerStaffId { get; set; }
    public string? CreatedBy { get; set; }
    public string? UpdatedBy { get; set; }
    public string? OperationId { get; set; }
    public string? DeviceId { get; set; }
    public DateTime UpdatedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public int Version { get; set; } = 1;
    public string OrderType { get; set; } = "DINE_IN";
    public string PaymentStatus { get; set; } = "UNPAID";
    public decimal Discount { get; set; } = 0;
    public string DisplayName { get; set; } = string.Empty;
    public string? RoomId { get; set; }
    public string? ReservationId { get; set; }
    public DateTime? ClosedAt { get; set; }

    public ICollection<LocalPosOrderItem> Items { get; set; } = new List<LocalPosOrderItem>();
    public List<LocalPosPayment> Payments { get; set; } = new();
    public List<LocalPosVoid> Voids { get; set; } = new();
    public List<LocalPosDiscount> Discounts { get; set; } = new();
    public List<LocalPosCheck> Checks { get; set; } = new();
    public List<LocalPosKot> Kots { get; set; } = new();
}

public class LocalPosOrderItem
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string? ProductId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal TaxRate { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal Total { get; set; }
    public int? Course { get; set; }
    public string? KitchenStatus { get; set; }
    public DateTime? SentToKitchenAt { get; set; }
    public string? VoidReason { get; set; }
    public string? CheckId { get; set; }
    public string? KotId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public decimal Subtotal { get; set; }
    public decimal Discount { get; set; }

    public List<LocalPosOrderItemModifier> Modifiers { get; set; } = new();
}

public class LocalPosPayment
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string Method { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "NGN";
    public string? Gateway { get; set; }
    public string? GatewayTransactionId { get; set; }
    public string? OperationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public string? DeviceId { get; set; }
    public DateTime? PaidAt { get; set; }
    public string? CheckId { get; set; }
    public string? SessionId { get; set; }
    public string? ProcessedById { get; set; }
    public DateTime CreatedAt { get; set; }

    public string? Reference { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class LocalStockTransaction
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string StockItemId { get; set; } = string.Empty;
    public string TransactionType { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public decimal UnitCost { get; set; }
    public decimal TotalValue { get; set; }
    public string Source { get; set; } = string.Empty;
    public string? ReferenceId { get; set; }
    public string? OperationId { get; set; }
    public string? UserId { get; set; }
    public string? Notes { get; set; }
    public DateTime BusinessDate { get; set; }
}

public class LocalPosVoid
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string? OrderItemId { get; set; }
    public string? ReplacedByItemId { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? AuthorizerId { get; set; }
    public string? OperationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public string? DeviceId { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>Local operational print queue; never participates in financial sync.</summary>
public class LocalPosVoidPrintJob
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string NoticeBatchId { get; set; } = string.Empty;
    public string Station { get; set; } = "KITCHEN";
    public string OrderNumber { get; set; } = string.Empty;
    public string? TableNumber { get; set; }
    public string? ServerName { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? AuthorizerId { get; set; }
    public string ItemsJson { get; set; } = "[]";
    public DateTime BusinessDate { get; set; }
    public string PrintStatus { get; set; } = "QUEUED";
    public int AttemptCount { get; set; }
    public DateTime? NextAttemptAt { get; set; }
    public DateTime? PrintedAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class LocalPosDiscount
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string? OrderItemId { get; set; }
    public string Type { get; set; } = string.Empty; // PERCENTAGE or FLAT
    public decimal Amount { get; set; }
    public string? AuthorizerId { get; set; }
    public string? OperationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public string? DeviceId { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class LocalCashAccount
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string? OutletId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Type { get; set; } = string.Empty; // e.g. SAFE, SERVER_BANK, BANK_ACCOUNT, EXTERNAL
    public decimal Balance { get; set; }
    public string? OwnerId { get; set; }
    public bool IsActive { get; set; } = true;
}

public class LocalPosCashMovement
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string? PosSessionId { get; set; } // Now optional
    public string? FrontdeskSessionId { get; set; }
    public string UserId { get; set; } = string.Empty;
    
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "NGN"; // Added Currency
    public string Type { get; set; } = string.Empty;
    
    // Immutable accounting
    public string SourceAccountId { get; set; } = string.Empty;
    public string DestinationAccountId { get; set; } = string.Empty;
    
    public string ReasonCode { get; set; } = string.Empty;
    public string? Notes { get; set; }
    public string? ReceiptReference { get; set; }
    public string OperationId { get; set; } = string.Empty;
    public DateTime BusinessDate { get; set; }
    public string? AuthorizedBy { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class LocalPosReceiptAudit
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string? OrderId { get; set; }
    public string DeviceId { get; set; } = string.Empty;
    public string? PosSessionId { get; set; }
    public string UserId { get; set; } = string.Empty;
    public string Type { get; set; } = string.Empty;
    public string? Reason { get; set; }
    public int PrintCount { get; set; }
    public string OperationId { get; set; } = string.Empty;
    public DateTime BusinessDate { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class LocalPosAuthorizationAudit
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string? SessionId { get; set; }
    public string RequestedBy { get; set; } = string.Empty;
    public string AuthorizedBy { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string? Reason { get; set; }
    public string OperationId { get; set; } = string.Empty;
    public DateTime BusinessDate { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class LocalStaff
{
    [Key] public string Id { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string PosPinHash { get; set; } = string.Empty;
    public bool IsActive { get; set; }
    public bool HasPosAccess { get; set; }
    public string Role { get; set; } = string.Empty;
    public string PermissionsJson { get; set; } = "[]"; // Added for granular hardware permissions
    public int PosTokenVersion { get; set; } = 1;
    /// <summary>JSON array of outlet IDs this staff member is authorised to operate in.
    /// Empty array means no outlet-level restriction (e.g. managers).</summary>
    public string AllowedOutletIds { get; set; } = "[]";
}

public class LocalLoginAttempt
{
    [Key] public string StaffId { get; set; } = string.Empty;
    public int FailedAttempts { get; set; }
    public DateTime? LockedUntil { get; set; }
    public DateTime LastAttemptAt { get; set; }
}

public class LocalPosOperatorSession
{
    [Key] public string Id { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string PosSessionId { get; set; } = string.Empty;
    public string StaffId { get; set; } = string.Empty;
    public DateTime StartedAt { get; set; }
    public DateTime LastActivityAt { get; set; }
    public DateTime? EndedAt { get; set; }
    public string OperationId { get; set; } = string.Empty;
}

public class LocalPosFloorPlan
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class LocalPosTable
{
    [Key] public string Id { get; set; } = string.Empty;
    public string FloorPlanId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Capacity { get; set; }
    public int PositionX { get; set; }
    public int PositionY { get; set; }
    public string? CurrentOrderId { get; set; }
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class LocalPosCheck
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string CheckNumber { get; set; } = string.Empty;
    public decimal Total { get; set; }
    public string Status { get; set; } = "OPEN";
    public string? OperationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public List<LocalPosOrderItem> Items { get; set; } = new();
}

public class LocalPosKot
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string CreatedBy { get; set; } = string.Empty;
    public string KotNumber { get; set; } = string.Empty;
    public string Status { get; set; } = "PENDING";
    public string ProductionStation { get; set; } = "KITCHEN";
    public string PrintStatus { get; set; } = "QUEUED";
    public string? OperationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public string? PrinterId { get; set; }
    public int AttemptCount { get; set; }
    public DateTime? PrintedAt { get; set; }
    // Tracks the receipt-printer copy independently from the kitchen KOT.
    // A kitchen printer can fail and retry without duplicating the waiter slip.
    public DateTime? WaiterSlipPrintedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string? TableNumber { get; set; }
    public string? ServerName { get; set; }
    public DateTime? FiredAt { get; set; }
    public string ItemIdsJson { get; set; } = "[]";
}

public class LocalPosProductModifier
{
    [Key] public string Id { get; set; } = string.Empty;
    public string ProductId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public decimal Price { get; set; }
    public bool IsActive { get; set; }
    public string? StockItemId { get; set; }
    public decimal Quantity { get; set; } = 1m;
    public string? UnitOfMeasure { get; set; }
    public string? GroupName { get; set; }
    public bool GroupRequired { get; set; }
    public int? GroupMaxSelect { get; set; }
    public DateTime CreatedAt { get; set; }
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string StockStatus { get; set; } = "NON_STOCK";
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public decimal? AvailableQuantity { get; set; }
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string? AvailabilityIssue { get; set; }
}

public class LocalPosOrderItemModifier
{
    [Key] public string Id { get; set; } = string.Empty;
    public string OrderItemId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public decimal Price { get; set; }
    public string? StockItemId { get; set; }
    public decimal Quantity { get; set; }
    public string? UnitOfMeasure { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class LocalPosSettlement
{
    [Key] public string Id { get; set; } = string.Empty;
    public string SessionId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string SessionOwnerId { get; set; } = string.Empty;
    public string OperatorId { get; set; } = string.Empty;
    public DateTime BusinessDate { get; set; }
    public decimal ExpectedCash { get; set; }
    public decimal ActualCash { get; set; }
    public decimal Variance { get; set; }
    public string? AuthorizerId { get; set; }
    public DateTime SettledAt { get; set; }
    public string Status { get; set; } = "SETTLED";
    public string OperationId { get; set; } = string.Empty;
}

public class LocalKeycardAudit
{
    [Key] public string Id { get; set; } = string.Empty;
    public string StaffId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string OperationType { get; set; } = string.Empty; // ENCODE, READ, CANCEL
    public string? RoomId { get; set; }
    public string? ReservationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public DateTime Timestamp { get; set; }
    public bool Success { get; set; }
    public string StatusReason { get; set; } = string.Empty;
    public string? CardSnr { get; set; }
    public string OperationId { get; set; } = string.Empty; // Idempotency key
    public string SyncStatus { get; set; } = "PENDING"; // PENDING, SYNCED
}

public class LocalHardwareAuditLog
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    public string UserId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    /// <summary>
    /// Hardware event type: CASH_DRAWER_OPEN, RECEIPT_PRINT, KITCHEN_TICKET_PRINT,
    /// KDS_ORDER_SENT, KDS_STATUS_*
    /// </summary>
    public string EventType { get; set; } = string.Empty;
    public string? Payload { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class LocalPosTerminal
{
    [Key] public string Id { get; set; } = string.Empty;
    public string TerminalCode { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string TerminalType { get; set; } = string.Empty;
    public string OrganisationId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string OutletId { get; set; } = string.Empty;
    
    // Remote states mapped to string
    public string RegistrationState { get; set; } = "UNREGISTERED";
    
    // Local offline states
    public string LicenseState { get; set; } = "EXPIRED";
    public string ConnectivityState { get; set; } = "UNKNOWN";

    public DateTime? LicenseExpiresAt { get; set; }
    // A successful online validation grants a bounded offline operating
    // window. This is separate from the subscription expiry deadline.
    public DateTime? OfflineLicenseGraceUntil { get; set; }
    public DateTime? LicenseMigrationGraceUntil { get; set; }
    public int? AutoLockSeconds { get; set; }

    // Last cloud-validated entitlement projection used by the offline shell.
    // JSON keeps this additive and backwards-compatible with existing local DBs.
    public string EnabledModulesJson { get; set; } = "[]";
    public string EntitlementsJson { get; set; } = "[]";
    public DateTime? EntitlementsCapturedAt { get; set; }
    // Cloud assignment projection: true only when an ACTIVE CommerceStore
    // targets this terminal's outlet. The POS UI uses this cached value so
    // online orders remain an offline/local workflow.
    public bool OnlineOrdersEnabled { get; set; } = false;
    
    public DateTime? LastSyncAt { get; set; }
    public DateTime? LastSeenAt { get; set; }
    public DateTime RegisteredAt { get; set; } = DateTime.UtcNow;
    public DateTime? RevokedAt { get; set; }

    public int ConfigurationVersion { get; set; } = 0;
    public int StaffVersion { get; set; } = 0;
    public int MenuVersion { get; set; } = 0;
}
