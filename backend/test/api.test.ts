// Test tích hợp của API (`npm test`). helpers.ts dựng một database riêng trước test đầu tiên và xóa sau test cuối.
// Mọi nhóm dùng chung database đó và chạy theo thứ tự import dưới đây: test sau có thể dựa vào dữ liệu test trước,
// nên không đổi thứ tự và không chạy riêng một file trong suites/.
import './helpers.js';
import './suites/1-auth.js';
import './suites/2-stock.js';
import './suites/3-documents.js';
import './suites/4-po-lines.js';
import './suites/5-notifications.js';
import './suites/6-bom.js';
import './suites/7-platform.js';
