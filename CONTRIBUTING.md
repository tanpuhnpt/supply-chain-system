# Hướng dẫn đóng góp

Tài liệu này dành cho nhóm 2–3 người làm chung dự án TRIHO Supply Chain. Cách chạy dự án ở máy local xem trong [README.md](README.md). Quy ước về kiến trúc và database xem trong [CLAUDE.md](CLAUDE.md).

## 1. Nhánh

| Nhánh | Mục đích | Ai được push |
| --- | --- | --- |
| `main` | Bản đã ổn định, sẵn sàng triển khai | Không push trực tiếp, chỉ merge từ `dev` |
| `dev` | Nhánh tích hợp, các tính năng gộp vào đây trước | Không push trực tiếp, chỉ merge qua PR |
| `feature/<tên>` | Tính năng mới | Người làm tính năng |
| `fix/<tên>` | Sửa lỗi | Người sửa lỗi |
| `docs/<tên>` | Chỉ sửa tài liệu | Người viết tài liệu |
| `chore/<tên>` | Cấu hình, công cụ, cập nhật phụ thuộc | Người thực hiện |

Quy tắc đặt tên:

- Viết thường, không dấu, nối bằng dấu gạch ngang: `feature/nhap-kho-tung-phan`, `fix/sai-trang-thai-po`.
- Ngắn gọn, mô tả việc cần làm. Nếu có issue, thêm số issue: `fix/12-sai-trang-thai-po`.
- Mỗi nhánh chỉ làm một việc. Xong thì merge và xóa nhánh.

Quy trình làm việc:

```bash
git checkout dev && git pull
git checkout -b feature/ten-tinh-nang     # tách từ dev, không tách từ main
# ... sửa code, commit ...
git push -u origin feature/ten-tinh-nang
# Mở Pull Request vào dev trên GitHub
```

Khi phát hành, mở PR từ `dev` vào `main`.

## 2. Commit

Dùng dạng `<loại>: <mô tả>`:

| Loại | Dùng khi |
| --- | --- |
| `feat` | Thêm tính năng |
| `fix` | Sửa lỗi |
| `docs` | Chỉ đổi tài liệu |
| `refactor` | Đổi cấu trúc code, không đổi hành vi |
| `test` | Thêm hoặc sửa test |
| `chore` | Cấu hình, công cụ, phụ thuộc |

Quy tắc:

- Mô tả bằng tiếng Việt, viết ở thể mệnh lệnh, ngắn (tối đa khoảng 72 ký tự): `fix: sửa trạng thái dòng PO khi nhận một phần`.
- Thêm phạm vi nếu cần: `feat(backend): ...`, `feat(frontend): ...`.
- Một commit là một thay đổi logic. Đừng gộp nhiều việc không liên quan vào một commit.
- Nếu commit liên quan đến issue, ghi số issue ở phần thân: `Refs #12` hoặc `Fixes #12`.
- Không commit file bí mật (`backend/.env`), file upload, `node_modules`, `dist`. `.gitignore` đã chặn các file này; đừng dùng `git add -f` để vượt qua.

## 3. Issue

Dùng Issues trên GitHub cho mọi việc cần làm: lỗi, tính năng mới, việc kỹ thuật.

- **Tiêu đề:** ngắn, nêu rõ vấn đề. Ví dụ: `Nhập kho một phần không cập nhật trạng thái PO`.
- **Nội dung cần có:**
  - Mô tả vấn đề hoặc yêu cầu.
  - Các bước tái hiện (với lỗi) hoặc kết quả mong muốn (với tính năng).
  - Tiêu chí hoàn thành: làm đến đâu thì coi là xong.
- **Nhãn:** `bug`, `feature`, `docs`, `chore`.
- **Người nhận:** gán cho một người. Một người chỉ nên có vài issue đang làm cùng lúc.
- Khi làm xong, ghi `Fixes #<số>` trong PR để GitHub tự đóng issue khi merge.

## 4. Pull Request

- Mở PR vào `dev`, không vào `main`.
- Mô tả PR gồm: làm gì, vì sao, cách kiểm tra.
- Trước khi mở PR, chạy ở máy local:

  ```bash
  npm run typecheck
  npm test
  ```

- Ít nhất một người khác đọc và đồng ý trước khi merge. Trong nhóm nhỏ, người tạo PR không tự merge PR của mình khi chưa có ai xem.
- Dùng **Squash and merge** hoặc **Rebase and merge** để lịch sử của `dev` gọn. Sau khi merge, xóa nhánh.

## 5. Lưu ý khi làm việc với database và dữ liệu

- Mọi thay đổi cấu trúc database đều cần file migration trong `backend/prisma/migrations/`. Đừng chỉ dùng `db push` rồi quên migration.
- Không commit `backend/.env`. Nếu lỡ commit hoặc đưa lên GitHub, báo ngay cho cả nhóm để đổi mật khẩu và `SESSION_SECRET`.
- Thư mục `backend/uploads/` chứa ảnh BOM và tài liệu PDF, không nằm trong Git. Sao lưu cùng với database.
- Tài liệu thiết kế trong `docs/` chỉ sửa khi cả nhóm đã thống nhất.
