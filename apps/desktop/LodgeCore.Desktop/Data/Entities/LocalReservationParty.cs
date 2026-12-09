namespace LodgeCore.Desktop.Data.Entities;

/// <summary>
/// Local projection of a payer-led reservation party. Each member still owns
/// an independent reservation and checkout; this record only stores the
/// billing relationship and sync identity.
/// </summary>
public class LocalReservationParty
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string PropertyId { get; set; } = string.Empty;
    public string Reference { get; set; } = string.Empty;
    public string PayerGuestId { get; set; } = string.Empty;
    public string? PayerReservationId { get; set; }
    public string BillingMode { get; set; } = "LEAD_PAYER";
    public string Status { get; set; } = "OPEN";
    public string? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public ICollection<LocalReservation> Reservations { get; set; } = new List<LocalReservation>();
}
