-- Chế độ hình ảnh tiêu chuẩn (标准图片模式) của phiếu: ảnh dòng phiếu to gấp đôi. Lưu theo phiếu để dựng lại PDF đúng cỡ.
ALTER TABLE "documents" ADD COLUMN "standard_images" BOOLEAN NOT NULL DEFAULT false;
