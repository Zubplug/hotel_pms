namespace LodgeCore.Desktop.Data.Entities;

public class LocalRoomBlock
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string RoomId { get; set; } = string.Empty;
    public string PropertyId { get; set; } = string.Empty;
    public string Type { get; set; } = "OUT_OF_ORDER"; // OUT_OF_ORDER | OUT_OF_SERVICE | MAINTENANCE
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? Notes { get; set; }
    public string AuthorizedBy { get; set; } = string.Empty;
    public string Status { get; set; } = "ACTIVE"; // ACTIVE | CANCELLED
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public bool IsDirty { get; set; } = false;
}
