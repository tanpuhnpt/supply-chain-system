# TRIHO Supply Chain

## 1. Chạy dự án

```bash
docker compose -p supply-chain up -d  # Khởi động PostgreSQL
npm ci                                # Cài đặt dependencies theo package-lock.json
cp backend/.env.example backend/.env  # Cấu hình DATABASE_URL, SESSION_SECRET và các biến môi trường khác trong backend/.env
npm run migrate                       # Áp dụng các migration để tạo cấu trúc database
npm run seed                          # Seed dữ liệu khởi tạo (tài khoản admin, cấu hình mặc định)
npm run seed:demo                     # Seed dữ liệu mẫu nhỏ (không bắt buộc; test cũng dùng bộ này)
npm run seed:bulk                     # Hoặc: nhiều dữ liệu giả như hệ thống đang chạy (chỉ khi chưa có PO và giao dịch kho)
npm run dev                           # http://localhost:3000 (môi trường dev)

docker compose -p supply-chain stop   # Dừng Postgres nếu không còn sử dụng
```

Lưu ý: Không cần chạy lại `npm ci`, `npm run migrate` hoặc `npm run seed` trong những lần tiếp theo.

### Thay đổi cấu trúc database (chỉ ở môi trường dev)

Sửa `backend/prisma/schema.prisma`, rồi chạy:

```bash
npm run db:push                       # Cập nhật database dev theo schema.prisma và tạo lại Prisma Client, không tạo file migration
```

- Database dev mới tạo phải chạy `npm run migrate` trước: `db push` không tự tạo được trigger, view, ràng buộc CHECK và cột sinh tự động.
- Nếu lệnh cảnh báo mất dữ liệu, hãy đọc kỹ; chấp nhận thì chạy `npm run db:push -- --accept-data-loss`. Đổi tên cột/bảng bị hiểu là xóa rồi tạo mới.
- Sau khi đã dùng `db push`, không chạy `migrate:dev` trên database dev đó: Prisma sẽ thấy lệch với migration và đề nghị xóa dựng lại database.
- **Không chạy trên database production.** Trước khi phát hành, mọi thay đổi phải được viết thành file migration trong `backend/prisma/migrations/` (kèm SQL chuyển dữ liệu, trigger, view nếu có).

## 2. Môi trường Production

### Bước 1: Cài đặt dependencies

```bash
npm ci                                # Cài đặt dependencies theo package-lock.json
```

### Bước 2: Cấu hình môi trường

Thiết lập các biến môi trường cần thiết trong `backend/.env`, ví dụ:

```env
NODE_ENV=production
SESSION_SECRET=your-secure-session-secret
DATABASE_URL=your-production-database-url
```

Thay các giá trị mẫu bằng thông tin thực tế.

### Bước 3: Build ứng dụng

```bash
npm run build                         # Kết quả: frontend/dist/ và backend/dist
```

### Bước 4: Áp dụng database migration

Đảm bảo `DATABASE_URL` đang trỏ đến database production, sau đó chạy:

```bash
npm run migrate
```

### Bước 5: Khởi động ứng dụng

```bash
npm start
```

## 3. Môi trường Testing

```bash
npm test
```

### Cơ chế database khi kiểm thử

- Test sử dụng database riêng có hậu tố `_test`.
- Quá trình kiểm thử tự tạo database test khi cần.
- Database test được dựng từ các file migration, sau đó `db push` theo `schema.prisma`. Vì vậy test không phát hiện được migration còn thiếu.
- Sau khi kiểm thử hoàn tất, database test sẽ được xóa.

## 4. Tài khoản đăng nhập

### Tài khoản admin mặc định

| Username | Password   | Vai trò           |
| -------- | ---------- | ----------------- |
| `admin`  | `12345678` | Quản trị hệ thống |

### Tài khoản demo

Chỉ có khi đã chạy `npm run seed:demo`.

| Username | Password   | Vai trò        |
| -------- | ---------- | -------------- |
| `buyer1` | `buyer123` | Người mua hàng |
| `buyer2` | `buyer123` | Người mua hàng |
| `kho1`   | `kho123`   | Nhân viên kho  |
