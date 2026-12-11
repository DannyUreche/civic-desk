using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DocumentService.Api.Documents.Migrations
{
    /// <inheritdoc />
    public partial class Dossiers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "dossier",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    code = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    owner_id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    organization = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    description = table.Column<string>(type: "character varying(4000)", maxLength: 4000, nullable: true),
                    deadline = table.Column<DateOnly>(type: "date", nullable: true),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    published_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dossier", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "dossier_application",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    dossier_id = table.Column<Guid>(type: "uuid", nullable: false),
                    applicant_id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    applicant_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    submitted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dossier_application", x => x.id);
                    table.ForeignKey(
                        name: "FK_dossier_application_dossier_dossier_id",
                        column: x => x.dossier_id,
                        principalTable: "dossier",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "dossier_requirement",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    dossier_id = table.Column<Guid>(type: "uuid", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false),
                    name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    kind = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    required = table.Column<bool>(type: "boolean", nullable: false),
                    max_age_months = table.Column<int>(type: "integer", nullable: true),
                    must_be_valid = table.Column<bool>(type: "boolean", nullable: false),
                    max_pages = table.Column<int>(type: "integer", nullable: true),
                    name_must_match = table.Column<bool>(type: "boolean", nullable: false),
                    instructions = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dossier_requirement", x => x.id);
                    table.ForeignKey(
                        name: "FK_dossier_requirement_dossier_dossier_id",
                        column: x => x.dossier_id,
                        principalTable: "dossier",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "dossier_file",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    application_id = table.Column<Guid>(type: "uuid", nullable: false),
                    requirement_id = table.Column<Guid>(type: "uuid", nullable: false),
                    file_name = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    content_type = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    size_bytes = table.Column<long>(type: "bigint", nullable: false),
                    sha256 = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    object_key = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    uploaded_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    check_status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    detected_kind = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    kind_confidence = table.Column<double>(type: "double precision", nullable: true),
                    classifier = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    findings = table.Column<string>(type: "jsonb", nullable: false),
                    checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dossier_file", x => x.id);
                    table.ForeignKey(
                        name: "FK_dossier_file_dossier_application_application_id",
                        column: x => x.application_id,
                        principalTable: "dossier_application",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_dossier_file_dossier_requirement_requirement_id",
                        column: x => x.requirement_id,
                        principalTable: "dossier_requirement",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_dossier_code",
                table: "dossier",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_dossier_owner_id",
                table: "dossier",
                column: "owner_id");

            migrationBuilder.CreateIndex(
                name: "IX_dossier_application_applicant_id",
                table: "dossier_application",
                column: "applicant_id");

            migrationBuilder.CreateIndex(
                name: "IX_dossier_application_dossier_id_applicant_id",
                table: "dossier_application",
                columns: new[] { "dossier_id", "applicant_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_dossier_file_application_id_requirement_id",
                table: "dossier_file",
                columns: new[] { "application_id", "requirement_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_dossier_file_requirement_id",
                table: "dossier_file",
                column: "requirement_id");

            migrationBuilder.CreateIndex(
                name: "IX_dossier_requirement_dossier_id",
                table: "dossier_requirement",
                column: "dossier_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "dossier_file");

            migrationBuilder.DropTable(
                name: "dossier_application");

            migrationBuilder.DropTable(
                name: "dossier_requirement");

            migrationBuilder.DropTable(
                name: "dossier");
        }
    }
}
