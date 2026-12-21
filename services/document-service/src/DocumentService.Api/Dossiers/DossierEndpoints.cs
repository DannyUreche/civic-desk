using System.Security.Cryptography;
using DocumentService.Api.Auth;
using DocumentService.Api.Documents;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace DocumentService.Api.Dossiers;

/// <summary>
/// Dossiers (ADR 0018): an organization lists the documents it needs, candidates upload them and the agent
/// checks each file on upload. Organizations see an application only after the candidate submits it.
/// </summary>
public static class DossierEndpoints
{
    public const long MaxFileBytes = 10L * 1024 * 1024;
    public const int MaxRequirements = 20;

    private static readonly HashSet<string> AcceptedTypes = ["application/pdf", "image/jpeg", "image/png"];

    public static void MapDossierEndpoints(this IEndpointRouteBuilder app)
    {
        var open = app.MapGroup("/api/public/dossiers").AllowAnonymous();
        open.MapGet("/", ListPublished);
        open.MapGet("/{code}", GetPublished);

        var employer = app.MapGroup("/api/employer").RequireAuthorization(KeycloakRoles.Employer);
        employer.MapGet("/dossiers", ListOwn);
        employer.MapPost("/dossiers", Create);
        employer.MapGet("/dossiers/{id:guid}", GetOwn);
        employer.MapPut("/dossiers/{id:guid}", Update);
        employer.MapPost("/dossiers/{id:guid}/publish", Publish);
        employer.MapPost("/dossiers/{id:guid}/close", Close);
        employer.MapGet("/dossiers/{id:guid}/applications", ListApplications);
        employer.MapGet("/applications/{id:guid}", GetSubmittedApplication);
        employer.MapGet("/applications/{id:guid}/files/{fileId:guid}/content", DownloadSubmittedFile);

        var candidate = app.MapGroup("/api/dossier-applications").RequireAuthorization(KeycloakRoles.Citizen);
        candidate.MapGet("/", ListMine);
        candidate.MapPost("/", StartApplication);
        candidate.MapGet("/{id:guid}", GetMine);
        candidate.MapPost("/{id:guid}/files", UploadFile)
            .RequireRateLimiting(DocumentEndpoints.UploadRateLimit) // each file is read (OCR) and classified
            .DisableAntiforgery(); // bearer tokens: no CSRF risk
        candidate.MapDelete("/{id:guid}/files/{fileId:guid}", DeleteFile);
        candidate.MapGet("/{id:guid}/files/{fileId:guid}/content", DownloadOwnFile);
        candidate.MapPost("/{id:guid}/submit", Submit);
    }

    // ---------------------------------------------------------------- public

    private static async Task<Ok<List<PublicDossierResponse>>> ListPublished(DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var today = Today(time);
        var dossiers = await db.Dossiers.Include(d => d.Requirements)
            .Where(d => d.Status == DossierStatus.Published && (d.Deadline == null || d.Deadline >= today))
            .OrderByDescending(d => d.PublishedAt)
            .ToListAsync(ct);
        return TypedResults.Ok(dossiers.Select(d => PublicView(d, today)).ToList());
    }

    private static async Task<Results<Ok<PublicDossierResponse>, NotFound>> GetPublished(
        string code, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var dossier = await db.Dossiers.Include(d => d.Requirements)
            .FirstOrDefaultAsync(d => d.Code == code && d.Status != DossierStatus.Draft, ct);
        return dossier is null ? TypedResults.NotFound() : TypedResults.Ok(PublicView(dossier, Today(time)));
    }

    // ---------------------------------------------------------------- employer

    private static async Task<Ok<List<EmployerDossierResponse>>> ListOwn(HttpContext http, DocumentsDbContext db, CancellationToken ct)
    {
        var owner = http.User.UserId();
        var dossiers = await db.Dossiers.Include(d => d.Requirements)
            .Where(d => d.OwnerId == owner)
            .OrderByDescending(d => d.CreatedAt)
            .ToListAsync(ct);
        var counts = await ApplicationCounts(db, dossiers.Select(d => d.Id).ToList(), ct);
        return TypedResults.Ok(dossiers.Select(d => EmployerView(d, counts)).ToList());
    }

