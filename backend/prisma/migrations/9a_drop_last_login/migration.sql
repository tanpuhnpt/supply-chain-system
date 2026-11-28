-- Không còn lưu lần đăng nhập gần nhất của người dùng.
-- Tên bắt đầu bằng "9a_" vì Prisma chạy migration theo thứ tự chữ cái: "10_" sẽ đứng trước "1_".
ALTER TABLE "users" DROP COLUMN "last_login_at";
