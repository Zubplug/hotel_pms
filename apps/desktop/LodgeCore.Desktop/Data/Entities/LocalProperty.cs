namespace LodgeCore.Desktop.Data.Entities;

public class LocalProperty
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string City { get; set; } = string.Empty;
    public string State { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Currency { get; set; } = string.Empty;
    public string Timezone { get; set; } = "Africa/Lagos";
    public DateTime BusinessDate { get; set; }
    public DateTime? BreakfastEligibilitySnapshotDate { get; set; }
    public string AuditStatus { get; set; } = "OPEN";
    public bool IsActive { get; set; }
    public string? KitchenServiceOutletId { get; set; }
    /// <summary>
    /// Approved F&B POS inventory policy. SALE_ONLY does not inspect stock;
    /// DEDUCT validates and posts sale deductions.
    /// </summary>
    public string FnbInventoryControlMode { get; set; } = "DEDUCT";
    public string? RateBreakdownJson { get; set; }
    public int RateBreakdownConfigVersion { get; set; } = 1;
    public string KeyAccessMode { get; set; } = "HARDWARE_ENCODER";

    /// <summary>
    /// How many hours before midnight of the CheckInDate a keycard may be issued
    /// for a PENDING (not yet checked-in) reservation.
    /// Synced from cloud PMS property settings. Default: 2.
    /// </summary>
    public int EarlyCheckinWindowHours { get; set; } = 2;
    public string BankingModel { get; set; } = "CENTRAL_CASHIER";
    public decimal DepositApprovalThreshold { get; set; } = 250000m;
    public decimal CreditAdjustmentApprovalThreshold { get; set; } = 1m;
    public decimal RefundApprovalThreshold { get; set; } = 1m;
    public string OfflineHighValueDepositPolicy { get; set; } = "ALLOW_WITH_APPROVAL";
    public string NoShowCutoffTime { get; set; } = "02:00";
    public int NoShowGracePeriodMinutes { get; set; }
    public string NoShowChargeType { get; set; } = "FIRST_NIGHT";
    public decimal NoShowChargeValue { get; set; }
    public bool NoShowRefundableUnusedNights { get; set; } = true;
    public bool NoShowAllowReinstatement { get; set; } = true;
    public bool NoShowReinstatementRequiresApproval { get; set; } = true;
    public string CheckInTime { get; set; } = "14:00";
    public string CheckOutTime { get; set; } = "12:00";
    public string? StayTimingPolicyJson { get; set; }
    public string? GuestServiceCatalogJson { get; set; }
}
