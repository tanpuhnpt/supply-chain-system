# Thiết kế hệ thống thống nhất TRIHO

Tài liệu mô tả chức năng, quy trình sử dụng, luồng hoạt động và cơ sở dữ liệu PostgreSQL của hệ thống mới, gộp từ 4 website hiện có.

Ngày lập: 2026-11-21

---

## 1. Tổng quan

### 1.1. Mục tiêu

Gộp 4 công cụ rời rạc thành **một hệ thống có backend riêng** và lưu dữ liệu bằng **PostgreSQL** (thay cho Google Sheets/Drive hiện nay):

| Website hiện tại                   | Vai trò                                                                  | Phân hệ trong hệ thống mới |
| ---------------------------------- | ------------------------------------------------------------------------ | -------------------------- |
| BOM Coordinator (`bomv108`)        | Lập BOM, đặt dấu tọa độ lên bản vẽ, phân 10 nhóm, xuất Excel             | **C. PO và BOM**           |
| Supply Chain Dashboard (`bomv201`) | Theo dõi mua hàng theo PO, tiến độ, 3 mốc thanh toán, quá hạn, bình luận | **D. Theo dõi mua hàng**   |
| QR Warehouse Pro (`qrkc`)          | Tồn kho, nhập/xuất/kiểm kê, lịch sử biến động, nhãn QR                   | **E. Kho**                 |
| TRIHO Inventory (`invoicev100`)    | Lập phiếu nhập/xuất kho điện tử và xuất PDF                              | **F. Chứng từ**            |

### 1.2. Chuỗi nghiệp vụ

```
BOM (cần vật tư gì) → Mua hàng (đặt và theo dõi) → Kho (nhận, cất, xuất) → Chứng từ (phiếu PDF)
```

### 1.3. Nguyên tắc thiết kế

1. **Một nguồn dữ liệu duy nhất.** Vật tư, PO, nhà cung cấp chỉ lưu một nơi.
2. **Tồn kho tính từ sổ giao dịch**, không nhập tay.
3. **Phiếu PDF sinh từ giao dịch kho**, không gõ lại số liệu.
4. **Giao dịch kho không sửa, không xóa**; sửa sai bằng giao dịch điều chỉnh (chỉ Admin).
5. **Mọi thay đổi ghi nhật ký** (ai, lúc nào, trước và sau).
6. **Người mua hàng chỉ thấy PO được giao cho mình**; Admin giao việc, backend lọc dữ liệu theo phân công.

---

## 2. Vai trò và phân quyền

Hệ thống có **3 vai trò**: Admin, Người mua hàng và Nhân viên kho. Nhà cung cấp chỉ là dữ liệu danh mục, không đăng nhập.

| Chức năng                                                          | Admin | Người mua hàng       | Nhân viên kho        |
| ------------------------------------------------------------------ | ----- | -------------------- | -------------------- |
| Quản lý người dùng, cấu hình, ngưỡng cảnh báo                      | ✅    | ❌                   | ❌                   |
| Xem nhật ký thay đổi, sao lưu, nhập dữ liệu từ Google Sheets       | ✅    | ❌                   | ❌                   |
| Danh mục: thêm, sửa (nhà cung cấp, vật tư, nhóm, vị trí kho)       | ✅    | ✅                   | Chỉ vị trí kho       |
| Danh mục: xóa hoặc vô hiệu hóa                                     | ✅    | ❌                   | ❌                   |
| **Giao PO cho người mua hàng**                                     | ✅    | ❌                   | ❌                   |
| Xem **tất cả PO**                                                  | ✅    | ❌                   | ❌                   |
| Xem PO **được giao**                                               | ✅    | ✅                   | ❌                   |
| Xem dòng PO chờ nhận để nhập kho (không có giá, không có thanh toán) | ✅  | ✅                   | ✅                   |
| Tạo PO, lập BOM, sinh dòng vật tư                                  | ✅    | ✅ (PO được giao)    | ❌                   |
| Sửa dòng vật tư: nhà cung cấp, số lượng, đơn giá, ngày, trạng thái | ✅    | ✅ (PO được giao)    | ❌                   |
| Tick mốc hợp đồng / trả trước / tất toán                           | ✅    | ✅ (PO được giao)    | ❌                   |
| Xem tồn kho, lịch sử biến động                                     | ✅    | ✅                   | ✅                   |
| **Nhập kho, xuất kho**                                             | ✅    | ✅ (nhập: PO được giao) | ✅                |
| **Kiểm kê, điều chỉnh tồn**                                        | ✅    | ❌                   | ❌                   |
| Tạo phiếu PDF, in nhãn QR                                          | ✅    | ✅                   | ✅                   |
| Bình luận, trả lời bình luận                                       | ✅    | ✅ (PO được giao)    | ❌                   |
| Báo cáo, xuất Excel                                                | ✅    | ✅ (PO được giao)    | Chỉ báo cáo tồn kho  |

