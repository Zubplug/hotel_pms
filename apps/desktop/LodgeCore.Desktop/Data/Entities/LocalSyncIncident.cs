using System.ComponentModel.DataAnnotations;

namespace LodgeCore.Desktop.Data.Entities;

/// <summary>
/// Durable local diagnostics for failures that happen before a business event
/// can be written to OutboxEvents or SyncEvents. This is intentionally separate
/// from the business queues so support capture never changes the operation's
/// success/failure semantics.
/// </summary>
public sealed class LocalSyncIncident
{
    [Key]
    public string Id { get; set; } = Guid.NewGuid().ToString();

    public string Channel { get; set; } = "UNKNOWN"; // POS, FRONTDESK, UNKNOWN
    public string PropertyId { get; set; } = string.Empty;
    public string? DeviceId { get; set; }
    public string? OperatorId { get; set; }
    public string? AggregateType { get; set; }
    public string? AggregateId { get; set; }
    public string? OperationType { get; set; }
    public string ErrorType { get; set; } = "LOCAL_PERSISTENCE_FAILURE";
    public string ErrorMessage { get; set; } = string.Empty;
    public string? EntityTypes { get; set; }
    public string? IdempotencyKey { get; set; }
    public DateTime OccurredAt { get; set; } = DateTime.UtcNow;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string Status { get; set; } = "PENDING"; // PENDING, QUEUED
}