    private static async Task<Results<Created<EmployerDossierResponse>, ProblemHttpResult>> Create(
        HttpContext http, DossierInput input, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        if (Validate(input, Today(time)) is { Count: > 0 } errors)
        {
            return Invalid(errors);
        }

        var dossier = new Dossier
        {
            Id = Guid.NewGuid(),
            Code = NewCode(),
            OwnerId = http.User.UserId(),
            Organization = input.Organization!.Trim(),
            Title = input.Title!.Trim(),
            Status = DossierStatus.Draft,
            CreatedAt = time.GetUtcNow(),
        };
        CopyInput(dossier, input);
        db.Dossiers.Add(dossier);
        await db.SaveChangesAsync(ct);
        return TypedResults.Created($"/api/employer/dossiers/{dossier.Id}", EmployerView(dossier, []));
    }

    private static async Task<Results<Ok<EmployerDossierResponse>, NotFound>> GetOwn(
        HttpContext http, Guid id, DocumentsDbContext db, CancellationToken ct)
    {
        var dossier = await FindOwnDossier(http, id, db, ct);
        if (dossier is null)
        {
            return TypedResults.NotFound();
        }

        return TypedResults.Ok(EmployerView(dossier, await ApplicationCounts(db, [dossier.Id], ct)));
    }

    private static async Task<Results<Ok<EmployerDossierResponse>, NotFound, ProblemHttpResult>> Update(
        HttpContext http, Guid id, DossierInput input, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var dossier = await FindOwnDossier(http, id, db, ct);
        if (dossier is null)
        {
            return TypedResults.NotFound();
        }

        if (dossier.Status != DossierStatus.Draft)
        {
            // Applications point at the requirements: a published dossier no longer changes.
            return Conflict("DOSSIER_NOT_EDITABLE", "Only a draft dossier can be edited.");
        }

        if (Validate(input, Today(time)) is { Count: > 0 } errors)
        {
            return Invalid(errors);
        }

        dossier.Organization = input.Organization!.Trim();
        dossier.Title = input.Title!.Trim();
        db.Requirements.RemoveRange(dossier.Requirements);
        CopyInput(dossier, input);
        db.Requirements.AddRange(dossier.Requirements);
        await db.SaveChangesAsync(ct);
        return TypedResults.Ok(EmployerView(dossier, []));
    }

    private static async Task<Results<Ok<EmployerDossierResponse>, NotFound, ProblemHttpResult>> Publish(
        HttpContext http, Guid id, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var dossier = await FindOwnDossier(http, id, db, ct);
        if (dossier is null)
        {
            return TypedResults.NotFound();
        }

        if (dossier.Status != DossierStatus.Draft)
        {
            return Conflict("INVALID_TRANSITION", "The dossier is already published.");
        }

        if (dossier.Deadline is { } deadline && deadline < Today(time))
        {
            return Invalid([new FieldError("deadline", "DEADLINE_IN_PAST")]);
        }

        dossier.Status = DossierStatus.Published;
        dossier.PublishedAt = time.GetUtcNow();
        await db.SaveChangesAsync(ct);
        return TypedResults.Ok(EmployerView(dossier, []));
    }

    private static async Task<Results<Ok<EmployerDossierResponse>, NotFound, ProblemHttpResult>> Close(
        HttpContext http, Guid id, DocumentsDbContext db, CancellationToken ct)
    {
        var dossier = await FindOwnDossier(http, id, db, ct);
        if (dossier is null)
        {
            return TypedResults.NotFound();
        }

        if (dossier.Status != DossierStatus.Published)
        {
            return Conflict("INVALID_TRANSITION", "Only a published dossier can be closed.");
        }

        dossier.Status = DossierStatus.Closed;
        await db.SaveChangesAsync(ct);
        return TypedResults.Ok(EmployerView(dossier, await ApplicationCounts(db, [dossier.Id], ct)));
    }