**Quy tắc phạm vi dữ liệu của Người mua hàng:**

- Người mua hàng chỉ thấy PO có trong bảng `po_assignments` với tên mình, cùng toàn bộ dòng, bản vẽ BOM, bình luận, thẻ chỉ số, Gantt, báo cáo, thông báo của PO đó.
- Một PO có thể giao cho nhiều người; một người có thể được giao nhiều PO. Chỉ Admin giao hoặc thu hồi.
- Người mua hàng tự tạo PO thì được **tự động giao cho chính mình**.
- Truy vấn nào không qua phân công đều bị backend từ chối, không chỉ ẩn trên giao diện.

---

## 3. Chức năng theo phân hệ

### A. Tài khoản và bảo mật

- Đăng nhập bằng tài khoản và mật khẩu (thay cho đăng nhập chỉ bằng họ tên).
- Đổi mật khẩu, khóa hoặc mở khóa tài khoản (Admin).
- Phân quyền theo vai trò ở **backend**; thao tác kiểm kê, điều chỉnh kiểm tra vai trò Admin.
- Người mua hàng bị giới hạn theo phân công PO (mục 2); nhân viên kho không truy cập dữ liệu giá và thanh toán.

### B. Danh mục dùng chung

- **Nhà cung cấp:** tên, người liên hệ, điện thoại, địa chỉ.
- **10 nhóm vật tư:** Product, Mold, Local parts, Overseas parts, Inner packaging, Outer packaging, Transport, Drawings, Printed copy, Work instructions.
- **Vật tư:** mã, tên, quy cách, chất liệu, đơn vị, ảnh. Một vật tư có thể dùng lại ở nhiều PO.
- **Vị trí kho:** ví dụ `9-A1`.

### C. PO và BOM

- Tạo, sửa, đóng PO.
- **Giao PO (Admin):** chọn PO → chọn một hoặc nhiều người mua hàng phụ trách; thu hồi khi đổi người. Danh sách PO của Admin có cột người phụ trách và bộ lọc "Chưa giao".
- Người mua hàng mở hệ thống chỉ thấy danh sách PO được giao.
- Tải ảnh hoặc bản vẽ lên PO; bật lưới tọa độ (cột A–G, hàng 01–13); phóng to, thu nhỏ, vừa màn hình, kéo di chuyển.
- Bấm lên ảnh để **đặt dấu**; gắn mỗi dấu với một vật tư; kéo thả vào đúng nhóm trong 10 nhóm.
- **Sinh dòng vật tư của PO** từ các dấu đã đặt (có thể thêm dòng tay).
- Xuất Excel, sao chép danh sách, lưu ảnh kèm dấu tọa độ.

### D. Theo dõi mua hàng

- Chọn PO (Người mua hàng chỉ chọn được PO được giao), xem **thẻ chỉ số**: tổng tiền, tỷ lệ giao hàng, số mục quá hạn (thẻ đổi sang đỏ khi vượt ngưỡng cảnh báo).
- Biểu đồ phân bố trạng thái; chế độ **danh sách** và **Gantt** (xem theo ngày hoặc tuần, thu phóng).
- Tìm kiếm theo mã PO, mã vật tư, tên.
- Bộ lọc: Tất cả, Quá hạn, Pending, Inquiry, Prototyping, In production, Half delivery, Delivered, Key Focus.
- Sửa dòng: nhà cung cấp, số mua, số theo hợp đồng, đơn giá (tổng tự tính), ngày phát hợp đồng, chu kỳ sản xuất, trạng thái, đánh dấu Key Focus.
- Ba mốc **tick**: hợp đồng, trả trước, tất toán.
- Liên kết mở nhanh bản vẽ BOM của PO.

### E. Kho (dùng được trên điện thoại)

- Quét QR để mở vật tư; hoặc tìm theo mã, tên, vị trí.
- Thẻ thống kê: số loại vật tư, cảnh báo, biến động 24 giờ; Top 5 vật tư dùng nhiều; nhãn EMPTY khi tồn bằng 0.
- **Nhập kho:** chọn dòng PO, nhập số lượng nhận, xem tồn dự kiến và chênh lệch, đồng bộ.
- **Xuất kho:** nhập số lượng xuất, không cho xuất vượt tồn.
- **Kiểm kê (Admin):** nhập số đếm thực tế, hệ thống ghi giao dịch điều chỉnh theo chênh lệch.
- **Nhân viên kho** dùng phân hệ này là chính: nhập, xuất, xem tồn, lịch sử, in nhãn QR. Khi nhập kho, chỉ thấy dòng PO chờ nhận với các trường: mã dòng, vật tư, số theo hợp đồng, số đã nhận; không thấy đơn giá, nhà cung cấp, mốc thanh toán.
- **Lịch sử biến động:** tìm kiếm, lọc Hôm nay / 3 ngày / Tuần / Tháng / Tất cả, chọn bản ghi để in phiếu.
- **In nhãn QR** khổ A5, A6, A7, tiêu chuẩn.
- Cảnh báo tồn thấp theo ngưỡng từng vật tư.

