using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace api.Migrations
{
    /// <inheritdoc />
    public partial class KeepInventoryThroughCatalogReplace : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<int>(
                name: "ProductVariantId",
                table: "InventoryStocks",
                type: "integer",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "integer");

            migrationBuilder.AddColumn<string>(
                name: "DetachedBrand",
                table: "InventoryStocks",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedChoices",
                table: "InventoryStocks",
                type: "character varying(1200)",
                maxLength: 1200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedConfiguration",
                table: "InventoryStocks",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedName",
                table: "InventoryStocks",
                type: "character varying(150)",
                maxLength: 150,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedSize",
                table: "InventoryStocks",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AlterColumn<int>(
                name: "ProductVariantId",
                table: "InventoryAdjustments",
                type: "integer",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "integer");

            migrationBuilder.AddColumn<string>(
                name: "DetachedBrand",
                table: "InventoryAdjustments",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedChoices",
                table: "InventoryAdjustments",
                type: "character varying(1200)",
                maxLength: 1200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedConfiguration",
                table: "InventoryAdjustments",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedName",
                table: "InventoryAdjustments",
                type: "character varying(150)",
                maxLength: 150,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DetachedSize",
                table: "InventoryAdjustments",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Counts and history still waiting for a matching item have no size to go back to.
            migrationBuilder.Sql("DELETE FROM \"InventoryStocks\" WHERE \"ProductVariantId\" IS NULL;");
            migrationBuilder.Sql("DELETE FROM \"InventoryAdjustments\" WHERE \"ProductVariantId\" IS NULL;");

            migrationBuilder.DropColumn(
                name: "DetachedBrand",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "DetachedChoices",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "DetachedConfiguration",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "DetachedName",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "DetachedSize",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "DetachedBrand",
                table: "InventoryAdjustments");

            migrationBuilder.DropColumn(
                name: "DetachedChoices",
                table: "InventoryAdjustments");

            migrationBuilder.DropColumn(
                name: "DetachedConfiguration",
                table: "InventoryAdjustments");

            migrationBuilder.DropColumn(
                name: "DetachedName",
                table: "InventoryAdjustments");

            migrationBuilder.DropColumn(
                name: "DetachedSize",
                table: "InventoryAdjustments");

            migrationBuilder.AlterColumn<int>(
                name: "ProductVariantId",
                table: "InventoryStocks",
                type: "integer",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "integer",
                oldNullable: true);

            migrationBuilder.AlterColumn<int>(
                name: "ProductVariantId",
                table: "InventoryAdjustments",
                type: "integer",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "integer",
                oldNullable: true);
        }
    }
}
