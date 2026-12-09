using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DocumentService.Api.Documents.Migrations
{
    /// <inheritdoc />
    public partial class DocumentPreCheck : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "document_analysis",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    document_id = table.Column<Guid>(type: "uuid", nullable: false),
                    case_id = table.Column<Guid>(type: "uuid", nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    text_source = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    ocr_confidence = table.Column<float>(type: "real", nullable: true),
                    text_length = table.Column<int>(type: "integer", nullable: false),
                    detected_type = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    type_confidence = table.Column<double>(type: "double precision", nullable: true),
                    classifier = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    summary = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    classifier_issues = table.Column<List<string>>(type: "text[]", nullable: false),
                    number_fingerprints = table.Column<List<string>>(type: "text[]", nullable: false),
                    applicant_name_found = table.Column<bool>(type: "boolean", nullable: true),
                    expires_on = table.Column<DateOnly>(type: "date", nullable: true),
                    error = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    analyzed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_document_analysis", x => x.id);
                    table.ForeignKey(
                        name: "FK_document_analysis_document_document_id",
                        column: x => x.document_id,
                        principalTable: "document",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_document_analysis_case_id",
                table: "document_analysis",
                column: "case_id");

            migrationBuilder.CreateIndex(
                name: "IX_document_analysis_document_id",
                table: "document_analysis",
                column: "document_id",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "document_analysis");
        }
    }
}