### F. Chứng từ

- Tạo phiếu **nhập** hoặc **xuất**: số phiếu tự sinh (`TRIHO-YYYYMMDD-xxxx`), ngày, nhà cung cấp hoặc khách hàng, người thao tác, ghi chú.
- Dòng phiếu: ảnh, tên, mã, số lượng mỗi thùng × số thùng = tổng.
- **Sinh phiếu từ giao dịch kho**; vẫn cho tạo phiếu tay.
- Xem trước tài liệu, xuất **PDF** (tạo ở máy chủ) gồm hai ô ký (người thao tác, khách hàng) và dấu công ty.
- Lưu lịch sử phiếu để tìm và tải lại.

### G. Bình luận và thông báo

- Bình luận theo từng dòng vật tư, lưu thời gian thực; số bình luận hiển thị ở Gantt (đếm cả bình luận gốc và trả lời).
- **Trả lời bình luận:** mỗi bình luận có nút **Trả lời**; câu trả lời lưu với `parent_id` trỏ về bình luận được trả lời.
  - Chỉ hai cấp: bình luận gốc và trả lời. Khi trả lời một câu trả lời, hệ thống gắn `parent_id` về **bình luận gốc**, giao diện hiển thị phẳng theo thời gian dưới bình luận gốc và ghi rõ "trả lời @tên".
  - Bình luận cha phải thuộc cùng dòng vật tư với câu trả lời.
  - Chỉ người xem được PO mới đọc và trả lời được bình luận của PO đó.
- Thông báo: bình luận mới, **có người trả lời bình luận của bạn**, dòng quá hạn, tồn thấp. Thông báo của PO chỉ gửi cho Admin và người mua hàng được giao PO đó.

### H. Báo cáo

- Tổng quan theo PO, danh sách quá hạn, trạng thái ba mốc thanh toán, tồn kho theo vị trí, biến động theo kỳ. Xuất Excel.

### I. Quản trị (Admin)

- Cấu hình (ngưỡng cảnh báo quá hạn...), nhật ký thay đổi, sao lưu, nhập dữ liệu từ Google Sheets.
- Quản lý người dùng và vai trò; giao PO cho người mua hàng (mục C).

---

## 4. Quy trình sử dụng

### 4.1. Admin thiết lập ban đầu

1. Tạo tài khoản người mua hàng và nhân viên kho.
2. Nhập danh mục: nhà cung cấp, nhóm vật tư, vật tư, vị trí kho.
3. Chạy nhập dữ liệu từ Google Sheets (mục 8).
4. Đối chiếu số dòng và tổng tiền với bản cũ.
5. **Giao PO** cho từng người mua hàng (mục 4.2). PO nhập từ Google Sheets mặc định chưa giao, người mua hàng chưa thấy cho đến khi được giao.

### 4.2. Giao PO và xử lý PO

**Giao việc (Admin):**

1. Mở danh sách PO, lọc "Chưa giao" → chọn PO → **Giao cho** một hoặc nhiều người mua hàng.
2. Hệ thống ghi `po_assignments` và gửi thông báo cho người được giao; ghi nhật ký.
3. Đổi người phụ trách: thu hồi phân công cũ, thêm phân công mới. Người bị thu hồi mất quyền xem PO ngay; dữ liệu họ đã nhập vẫn giữ nguyên.

**Người mua hàng xử lý PO được giao:**

1. Tạo PO (tự động giao cho mình) hoặc mở PO được giao, tải bản vẽ lên.
2. Đặt dấu tọa độ, phân nhóm, sinh dòng vật tư.
3. Chọn nhà cung cấp, số lượng, đơn giá, ngày phát hợp đồng, chu kỳ sản xuất cho từng dòng.
4. Tick **hợp đồng**; theo dõi và tick **trả trước**; cập nhật trạng thái (Inquiry, Prototyping, In production) theo thông tin nhận từ nhà cung cấp.
5. Khi hàng về, **nhập kho**: trạng thái dòng tự chuyển Half delivery hoặc Delivered.
6. In nhãn QR, tạo phiếu nhập PDF; tick **tất toán** khi thanh toán xong.

### 4.3. Nhập kho (Admin, Nhân viên kho hoặc Người mua hàng)

1. Quét QR hoặc tìm vật tư.
2. Chọn **Nhập kho** → chọn dòng PO (người mua hàng chỉ chọn được dòng của PO được giao; nhân viên kho thấy các dòng chờ nhận của mọi PO) → nhập số lượng thực nhận và vị trí.
3. Kiểm tra tồn dự kiến → **Đồng bộ**.
4. Hệ thống ghi giao dịch, cập nhật tồn, số đã nhận và trạng thái dòng PO.
5. In nhãn QR dán lên thùng; tạo phiếu nhập PDF.

