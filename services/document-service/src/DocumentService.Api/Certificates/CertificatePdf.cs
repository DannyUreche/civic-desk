using System.Globalization;
using QRCoder;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace DocumentService.Api.Certificates;

public sealed record CertificateContent(
    string IssuerName,
    string CertificateNumber,
    string RegistrationNumber,
    string RequestTypeNameRo,
    string RequestTypeNameEn,
    string HolderName,
    DateTimeOffset IssuedAt,
    string VerificationCode,
    string VerificationUrl);

/// <summary>Renders the bilingual certificate (QuestPDF) with a QR code pointing to the public verification page.</summary>
public static class CertificatePdf
{
    private static readonly TimeZoneInfo Romania = TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest");
    private static readonly CultureInfo Ro = CultureInfo.GetCultureInfo("ro-RO");

    static CertificatePdf()
    {
        // Free for individuals and evaluation (QuestPDF Community License).
        QuestPDF.Settings.License = LicenseType.Community;
    }

    public static byte[] Render(CertificateContent c)
    {
        var qr = PngByteQRCodeHelper.GetQRCode(c.VerificationUrl, QRCodeGenerator.ECCLevel.M, 8);
        var issued = TimeZoneInfo.ConvertTime(c.IssuedAt, Romania);

        return Document.Create(document => document.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.Margin(2, Unit.Centimetre);
            page.DefaultTextStyle(t => t.FontSize(11));

            page.Header().Column(header =>
            {
                header.Item().Text(c.IssuerName).SemiBold().FontSize(13);
                header.Item().Text("ROMÂNIA").FontSize(9).FontColor(Colors.Grey.Darken1);
                header.Item().PaddingTop(6).LineHorizontal(1).LineColor(Colors.Blue.Darken3);
            });

            page.Content().PaddingVertical(1, Unit.Centimetre).Column(body =>
            {
                body.Spacing(10);
                body.Item().AlignCenter().Text(c.RequestTypeNameRo.ToUpper(Ro)).Bold().FontSize(18).FontColor(Colors.Blue.Darken3);
                body.Item().AlignCenter().Text(c.RequestTypeNameEn).Italic().FontColor(Colors.Grey.Darken2);
                body.Item().AlignCenter().Text($"Nr. / No. {c.CertificateNumber}").SemiBold();

                body.Item().PaddingTop(15).Text(text =>
                {
                    text.Span("Prin prezentul se certifică faptul că cererea nr. ");
                    text.Span(c.RegistrationNumber).SemiBold();
                    text.Span(", depusă de ");
                    text.Span(c.HolderName).SemiBold();
                    text.Span($", a fost soluționată favorabil la data de {issued.ToString("d MMMM yyyy", Ro)}.");
                });
                body.Item().Text(text =>
                {
                    text.Span("This certifies that request no. ").Italic();
                    text.Span(c.RegistrationNumber).Italic().SemiBold();
                    text.Span(", filed by ").Italic();
                    text.Span(c.HolderName).Italic().SemiBold();
                    text.Span($", was approved on {issued.ToString("d MMMM yyyy", CultureInfo.GetCultureInfo("en-GB"))}.").Italic();
                });
                body.Item().Text("Documentul a fost emis electronic și nu necesită semnătură olografă. " +
                                 "Autenticitatea se verifică scanând codul QR. / Issued electronically; " +
                                 "scan the QR code to check that it is authentic.")
                    .FontSize(9).FontColor(Colors.Grey.Darken2);

                body.Item().PaddingTop(20).Row(row =>
                {
                    row.ConstantItem(4, Unit.Centimetre).Image(qr);
                    row.RelativeItem().PaddingLeft(12).AlignMiddle().Column(verify =>
                    {
                        verify.Item().Text("Verificare / Verification").SemiBold();
                        verify.Item().Text(c.VerificationUrl).FontSize(9).FontColor(Colors.Blue.Darken3);
                        verify.Item().Text($"Cod / Code: {c.VerificationCode}").FontSize(12).SemiBold();
                    });
                });

                // A portfolio project must never produce something that passes for a real authority's document.
                body.Item().PaddingTop(25).Border(1).BorderColor(Colors.Red.Darken2).Padding(8)
                    .Text("DOCUMENT DEMONSTRATIV – FĂRĂ VALOARE JURIDICĂ / DEMO DOCUMENT – NO LEGAL VALUE")
                    .Bold().FontColor(Colors.Red.Darken2).AlignCenter();
            });

            page.Footer().AlignRight().Text(t =>
            {
                t.Span($"Emis / Issued: {issued.ToString("dd.MM.yyyy HH:mm", Ro)} · ").FontSize(8);
                t.Span("CivicDesk").FontSize(8).SemiBold();
            });
        })).WithMetadata(new DocumentMetadata
        {
            Title = $"{c.RequestTypeNameRo} {c.CertificateNumber}",
            Author = c.IssuerName,
            Creator = "CivicDesk",
            // Fixed dates make the bytes (and the SHA-256) depend only on the content.
            CreationDate = c.IssuedAt,
            ModifiedDate = c.IssuedAt,
        }).GeneratePdf();
    }
}
