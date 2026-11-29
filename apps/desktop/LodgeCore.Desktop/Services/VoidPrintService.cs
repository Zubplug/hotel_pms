using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using LodgeCore.Desktop.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace LodgeCore.Desktop.Services;

/// <summary>Prints internal station notices without participating in financial sync.</summary>
public sealed class VoidPrintService : BackgroundService
{
    private readonly IServiceProvider _serviceProvider;
    private readonly EscPosService _escPos;
    private readonly ILogger<VoidPrintService> _logger;

    public VoidPrintService(IServiceProvider serviceProvider, EscPosService escPos, ILogger<VoidPrintService> logger)
    { _serviceProvider = serviceProvider; _escPos = escPos; _logger = logger; }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("Void notice print service started.");
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await ProcessQueueAsync(stoppingToken); }
            catch (Exception ex) { _logger.LogError(ex, "Void notice print queue failed."); }
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }
    }

    private async Task ProcessQueueAsync(CancellationToken cancellationToken)
    {
        using var scope = _serviceProvider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<LocalDbContext>();
        var now = DateTime.UtcNow;
        var jobs = await db.PosVoidPrintJobs
            .Where(job => job.PrintStatus != "PRINTED" && (!job.NextAttemptAt.HasValue || job.NextAttemptAt <= now))
            .OrderBy(job => job.CreatedAt).Take(10).ToListAsync(cancellationToken);

        foreach (var job in jobs)
        {
            job.AttemptCount++;
            try
            {
                var items = JsonSerializer.Deserialize<List<VoidNoticeItem>>(job.ItemsJson) ?? new();
                var authorizer = string.IsNullOrWhiteSpace(job.AuthorizerId) ? null
                    : await db.Staff.FindAsync(new object[] { job.AuthorizerId }, cancellationToken);
                var server = job.ServerName;
                if (!string.IsNullOrWhiteSpace(server))
                {
                    var serverStaff = await db.Staff.FindAsync(new object[] { server }, cancellationToken);
                    if (serverStaff != null)
                        server = $"{serverStaff.FirstName} {serverStaff.LastName}".Trim();
                }
                var notice = new VoidNoticeData(
                    job.OrderNumber, job.TableNumber, server, job.Station, items, job.Reason,
                    authorizer == null ? null : $"{authorizer.FirstName} {authorizer.LastName}".Trim(),
                    job.Id[..Math.Min(8, job.Id.Length)].ToUpperInvariant(), job.CreatedAt);
                var outletId = await db.PosOrders.Where(order => order.Id == job.OrderId)
                    .Select(order => order.OutletId).FirstOrDefaultAsync(cancellationToken);
                var result = await _escPos.PrintVoidNoticeAsync(notice, outletId);
                if (result.success)
                {
                    job.PrintStatus = "PRINTED"; job.PrintedAt = DateTime.UtcNow; job.NextAttemptAt = null;
                }
                else
                {
                    job.PrintStatus = "QUEUED";
                    job.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Min(60, 5 * job.AttemptCount));
                    _logger.LogWarning("Void notice {JobId} queued for retry: {Error}", job.Id, result.error);
                }
            }
            catch (Exception ex)
            {
                job.PrintStatus = "QUEUED";
                job.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Min(60, 5 * job.AttemptCount));
                _logger.LogWarning(ex, "Void notice {JobId} queued after print error.", job.Id);
            }
        }
        if (jobs.Count > 0) await db.SaveChangesAsync(cancellationToken);
    }
}
