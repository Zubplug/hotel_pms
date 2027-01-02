using System.Text.Json.Nodes;
using LodgeCore.Desktop.Data.Entities;

namespace LodgeCore.Desktop.Services;

public partial class LocalRepository
{
    public async Task<JsonObject> GetSpaExpensesAsync(string dataJson, string? propertyId)
    {
        var input = JsonNode.Parse(string.IsNullOrWhiteSpace(dataJson) ? "{}" : dataJson)?.AsObject() ?? new JsonObject();
        var statusFilter = (input["status"]?.GetValue<string>() ?? "").Trim().ToUpperInvariant();
        var categoryFilter = (input["category"]?.GetValue<string>() ?? "").Trim().ToUpperInvariant();

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var rawExpenses = snapshot["expenses"] as JsonArray ?? new JsonArray();

        int pendingCount = 0;
        double pendingAmount = 0;
        double approvedAmount = 0;
        double paidAmount = 0;
        int rejectedCount = 0;
        double totalOpex = 0;

        var filtered = new List<JsonObject>();

        foreach (var node in rawExpenses)
        {
            if (node is not JsonObject obj) continue;
            var status = (obj["status"]?.GetValue<string>() ?? "PENDING_APPROVAL").ToUpperInvariant();
            var category = (obj["category"]?.GetValue<string>() ?? "OTHER").ToUpperInvariant();
            var amount = ReadDouble(obj["amount"]);

            if (status is "PENDING_APPROVAL" or "SUBMITTED" or "HR_REVIEW" or "ACCOUNTANT_REVIEW" or "GENERAL_MANAGER_REVIEW")
            {
                pendingCount++;
                pendingAmount += amount;
            }
            else if (status == "APPROVED_FOR_PAYMENT")
            {
                approvedAmount += amount;
                totalOpex += amount;
            }
            else if (status == "REIMBURSED")
            {
                paidAmount += amount;
                totalOpex += amount;
            }
            else if (status == "REJECTED")
            {
                rejectedCount++;
            }

            if (!string.IsNullOrWhiteSpace(categoryFilter) && categoryFilter != "ALL" && category != categoryFilter)
                continue;

            if (!string.IsNullOrWhiteSpace(statusFilter) && statusFilter != "ALL")
            {
                if (statusFilter == "PENDING_APPROVAL")
                {
                    if (status is not ("PENDING_APPROVAL" or "SUBMITTED" or "HR_REVIEW" or "ACCOUNTANT_REVIEW" or "GENERAL_MANAGER_REVIEW"))
                        continue;
                }
                else if (status != statusFilter)
                {
                    continue;
                }
            }

            filtered.Add(obj.DeepClone().AsObject());
        }

        var sortedArr = new JsonArray();
        foreach (var item in filtered.OrderByDescending(x => x["createdAt"]?.GetValue<string>() ?? ""))
        {
            sortedArr.Add(item);
        }

        return new JsonObject
        {
            ["canApprove"] = false,
            ["expenses"] = sortedArr,
            ["summary"] = new JsonObject
            {
                ["pendingCount"] = pendingCount,
                ["pendingAmount"] = Math.Round(pendingAmount, 2),
                ["approvedAmount"] = Math.Round(approvedAmount, 2),
                ["paidAmount"] = Math.Round(paidAmount, 2),
                ["rejectedCount"] = rejectedCount,
                ["totalOpex"] = Math.Round(totalOpex, 2)
            }
        };
    }

    public async Task<JsonObject> CreateSpaExpenseAsync(string dataJson, string propertyId, string userId, string deviceId)
    {
        var input = JsonNode.Parse(string.IsNullOrWhiteSpace(dataJson) ? "{}" : dataJson)?.AsObject() ?? new JsonObject();
        var category = (input["category"]?.GetValue<string>() ?? "OTHER").Trim().ToUpperInvariant();
        var amount = ReadDouble(input["amount"]);
        var description = (input["description"]?.GetValue<string>() ?? "").Trim();
        var requestedMethod = (input["requestedPaymentMethod"]?.GetValue<string>() ?? "CASH").Trim().ToUpperInvariant();
        var receiptUrl = input["receiptUrl"]?.GetValue<string>();
        var submittedBy = (input["submittedBy"]?.GetValue<string>() ?? "Terminal Staff").Trim();

        if (amount <= 0)
            throw new InvalidOperationException("Expense amount must be greater than zero.");
        if (description.Length < 3)
            throw new InvalidOperationException("Please provide a short expense description.");
        if (requestedMethod is not ("CASH" or "BANK_TRANSFER"))
            requestedMethod = "CASH";

        var now = DateTime.UtcNow;
        var nowIso = now.ToString("O");
        var id = Guid.NewGuid().ToString();
        var operationId = Guid.NewGuid().ToString();
        var claimNumber = !string.IsNullOrWhiteSpace(input["claimNumber"]?.GetValue<string>())
            ? input["claimNumber"]!.GetValue<string>().Trim()
            : $"SPA-EXP-OFF-{now:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..4].ToUpperInvariant()}";

        var expenseObj = new JsonObject
        {
            ["id"] = id,
            ["claimNumber"] = claimNumber,
            ["category"] = category,
            ["amount"] = Math.Round(amount, 2),
            ["currency"] = "NGN",
            ["receiptUrl"] = receiptUrl,
            ["description"] = description,
            ["status"] = "PENDING_APPROVAL",
            ["requestedPaymentMethod"] = requestedMethod,
            ["paymentMethod"] = null,
            ["paymentReference"] = null,
            ["rejectionReason"] = null,
            ["approvedAt"] = null,
            ["paidAt"] = null,
            ["createdAt"] = nowIso,
            ["updatedAt"] = nowIso,
            ["submittedBy"] = submittedBy,
            ["submittedById"] = userId,
            ["syncStatus"] = "PENDING_SYNC"
        };

        var snapshot = await LoadSpaSnapshotObjectAsync();
        var expenses = snapshot["expenses"] as JsonArray ?? new JsonArray();
        expenses.Add(expenseObj.DeepClone());
        snapshot["expenses"] = expenses;
        await SaveSpaSnapshotObjectAsync(snapshot);

        var eventPayload = new JsonObject
        {
            ["id"] = id,
            ["claimNumber"] = claimNumber,
            ["category"] = category,
            ["amount"] = Math.Round(amount, 2),
            ["currency"] = "NGN",
            ["description"] = description,
            ["requestedPaymentMethod"] = requestedMethod,
            ["receiptUrl"] = receiptUrl,
            ["actorId"] = userId,
            ["deviceId"] = deviceId,
            ["operationId"] = operationId,
            ["occurredAt"] = nowIso
        };

        _dbContext.OutboxEvents.Add(new LocalOutboxEvent
        {
            Id = Guid.NewGuid().ToString(),
            IdempotencyKey = operationId,
            PropertyId = propertyId,
            OperatorId = userId,
            AggregateType = "SPA",
            AggregateId = id,
            EventType = "SPA_EXPENSE_RECORDED",
            OccurredAt = now,
            PayloadJson = eventPayload.ToJsonString(SpaJsonOptions),
            Status = "PENDING",
            AttemptCount = 0,
            CreatedAt = now
        });

        await _dbContext.SaveChangesAsync();

        return new JsonObject
        {
            ["ok"] = true,
            ["expense"] = expenseObj
        };
    }
}
