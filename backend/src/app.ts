import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env, isProd } from './config/env';
import { csrfGuard, requireAuth } from './middleware/auth';
import { errorHandler } from './middleware/error';
import { LOCAL_UPLOAD_DIR } from './services/storage';
import auth from './routes/auth';
import users from './routes/users';
import { brands, categories } from './routes/taxonomy';
import products from './routes/products';
import inventory from './routes/inventory';
import imports from './routes/imports';
import { coupons, offers } from './routes/promotions';
import orders from './routes/orders';
import site from './routes/site';
import reports from './routes/reports';
import dashboard from './routes/dashboard';
import publicRoutes from './routes/public';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (isProd) app.set('trust proxy', 1); // Heroku está detrás de un proxy

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Imágenes de GCS y, si se configuró, del dominio propio (GCS_PUBLIC_URL).
          imgSrc: ["'self'", 'data:', 'https://storage.googleapis.com', ...(env.GCS_PUBLIC_URL ? [new URL(env.GCS_PUBLIC_URL).origin] : [])],
          // Google Fonts (Great Vibes y Montserrat).
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  if (isProd) {
    // Redirige a HTTPS en producción.
    app.use((req, res, next) => (req.secure ? next() : res.redirect(301, `https://${req.headers.host}${req.originalUrl}`)));
  }
  const origins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  if (origins.length) app.use('/api', cors({ origin: origins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));
  app.use('/api', csrfGuard);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', auth);
  app.use('/api/public', publicRoutes); // tienda: estado de mantenimiento, etc.

  // Todo lo de /api/admin exige sesión. Los permisos por rol están en cada ruta.
  const admin = express.Router();
  admin.use(requireAuth);
  admin.use('/dashboard', dashboard);
  admin.use('/users', users);
  admin.use('/brands', brands);
  admin.use('/categories', categories);
  admin.use('/products', products);
  admin.use('/inventory', inventory);
  admin.use('/imports', imports);
  admin.use('/offers', offers);
  admin.use('/coupons', coupons);
  admin.use('/orders', orders);
  admin.use('/site', site);
  admin.use('/reports', reports);
  app.use('/api/admin', admin);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

  // Imágenes locales (solo cuando STORAGE_DRIVER=local).
  app.use('/uploads', express.static(LOCAL_UPLOAD_DIR, { maxAge: '7d', fallthrough: false }));

  // Panel de administración compilado (admin/dist) en /admin.
  const adminDist = path.resolve(__dirname, '../../admin/dist');
  if (fs.existsSync(adminDist)) {
    app.use('/admin', express.static(adminDist, { index: false, maxAge: '1h' }));
    app.get(['/admin', '/admin/*'], (_req, res) => res.sendFile(path.join(adminDist, 'index.html')));
  }
  // Tienda pública compilada (store/dist) en la raíz del dominio.
  const storeDist = path.resolve(__dirname, '../../store/dist');
  if (fs.existsSync(storeDist)) {
    // Los archivos con hash en el nombre se pueden guardar en caché mucho tiempo.
    app.use('/assets', express.static(path.join(storeDist, 'assets'), { maxAge: '365d', immutable: true, fallthrough: false }));
    app.use(express.static(storeDist, { index: false, maxAge: '1h' }));
    // Cualquier otra ruta (/producto/..., /carrito) la resuelve React.
    app.get('*', (_req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(storeDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => res.redirect('/admin'));
  }

  app.use(errorHandler);
  return app;
}
