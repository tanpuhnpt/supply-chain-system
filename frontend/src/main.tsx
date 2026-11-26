import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { I18nProvider } from './i18n';
// Phông đóng gói kèm ứng dụng: Noto Sans cho tiếng Việt và chữ Latin, Noto Sans SC cho tiếng Trung.
// Cả hai chia nhỏ theo bảng mã nên trình duyệt chỉ tải phần có chữ đang hiển thị.
import '@fontsource-variable/noto-sans';
import '@fontsource-variable/noto-sans-sc';
import './styles.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <I18nProvider>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </I18nProvider>,
);
