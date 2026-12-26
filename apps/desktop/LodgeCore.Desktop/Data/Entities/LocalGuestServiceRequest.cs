namespace LodgeCore.Desktop.Data.Entities;

public class LocalGuestServiceRequest
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string PropertyId { get; set; } = string.Empty;
    public string ReservationId { get; set; } = string.Empty;
    public string GuestId { get; set; } = string.Empty;
    public string? RoomId { get; set; }
    public string Type { get; set; } = "SPECIAL_REQUEST"; // WAKE_UP_CALL | EXTRA_BED | AIRPORT_TRANSFER | LAUNDRY | ROOM_SERVICE | SPECIAL_REQUEST | OTHER
    public string Status { get; set; } = "PENDING"; // PENDING | ACKNOWLEDGED | IN_PROGRESS | COMPLETED | CANCELLED
    public string? Description { get; set; }
    public decimal? Charge { get; set; }
    public DateTime RequestedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ScheduledFor { get; set; }
    public DateTime? CompletedAt { get; set; }
    public string? AssignedTo { get; set; }
    public string? DetailsJson { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public bool IsDirty { get; set; } = false;
}
