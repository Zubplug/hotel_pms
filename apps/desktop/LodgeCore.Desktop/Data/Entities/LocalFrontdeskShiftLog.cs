namespace LodgeCore.Desktop.Data.Entities;

public class LocalFrontdeskShiftLog
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string OrganizationId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string AuthorStaffId { get; set; } = string.Empty;
    public string AuthorName { get; set; } = string.Empty;
    public string Category { get; set; } = "GENERAL";
    public string Priority { get; set; } = "NORMAL"; // NORMAL | HIGH | URGENT
    public bool IsPinned { get; set; }
    public string Message { get; set; } = string.Empty;
    public string? RoomNumber { get; set; }
    public string? ReservationId { get; set; }
    public DateTime BusinessDate { get; set; }
    public string? AcknowledgedByStaffId { get; set; }
    public string? AcknowledgedByName { get; set; }
    public DateTime? AcknowledgedAt { get; set; }
    public string? ResolvedByStaffId { get; set; }
    public string? ResolvedByName { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public string? OperationId { get; set; }
    public int Version { get; set; } = 1;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public bool IsDirty { get; set; } = false;
}