    private static async Task<Results<Ok<List<ApplicationListItem>>, NotFound>> ListApplications(
        HttpContext http, Guid id, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var dossier = await FindOwnDossier(http, id, db, ct);
        if (dossier is null)
        {
            return TypedResults.NotFound();
        }

        var applications = await db.Applications.Include(a => a.Files)
            .Where(a => a.DossierId == id && a.Status == ApplicationStatus.Submitted)
            .OrderBy(a => a.SubmittedAt)
            .ToListAsync(ct);
        var today = Today(time);
        return TypedResults.Ok(applications
            .Select(a => new ApplicationListItem(a.Id, Upper(a.Status), a.ApplicantName, a.SubmittedAt, Header(dossier, today),
                Summarize(dossier, a, today)))
            .ToList());
    }

    private static async Task<Results<Ok<ApplicationResponse>, NotFound>> GetSubmittedApplication(
        HttpContext http, Guid id, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var (dossier, application) = await FindSubmittedForEmployer(http, id, db, ct);
        return application is null ? TypedResults.NotFound() : TypedResults.Ok(View(dossier!, application, Today(time)));
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> DownloadSubmittedFile(
        HttpContext http, Guid id, Guid fileId, DocumentsDbContext db, IDocumentStorage storage, CancellationToken ct)
    {
        var (_, application) = await FindSubmittedForEmployer(http, id, db, ct);
        return await Download(http, application?.Files.FirstOrDefault(f => f.Id == fileId), storage, ct);
    }

    // ---------------------------------------------------------------- candidate

    private static async Task<Ok<List<ApplicationListItem>>> ListMine(
        HttpContext http, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var applicant = http.User.UserId();
        var applications = await db.Applications.Include(a => a.Files)
            .Where(a => a.ApplicantId == applicant)
            .OrderByDescending(a => a.CreatedAt)
            .ToListAsync(ct);
        var ids = applications.Select(a => a.DossierId).Distinct().ToList();
        var dossiers = await db.Dossiers.Include(d => d.Requirements).Where(d => ids.Contains(d.Id)).ToDictionaryAsync(d => d.Id, ct);
        var today = Today(time);
        return TypedResults.Ok(applications
            .Select(a => new ApplicationListItem(a.Id, Upper(a.Status), a.ApplicantName, a.SubmittedAt,
                Header(dossiers[a.DossierId], today), Summarize(dossiers[a.DossierId], a, today)))
            .ToList());
    }

    /// <summary>Starts an application, or returns the one the candidate already has for this dossier.</summary>
    private static async Task<Results<Created<ApplicationResponse>, Ok<ApplicationResponse>, NotFound, ProblemHttpResult>> StartApplication(
        HttpContext http, ApplyRequest request, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var dossier = await db.Dossiers.Include(d => d.Requirements)
            .FirstOrDefaultAsync(d => d.Code == request.Code && d.Status != DossierStatus.Draft, ct);
        if (dossier is null)
        {
            return TypedResults.NotFound();
        }

        var today = Today(time);
        var applicant = http.User.UserId();
        var existing = await db.Applications.Include(a => a.Files)
            .FirstOrDefaultAsync(a => a.DossierId == dossier.Id && a.ApplicantId == applicant, ct);
        if (existing is not null)
        {
            return TypedResults.Ok(View(dossier, existing, today));
        }

        if (!dossier.IsOpen(today))
        {
            return Conflict("DOSSIER_CLOSED", "The dossier no longer accepts applications.");
        }

        var application = new DossierApplication
        {
            Id = Guid.NewGuid(),
            DossierId = dossier.Id,
            ApplicantId = applicant,
            ApplicantName = http.User.DisplayName(),
            Status = ApplicationStatus.Draft,
            CreatedAt = time.GetUtcNow(),
        };
        db.Applications.Add(application);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // "Apply" twice at once (a double click): the other request created it, answer with that one.
            db.ChangeTracker.Clear();
            var created = await db.Applications.Include(a => a.Files)
                .FirstAsync(a => a.DossierId == dossier.Id && a.ApplicantId == applicant, ct);
            return TypedResults.Ok(View(dossier, created, today));
        }

        return TypedResults.Created($"/api/dossier-applications/{application.Id}", View(dossier, application, today));
    }

    private static async Task<Results<Ok<ApplicationResponse>, NotFound>> GetMine(
        HttpContext http, Guid id, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var (dossier, application) = await FindMine(http, id, db, ct);
        return application is null ? TypedResults.NotFound() : TypedResults.Ok(View(dossier!, application, Today(time)));
    }

