using Microsoft.EntityFrameworkCore;

namespace NotificationService.Api.Notifications;

public sealed class NotificationsDbContext(DbContextOptions<NotificationsDbContext> options) : DbContext(options)
{
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<NotificationRead> Reads => Set<NotificationRead>();
    public DbSet<ProcessedEvent> ProcessedEvents => Set<ProcessedEvent>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Notification>(e =>
        {
            e.ToTable("notification");
            e.HasKey(n => n.Id);
            e.Property(n => n.EventType).HasMaxLength(60);
            e.Property(n => n.RegistrationNumber).HasMaxLength(20);
            e.Property(n => n.RecipientUserId).HasMaxLength(64);
            e.Property(n => n.RecipientDepartment).HasMaxLength(64);
            e.Property(n => n.RecipientRole).HasMaxLength(40);
            e.Property(n => n.TitleRo).HasMaxLength(200);
            e.Property(n => n.TitleEn).HasMaxLength(200);
            e.Property(n => n.Link).HasMaxLength(200);
            e.Property(n => n.EmailTo).HasMaxLength(200);
            e.Property(n => n.EmailStatus).HasConversion<string>().HasMaxLength(16);
            e.HasIndex(n => new { n.RecipientUserId, n.CreatedAt });
            e.HasIndex(n => new { n.RecipientDepartment, n.RecipientRole, n.CreatedAt });
            // Pending emails are polled by EmailDispatcher.
            e.HasIndex(n => new { n.EmailStatus, n.EmailNextAttemptAt });
        });

        modelBuilder.Entity<NotificationRead>(e =>
        {
            e.ToTable("notification_read");
            e.HasKey(r => new { r.NotificationId, r.UserId });
            e.Property(r => r.UserId).HasMaxLength(64);
        });

        modelBuilder.Entity<ProcessedEvent>(e =>
        {
            e.ToTable("processed_event");
            e.HasKey(p => p.EventId);
            e.Property(p => p.EventType).HasMaxLength(60);
        });
    }
}
