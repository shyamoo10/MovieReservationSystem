import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { getConfig } from './config.js';
import { query } from './db.js';
import { createAuthRouter } from './auth/auth.routes.js';
import { createCatalogueRouter } from './catalogue/catalogue.routes.js';
import { createShowtimesRouter } from './catalogue/showtimes.routes.js';
import { createAdminCatalogueRouter } from './catalogue/adminCatalogue.routes.js';
import { createAdminRouter } from './admin/admin.routes.js';
import { createReservationsRouter } from './reservations/reservations.routes.js';
import { authenticate, requireAdmin } from './middleware/auth.js';
import { createApiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

function loadOpenApiDocument(): Record<string, unknown> | null {
  // Works from both src/ (tsx) and dist/ (compiled): the file sits in backend/.
  const filePath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'openapi.yaml',
  );
  try {
    return parseYaml(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch {
    console.warn(`[docs] Could not read ${filePath}. The /docs page is disabled.`);
    return null;
  }
}

export function createApp(): Express {
  const config = getConfig();
  const app = express();

  app.disable('x-powered-by');

  // Interactive API docs, mounted before helmet so the docs page can load its
  // own inline scripts and styles.
  const openapi = loadOpenApiDocument();
  if (openapi) {
    const docs = swaggerUi.setup(openapi, { customSiteTitle: 'Movie Reservation API docs' });
    app.use('/docs', swaggerUi.serve, docs);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // Liveness + database check, before the rate limiter so monitors are not throttled.
  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ data: { status: 'ok', database: 'up' } });
    } catch {
      res.status(503).json({ error: 'DB_UNAVAILABLE', message: 'The database is not reachable.' });
    }
  });

  app.use('/api', createApiLimiter());
  app.use('/api/auth', createAuthRouter());
  app.use('/api', createCatalogueRouter());
  app.use('/api/showtimes', createShowtimesRouter());
  app.use('/api/reservations', createReservationsRouter());
  app.use('/api/admin', authenticate, requireAdmin, createAdminCatalogueRouter());
  app.use('/api/admin', authenticate, requireAdmin, createAdminRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
