-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('admin', 'purchaser', 'warehouse');

-- CreateEnum
CREATE TYPE "po_status" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "line_status" AS ENUM ('pending', 'inquiry', 'prototyping', 'in_production', 'half_delivery', 'delivered');

-- CreateEnum
CREATE TYPE "txn_type" AS ENUM ('inbound', 'outbound', 'adjustment');

-- CreateEnum
CREATE TYPE "doc_type" AS ENUM ('inbound', 'outbound');

-- CreateTable
CREATE TABLE "users" (
    "id" BIGSERIAL NOT NULL,
    "full_name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "user_role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT,
    "entity" TEXT NOT NULL,
    "entity_id" BIGINT,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" BIGSERIAL NOT NULL,
    "source" TEXT,
    "status" TEXT,
    "summary" JSONB,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "type" TEXT NOT NULL,
    "ref_entity" TEXT,
    "ref_id" BIGINT,
    "body" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "sid" VARCHAR NOT NULL,
    "sess" JSON NOT NULL,
    "expire" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("sid")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" BIGSERIAL NOT NULL,
    "code" INTEGER NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "materials" (
    "id" BIGSERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "spec" TEXT,
    "material" TEXT,
    "unit" TEXT,
    "category_id" BIGINT,
    "image_url" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" BIGSERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" BIGSERIAL NOT NULL,
    "po_number" TEXT NOT NULL,
    "customer" TEXT,
    "status" "po_status" NOT NULL DEFAULT 'open',
    "note" TEXT,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "po_assignments" (
    "po_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "assigned_by" BIGINT,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "po_assignments_pkey" PRIMARY KEY ("po_id","user_id")
);

-- CreateTable
CREATE TABLE "po_lines" (
    "id" BIGSERIAL NOT NULL,
    "po_id" BIGINT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "line_code" TEXT NOT NULL,
    "category_id" BIGINT,
    "material_id" BIGINT NOT NULL,
    "supplier_id" BIGINT,
    "purchase_qty" DECIMAL NOT NULL DEFAULT 0,
    "contract_qty" DECIMAL NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "contract_date" DATE,
    "lead_time_days" INTEGER,
    "expected_date" DATE GENERATED ALWAYS AS (contract_date + lead_time_days) STORED,
    "status" "line_status" NOT NULL DEFAULT 'pending',
    "is_key_focus" BOOLEAN NOT NULL DEFAULT false,
    "contract_done" BOOLEAN NOT NULL DEFAULT false,
    "prepayment_done" BOOLEAN NOT NULL DEFAULT false,
    "final_payment_done" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "po_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "po_line_status_history" (
    "id" BIGSERIAL NOT NULL,
    "po_line_id" BIGINT NOT NULL,
    "from_status" "line_status",
    "to_status" "line_status" NOT NULL,
    "user_id" BIGINT,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "po_line_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_images" (
    "id" BIGSERIAL NOT NULL,
    "po_id" BIGINT NOT NULL,
    "file_url" TEXT NOT NULL,
    "name" TEXT,
    "uploaded_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bom_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_markers" (
    "id" BIGSERIAL NOT NULL,
    "bom_image_id" BIGINT NOT NULL,
    "po_line_id" BIGINT,
    "col" CHAR(1),
    "row" SMALLINT,
    "x" DECIMAL,
    "y" DECIMAL,
    "note" TEXT,

    CONSTRAINT "bom_markers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_workspaces" (
    "po_id" BIGINT NOT NULL,
    "state" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bom_workspaces_pkey" PRIMARY KEY ("po_id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" BIGSERIAL NOT NULL,
    "po_line_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "parent_id" BIGINT,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" BIGSERIAL NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" BIGINT NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_name" TEXT,
    "uploaded_by" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transactions" (
    "id" BIGSERIAL NOT NULL,
    "material_id" BIGINT NOT NULL,
    "location_id" BIGINT NOT NULL,
    "po_line_id" BIGINT,
    "type" "txn_type" NOT NULL,
    "qty_delta" DECIMAL NOT NULL,
    "note" TEXT,
    "user_id" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stocktakes" (
    "id" BIGSERIAL NOT NULL,
    "material_id" BIGINT NOT NULL,
    "location_id" BIGINT NOT NULL,
    "counted_qty" DECIMAL NOT NULL,
    "system_qty" DECIMAL NOT NULL,
    "diff" DECIMAL NOT NULL,
    "transaction_id" BIGINT,
    "user_id" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stocktakes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_stock_rules" (
    "material_id" BIGINT NOT NULL,
    "min_qty" DECIMAL NOT NULL DEFAULT 0,

    CONSTRAINT "material_stock_rules_pkey" PRIMARY KEY ("material_id")
);

-- CreateTable
CREATE TABLE "label_print_log" (
    "id" BIGSERIAL NOT NULL,
    "material_id" BIGINT NOT NULL,
    "paper_size" TEXT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "printed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "label_print_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" BIGSERIAL NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_type" "doc_type" NOT NULL,
    "doc_date" DATE NOT NULL,
    "partner_name" TEXT,
    "supplier_id" BIGINT,
    "operator_id" BIGINT NOT NULL,
    "notes" TEXT,
    "pdf_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_lines" (
    "id" BIGSERIAL NOT NULL,
    "document_id" BIGINT NOT NULL,
    "stock_transaction_id" BIGINT,
    "line_no" INTEGER NOT NULL,
    "product_name" TEXT NOT NULL,
    "material_code" TEXT,
    "qty_per_box" DECIMAL NOT NULL,
    "boxes" INTEGER NOT NULL DEFAULT 1,
    "image_url" TEXT,

    CONSTRAINT "document_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "audit_log_entity_idx" ON "audit_log"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "notifications_user_idx" ON "notifications"("user_id", "is_read");

-- CreateIndex
CREATE INDEX "session_expire_idx" ON "session"("expire");

-- CreateIndex
CREATE UNIQUE INDEX "categories_code_key" ON "categories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "materials_code_key" ON "materials"("code");

-- CreateIndex
CREATE UNIQUE INDEX "locations_code_key" ON "locations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_po_number_key" ON "purchase_orders"("po_number");

-- CreateIndex
CREATE INDEX "po_assignments_user_idx" ON "po_assignments"("user_id");

-- CreateIndex
CREATE INDEX "po_lines_expected_idx" ON "po_lines"("expected_date");

-- CreateIndex
CREATE INDEX "po_lines_material_idx" ON "po_lines"("material_id");

-- CreateIndex
CREATE INDEX "po_lines_po_status_idx" ON "po_lines"("po_id", "status");

-- CreateIndex
CREATE INDEX "po_lines_supplier_idx" ON "po_lines"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "po_lines_po_id_line_code_key" ON "po_lines"("po_id", "line_code");

-- CreateIndex
CREATE UNIQUE INDEX "po_lines_po_id_line_no_key" ON "po_lines"("po_id", "line_no");

-- CreateIndex
CREATE INDEX "bom_markers_image_idx" ON "bom_markers"("bom_image_id");

-- CreateIndex
CREATE INDEX "comments_line_idx" ON "comments"("po_line_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_parent_idx" ON "comments"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_comments_id_line" ON "comments"("id", "po_line_id");

-- CreateIndex
CREATE INDEX "stock_txn_material_idx" ON "stock_transactions"("material_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_txn_po_line_idx" ON "stock_transactions"("po_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "documents_doc_no_key" ON "documents"("doc_no");

-- CreateIndex
CREATE INDEX "document_lines_doc_idx" ON "document_lines"("document_id");

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_assignments" ADD CONSTRAINT "po_assignments_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_assignments" ADD CONSTRAINT "po_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_assignments" ADD CONSTRAINT "po_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_line_status_history" ADD CONSTRAINT "po_line_status_history_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "po_lines"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "po_line_status_history" ADD CONSTRAINT "po_line_status_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bom_images" ADD CONSTRAINT "bom_images_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bom_images" ADD CONSTRAINT "bom_images_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bom_markers" ADD CONSTRAINT "bom_markers_bom_image_id_fkey" FOREIGN KEY ("bom_image_id") REFERENCES "bom_images"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bom_markers" ADD CONSTRAINT "bom_markers_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "po_lines"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bom_workspaces" ADD CONSTRAINT "bom_workspaces_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bom_workspaces" ADD CONSTRAINT "bom_workspaces_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "po_lines"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "fk_comments_parent" FOREIGN KEY ("parent_id", "po_line_id") REFERENCES "comments"("id", "po_line_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "po_lines"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "stock_transactions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "material_stock_rules" ADD CONSTRAINT "material_stock_rules_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "label_print_log" ADD CONSTRAINT "label_print_log_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "label_print_log" ADD CONSTRAINT "label_print_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_stock_transaction_id_fkey" FOREIGN KEY ("stock_transaction_id") REFERENCES "stock_transactions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- ===== Phần Prisma không biểu diễn được (viết tay) =====

-- Ràng buộc CHECK
ALTER TABLE "stock_transactions" ADD CONSTRAINT "chk_txn_sign" CHECK (
  (type = 'inbound'    AND qty_delta > 0) OR
  (type = 'outbound'   AND qty_delta < 0) OR
  (type = 'adjustment' AND qty_delta <> 0)
);
ALTER TABLE "stock_transactions" ADD CONSTRAINT "chk_inbound_line" CHECK (type <> 'inbound' OR po_line_id IS NOT NULL);
ALTER TABLE "label_print_log" ADD CONSTRAINT "label_print_log_paper_size_check" CHECK (paper_size IN ('A5','A6','A7','STD'));

-- Bình luận chỉ hai cấp: cha phải là bình luận gốc
CREATE OR REPLACE FUNCTION comments_check_parent() RETURNS trigger AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM comments WHERE id = NEW.parent_id AND parent_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Chỉ được trả lời bình luận gốc (tối đa hai cấp)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_comments_parent BEFORE INSERT ON comments
  FOR EACH ROW EXECUTE FUNCTION comments_check_parent();

-- Sổ cái kho chỉ thêm: chặn UPDATE và DELETE
CREATE OR REPLACE FUNCTION stock_txn_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_transactions chỉ được thêm, không sửa hoặc xóa';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_stock_txn_immutable BEFORE UPDATE OR DELETE ON stock_transactions
  FOR EACH ROW EXECUTE FUNCTION stock_txn_immutable();

-- Tồn kho theo vật tư/vị trí (truy vấn bằng $queryRaw)
CREATE OR REPLACE VIEW inventory_balances AS
  SELECT material_id, location_id, SUM(qty_delta) AS qty
  FROM stock_transactions
  GROUP BY material_id, location_id;
