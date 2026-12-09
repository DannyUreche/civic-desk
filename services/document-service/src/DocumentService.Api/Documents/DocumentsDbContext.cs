using DocumentService.Api.Certificates;
using DocumentService.Api.PreCheck;
using Microsoft.EntityFrameworkCore;

namespace DocumentService.Api.Documents;

public sealed class DocumentsDbContext(DbContextOptions<DocumentsDbContext> options) : DbContext(options)
{
    public DbSet<StoredDocument> Documents => Set<StoredDocument>();
    public DbSet<DocumentAnalysis> Analyses => Set<DocumentAnalysis>();
    public DbSet<Certificate> Certificates => Set<Certificate>();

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

        modelBuilder.Entity<DocumentAnalysis>(entity =>
        {
            entity.ToTable("document_analysis");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasColumnName("id");
            entity.Property(a => a.DocumentId).HasColumnName("document_id");
            entity.Property(a => a.CaseId).HasColumnName("case_id");
            entity.Property(a => a.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(20);
            entity.Property(a => a.TextSource).HasColumnName("text_source").HasConversion<string>().HasMaxLength(20);
            entity.Property(a => a.OcrConfidence).HasColumnName("ocr_confidence");
            entity.Property(a => a.TextLength).HasColumnName("text_length");
            entity.Property(a => a.DetectedType).HasColumnName("detected_type").HasMaxLength(50);
            entity.Property(a => a.TypeConfidence).HasColumnName("type_confidence");
            entity.Property(a => a.Classifier).HasColumnName("classifier").HasMaxLength(60);
            entity.Property(a => a.Summary).HasColumnName("summary").HasMaxLength(500);
            entity.Property(a => a.ClassifierIssues).HasColumnName("classifier_issues");
            entity.Property(a => a.NumberFingerprints).HasColumnName("number_fingerprints");
            entity.Property(a => a.ApplicantNameFound).HasColumnName("applicant_name_found");
            entity.Property(a => a.ExpiresOn).HasColumnName("expires_on");
            entity.Property(a => a.Error).HasColumnName("error").HasMaxLength(1000);
            entity.Property(a => a.AnalyzedAt).HasColumnName("analyzed_at");
            // One analysis per document: a redelivered event finds it and does nothing.
            entity.HasIndex(a => a.DocumentId).IsUnique();
            entity.HasIndex(a => a.CaseId);
            entity.HasOne<StoredDocument>().WithMany().HasForeignKey(a => a.DocumentId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Certificate>(entity =>
        {
            entity.ToTable("certificate");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasColumnName("id");
            entity.Property(c => c.CaseId).HasColumnName("case_id");
            entity.Property(c => c.CertificateNumber).HasColumnName("certificate_number").HasMaxLength(30);
            entity.Property(c => c.VerificationCode).HasColumnName("verification_code").HasMaxLength(20);
            entity.Property(c => c.RegistrationNumber).HasColumnName("registration_number").HasMaxLength(20);
            entity.Property(c => c.RequestTypeCode).HasColumnName("request_type_code").HasMaxLength(50);
            entity.Property(c => c.RequestTypeNameRo).HasColumnName("request_type_name_ro").HasMaxLength(200);
            entity.Property(c => c.RequestTypeNameEn).HasColumnName("request_type_name_en").HasMaxLength(200);
            entity.Property(c => c.HolderId).HasColumnName("holder_id").HasMaxLength(64);
            entity.Property(c => c.HolderName).HasColumnName("holder_name").HasMaxLength(200);
            entity.Property(c => c.IssuedAt).HasColumnName("issued_at");
            entity.Property(c => c.Sha256).HasColumnName("sha256").HasMaxLength(64);
            entity.Property(c => c.SizeBytes).HasColumnName("size_bytes");
            entity.Property(c => c.ObjectKey).HasColumnName("object_key").HasMaxLength(300);
            // One certificate per case: a redelivered case.approved cannot issue a second one.
            entity.HasIndex(c => c.CaseId).IsUnique();
            entity.HasIndex(c => c.VerificationCode).IsUnique();
        });
    }
}
