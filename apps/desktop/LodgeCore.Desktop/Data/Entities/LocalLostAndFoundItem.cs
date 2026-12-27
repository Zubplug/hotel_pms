namespace LodgeCore.Desktop.Data.Entities;

public class LocalLostAndFoundItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string OrganizationId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string ReferenceCode { get; set; } = string.Empty;
    public string ItemName { get; set; } = string.Empty;
    public string Category { get; set; } = "OTHER";
    public string? Description { get; set; }
    public string? PhotoUrl { get; set; }
    public string FoundLocation { get; set; } = string.Empty;
    public string? RoomNumber { get; set; }
    public string FoundByStaffId { get; set; } = string.Empty;
    public string FoundByName { get; set; } = string.Empty;
    public DateTime FoundAt { get; set; } = DateTime.UtcNow;
    public string? StorageLocation { get; set; }
    public string Status { get; set; } = "FOUND"; // FOUND | STORED | CLAIMED | RETURNED | DISPOSED
    public string? GuestName { get; set; }
    public string? GuestPhone { get; set; }
    public string? ReservationId { get; set; }
    public string? ReturnedToName { get; set; }
    public string? ReturnedToPhone { get; set; }
    public string? ReturnedIdType { get; set; }
    public string? ReturnedNotes { get; set; }
    public string? ReturnedByStaffId { get; set; }
    public string? ReturnedByName { get; set; }
    public DateTime? ReturnedAt { get; set; }
    public string? DisposedReason { get; set; }
    public DateTime? DisposedAt { get; set; }
    public string? OperationId { get; set; }
    public int Version { get; set; } = 1;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public bool IsDirty { get; set; } = false;
}