### 4.4. Xuất kho

1. Quét QR → **Xuất kho** → nhập số lượng (và dòng PO nếu có) → **Đồng bộ**.
2. Tạo phiếu xuất PDF để khách hàng ký.

### 4.5. Kiểm kê (chỉ Admin)

1. Quét QR → **Kiểm kê** → nhập số đếm thực tế.
2. Hệ thống tính chênh lệch với tồn trên hệ thống, ghi `stocktakes` và một giao dịch `adjustment` bằng đúng chênh lệch.

Hệ thống **không có chức năng đảo giao dịch**. Giao dịch ghi nhầm vẫn nằm trong sổ; tồn kho được sửa bằng kiểm kê (giao dịch `adjustment`). Giao dịch `adjustment` không gắn dòng PO nên **không làm đổi số đã nhận** của dòng PO; xem lưu ý ở mục 5.4.

---

## 5. Luồng hoạt động và quy tắc nghiệp vụ

### 5.1. Luồng tổng thể

```
Tạo PO → Lập BOM → Sinh dòng vật tư
   → Mua hàng (nhà cung cấp, hợp đồng, thanh toán, trạng thái)
   → Nhập kho ──┬→ Cập nhật tồn kho
                ├→ Cập nhật số đã nhận và trạng thái dòng PO
                └→ Sinh phiếu nhập PDF
   → Xuất kho → Cập nhật tồn kho → Sinh phiếu xuất PDF
   → Kiểm kê (Admin) → Giao dịch điều chỉnh
```

### 5.2. Vòng đời trạng thái dòng vật tư

```
pending → inquiry → prototyping → in_production → half_delivery → delivered
```

- Các trạng thái đầu (pending đến in_production) do người mua hàng cập nhật tay.
- `half_delivery` và `delivered` do hệ thống tự đặt theo số lượng nhận.

### 5.3. Quy tắc tính toán

| Quy tắc                | Công thức                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Ngày dự kiến           | `expected_date = contract_date + lead_time_days` (ví dụ dòng `PO-0806-5-16-X04`: 2025-12-22 + 7 ngày = 2025-12-29) |
| Số đã nhận của dòng PO | Tổng `qty_delta` của giao dịch `inbound` có `po_line_id` = dòng đó                                                 |
| Half delivery          | `0 < số đã nhận < contract_qty`                                                                                    |
| Delivered              | `số đã nhận >= contract_qty`                                                                                       |
| Quá hạn                | `expected_date < ngày hiện tại` và chưa `delivered` (tính khi truy vấn, không lưu)                                 |
| Tồn kho                | `SUM(qty_delta)` theo (vật tư, vị trí) trên `stock_transactions`                                                   |
| Tỷ lệ giao hàng        | Số dòng `delivered` ÷ tổng số dòng của PO (ví dụ PO 0806: 32/33 ≈ 97%)                                             |
| Tỷ lệ quá hạn          | Số dòng quá hạn ÷ tổng số dòng (ví dụ 1/33 ≈ 3%)                                                                   |
| Thẻ cảnh báo đỏ        | Số dòng quá hạn **vượt** `settings.overdue_threshold`                                                              |
| Tổng tiền đơn hàng     | Giả định: `SUM(contract_qty × unit_price)`; **đối chiếu với dữ liệu cũ khi nhập để xác nhận công thức**            |

### 5.4. Ràng buộc giao dịch kho

| Loại         | Dấu `qty_delta` | `po_line_id` | Ai được làm                                        |
| ------------ | --------------- | ------------ | -------------------------------------------------- |
| `inbound`    | > 0             | **bắt buộc** | Admin, Nhân viên kho, Người mua hàng (PO được giao) |
| `outbound`   | < 0             | tùy chọn     | Admin, Nhân viên kho, Người mua hàng               |
| `adjustment` | ≠ 0             | không        | Chỉ Admin                                          |

- Không cho giao dịch làm tồn (vật tư, vị trí) xuống dưới 0.
- Không có loại giao dịch đảo. Nếu nhập kho nhầm số lượng, tồn kho được sửa bằng `adjustment` nhưng số đã nhận của dòng PO vẫn giữ giá trị nhập nhầm. **Cần xác nhận cách xử lý** (ví dụ cho `adjustment` gắn `po_line_id` tùy chọn và tính vào số đã nhận) trước khi triển khai.
- Người mua hàng chỉ được ghi `inbound` cho dòng thuộc PO được giao cho mình; backend kiểm tra qua `po_assignments`.
- Số mua (`purchase_qty`) và số theo hợp đồng (`contract_qty`) lưu riêng, vì dữ liệu cũ thường có số mua cao hơn hợp đồng khoảng 2%.
- Số phiếu: `TRIHO-YYYYMMDD-NNNN`, `NNNN` tăng dần theo ngày.

---

## 6. Cơ sở dữ liệu PostgreSQL

### 6.1. Kiểu liệt kê (enum)

