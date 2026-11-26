# TRIHO 统一系统设计文档

本文档描述新系统的功能、使用流程、运行逻辑以及 PostgreSQL 数据库设计。新系统由现有的 4 个网站整合而成。

编制日期：2026-11-21

---

## 1. 概述

### 1.1 目标

将 4 个互相独立的工具整合为**一个拥有独立后端的系统**，数据存储改用 **PostgreSQL**（取代目前的 Google Sheets / Drive）：

| 现有网站                            | 作用                                                     | 新系统中的模块    |
| ----------------------------------- | -------------------------------------------------------- | ----------------- |
| BOM Coordinator（`bomv108`）        | 编制 BOM，在图纸上标注坐标点，分入 10 个类别，导出 Excel | **C. 订单与 BOM** |
| Supply Chain Dashboard（`bomv201`） | 按 PO 跟踪采购：进度、3 个付款节点、逾期、评论           | **D. 采购跟踪**   |
| QR Warehouse Pro（`qrkc`）          | 库存、入库/出库/盘点、变动记录、二维码标签               | **E. 仓库**       |
| TRIHO Inventory（`invoicev100`）    | 制作电子出入库单并导出 PDF                               | **F. 单据**       |

### 1.2 业务链条

```
BOM（需要哪些物料）→ 采购（下单并跟踪）→ 仓库（收货、存放、出库）→ 单据（PDF 单据）
```

### 1.3 设计原则

1. **单一数据源。** 物料、PO、供应商只在一处存储。
2. **库存由流水账计算**，不手工录入。
3. **PDF 单据由库存流水生成**，不重复手工录入数据。
4. **库存流水不可修改、不可删除**；错误通过调整或冲销流水来更正（仅管理员）。
5. **所有变更记入日志**（谁、何时、变更前后的值）。

---

## 2. 角色与权限

系统只有 **2 种角色**：管理员（Admin）和采购员（Purchaser）。供应商只是基础数据，不登录系统。

| 功能                                             | 管理员 | 采购员 |
| ------------------------------------------------ | ------ | ------ |
| 管理用户、配置、预警阈值                         | ✅     | ❌     |
| 查看变更日志、备份、从 Google Sheets 导入数据    | ✅     | ❌     |
| 基础数据：新增、修改（供应商、物料、类别、库位） | ✅     | ✅     |
| 基础数据：删除或停用                             | ✅     | ❌     |
| 查看**所有 PO**                                  | ✅     | ✅     |
| 创建 PO、编制 BOM、生成物料行                    | ✅     | ✅     |
| 修改物料行：供应商、数量、单价、日期、状态       | ✅     | ✅     |
| 勾选合同 / 预付款 / 尾款节点                     | ✅     | ✅     |
| **入库、出库**                                   | ✅     | ✅     |
| **盘点、调整库存、冲销流水**                     | ✅     | ❌     |
| 生成 PDF 单据、打印二维码标签                    | ✅     | ✅     |
| 评论                                             | ✅     | ✅     |
| 报表、导出 Excel                                 | ✅     | ✅     |

---

## 3. 各模块功能

### A. 账号与安全

- 使用账号和密码登录（取代目前仅输入姓名的登录方式）。
- 修改密码；锁定或解锁账号（管理员）。
- 权限在**后端**按角色校验；盘点、调整操作校验管理员角色。

### B. 基础数据

- **供应商：** 名称、联系人、电话、地址。
- **10 个物料类别：** Product、Mold、Local parts、Overseas parts、Inner packaging、Outer packaging、Transport、Drawings、Printed copy、Work instructions。
- **物料：** 编码、名称、规格、材质、单位、图片。同一物料可在多个 PO 中重复使用。
- **库位：** 例如 `9-A1`。

### C. 订单与 BOM

