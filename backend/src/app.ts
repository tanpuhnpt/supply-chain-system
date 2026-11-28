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

/** `mountFrontend` được gọi SAU các route API và API 404, TRƯỚC error handler (Vite middleware hoặc static + SPA fallback). */
export function createApp(mountFrontend?: (app: express.Express) => void) {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) app.set('trust proxy', 1); // sau Nginx/Caddy, để cookie `secure` hoạt động

  app.use(cors({ origin: config.corsOrigin.split(','), credentials: true }));
  app.use(express.json({ limit: '2mb' }));

  const PgStore = connectPgSimple(session);
  app.use(session({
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
  }));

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

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Không tìm thấy' }));

  mountFrontend?.(app);

  app.use((err: Error & { status?: number; code?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.status) return res.status(err.status).json({ error: err.message });
    // Lỗi từ trigger/ràng buộc CSDL (ví dụ trả lời của trả lời)
    if (err.code === 'P0001') return res.status(400).json({ error: err.message });
    if (prismaCode(err) === 'P2003') return res.status(400).json({ error: 'Tham chiếu không hợp lệ' });
    if (err.code === '23503') return res.status(400).json({ error: 'Tham chiếu không hợp lệ' });
    console.error(err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  });
  return app;
}