| Enum          | Giá trị                                                                            |
| ------------- | ---------------------------------------------------------------------------------- |
| `user_role`   | `admin`, `purchaser`, `warehouse`                                                  |
| `po_status`   | `open`, `closed`                                                                   |
| `line_status` | `pending`, `inquiry`, `prototyping`, `in_production`, `half_delivery`, `delivered` |
| `txn_type`    | `inbound`, `outbound`, `adjustment`                                                |
| `doc_type`    | `inbound`, `outbound`                                                              |

### 6.2. Danh sách bảng (23 bảng + 1 view)

| Nhóm              | Bảng                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Hệ thống          | `users`, `settings`, `audit_log`, `import_jobs`, `notifications`                                                |
| Danh mục          | `suppliers`, `categories`, `materials`, `locations`                                                             |
| PO, BOM, mua hàng | `purchase_orders`, `po_assignments`, `bom_images`, `bom_markers`, `po_lines`, `po_line_status_history`, `comments`, `attachments` |
| Kho               | `stock_transactions`, `stocktakes`, `material_stock_rules`, `label_print_log`, view `inventory_balances`        |
| Chứng từ          | `documents`, `document_lines`                                                                                   |

### 6.3. Chi tiết từng bảng

#### Nhóm hệ thống

**`users`**

| Cột           | Kiểu        | Ghi chú                           |
| ------------- | ----------- | --------------------------------- |
| id            | bigint PK   |                                   |
| full_name     | text        | Họ tên hiển thị                   |
| username      | text UNIQUE |                                   |
| password_hash | text        | Băm mật khẩu (argon2 hoặc bcrypt) |
| role          | user_role   | `admin`, `purchaser`, `warehouse` |
| is_active     | boolean     | Mặc định true                     |
| last_login_at | timestamptz |                                   |
| created_at    | timestamptz |                                   |

**`settings`**

| Cột   | Kiểu    | Ghi chú                   |
| ----- | ------- | ------------------------- |
| key   | text PK | Ví dụ `overdue_threshold` |
| value | text    | Ví dụ `7`                 |

**`audit_log`**

| Cột       | Kiểu              | Ghi chú                            |
| --------- | ----------------- | ---------------------------------- |
| id        | bigint PK         |                                    |
| user_id   | bigint FK → users |                                    |
| entity    | text              | Tên bảng bị thay đổi               |
| entity_id | bigint            |                                    |
| action    | text              | create, update, delete, assign...  |
| before    | jsonb             | Giá trị trước                      |
| after     | jsonb             | Giá trị sau                        |
| at        | timestamptz       |                                    |

**`import_jobs`**: id, source (tên Sheet), status, summary (jsonb), started_at, finished_at.

**`notifications`**: id, user_id FK, type, ref_entity, ref_id, body, is_read, created_at.

#### Nhóm danh mục

**`suppliers`**: id, name, contact_person, phone, address, is_active.

**`categories`**: id, code (int UNIQUE, 1 đến 10), name.

**`materials`**

| Cột         | Kiểu                   | Ghi chú                           |
| ----------- | ---------------------- | --------------------------------- |
| id          | bigint PK              |                                   |
| code        | text UNIQUE            | Mã vật tư, ví dụ `TH395-1-RED-B5` |
| name        | text                   |                                   |
| spec        | text                   | Quy cách                          |
| material    | text                   | Chất liệu                         |
| unit        | text                   | Đơn vị                            |
| category_id | bigint FK → categories |                                   |
| image_url   | text                   |                                   |

**`locations`**: id, code (UNIQUE, ví dụ `9-A1`), note.

#### Nhóm PO, BOM, mua hàng

**`purchase_orders`**: id, po_number (UNIQUE), customer, status (`po_status`), note, created_by FK → users, created_at.

**`po_assignments`** (giao PO cho người mua hàng)

| Cột         | Kiểu                        | Ghi chú                                                |
| ----------- | --------------------------- | ------------------------------------------------------ |
| po_id       | bigint FK → purchase_orders | PK (po_id, user_id)                                    |
| user_id     | bigint FK → users           | Người mua hàng được giao; backend chỉ nhận `role = purchaser` |
| assigned_by | bigint FK → users           | Admin giao, hoặc chính người tạo khi tự tạo PO         |
| assigned_at | timestamptz                 |                                                        |

Thu hồi phân công là xóa dòng; việc giao và thu hồi được ghi vào `audit_log`.

**`bom_images`**: id, po_id FK, file_url, name, uploaded_by FK → users, created_at.

**`bom_markers`**

| Cột          | Kiểu                                | Ghi chú                   |
| ------------ | ----------------------------------- | ------------------------- |
| id           | bigint PK                           |                           |
| bom_image_id | bigint FK → bom_images              |                           |
| po_line_id   | bigint FK → po_lines, **null được** | Dấu chưa gắn dòng         |
| col          | char(1)                             | A đến G                   |
| row          | smallint                            | 1 đến 13                  |
| x, y         | numeric                             | Vị trí chính xác trên ảnh |
| note         | text                                |                           |