- 创建、修改、关闭 PO。
- 为 PO 上传图片或图纸；开启坐标网格（列 A–G、行 01–13）；放大、缩小、适应屏幕、拖动平移。
- 点击图片**放置标记点**；将每个标记点关联到一个物料；拖放到 10 个类别中的对应类别。
- 由已放置的标记点**生成 PO 物料行**（也可手工新增行）。
- 导出 Excel、复制清单、保存带坐标标记的图片。

### D. 采购跟踪

- 选择 PO，查看**指标卡片**：订单总金额、交付率、逾期项数量（超过预警阈值时卡片变红）。
- 状态分布图；**列表**模式和**甘特图**模式（按日或按周查看，可缩放）。
- 按 PO 编号、物料编码、名称搜索。
- 筛选：全部、逾期、Pending、Inquiry、Prototyping、In production、Half delivery、Delivered、Key Focus。
- 修改物料行：供应商、采购数量、合同数量、单价（总价自动计算）、合同下发日期、生产周期、状态、重点关注标记。
- 三个节点**勾选**：合同、预付款、尾款。
- 提供快速打开该 PO 的 BOM 图纸的链接。

### E. 仓库（支持手机使用）

- 扫描二维码打开物料；或按编码、名称、库位搜索。
- 统计卡片：物料种类数、预警数、24 小时内变动数；最常用物料 Top 5；库存为 0 时显示 EMPTY 标签。
- **入库：** 选择 PO 行，输入实收数量，查看预计库存与差异，同步。
- **出库：** 输入出库数量，不允许超出库存。
- **盘点（管理员）：** 输入实际清点数量，系统按差异生成调整流水。
- **变动记录：** 搜索；按 今天 / 近 3 天 / 本周 / 本月 / 全部 筛选；选择记录以打印单据。
- **打印二维码标签**，规格 A5、A6、A7、标准。
- 按每个物料的阈值进行低库存预警。

### F. 单据

- 创建**入库**或**出库**单：单号自动生成（`TRIHO-YYYYMMDD-xxxx`）、日期、供应商或客户、经办人、备注。
- 单据明细：图片、名称、编码、每箱数量 × 箱数 = 合计。
- **由库存流水生成单据**；也允许手工创建单据。
- 预览文档，导出 **PDF**（在服务器端生成），包含两个签字栏（经办人、客户）和公司印章。
- 保存单据历史，便于查找和重新下载。

### G. 评论与通知

- 按物料行评论，实时保存；评论数量显示在甘特图上。
- 通知：新评论、行逾期、低库存。

### H. 报表

- PO 总览、逾期清单、三个付款节点的状态、按库位的库存、按期间的变动。支持导出 Excel。

### I. 管理（管理员）

- 配置（逾期预警阈值等）、变更日志、备份、从 Google Sheets 导入数据。

---

## 4. 使用流程

### 4.1 管理员初始设置

1. 创建采购员账号。
2. 录入基础数据：供应商、物料类别、物料、库位。
3. 运行从 Google Sheets 导入数据的脚本（见第 8 节）。
4. 与旧系统核对行数和总金额。

### 4.2 采购员处理一个 PO

1. 创建 PO，上传图纸。
2. 放置坐标标记点、分类，生成物料行。
3. 为每一行选择供应商、数量、单价、合同下发日期、生产周期。
4. 勾选**合同**；跟踪并勾选**预付款**；根据供应商反馈更新状态（Inquiry、Prototyping、In production）。
5. 货到后**入库**：该行状态自动变为 Half delivery 或 Delivered。
6. 打印二维码标签、生成入库单 PDF；付款完成后勾选**尾款**。

### 4.3 入库（管理员或采购员）

1. 扫描二维码或查找物料。
2. 选择**入库** → 选择 PO 行 → 输入实收数量和库位。
3. 检查预计库存 → **同步**。
4. 系统记录流水，更新库存、已收数量和 PO 行状态。
5. 打印二维码标签贴在箱上；生成入库单 PDF。

