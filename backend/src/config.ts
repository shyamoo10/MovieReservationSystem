import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export interface Config {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
  seedAdminEmail: string | null;
  seedAdminPassword: string | null;
  corsOrigins: string[];
  loginRateLimitMax: number;
  loginRateLimitWindowMs: number;
  apiRateLimitMax: number;
  apiRateLimitWindowMs: number;
}

function fail(message: string): never {
  throw new Error(`[config] ${message}`);
}

function requiredString(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    fail(`${name} is not set. Copy backend/.env.example to backend/.env and fill in the value.`);
  }
  return value;
}

function intValue(name: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(`${name} must be a whole number between ${min} and ${max}.`);
  }
  return value;
}

function loadConfig(): Config {
  const nodeEnv = process.env.NODE_ENV?.trim() || 'development';

  const databaseUrl = requiredString('DATABASE_URL');
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    fail('DATABASE_URL must start with postgres:// or postgresql://.');
  }

  const jwtSecret = requiredString('JWT_SECRET');
  if (jwtSecret.length < 32) {
    fail('JWT_SECRET must be at least 32 characters long.');
  }

  const rawCors = process.env.CORS_ORIGIN?.trim() || 'http://localhost:5173,http://127.0.0.1:5173';
  const corsOrigins = rawCors
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port: intValue('PORT', 4000, 1, 65535),
    databaseUrl,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || '1d',
    bcryptRounds: intValue('BCRYPT_ROUNDS', 12, 4, 15),
    seedAdminEmail: process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || null,
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || null,
    corsOrigins,
    loginRateLimitMax: intValue('LOGIN_RATE_LIMIT_MAX', 10, 1, 100000),
    loginRateLimitWindowMs:
      intValue('LOGIN_RATE_LIMIT_WINDOW_MINUTES', 15, 1, 1440) * 60 * 1000,
    apiRateLimitMax: intValue('API_RATE_LIMIT_MAX', 300, 1, 1000000),
    apiRateLimitWindowMs:
      intValue('API_RATE_LIMIT_WINDOW_MINUTES', 15, 1, 1440) * 60 * 1000,
  };
}

let cached: Config | null = null;

export function getConfig(): Config {
  if (!cached) cached = loadConfig();
  return cached;
}

/** Test helper: forget the cached config so the next call reads process.env again. */
export function resetConfigForTests(): void {
  cached = null;
}
