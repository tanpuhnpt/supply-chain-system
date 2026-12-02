import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { config, sessionPool, prismaCode } from './core.js';
import { authRouter, usersRouter } from './routes/auth.js';
import { catalogRouter } from './routes/catalog.js';
import { posRouter, linesRouter } from './routes/pos.js';
import { bomRouter } from './routes/bom.js';
import { stockRouter } from './routes/stock.js';
import { documentsRouter } from './routes/documents.js';
import { miscRouter } from './routes/misc.js';
import { eventsRouter } from './events.js';
import { HttpError } from './errors.js';

/** `mountFrontend` được gọi SAU các route API và API 404, TRƯỚC error handler (Vite middleware hoặc static + SPA fallback). */
export function createApp(mountFrontend?: (app: express.Express) => void) {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) app.set('trust proxy', 1); // sau Nginx/Caddy, để cookie `secure` hoạt động
  app.disable('x-powered-by');

  // Header bảo mật cho mọi phản hồi: không cho trang khác nhúng ứng dụng (chống clickjacking), không đoán kiểu nội dung,
  // không gửi đường dẫn đầy đủ sang trang khác; production thêm HSTS (chỉ chạy sau HTTPS)
  app.use((_req, res, next) => {
    res.set({
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    if (isProd) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  app.use(cors({ origin: config.corsOrigin.split(','), credentials: true }));
  app.use(express.json({ limit: '2mb' }));

  const PgStore = connectPgSimple(session);
  app.use(
    session({
      name: 'triho.sid',
      secret: config.sessionSecret,
      store: new PgStore({ pool: sessionPool, tableName: 'session' }), // bảng `session` nằm trong schema.sql
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        maxAge: config.sessionMaxAgeHours * 3600 * 1000,
      },
    }),
  );

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/catalog', catalogRouter);
  app.use('/api/pos', bomRouter); // /api/pos/:id/bom..., đặt trước posRouter (mỗi route tự kiểm tra quyền)
  app.use('/api/pos', posRouter);
  app.use('/api/lines', linesRouter);
  app.use('/api/stock', stockRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api', miscRouter);

  app.use('/api', (_req, res) => res.status(404).json(new HttpError(404, 'not_found').body()));

  mountFrontend?.(app);

  app.use((err: Error & { status?: number; code?: string }, _req: Request, res: Response, _next: NextFunction) => {
    const reply = (e: HttpError) => res.status(e.status).json(e.body());
    if (err instanceof HttpError) return reply(err);
    // Lỗi của middleware (đọc JSON, ảnh quá lớn…): không gửi thông điệp gốc ra ngoài
    if (err.status) return reply(new HttpError(err.status, err.status === 413 ? 'payload_too_large' : 'invalid_input'));
    // Lỗi từ trigger/ràng buộc CSDL (ví dụ trả lời của trả lời)
    if (err.code === 'P0001') return reply(new HttpError(400, 'rule_violation', undefined, err.message));
    if (prismaCode(err) === 'P2003' || err.code === '23503') return reply(new HttpError(400, 'invalid_reference'));
    // Trùng khóa duy nhất mà route không tự đổi thành mã riêng (ví dụ hai người tạo cùng lúc, lọt qua bước kiểm tra trước)
    if (prismaCode(err) === 'P2002' || err.code === '23505') return reply(new HttpError(400, 'duplicate_value'));
    console.error(err);
    reply(new HttpError(500, 'server_error'));
  });
  return app;
}
