using System.Text.Json;
using DocumentService.Api.Certificates;
using DocumentService.Api.Dossiers;
using DocumentService.Api.PreCheck;
using Microsoft.EntityFrameworkCore;

namespace DocumentService.Api.Documents;

public sealed class DocumentsDbContext(DbContextOptions<DocumentsDbContext> options) : DbContext(options)
{
    public DbSet<StoredDocument> Documents => Set<StoredDocument>();
    public DbSet<DocumentAnalysis> Analyses => Set<DocumentAnalysis>();
    public DbSet<Certificate> Certificates => Set<Certificate>();
    public DbSet<Dossier> Dossiers => Set<Dossier>();
    public DbSet<DossierRequirement> Requirements => Set<DossierRequirement>();
    public DbSet<DossierApplication> Applications => Set<DossierApplication>();
    public DbSet<DossierFile> Files => Set<DossierFile>();

    private static readonly JsonSerializerOptions FindingJson = new(JsonSerializerDefaults.Web);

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
            // Export and account erasure look a citizen's documents up without a case.
            entity.HasIndex(d => d.OwnerId);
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
            entity.Property(c => c.SignerSubject).HasColumnName("signer_subject").HasMaxLength(300);
            entity.Property(c => c.SignerFingerprint).HasColumnName("signer_fingerprint").HasMaxLength(64);
            // One certificate per case: a redelivered case.approved cannot issue a second one.
            entity.HasIndex(c => c.CaseId).IsUnique();
            entity.HasIndex(c => c.VerificationCode).IsUnique();
        });

        modelBuilder.Entity<Dossier>(entity =>
        {
            entity.ToTable("dossier");
            entity.HasKey(d => d.Id);
            entity.Property(d => d.Id).HasColumnName("id");
            entity.Property(d => d.Code).HasColumnName("code").HasMaxLength(20);
            entity.Property(d => d.OwnerId).HasColumnName("owner_id").HasMaxLength(64);
            entity.Property(d => d.Organization).HasColumnName("organization").HasMaxLength(200);
            entity.Property(d => d.Title).HasColumnName("title").HasMaxLength(200);
            entity.Property(d => d.Description).HasColumnName("description").HasMaxLength(4000);
            entity.Property(d => d.Deadline).HasColumnName("deadline");
            entity.Property(d => d.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(20);
            entity.Property(d => d.CreatedAt).HasColumnName("created_at");
            entity.Property(d => d.PublishedAt).HasColumnName("published_at");
            entity.HasIndex(d => d.Code).IsUnique();
            entity.HasIndex(d => d.OwnerId);
            entity.HasMany(d => d.Requirements).WithOne().HasForeignKey(r => r.DossierId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DossierRequirement>(entity =>
        {
            entity.ToTable("dossier_requirement");
            entity.HasKey(r => r.Id);
            entity.Property(r => r.Id).HasColumnName("id");
            entity.Property(r => r.DossierId).HasColumnName("dossier_id");
            entity.Property(r => r.Position).HasColumnName("position");
            entity.Property(r => r.Name).HasColumnName("name").HasMaxLength(120);
            entity.Property(r => r.Kind).HasColumnName("kind").HasMaxLength(40);
            entity.Property(r => r.Required).HasColumnName("required");
            entity.Property(r => r.MaxAgeMonths).HasColumnName("max_age_months");
            entity.Property(r => r.MustBeValid).HasColumnName("must_be_valid");
            entity.Property(r => r.MaxPages).HasColumnName("max_pages");
            entity.Property(r => r.NameMustMatch).HasColumnName("name_must_match");
            entity.Property(r => r.Instructions).HasColumnName("instructions").HasMaxLength(500);
        });

        modelBuilder.Entity<DossierApplication>(entity =>
        {
            entity.ToTable("dossier_application");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasColumnName("id");
            entity.Property(a => a.DossierId).HasColumnName("dossier_id");
            entity.Property(a => a.ApplicantId).HasColumnName("applicant_id").HasMaxLength(64);
            entity.Property(a => a.ApplicantName).HasColumnName("applicant_name").HasMaxLength(200);
            entity.Property(a => a.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(20);
            entity.Property(a => a.CreatedAt).HasColumnName("created_at");
            entity.Property(a => a.SubmittedAt).HasColumnName("submitted_at");
            // One application per candidate and dossier: "apply" twice returns the same one.
            entity.HasIndex(a => new { a.DossierId, a.ApplicantId }).IsUnique();
            entity.HasIndex(a => a.ApplicantId);
            entity.HasOne<Dossier>().WithMany().HasForeignKey(a => a.DossierId).OnDelete(DeleteBehavior.Cascade);
            entity.HasMany(a => a.Files).WithOne().HasForeignKey(f => f.ApplicationId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DossierFile>(entity =>
        {
            entity.ToTable("dossier_file");
            entity.HasKey(f => f.Id);
            entity.Property(f => f.Id).HasColumnName("id");
            entity.Property(f => f.ApplicationId).HasColumnName("application_id");
            entity.Property(f => f.RequirementId).HasColumnName("requirement_id");
            entity.Property(f => f.FileName).HasColumnName("file_name").HasMaxLength(255);
            entity.Property(f => f.ContentType).HasColumnName("content_type").HasMaxLength(100);
            entity.Property(f => f.SizeBytes).HasColumnName("size_bytes");
            entity.Property(f => f.Sha256).HasColumnName("sha256").HasMaxLength(64);
            entity.Property(f => f.ObjectKey).HasColumnName("object_key").HasMaxLength(300);
            entity.Property(f => f.UploadedAt).HasColumnName("uploaded_at");
            entity.Property(f => f.CheckStatus).HasColumnName("check_status").HasConversion<string>().HasMaxLength(20);
            entity.Property(f => f.DetectedKind).HasColumnName("detected_kind").HasMaxLength(40);
            entity.Property(f => f.KindConfidence).HasColumnName("kind_confidence");
            entity.Property(f => f.Classifier).HasColumnName("classifier").HasMaxLength(60);
            entity.Property(f => f.CheckedAt).HasColumnName("checked_at");
            entity.Property(f => f.Findings).HasColumnName("findings").HasColumnType("jsonb")
                .HasConversion(
                    findings => JsonSerializer.Serialize(findings, FindingJson),
                    json => JsonSerializer.Deserialize<List<DossierFinding>>(json, FindingJson) ?? new List<DossierFinding>(),
                    new Microsoft.EntityFrameworkCore.ChangeTracking.ValueComparer<List<DossierFinding>>(
                        (a, b) => a!.SequenceEqual(b!),
                        list => list.Aggregate(0, (hash, f) => HashCode.Combine(hash, f.GetHashCode())),
                        list => list.ToList()));
            // One file per requirement: a new upload replaces the old one.
            entity.HasIndex(f => new { f.ApplicationId, f.RequirementId }).IsUnique();
            entity.HasOne<DossierRequirement>().WithMany().HasForeignKey(f => f.RequirementId).OnDelete(DeleteBehavior.Restrict);
        });
    }
}