### 4.4 出库

1. 扫描二维码 → **出库** → 输入数量（有 PO 行时一并选择）→ **同步**。
2. 生成出库单 PDF，交客户签字。

### 4.5 盘点（仅管理员）

1. 扫描二维码 → **盘点** → 输入实际清点数量。
2. 系统计算与系统库存的差异，写入 `stocktakes` 并生成一条数量等于差异的 `adjustment` 流水。

### 4.6 更正错误流水（仅管理员）

1. 打开变动记录，选择错误的流水 → **冲销流水**。
2. 系统生成一条方向相反、指向原流水的 `reversal` 流水；如果原流水是入库，对应 PO 行的已收数量也会一并回退。

---

## 5. 运行逻辑与业务规则

### 5.1 总体流程

```
创建 PO → 编制 BOM → 生成物料行
   → 采购（供应商、合同、付款、状态）
   → 入库 ──┬→ 更新库存
            ├→ 更新 PO 行的已收数量和状态
            └→ 生成入库单 PDF
   → 出库 → 更新库存 → 生成出库单 PDF
   → 盘点（管理员）→ 调整流水
```

### 5.2 物料行状态生命周期

```
pending → inquiry → prototyping → in_production → half_delivery → delivered
```

- 前面的状态（pending 到 in_production）由采购员手工更新。
- `half_delivery` 和 `delivered` 由系统根据收货数量自动设置。

### 5.3 计算规则

| 规则          | 公式                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| 预计日期      | `expected_date = contract_date + lead_time_days`（例如行 `PO-0806-5-16-X04`：2025-12-22 + 7 天 = 2025-12-29） |
| PO 行已收数量 | 该行下 `inbound` 与 `reversal` 流水的 `qty_delta` 之和                                                        |
| Half delivery | `0 < 已收数量 < contract_qty`                                                                                 |
| Delivered     | `已收数量 >= contract_qty`                                                                                    |
| 逾期          | `expected_date < 当前日期` 且尚未 `delivered`（查询时计算，不存储）                                           |
| 库存          | 对 `stock_transactions` 按（物料、库位）汇总 `SUM(qty_delta)`                                                 |
| 交付率        | `delivered` 行数 ÷ PO 总行数（例如 PO 0806：32/33 ≈ 97%）                                                     |
| 逾期率        | 逾期行数 ÷ 总行数（例如 1/33 ≈ 3%）                                                                           |
| 卡片变红预警  | 逾期行数**超过** `settings.overdue_threshold`                                                                 |
| 订单总金额    | 假设：`SUM(contract_qty × unit_price)`；**导入时需与旧数据核对以确认公式**                                    |

### 5.4 库存流水约束

| 类型         | `qty_delta` 符号 | `po_line_id` | 可操作人       |
| ------------ | ---------------- | ------------ | -------------- |
| `inbound`    | > 0              | **必填**     | 管理员、采购员 |
| `outbound`   | < 0              | 可选         | 管理员、采购员 |
| `adjustment` | ≠ 0              | 无           | 仅管理员       |
| `reversal`   | 与原流水相反     | 与原流水一致 | 仅管理员       |

- 不允许任何（物料、库位）组合的库存降到 0 以下。
- 采购数量（`purchase_qty`）与合同数量（`contract_qty`）分开存储，因为旧数据中采购数量通常比合同数量多约 2%。
- 单号格式：`TRIHO-YYYYMMDD-NNNN`，`NNNN` 按日递增。

---

## 6. PostgreSQL 数据库

### 6.1 枚举类型

| 枚举          | 取值                                                                               |
| ------------- | ---------------------------------------------------------------------------------- |
| `user_role`   | `admin`、`purchaser`                                                               |
| `po_status`   | `open`、`closed`                                                                   |
| `line_status` | `pending`、`inquiry`、`prototyping`、`in_production`、`half_delivery`、`delivered` |
| `txn_type`    | `inbound`、`outbound`、`adjustment`、`reversal`                                    |
| `doc_type`    | `inbound`、`outbound`                                                              |