**`po_lines`** (bảng trung tâm)

| Cột                | Kiểu                        | Ghi chú                                             |
| ------------------ | --------------------------- | --------------------------------------------------- |
| id                 | bigint PK                   |                                                     |
| po_id              | bigint FK → purchase_orders |                                                     |
| line_no            | int                         | Số thứ tự trong PO                                  |
| line_code          | text                        | Ví dụ `PO-0806-5-16-X04`; UNIQUE (po_id, line_code) |
| category_id        | bigint FK → categories      |                                                     |
| material_id        | bigint FK → materials       |                                                     |
| supplier_id        | bigint FK → suppliers       |                                                     |
| purchase_qty       | numeric                     | Số mua                                              |
| contract_qty       | numeric                     | Số theo hợp đồng                                    |
| unit_price         | numeric(14,4)               | Đơn giá (USD)                                       |
| contract_date      | date                        | Ngày phát hợp đồng                                  |
| lead_time_days     | int                         | Chu kỳ sản xuất                                     |
| expected_date      | date                        | = contract_date + lead_time_days                    |
| status             | line_status                 |                                                     |
| is_key_focus       | boolean                     |                                                     |
| contract_done      | boolean                     | Tick hợp đồng                                       |
| prepayment_done    | boolean                     | Tick trả trước                                      |
| final_payment_done | boolean                     | Tick tất toán                                       |

**`po_line_status_history`**: id, po_line_id FK, from_status, to_status, user_id FK, at.

**`comments`**

| Cột        | Kiểu                              | Ghi chú                                                              |
| ---------- | --------------------------------- | -------------------------------------------------------------------- |
| id         | bigint PK                         |                                                                      |
| po_line_id | bigint FK → po_lines              |                                                                      |
| user_id    | bigint FK → users                 |                                                                      |
| parent_id  | bigint FK → comments, **null được** | Null là bình luận gốc; có giá trị là trả lời bình luận gốc đó      |
| body       | text                              |                                                                      |
| created_at | timestamptz                       |                                                                      |

- `UNIQUE (id, po_line_id)` và khóa ngoại ghép `(parent_id, po_line_id) → comments (id, po_line_id)` bảo đảm bình luận cha và câu trả lời cùng một dòng vật tư.
- Chỉ hai cấp: ứng dụng luôn đặt `parent_id` là bình luận gốc (`parent_id IS NULL`); CSDL chặn trả lời của trả lời bằng trigger hoặc `CHECK` (xem 6.5).

**`attachments`** (liên kết đa hình, không có khóa ngoại cứng): id, entity, entity_id, file_url, file_name, uploaded_by FK → users, created_at.

#### Nhóm kho

**`stock_transactions`** (sổ cái, chỉ thêm)

| Cột         | Kiểu                                      | Ghi chú                   |
| ----------- | ----------------------------------------- | ------------------------- |
| id          | bigint PK                                 |                           |
| material_id | bigint FK → materials                     |                           |
| location_id | bigint FK → locations                     |                           |
| po_line_id  | bigint FK → po_lines, null được           | Bắt buộc khi `inbound`    |
| type        | txn_type                                  |                           |
| qty_delta   | numeric                                   | Dương là nhập, âm là xuất |
| note        | text                                      |                           |
| user_id     | bigint FK → users                         |                           |
| created_at  | timestamptz                               |                           |

**`stocktakes`**: id, material_id FK, location_id FK, counted_qty, system_qty, diff, transaction_id FK → stock_transactions, user_id FK, created_at.

**`material_stock_rules`**: material_id PK/FK, min_qty (ngưỡng cảnh báo tồn thấp).

**`label_print_log`**: id, material_id FK, paper_size (`A5`, `A6`, `A7`, `STD`), user_id FK, printed_at.

**View `inventory_balances`**: `SELECT material_id, location_id, SUM(qty_delta) AS qty FROM stock_transactions GROUP BY material_id, location_id`. Có thể chuyển thành materialized view khi dữ liệu lớn.

#### Nhóm chứng từ

**`documents`**

| Cột          | Kiểu                             | Ghi chú                      |
| ------------ | -------------------------------- | ---------------------------- |
| id           | bigint PK                        |                              |
| doc_no       | text UNIQUE                      | `TRIHO-YYYYMMDD-NNNN`        |
| doc_type     | doc_type                         | `inbound` hoặc `outbound`    |
| doc_date     | date                             |                              |
| partner_name | text                             | Nhà cung cấp hoặc khách hàng |
| supplier_id  | bigint FK → suppliers, null được |                              |
| operator_id  | bigint FK → users                | Người thao tác               |
| notes        | text                             |                              |
| pdf_url      | text                             | File PDF đã tạo              |
| created_at   | timestamptz                      |                              |