    /// <summary>Stores the file for one requirement (replacing an earlier one) and lets the agent check it.</summary>
    private static async Task<Results<Ok<ApplicationResponse>, NotFound, ProblemHttpResult>> UploadFile(
        HttpContext http,
        Guid id,
        [FromForm] Guid requirementId,
        IFormFile file,
        DocumentsDbContext db,
        IDocumentStorage storage,
        DossierChecker checker,
        TimeProvider time,
        CancellationToken ct)
    {
        var (dossier, application) = await FindMine(http, id, db, ct);
        if (application is null)
        {
            return TypedResults.NotFound();
        }

        var today = Today(time);
        if (EditBlocked(dossier!, application, today) is { } blocked)
        {
            return blocked;
        }

        var requirement = dossier!.Requirements.FirstOrDefault(r => r.Id == requirementId);
        if (requirement is null)
        {
            return Invalid([new FieldError("requirementId", "UNKNOWN_REQUIREMENT")]);
        }

        if (file.Length == 0)
        {
            return Invalid([new FieldError("file", "EMPTY_FILE")]);
        }

        if (file.Length > MaxFileBytes)
        {
            return Invalid([new FieldError("file", "FILE_TOO_LARGE")]);
        }

        await using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, ct);
        // The buffer was sized to the file: its array is the content, no second copy of up to 10 MB.
        var content = buffer.Length == buffer.Capacity ? buffer.GetBuffer() : buffer.ToArray();
        var contentType = FileSignature.Detect(content.AsSpan(0, Math.Min(content.Length, FileSignature.HeaderLength)));
        if (contentType is null || !AcceptedTypes.Contains(contentType))
        {
            return Invalid([new FieldError("file", "UNSUPPORTED_FILE_TYPE")]);
        }

        var check = await checker.CheckAsync(content, contentType, requirement, application.ApplicantName, ct);
        var fileId = Guid.NewGuid();
        var stored = new DossierFile
        {
            Id = fileId,
            ApplicationId = application.Id,
            RequirementId = requirement.Id,
            FileName = DocumentEndpoints.SafeFileName(file.FileName, contentType),
            ContentType = contentType,
            SizeBytes = content.Length,
            Sha256 = Convert.ToHexStringLower(SHA256.HashData(content)),
            ObjectKey = $"dossiers/{dossier.Id}/{application.Id}/{fileId}",
            UploadedAt = time.GetUtcNow(),
            CheckStatus = check.Status,
            DetectedKind = check.DetectedKind,
            KindConfidence = check.KindConfidence,
            Classifier = check.Classifier,
            Findings = check.Findings,
            CheckedAt = time.GetUtcNow(),
        };

        await storage.PutAsync(stored.ObjectKey, new MemoryStream(content), contentType, ct);
        List<DossierFile> replaced;
        try
        {
            // The uploads of one application are saved one at a time, under its row lock: two at once for the same
            // requirement both replaced the old file and the second failed on the unique index, and a submit that
            // landed after the check above must win. The slow check of the file ran before, without the lock.
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var status = await db.Database
                .SqlQuery<string>($"SELECT status AS \"Value\" FROM dossier_application WHERE id = {application.Id} FOR UPDATE")
                .SingleAsync(ct);
            application.Status = Enum.Parse<ApplicationStatus>(status);
            if (EditBlocked(dossier, application, today) is { } nowBlocked)
            {
                await storage.DeleteAsync(stored.ObjectKey, ct);
                return nowBlocked;
            }

            replaced = await db.Files
                .Where(f => f.ApplicationId == application.Id && f.RequirementId == requirement.Id)
                .ToListAsync(ct);
            db.Files.RemoveRange(replaced);
            db.Files.Add(stored);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch
        {
            // Nothing refers to the new object: remove it instead of leaving it in the bucket.
            await storage.DeleteAsync(stored.ObjectKey, CancellationToken.None);
            throw;
        }

        foreach (var old in replaced)
        {
            await storage.DeleteAsync(old.ObjectKey, ct);
        }

        application.Files = application.Files.Except(replaced).Append(stored).ToList();
        return TypedResults.Ok(View(dossier, application, today));
    }

