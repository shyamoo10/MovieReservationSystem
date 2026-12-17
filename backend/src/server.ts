import { createApp } from './app.js';
import { getConfig } from './config.js';
import { closePool, query } from './db.js';

async function main(): Promise<void> {
  const config = getConfig();
  const app = createApp();

  // Fail fast with a clear message if the database is not ready yet.
  try {
    await query('SELECT 1');
  } catch (error) {
    console.error('[startup] Cannot reach the database. Check DATABASE_URL and that PostgreSQL is running.');
    console.error(error);
    process.exit(1);
  }

  const server = app.listen(config.port, () => {
    console.log(`Movie Reservation API listening on http://localhost:${config.port}`);
    console.log(`Environment: ${config.nodeEnv}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[shutdown] ${signal} received, closing server...`);
    server.close(() => {
      closePool()
        .catch(() => undefined)
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[startup] Fatal error:', error);
  process.exit(1);
});