**`document_lines`**: id, document_id FK, stock_transaction_id FK (null được), line_no, product_name, material_code, qty_per_box, boxes, image_url. Tổng dòng = `qty_per_box × boxes`.

### 6.4. Chỉ mục khuyến nghị

```sql
CREATE INDEX ON po_lines (po_id, status);
CREATE INDEX ON po_lines (supplier_id);
CREATE INDEX ON po_lines (expected_date);
CREATE INDEX ON po_lines (material_id);
CREATE INDEX ON stock_transactions (material_id, created_at);
CREATE INDEX ON stock_transactions (po_line_id);
CREATE INDEX ON comments (po_line_id, created_at);
CREATE INDEX ON comments (parent_id);
CREATE INDEX ON po_assignments (user_id);
CREATE INDEX ON audit_log (entity, entity_id);
CREATE INDEX ON bom_markers (bom_image_id);
CREATE INDEX ON document_lines (document_id);
```

### 6.5. Ràng buộc nên đặt ở CSDL

```sql
-- Dấu của qty_delta theo loại giao dịch
ALTER TABLE stock_transactions ADD CONSTRAINT chk_txn_sign CHECK (
  (type = 'inbound'    AND qty_delta > 0) OR
  (type = 'outbound'   AND qty_delta < 0) OR
  (type = 'adjustment' AND qty_delta <> 0)
);
-- Nhập kho bắt buộc có dòng PO
ALTER TABLE stock_transactions ADD CONSTRAINT chk_inbound_line CHECK (
  type <> 'inbound' OR po_line_id IS NOT NULL
);
-- Sổ cái chỉ thêm: chặn UPDATE và DELETE bằng trigger

-- Trả lời bình luận: cùng dòng vật tư, và chỉ trả lời bình luận gốc
ALTER TABLE comments ADD CONSTRAINT uq_comments_id_line UNIQUE (id, po_line_id);
ALTER TABLE comments ADD CONSTRAINT fk_comments_parent
  FOREIGN KEY (parent_id, po_line_id) REFERENCES comments (id, po_line_id);
-- Chặn trả lời của trả lời (parent phải có parent_id IS NULL): dùng trigger BEFORE INSERT
```

---

## 7. Sơ đồ ERD