    private static async Task<Results<Ok<ApplicationResponse>, NotFound, ProblemHttpResult>> DeleteFile(
        HttpContext http, Guid id, Guid fileId, DocumentsDbContext db, IDocumentStorage storage, TimeProvider time,
        CancellationToken ct)
    {
        var (dossier, application) = await FindMine(http, id, db, ct);
        var stored = application?.Files.FirstOrDefault(f => f.Id == fileId);
        if (stored is null)
        {
            return TypedResults.NotFound();
        }

        var today = Today(time);
        if (EditBlocked(dossier!, application!, today) is { } blocked)
        {
            return blocked;
        }

        db.Files.Remove(stored);
        await db.SaveChangesAsync(ct);
        await storage.DeleteAsync(stored.ObjectKey, ct);
        application!.Files.Remove(stored);
        return TypedResults.Ok(View(dossier!, application, today));
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> DownloadOwnFile(
        HttpContext http, Guid id, Guid fileId, DocumentsDbContext db, IDocumentStorage storage, CancellationToken ct)
    {
        var (_, application) = await FindMine(http, id, db, ct);
        return await Download(http, application?.Files.FirstOrDefault(f => f.Id == fileId), storage, ct);
    }

    /// <summary>
    /// Sends the application to the organization. Every required document must be there; the agent's
    /// errors do not block (its verdict is advice, ADR 0018), the candidate has already seen them.
    /// </summary>
    private static async Task<Results<Ok<ApplicationResponse>, NotFound, ProblemHttpResult>> Submit(
        HttpContext http, Guid id, DocumentsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var (dossier, application) = await FindMine(http, id, db, ct);
        if (application is null)
        {
            return TypedResults.NotFound();
        }

        var today = Today(time);
        if (EditBlocked(dossier!, application, today) is { } blocked)
        {
            return blocked;
        }

        if (Summarize(dossier!, application, today).MissingCount > 0)
        {
            return Conflict("DOSSIER_INCOMPLETE", "Some required documents are missing.");
        }

        application.Status = ApplicationStatus.Submitted;
        application.SubmittedAt = time.GetUtcNow();
        await db.SaveChangesAsync(ct);
        return TypedResults.Ok(View(dossier!, application, today));
    }

    // ---------------------------------------------------------------- helpers

    private static ProblemHttpResult? EditBlocked(Dossier dossier, DossierApplication application, DateOnly today)
    {
        if (application.Status != ApplicationStatus.Draft)
        {
            return Conflict("APPLICATION_SUBMITTED", "The application was already submitted.");
        }

        return dossier.IsOpen(today) ? null : Conflict("DOSSIER_CLOSED", "The dossier no longer accepts applications.");
    }

    private static Task<Dossier?> FindOwnDossier(HttpContext http, Guid id, DocumentsDbContext db, CancellationToken ct)
    {
        var owner = http.User.UserId();
        return db.Dossiers.Include(d => d.Requirements).FirstOrDefaultAsync(d => d.Id == id && d.OwnerId == owner, ct);
    }

    /// <summary>Someone else's application answers 404, like every resource that is not yours.</summary>
    private static async Task<(Dossier?, DossierApplication?)> FindMine(HttpContext http, Guid id, DocumentsDbContext db, CancellationToken ct)
    {
        var applicant = http.User.UserId();
        var application = await db.Applications.Include(a => a.Files)
            .FirstOrDefaultAsync(a => a.Id == id && a.ApplicantId == applicant, ct);
        if (application is null)
        {
            return (null, null);
        }

        var dossier = await db.Dossiers.Include(d => d.Requirements).FirstAsync(d => d.Id == application.DossierId, ct);
        return (dossier, application);
    }

    /// <summary>The organization sees an application only once submitted, and only for its own dossiers.</summary>
    private static async Task<(Dossier?, DossierApplication?)> FindSubmittedForEmployer(
        HttpContext http, Guid id, DocumentsDbContext db, CancellationToken ct)
    {
        var application = await db.Applications.Include(a => a.Files)
            .FirstOrDefaultAsync(a => a.Id == id && a.Status == ApplicationStatus.Submitted, ct);
        if (application is null)
        {
            return (null, null);
        }

        var dossier = await FindOwnDossier(http, application.DossierId, db, ct);
        return dossier is null ? (null, null) : (dossier, application);
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> Download(
        HttpContext http, DossierFile? file, IDocumentStorage storage, CancellationToken ct)
    {
        if (file is null)
        {
            return TypedResults.NotFound();
        }

        var stream = await storage.GetAsync(file.ObjectKey, ct);
        http.Response.Headers.XContentTypeOptions = "nosniff";
        return TypedResults.File(stream, file.ContentType, file.FileName);
    }

    private static async Task<Dictionary<Guid, (int Submitted, int InProgress)>> ApplicationCounts(
        DocumentsDbContext db, List<Guid> dossierIds, CancellationToken ct)
    {
        var rows = await db.Applications
            .Where(a => dossierIds.Contains(a.DossierId))
            .GroupBy(a => new { a.DossierId, a.Status })
            .Select(g => new { g.Key.DossierId, g.Key.Status, Count = g.Count() })
            .ToListAsync(ct);
        return rows.GroupBy(r => r.DossierId).ToDictionary(
            g => g.Key,
            g => (g.Where(r => r.Status == ApplicationStatus.Submitted).Sum(r => r.Count),
                  g.Where(r => r.Status == ApplicationStatus.Draft).Sum(r => r.Count)));
    }

    private static void CopyInput(Dossier dossier, DossierInput input)
    {
        dossier.Description = string.IsNullOrWhiteSpace(input.Description) ? null : input.Description.Trim();
        dossier.Deadline = input.Deadline;
        dossier.Requirements = input.Requirements!.Select((r, i) => new DossierRequirement
        {
            Id = Guid.NewGuid(),
            DossierId = dossier.Id,
            Position = i + 1,
            Name = r.Name!.Trim(),
            Kind = r.Kind!,
            Required = r.Required,
            MaxAgeMonths = r.MaxAgeMonths,
            MustBeValid = r.MustBeValid,
            MaxPages = r.MaxPages,
            NameMustMatch = r.NameMustMatch,
            Instructions = string.IsNullOrWhiteSpace(r.Instructions) ? null : r.Instructions.Trim(),
        }).ToList();
    }

    public sealed record FieldError(string Field, string Code);

    internal static List<FieldError> Validate(DossierInput input, DateOnly today)
    {
        var errors = new List<FieldError>();
        Text(errors, "organization", input.Organization, 200, required: true);
        Text(errors, "title", input.Title, 200, required: true);
        Text(errors, "description", input.Description, 4000, required: false);
        if (input.Deadline is { } deadline && deadline < today)
        {
            errors.Add(new FieldError("deadline", "DEADLINE_IN_PAST"));
        }

        var requirements = input.Requirements ?? [];
        if (requirements.Count == 0)
        {
            errors.Add(new FieldError("requirements", "NO_REQUIREMENTS"));
        }
        else if (requirements.Count > MaxRequirements)
        {
            errors.Add(new FieldError("requirements", "TOO_MANY_REQUIREMENTS"));
        }

        for (var i = 0; i < Math.Min(requirements.Count, MaxRequirements); i++)
        {
            var r = requirements[i];
            var prefix = $"requirements[{i}]";
            Text(errors, $"{prefix}.name", r.Name, 120, required: true);
            Text(errors, $"{prefix}.instructions", r.Instructions, 500, required: false);
            if (r.Kind is null || !DossierKinds.All.Contains(r.Kind))
            {
                errors.Add(new FieldError($"{prefix}.kind", "INVALID_KIND"));
            }

            if (r.MaxAgeMonths is < 1 or > 120)
            {
                errors.Add(new FieldError($"{prefix}.maxAgeMonths", "OUT_OF_RANGE"));
            }

            if (r.MaxPages is < 1 or > 100)
            {
                errors.Add(new FieldError($"{prefix}.maxPages", "OUT_OF_RANGE"));
            }
        }

        if (requirements.Count > 0 && requirements.All(r => !r.Required))
        {
            errors.Add(new FieldError("requirements", "NO_REQUIRED_DOCUMENT"));
        }

        return errors;
    }

    private static void Text(List<FieldError> errors, string field, string? value, int max, bool required)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            if (required)
            {
                errors.Add(new FieldError(field, "REQUIRED"));
            }
        }
        else if (value.Trim().Length > max)
        {
            errors.Add(new FieldError(field, "TOO_LONG"));
        }
    }

