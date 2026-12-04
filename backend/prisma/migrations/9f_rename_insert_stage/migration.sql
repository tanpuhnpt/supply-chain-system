-- Giai đoạn làm mẫu insert_making đổi tên tiếng Việt "Chế tạo insert" → "Chế tạo miếng ghép" (STAGE_NAME_VI trong stageAlerts.ts).
-- Thông báo lưu sẵn câu tiếng Việt; sửa các câu cũ để frontend (notifications.ts) vẫn nhận ra tên giai đoạn và dịch được.
UPDATE "notifications"
SET "body" = replace("body", ': giai đoạn Chế tạo insert trễ so với dự kiến (', ': giai đoạn Chế tạo miếng ghép trễ so với dự kiến (')
WHERE "type" = 'stage_late' AND "body" LIKE '%: giai đoạn Chế tạo insert trễ so với dự kiến (%';