### 6.2 表清单（22 张表 + 1 个视图）

| 分组          | 表                                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| 系统          | `users`、`settings`、`audit_log`、`import_jobs`、`notifications`                                                |
| 基础数据      | `suppliers`、`categories`、`materials`、`locations`                                                             |
| PO、BOM、采购 | `purchase_orders`、`bom_images`、`bom_markers`、`po_lines`、`po_line_status_history`、`comments`、`attachments` |
| 仓库          | `stock_transactions`、`stocktakes`、`material_stock_rules`、`label_print_log`、视图 `inventory_balances`        |
| 单据          | `documents`、`document_lines`                                                                                   |

### 6.3 各表详情

#### 系统组

**`users`**

| 列            | 类型        | 说明                         |
| ------------- | ----------- | ---------------------------- |
| id            | bigint PK   |                              |
| full_name     | text        | 显示姓名                     |
| username      | text UNIQUE |                              |
| password_hash | text        | 密码哈希（argon2 或 bcrypt） |
| role          | user_role   | `admin` 或 `purchaser`       |
| is_active     | boolean     | 默认 true                    |
| last_login_at | timestamptz |                              |
| created_at    | timestamptz |                              |

**`settings`**

| 列    | 类型    | 说明                     |
| ----- | ------- | ------------------------ |
| key   | text PK | 例如 `overdue_threshold` |
| value | text    | 例如 `7`                 |

**`audit_log`**

| 列        | 类型              | 说明                               |
| --------- | ----------------- | ---------------------------------- |
| id        | bigint PK         |                                    |
| user_id   | bigint FK → users |                                    |
| entity    | text              | 被修改的表名                       |
| entity_id | bigint            |                                    |
| action    | text              | create、update、delete、reverse 等 |
| before    | jsonb             | 修改前的值                         |
| after     | jsonb             | 修改后的值                         |
| at        | timestamptz       |                                    |

**`import_jobs`**：id、source（Sheet 名称）、status、summary（jsonb）、started_at、finished_at。

**`notifications`**：id、user_id FK、type、ref_entity、ref_id、body、is_read、created_at。

#### 基础数据组

**`suppliers`**：id、name、contact_person、phone、address、is_active。

**`categories`**：id、code（int UNIQUE，1 到 10）、name。

**`materials`**

| 列          | 类型                   | 说明                            |
| ----------- | ---------------------- | ------------------------------- |
| id          | bigint PK              |                                 |
| code        | text UNIQUE            | 物料编码，例如 `TH395-1-RED-B5` |
| name        | text                   |                                 |
| spec        | text                   | 规格                            |
| material    | text                   | 材质                            |
| unit        | text                   | 单位                            |
| category_id | bigint FK → categories |                                 |
| image_url   | text                   |                                 |

**`locations`**：id、code（UNIQUE，例如 `9-A1`）、note。

#### PO、BOM、采购组

**`purchase_orders`**：id、po_number（UNIQUE）、customer、status（`po_status`）、note、created_by FK → users、created_at。

**`bom_images`**：id、po_id FK、file_url、name、uploaded_by FK → users、created_at。

**`bom_markers`**

| 列           | 类型                             | 说明                   |
| ------------ | -------------------------------- | ---------------------- |
| id           | bigint PK                        |                        |
| bom_image_id | bigint FK → bom_images           |                        |
| po_line_id   | bigint FK → po_lines，**可为空** | 尚未关联物料行的标记点 |
| col          | char(1)                          | A 到 G                 |
| row          | smallint                         | 1 到 13                |
| x、y         | numeric                          | 在图片上的精确位置     |
| note         | text                             |                        |

**`po_lines`**（核心表）