    /// <summary>"D-" and six characters without look-alikes (no 0/O, 1/I/L): easy to read aloud and type.</summary>
    private static string NewCode() => "D-" + new string(RandomNumberGenerator.GetItems<char>("23456789ABCDEFGHJKMNPQRSTUVWXYZ", 6));

    private static DateOnly Today(TimeProvider time) => DateOnly.FromDateTime(time.GetUtcNow().Date);

    private static string Upper<T>(T value) where T : Enum => value.ToString().ToUpperInvariant();

    private static List<RequirementResponse> Requirements(Dossier d) =>
        d.Requirements.OrderBy(r => r.Position).Select(RequirementResponse.From).ToList();

    private static PublicDossierResponse PublicView(Dossier d, DateOnly today) =>
        new(d.Code, d.Organization, d.Title, d.Description, d.Deadline, d.IsOpen(today), Requirements(d));

    private static EmployerDossierResponse EmployerView(Dossier d, Dictionary<Guid, (int Submitted, int InProgress)> counts)
    {
        var (submitted, inProgress) = counts.GetValueOrDefault(d.Id);
        return new EmployerDossierResponse(d.Id, d.Code, d.Organization, d.Title, d.Description, d.Deadline, Upper(d.Status),
            d.CreatedAt, d.PublishedAt, Requirements(d), submitted, inProgress);
    }