Sơ đồ dưới đây dùng cú pháp Mermaid (GitHub, GitLab, VS Code, Obsidian hiển thị trực tiếp). Ảnh ERD dựng sẵn (nhóm theo phân hệ, dễ đọc hơn) đi kèm: `TRIHO_ERD.png` và `TRIHO_ERD.svg`.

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
    po_assignments {
        bigint po_id PK
        bigint user_id PK
        bigint assigned_by FK
        timestamptz assigned_at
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

    users ||--o{ audit_log : "ghi"
    users ||--o{ notifications : "nhan"
    users ||--o{ purchase_orders : "tao"
    users ||--o{ comments : "viet"
    users ||--o{ stock_transactions : "thao tac"
    users ||--o{ documents : "operator"
    users ||--o{ label_print_log : "in"
    users ||--o{ po_line_status_history : "doi"
    users ||--o{ stocktakes : "kiem ke"
    users ||--o{ bom_images : "tai len"

    categories ||--o{ materials : "phan nhom"
    categories ||--o{ po_lines : "thuoc nhom"
    materials ||--o{ po_lines : "la"
    suppliers ||--o{ po_lines : "cung cap"
    suppliers |o--o{ documents : "doi tac"

    purchase_orders ||--o{ po_assignments : "giao cho"
    users ||--o{ po_assignments : "phu trach"
    purchase_orders ||--o{ po_lines : "gom"
    purchase_orders ||--o{ bom_images : "co ban ve"
    bom_images ||--o{ bom_markers : "co dau"
    po_lines |o--o{ bom_markers : "gan"
    po_lines ||--o{ po_line_status_history : "lich su"
    po_lines ||--o{ comments : "binh luan"
    comments |o--o{ comments : "tra loi"

    materials ||--o{ stock_transactions : "bien dong"
    locations ||--o{ stock_transactions : "tai"
    po_lines |o--o{ stock_transactions : "nhap cho"
    materials ||--o{ stocktakes : "kiem ke"
    locations ||--o{ stocktakes : "tai"
    stock_transactions ||--o| stocktakes : "dieu chinh"
    materials ||--o| material_stock_rules : "nguong"
    materials ||--o{ label_print_log : "in nhan"

    documents ||--o{ document_lines : "gom"
    stock_transactions |o--o{ document_lines : "sinh tu"
```

**Chú giải ký hiệu quan hệ:** `||` đúng một; `|o` không hoặc một; `o{` không hoặc nhiều; `|{` một hoặc nhiều. Bảng `attachments` liên kết đa hình qua (`entity`, `entity_id`) nên không có đường nối; `settings`, `import_jobs` đứng riêng.

---

## 8. Chuyển dữ liệu từ Google Sheets

Các Google Sheet của mỗi PO có cấu trúc cột thống nhất, nên dùng **một script nhập cho tất cả PO**.

1. Admin chạy script, mỗi Sheet là một PO: tạo `purchase_orders`, `suppliers`, `materials` (nếu chưa có), `po_lines` (kèm ba cờ tick).
2. Lấy bình luận hiện có đưa vào `comments` (nếu Sheet có).
3. Ghi kết quả vào `import_jobs`.
4. **Đối chiếu**: số dòng, số dòng theo trạng thái, tổng tiền từng PO với dashboard cũ; xác nhận công thức "tổng tiền đơn hàng" ở mục 5.3.
5. Chạy song song hệ thống cũ một thời gian rồi chuyển hẳn.

Khi bắt đầu bước này, cần danh sách tên cột (hoặc một Sheet mẫu) để viết đúng bản ánh xạ cột.

---

## 9. Kiến trúc đề xuất và lộ trình

### 9.1. Kiến trúc

- **Backend riêng** (Node.js/NestJS hoặc Python/FastAPI) cung cấp REST API, kết nối PostgreSQL.
- **Xác thực:** tài khoản và mật khẩu, JWT hoặc session; kiểm tra vai trò ở backend.
- **Lưu tệp:** ảnh bản vẽ, ảnh vật tư, PDF phiếu ở kho đối tượng hoặc thư mục máy chủ; CSDL chỉ giữ đường dẫn.
- **Dịch vụ phụ:** tạo PDF và nhãn QR ở máy chủ, xuất Excel.
- **Bình luận thời gian thực:** WebSocket hoặc Server-Sent Events.
- **Giao diện:** một ứng dụng web có 4 khu vực (BOM, Mua hàng, Kho, Chứng từ), tối ưu cho điện thoại ở khu vực Kho.

### 9.2. Lộ trình

1. Chốt mô hình dữ liệu và quy tắc nghiệp vụ (tài liệu này).
2. Dựng backend, CSDL, xác thực và phân quyền.
3. Viết script nhập dữ liệu từ Google Sheets, đối chiếu.
4. Làm phân hệ **Theo dõi mua hàng** (nhiều dữ liệu nhất).
5. Làm phân hệ **Kho** và nối sang tiến độ mua hàng.
6. Làm **Chứng từ** sinh từ giao dịch kho.
7. Làm **PO và BOM** (tọa độ, kéo thả), nối với việc sinh dòng PO.
8. Chạy song song, rồi chuyển hẳn.

---

## Phụ lục. Đối chiếu chức năng cũ và mới

| Chức năng cũ                                        | Website         | Nằm ở đâu trong hệ thống mới                    |
| --------------------------------------------------- | --------------- | ----------------------------------------------- |
| Chọn PO, cấu hình danh sách PO và link Google Sheet | Dashboard       | Danh sách PO trong CSDL; bỏ cấu hình link Sheet |
| Ngưỡng cảnh báo quá hạn                             | Dashboard       | `settings.overdue_threshold`                    |
| Thẻ chỉ số, biểu đồ trạng thái, Gantt, bộ lọc       | Dashboard       | Phân hệ D                                       |
| Sửa vật tư, ba mốc, bình luận                       | Dashboard       | Phân hệ D, G (`po_lines`, `comments`)           |
| Sao lưu và nhập cấu hình cục bộ                     | Dashboard       | Phân hệ I (sao lưu CSDL)                        |
| Đăng nhập bằng họ tên, mật khẩu thao tác chung      | QR Warehouse    | Phân hệ A (tài khoản, vai trò)                  |
| Danh sách vật tư, top 5, tìm kiếm, thẻ thống kê     | QR Warehouse    | Phân hệ E                                       |
| Nhập, xuất, kiểm kê, đồng bộ nhật ký                | QR Warehouse    | Phân hệ E (`stock_transactions`, `stocktakes`)  |
| Lịch sử biến động, bộ lọc thời gian                 | QR Warehouse    | Phân hệ E                                       |
| Nhãn QR A5/A6/A7/STD, in phiếu từ bản ghi           | QR Warehouse    | Phân hệ E, F                                    |
| Form phiếu nhập/xuất, số phiếu tự sinh              | TRIHO Inventory | Phân hệ F (`documents`)                         |
| Dòng phiếu, ảnh, số lượng × thùng                   | TRIHO Inventory | `document_lines`                                |
| Xem trước, xuất PDF                                 | TRIHO Inventory | Phân hệ F (PDF ở máy chủ)                       |
| Phiên theo số PO, lưới tọa độ, đặt dấu              | BOM Coordinator | Phân hệ C (`bom_images`, `bom_markers`)         |
| 10 nhóm vật tư, kéo thả                             | BOM Coordinator | `categories`, phân hệ C                         |
| Sao chép, xuất Excel, lưu ảnh                       | BOM Coordinator | Phân hệ C, H                                    |
