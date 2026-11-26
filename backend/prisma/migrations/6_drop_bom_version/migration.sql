-- Bỏ số phiên bản của bàn làm việc BOM: không còn chống ghi đè, bản lưu sau ghi đè bản trước.
ALTER TABLE "bom_workspaces" DROP COLUMN "version";