    private static DossierHeader Header(Dossier d, DateOnly today) => new(d.Code, d.Organization, d.Title, d.Deadline, d.IsOpen(today));

    private static List<ApplicationItem> Items(Dossier dossier, DossierApplication application) =>
        dossier.Requirements.OrderBy(r => r.Position).Select(r =>
        {
            var file = application.Files.FirstOrDefault(f => f.RequirementId == r.Id);
            var state = file is not null ? Upper(file.CheckStatus) : r.Required ? "MISSING" : "EMPTY";
            var fileView = file is null ? null : new ApplicationFileResponse(file.Id, file.FileName, file.ContentType,
                file.SizeBytes, file.UploadedAt, Upper(file.CheckStatus), file.DetectedKind, file.Classifier, file.Findings);
            return new ApplicationItem(RequirementResponse.From(r), fileView, state);
        }).ToList();

    internal static ApplicationSummary Summarize(Dossier dossier, DossierApplication application, DateOnly today)
    {
        var items = Items(dossier, application);
        var required = items.Count(i => i.Requirement.Required);
        var missing = items.Count(i => i.State == "MISSING");
        var errors = items.Count(i => i.State == "ERROR");
        var usable = items.Count(i => i.Requirement.Required && i.State is "OK" or "WARNING");
        return new ApplicationSummary(
            required,
            items.Count(i => i.State == "OK"),
            items.Count(i => i.State == "WARNING"),
            errors,
            missing,
            required == 0 ? 100 : (int)Math.Round(100.0 * usable / required),
            application.Status == ApplicationStatus.Draft && dossier.IsOpen(today) && missing == 0);
    }

    private static ApplicationResponse View(Dossier dossier, DossierApplication application, DateOnly today) =>
        new(application.Id, Upper(application.Status), application.ApplicantName, application.CreatedAt, application.SubmittedAt,
            Header(dossier, today), Items(dossier, application), Summarize(dossier, application, today));

    private static ProblemHttpResult Invalid(List<FieldError> errors) =>
        TypedResults.Problem(
            detail: "Validation failed",
            statusCode: StatusCodes.Status422UnprocessableEntity,
            extensions: new Dictionary<string, object?>
            {
                ["code"] = "VALIDATION_FAILED",
                ["errors"] = errors.Select(e => new { field = e.Field, code = e.Code }).ToArray(),
            });

    private static ProblemHttpResult Conflict(string code, string detail) =>
        TypedResults.Problem(
            detail: detail,
            statusCode: StatusCodes.Status409Conflict,
            extensions: new Dictionary<string, object?> { ["code"] = code });
}