| 列                 | 类型                        | 说明                                               |
| ------------------ | --------------------------- | -------------------------------------------------- |
| id                 | bigint PK                   |                                                    |
| po_id              | bigint FK → purchase_orders |                                                    |
| line_no            | int                         | PO 内的序号                                        |
| line_code          | text                        | 例如 `PO-0806-5-16-X04`；UNIQUE (po_id, line_code) |
| category_id        | bigint FK → categories      |                                                    |
| material_id        | bigint FK → materials       |                                                    |
| supplier_id        | bigint FK → suppliers       |                                                    |
| purchase_qty       | numeric                     | 采购数量                                           |
| contract_qty       | numeric                     | 合同数量                                           |
| unit_price         | numeric(14,4)               | 单价（USD）                                        |
| contract_date      | date                        | 合同下发日期                                       |
| lead_time_days     | int                         | 生产周期                                           |
| expected_date      | date                        | = contract_date + lead_time_days                   |
| status             | line_status                 |                                                    |
| is_key_focus       | boolean                     | 重点关注                                           |
| contract_done      | boolean                     | 勾选：合同                                         |
| prepayment_done    | boolean                     | 勾选：预付款                                       |
| final_payment_done | boolean                     | 勾选：尾款                                         |

**`po_line_status_history`**：id、po_line_id FK、from_status、to_status、user_id FK、at。

**`comments`**：id、po_line_id FK、user_id FK、parent_id FK → comments（可为空；为空表示根评论，有值表示回复某条评论）、body、created_at。

**`attachments`**（多态关联，无硬外键）：id、entity、entity_id、file_url、file_name、uploaded_by FK → users、created_at。

#### 仓库组

**`stock_transactions`**（流水账，只增不改）

| 列          | 类型                                   | 说明                   |
| ----------- | -------------------------------------- | ---------------------- |
| id          | bigint PK                              |                        |
| material_id | bigint FK → materials                  |                        |
| location_id | bigint FK → locations                  |                        |
| po_line_id  | bigint FK → po_lines，可为空           | `inbound` 时必填       |
| type        | txn_type                               |                        |
| qty_delta   | numeric                                | 正数为入库，负数为出库 |
| reverses_id | bigint FK → stock_transactions，可为空 | 仅用于 `reversal`      |
| note        | text                                   |                        |
| user_id     | bigint FK → users                      |                        |
| created_at  | timestamptz                            |                        |

**`stocktakes`**：id、material_id FK、location_id FK、counted_qty、system_qty、diff、transaction_id FK → stock_transactions、user_id FK、created_at。

**`material_stock_rules`**：material_id PK/FK、min_qty（低库存预警阈值）。

**`label_print_log`**：id、material_id FK、paper_size（`A5`、`A6`、`A7`、`STD`）、user_id FK、printed_at。

**视图 `inventory_balances`**：`SELECT material_id, location_id, SUM(qty_delta) AS qty FROM stock_transactions GROUP BY material_id, location_id`。数据量大时可改为物化视图。

#### 单据组

**`documents`**

| 列           | 类型                          | 说明                    |
| ------------ | ----------------------------- | ----------------------- |
| id           | bigint PK                     |                         |
| doc_no       | text UNIQUE                   | `TRIHO-YYYYMMDD-NNNN`   |
| doc_type     | doc_type                      | `inbound` 或 `outbound` |
| doc_date     | date                          |                         |
| partner_name | text                          | 供应商或客户            |
| supplier_id  | bigint FK → suppliers，可为空 |                         |
| operator_id  | bigint FK → users             | 经办人                  |
| notes        | text                          |                         |
| pdf_url      | text                          | 已生成的 PDF 文件       |
| created_at   | timestamptz                   |                         |

**`document_lines`**：id、document_id FK、stock_transaction_id FK（可为空）、line_no、product_name、material_code、qty_per_box、boxes、image_url。行合计 = `qty_per_box × boxes`。

### 6.4 建议的索引

