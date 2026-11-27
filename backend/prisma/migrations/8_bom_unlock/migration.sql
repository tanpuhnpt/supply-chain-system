-- BOM không còn khóa sau khi sinh dòng vật tư: sửa tiếp được và cập nhật lại dòng nhiều lần.
-- locked_at / locked_by đổi nghĩa thành lần sinh/cập nhật dòng gần nhất nên đổi tên cho đúng.
ALTER TABLE "bom_workspaces" RENAME COLUMN "locked_at" TO "generated_at";
ALTER TABLE "bom_workspaces" RENAME COLUMN "locked_by" TO "generated_by";
ALTER TABLE "bom_workspaces" RENAME CONSTRAINT "bom_workspaces_locked_by_fkey" TO "bom_workspaces_generated_by_fkey";
