-- Tiến độ các giai đoạn của trạng thái "Đang làm mẫu" (Gantt): kế hoạch và thực tế, nhập tay, mỗi giai đoạn một hàng.
-- Giai đoạn: mold_shipping 模具发运, trial_planning 检查+试模安排, trial_run 试模, insert_making 制作镶件,
-- production_check 生产+过程磨合+检验, shipment 出货.
CREATE TABLE "po_line_stages" (
  "po_line_id" BIGINT NOT NULL,
  "stage" TEXT NOT NULL,
  "planned_start" DATE,
  "planned_end" DATE,
  "actual_start" DATE,
  "actual_end" DATE,
  -- Đã báo "giai đoạn trễ" (quá ngày dự kiến kết thúc mà chưa xong) lúc nào; null = chưa báo. Đổi ngày dự kiến kết thúc thì báo lại.
  "late_notified_at" TIMESTAMPTZ(6),
  CONSTRAINT "po_line_stages_pkey" PRIMARY KEY ("po_line_id", "stage"),
  CONSTRAINT "po_line_stages_stage_check" CHECK ("stage" IN ('mold_shipping', 'trial_planning', 'trial_run', 'insert_making', 'production_check', 'shipment')),
  CONSTRAINT "po_line_stages_planned_check" CHECK ("planned_start" IS NULL OR "planned_end" IS NULL OR "planned_start" <= "planned_end"),
  CONSTRAINT "po_line_stages_actual_check" CHECK ("actual_start" IS NULL OR "actual_end" IS NULL OR "actual_start" <= "actual_end")
);
ALTER TABLE "po_line_stages" ADD CONSTRAINT "po_line_stages_po_line_id_fkey"
  FOREIGN KEY ("po_line_id") REFERENCES "po_lines"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
-- Tìm giai đoạn trễ chưa báo (stageAlerts.ts)
CREATE INDEX "po_line_stages_late_idx" ON "po_line_stages" ("planned_end") WHERE "actual_end" IS NULL AND "late_notified_at" IS NULL;