```sql
CREATE INDEX ON po_lines (po_id, status);
CREATE INDEX ON po_lines (supplier_id);
CREATE INDEX ON po_lines (expected_date);
CREATE INDEX ON po_lines (material_id);
CREATE INDEX ON stock_transactions (material_id, created_at);
CREATE INDEX ON stock_transactions (po_line_id);
CREATE INDEX ON comments (po_line_id, created_at);
CREATE INDEX ON comments (parent_id);
CREATE INDEX ON audit_log (entity, entity_id);
CREATE INDEX ON bom_markers (bom_image_id);
CREATE INDEX ON document_lines (document_id);
```

### 6.5 建议在数据库层设置的约束

```sql
-- 按流水类型约束 qty_delta 的符号
ALTER TABLE stock_transactions ADD CONSTRAINT chk_txn_sign CHECK (
  (type = 'inbound'    AND qty_delta > 0) OR
  (type = 'outbound'   AND qty_delta < 0) OR
  (type = 'adjustment' AND qty_delta <> 0) OR
  (type = 'reversal'   AND qty_delta <> 0)
);
-- 入库必须关联 PO 行
ALTER TABLE stock_transactions ADD CONSTRAINT chk_inbound_line CHECK (
  type <> 'inbound' OR po_line_id IS NOT NULL
);
-- 流水账只增不改：用触发器禁止 UPDATE 和 DELETE
```

---

## 7. ER 图

下面的图使用 Mermaid 语法（GitHub、GitLab、VS Code、Obsidian 可直接显示）。随附预先生成的图片（按模块分组，更易阅读）：`TRIHO_ERD_zh.png` 和 `TRIHO_ERD_zh.svg`。

