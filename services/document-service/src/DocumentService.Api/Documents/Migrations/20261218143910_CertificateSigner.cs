using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DocumentService.Api.Documents.Migrations
{
    /// <inheritdoc />
    public partial class CertificateSigner : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "signer_fingerprint",
                table: "certificate",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "signer_subject",
                table: "certificate",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "signer_fingerprint",
                table: "certificate");

            migrationBuilder.DropColumn(
                name: "signer_subject",
                table: "certificate");
        }
    }
}
