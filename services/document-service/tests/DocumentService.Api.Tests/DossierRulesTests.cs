using DocumentService.Api.Dossiers;
using DocumentService.Api.PreCheck;

namespace DocumentService.Api.Tests;

/// <summary>The dossier agent's rules, without I/O: a requirement compared with what a file shows.</summary>
public sealed class DossierRulesTests
{
    private static readonly DateOnly Today = new(2026, 12, 10);

    private static DossierRequirement Requirement(string kind, int? maxAgeMonths = null, bool mustBeValid = false,
        int? maxPages = null, bool nameMustMatch = false) => new()
    {
        Id = Guid.NewGuid(),
        Name = kind,
        Kind = kind,
        Required = true,
        MaxAgeMonths = maxAgeMonths,
        MustBeValid = mustBeValid,
        MaxPages = maxPages,
        NameMustMatch = nameMustMatch,
    };

    private static DocumentFacts Facts(string text, string kind, double confidence = 0.9, int pages = 1, params string[] issues) =>
        new(text, pages, new Classification(kind, confidence, issues, null, "heuristic"));

    private static DossierCheck Check(DossierRequirement requirement, DocumentFacts facts) =>
        DossierChecker.Evaluate(requirement, facts, "Ion Popescu", Today);

    [Fact]
    public void AMedicalCertificateIssuedRecentlyIsOk()
    {
        var check = Check(
            Requirement(DossierKinds.MedicalCertificate, maxAgeMonths: 3, nameMustMatch: true),
            Facts("ADEVERINTA MEDICALA\nPacient: Ion Popescu, nascut la 01.01.1996\nApt de munca\nEliberata la 02.12.2026",
                DossierKinds.MedicalCertificate));

        Assert.Equal(CheckStatus.Ok, check.Status);
        Assert.Contains(new DossierFinding("ISSUED_ON", Severity.Info, Date: new DateOnly(2026, 12, 2)), check.Findings);
        Assert.Contains(new DossierFinding("NAME_FOUND", Severity.Info), check.Findings);
    }

    [Fact]
    public void AnOldDocumentIsAnErrorWithTheDateItShows()
    {
        var check = Check(
            Requirement(DossierKinds.MedicalCertificate, maxAgeMonths: 3),
            Facts("ADEVERINTA MEDICALA\nApt de munca\nData: 12.07.2026", DossierKinds.MedicalCertificate));

        Assert.Equal(CheckStatus.Error, check.Status);
        Assert.Contains(new DossierFinding("TOO_OLD", Severity.Error, Date: new DateOnly(2026, 7, 12), Limit: 3), check.Findings);
    }

    [Fact]
    public void AnExpiredIdentityCardIsAnError()
    {
        var check = Check(
            Requirement(DossierKinds.IdCard, mustBeValid: true),
            Facts("ROMANIA CARTE DE IDENTITATE\nValabilitate 12.05.2016 - 12.05.2026", DossierKinds.IdCard));

        Assert.Contains(new DossierFinding("EXPIRED", Severity.Error, Date: new DateOnly(2026, 5, 12)), check.Findings);
    }

    [Fact]
    public void OutsideIdentityCardsOnlyAMarkedExpiryCounts()
    {
        // An exam date is not an expiry date: without "valabil" the agent says it could not find one.
        var check = Check(
            Requirement(DossierKinds.LanguageCertificate, mustBeValid: true),
            Facts("CAMBRIDGE ENGLISH B2 FIRST\nExam date 14.06.2020\nCandidate result: Pass", DossierKinds.LanguageCertificate));

        Assert.Contains(new DossierFinding("EXPIRY_NOT_FOUND", Severity.Warning), check.Findings);
        Assert.DoesNotContain(check.Findings, f => f.Code == "EXPIRED");
    }

    [Fact]
    public void AnotherKindOfDocumentIsAnErrorOnlyWhenTheClassifierIsSure()
    {
        var requirement = Requirement(DossierKinds.CriminalRecord);
        const string text = "CURRICULUM VITAE\nExperienta profesionala\nCompetente digitale";

        var sure = Check(requirement, Facts(text, DossierKinds.Cv, confidence: 0.9));
        var unsure = Check(requirement, Facts(text, DossierKinds.Cv, confidence: 0.4));

        Assert.Contains(new DossierFinding("WRONG_KIND", Severity.Error, Kind: DossierKinds.Cv), sure.Findings);
        Assert.Contains(new DossierFinding("KIND_UNCERTAIN", Severity.Warning), unsure.Findings);
        Assert.Equal(CheckStatus.Warning, unsure.Status);
    }

    [Fact]
    public void TooManyPagesIsAnError()
    {
        var check = Check(
            Requirement(DossierKinds.Cv, maxPages: 2),
            Facts("CURRICULUM VITAE\nExperienta profesionala\nEducatie si formare", DossierKinds.Cv, pages: 4));

        Assert.Contains(new DossierFinding("TOO_MANY_PAGES", Severity.Error, Limit: 2, Count: 4), check.Findings);
    }

    [Fact]
    public void AnUnreadableFileIsLeftToAPerson()
    {
        var check = Check(
            Requirement(DossierKinds.Diploma, maxAgeMonths: 12, nameMustMatch: true),
            Facts("", DossierKinds.Other, confidence: 0.3, pages: 1, ClassifierIssues.Unreadable));

        Assert.Equal(CheckStatus.Warning, check.Status);
        Assert.Equal([new DossierFinding("UNREADABLE", Severity.Warning)], check.Findings);
    }

    [Fact]
    public void AMissingNameIsAWarning()
    {
        var check = Check(
            Requirement(DossierKinds.BankStatement, nameMustMatch: true),
            Facts("EXTRAS DE CONT\nTitular cont: Maria Ionescu\nIBAN RO49AAAA1B31007593840000", DossierKinds.BankStatement));

        Assert.Contains(new DossierFinding("NAME_NOT_FOUND", Severity.Warning), check.Findings);
    }

    [Fact]
    public void TheIssueDateIgnoresBirthDatesAndFutureDates()
    {
        const string text = """
            Nascut la 01.01.1996
            Valabil pana la 01.01.2030
            Data emiterii: 15.11.2026
            """;

        Assert.Equal(new DateOnly(2026, 11, 15), FieldExtractor.IssueDate(text, Today));
    }

    [Fact]
    public async Task TheHeuristicClassifierRecognizesDossierDocuments()
    {
        var classifier = new HeuristicDossierClassifier();

        var classification = await classifier.ClassifyAsync(
            new ClassificationRequest("ROMANIA MINISTERUL JUSTITIEI\nCERTIFICAT DE CAZIER JUDICIAR\nNu are inscrieri", false,
                DossierKinds.CriminalRecord),
            CancellationToken.None);

        Assert.Equal(DossierKinds.CriminalRecord, classification.DocumentType);
    }
}