```mermaid
erDiagram
    users {
        bigint id PK
        text full_name
        text username UK
        text password_hash
        user_role role
        boolean is_active
        timestamptz last_login_at
        timestamptz created_at
    }
    settings {
        text key PK
        text value
    }
    audit_log {
        bigint id PK
        bigint user_id FK
        text entity
        bigint entity_id
        text action
        jsonb before
        jsonb after
        timestamptz at
    }
    import_jobs {
        bigint id PK
        text source
        text status
        jsonb summary
        timestamptz started_at
        timestamptz finished_at
    }
    notifications {
        bigint id PK
        bigint user_id FK
        text type
        text ref_entity
        bigint ref_id
        text body
        boolean is_read
        timestamptz created_at
    }
    suppliers {
        bigint id PK
        text name
        text contact_person
        text phone
        text address
        boolean is_active
    }
    categories {
        bigint id PK
        int code UK
        text name
    }
    materials {
        bigint id PK
        text code UK
        text name
        text spec
        text material
        text unit
        bigint category_id FK
        text image_url
    }
    locations {
        bigint id PK
        text code UK
        text note
    }
    purchase_orders {
        bigint id PK
        text po_number UK
        text customer
        po_status status
        text note
        bigint created_by FK
        timestamptz created_at
    }
    bom_images {
        bigint id PK
        bigint po_id FK
        text file_url
        text name
        bigint uploaded_by FK
        timestamptz created_at
    }
    bom_markers {
        bigint id PK
        bigint bom_image_id FK
        bigint po_line_id FK
        char col
        smallint row
        numeric x
        numeric y
        text note
    }
    po_lines {
        bigint id PK
        bigint po_id FK
        int line_no
        text line_code
        bigint category_id FK
        bigint material_id FK
        bigint supplier_id FK
        numeric purchase_qty
        numeric contract_qty
        numeric unit_price
        date contract_date
        int lead_time_days
        date expected_date
        line_status status
        boolean is_key_focus
        boolean contract_done
        boolean prepayment_done
        boolean final_payment_done
    }
    po_line_status_history {
        bigint id PK
        bigint po_line_id FK
        line_status from_status
        line_status to_status
        bigint user_id FK
        timestamptz at
    }
    comments {
        bigint id PK
        bigint po_line_id FK
        bigint user_id FK
        bigint parent_id FK
        text body
        timestamptz created_at
    }
    attachments {
        bigint id PK
        text entity
        bigint entity_id
        text file_url
        text file_name
        bigint uploaded_by FK
        timestamptz created_at
    }
    stock_transactions {
        bigint id PK
        bigint material_id FK
        bigint location_id FK
        bigint po_line_id FK
        txn_type type
        numeric qty_delta
        bigint reverses_id FK
        text note
        bigint user_id FK
        timestamptz created_at
    }
    stocktakes {
        bigint id PK
        bigint material_id FK
        bigint location_id FK
        numeric counted_qty
        numeric system_qty
        numeric diff
        bigint transaction_id FK
        bigint user_id FK
        timestamptz created_at
    }
    material_stock_rules {
        bigint material_id PK
        numeric min_qty
    }
    label_print_log {
        bigint id PK
        bigint material_id FK
        text paper_size
        bigint user_id FK
        timestamptz printed_at
    }
    documents {
        bigint id PK
        text doc_no UK
        doc_type doc_type
        date doc_date
        text partner_name
        bigint supplier_id FK
        bigint operator_id FK
        text notes
        text pdf_url
        timestamptz created_at
    }
    document_lines {
        bigint id PK
        bigint document_id FK
        bigint stock_transaction_id FK
        int line_no
        text product_name
        text material_code
        numeric qty_per_box
        int boxes
        text image_url
    }

    users ||--o{ audit_log : "记录"
    users ||--o{ notifications : "接收"
    users ||--o{ purchase_orders : "创建"
    users ||--o{ comments : "撰写"
    users ||--o{ stock_transactions : "操作"
    users ||--o{ documents : "经办"
    users ||--o{ label_print_log : "打印"
    users ||--o{ po_line_status_history : "变更"
    users ||--o{ stocktakes : "盘点"
    users ||--o{ bom_images : "上传"

    categories ||--o{ materials : "分类"
    categories ||--o{ po_lines : "所属类别"
    materials ||--o{ po_lines : "对应物料"
    suppliers ||--o{ po_lines : "供货"
    suppliers |o--o{ documents : "往来方"

    purchase_orders ||--o{ po_lines : "包含"
    purchase_orders ||--o{ bom_images : "图纸"
    bom_images ||--o{ bom_markers : "标记点"
    po_lines |o--o{ bom_markers : "关联"
    po_lines ||--o{ po_line_status_history : "历史"
    po_lines ||--o{ comments : "评论"
    comments |o--o{ comments : "回复"

    materials ||--o{ stock_transactions : "变动"
    locations ||--o{ stock_transactions : "位于"
    po_lines |o--o{ stock_transactions : "入库对应"
    stock_transactions |o--o| stock_transactions : "冲销"
    materials ||--o{ stocktakes : "盘点"
    locations ||--o{ stocktakes : "位于"
    stock_transactions ||--o| stocktakes : "调整"
    materials ||--o| material_stock_rules : "阈值"
    materials ||--o{ label_print_log : "打印标签"

    documents ||--o{ document_lines : "包含"
    stock_transactions |o--o{ document_lines : "生成自"
```

**关系符号说明：** `||` 恰好一个；`|o` 零或一个；`o{` 零个或多个；`|{` 一个或多个。`attachments` 表通过（`entity`、`entity_id`）进行多态关联，因此没有连线；`settings`、`import_jobs` 独立存在。

---

## 8. 从 Google Sheets 迁移数据

各 PO 的 Google Sheet 列结构一致，因此可用**一个导入脚本处理所有 PO**。

