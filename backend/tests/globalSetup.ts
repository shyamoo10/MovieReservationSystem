import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_TEST_DATABASE_URL =
  'postgres://postgres:postgres@localhost:5432/movie_reservation_test';

/**
 * Runs once before the test suite: applies all migrations to the test database.
 * Set TEST_DATABASE_URL to point at another test database.
 */
export default function setup(): void {
  const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const databaseUrl = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  const bin = path.join(backendDir, 'node_modules', 'node-pg-migrate', 'bin', 'node-pg-migrate.js');

  try {
    execFileSync(process.execPath, [bin, 'up', '-m', 'migrations'], {
      cwd: backendDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    });
  } catch (error) {
    const failed = error as { stderr?: Buffer; stdout?: Buffer };
    console.error(failed.stdout?.toString());
    console.error(failed.stderr?.toString());
    throw new Error(
      `Test database migration failed. Check that PostgreSQL is running and TEST_DATABASE_URL is correct (${databaseUrl}).`,
    );
  }
}
