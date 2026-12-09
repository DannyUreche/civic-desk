using Microsoft.EntityFrameworkCore;

namespace DocumentService.Api.Documents;

public sealed class DocumentsDbContext(DbContextOptions<DocumentsDbContext> options) : DbContext(options)
{
    public DbSet<StoredDocument> Documents => Set<StoredDocument>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<StoredDocument>(entity =>
        {
            entity.ToTable("document");
            entity.HasKey(d => d.Id);
            entity.Property(d => d.Id).HasColumnName("id");
            entity.Property(d => d.CaseId).HasColumnName("case_id");
            entity.Property(d => d.OwnerId).HasColumnName("owner_id").HasMaxLength(64);
            entity.Property(d => d.DocumentType).HasColumnName("document_type").HasMaxLength(50);
            entity.Property(d => d.FileName).HasColumnName("file_name").HasMaxLength(255);
            entity.Property(d => d.ContentType).HasColumnName("content_type").HasMaxLength(100);
            entity.Property(d => d.SizeBytes).HasColumnName("size_bytes");
            entity.Property(d => d.Sha256).HasColumnName("sha256").HasMaxLength(64);
            entity.Property(d => d.ObjectKey).HasColumnName("object_key").HasMaxLength(300);
            entity.Property(d => d.Locked).HasColumnName("locked");
            entity.Property(d => d.UploadedAt).HasColumnName("uploaded_at");
            entity.HasIndex(d => new { d.CaseId, d.OwnerId });
        });
    }
}