1. 管理员运行脚本，每个 Sheet 对应一个 PO：创建 `purchase_orders`、`suppliers`、`materials`（如尚不存在）、`po_lines`（含三个勾选标记）。
2. 如 Sheet 中已有评论，将其导入 `comments`。
3. 将结果记入 `import_jobs`。
4. **核对**：各 PO 的行数、各状态的行数、总金额，与旧 Dashboard 对比；并确认第 5.3 节中"订单总金额"的公式。
5. 与旧系统并行运行一段时间，再完全切换。

开始这一步时，需要提供各列名称列表（或一个示例 Sheet），才能写出准确的列映射。

---

## 9. 建议的架构与路线

### 9.1 架构

- **独立后端**（Node.js/NestJS 或 Python/FastAPI），提供 REST API，连接 PostgreSQL。
- **身份认证：** 账号和密码，JWT 或 session；在后端校验角色。
- **文件存储：** 图纸、物料图片、PDF 单据存放在对象存储或服务器目录；数据库仅保存路径。
- **辅助服务：** 在服务器端生成 PDF 和二维码标签、导出 Excel。
- **实时评论：** WebSocket 或 Server-Sent Events。
- **前端：** 一个包含 4 个区域（BOM、采购、仓库、单据）的 Web 应用，其中仓库区域针对手机优化。
- **已遇到的问题：** 两个旧站点在浏览器自动翻译时出现白屏（React 错误 `removeChild`/`insertBefore`）。新界面应正确设置 `lang`，对动态内容区域使用 `translate="no"`，并自行支持多语言。

### 9.2 路线

1. 确定数据模型和业务规则（本文档）。
2. 搭建后端、数据库、认证和权限。
3. 编写从 Google Sheets 导入数据的脚本并核对。
4. 开发**采购跟踪**模块（数据量最大）。
5. 开发**仓库**模块，并与采购进度联动。
6. 开发由库存流水生成的**单据**模块。
7. 开发**订单与 BOM**（坐标、拖放），并与 PO 行的生成联动。
8. 并行运行，然后完全切换。

---

## 附录：新旧功能对照

| 原有功能                                  | 网站            | 在新系统中的位置                             |
| ----------------------------------------- | --------------- | -------------------------------------------- |
| 选择 PO、配置 PO 列表和 Google Sheet 链接 | Dashboard       | 数据库中的 PO 列表；取消 Sheet 链接配置      |
| 逾期预警阈值                              | Dashboard       | `settings.overdue_threshold`                 |
| 指标卡片、状态分布图、甘特图、筛选        | Dashboard       | 模块 D                                       |
| 修改物料、三个节点、评论                  | Dashboard       | 模块 D、G（`po_lines`、`comments`）          |
| 本地备份与导入配置                        | Dashboard       | 模块 I（数据库备份）                         |
| 仅凭姓名登录、通用操作密码                | QR Warehouse    | 模块 A（账号、角色）                         |
| 物料列表、Top 5、搜索、统计卡片           | QR Warehouse    | 模块 E                                       |
| 入库、出库、盘点、同步日志                | QR Warehouse    | 模块 E（`stock_transactions`、`stocktakes`） |
| 变动记录、时间筛选                        | QR Warehouse    | 模块 E                                       |
| 二维码标签 A5/A6/A7/STD、由记录打印单据   | QR Warehouse    | 模块 E、F                                    |
| 出入库单表单、单号自动生成                | TRIHO Inventory | 模块 F（`documents`）                        |
| 单据明细、图片、数量 × 箱数               | TRIHO Inventory | `document_lines`                             |
| 预览、导出 PDF                            | TRIHO Inventory | 模块 F（服务器端生成 PDF）                   |
| 按 PO 编号建立会话、坐标网格、放置标记点  | BOM Coordinator | 模块 C（`bom_images`、`bom_markers`）        |
| 10 个物料类别、拖放                       | BOM Coordinator | `categories`、模块 C                         |
| 复制、导出 Excel、保存图片                | BOM Coordinator | 模块 C、H                                    |
