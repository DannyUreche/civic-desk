using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DocumentService.Api.Documents.Migrations
{
    /// <inheritdoc />
    public partial class DocumentOwnerIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_document_owner_id",
                table: "document",
                column: "owner_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_document_owner_id",
                table: "document");
        }
    }
}
