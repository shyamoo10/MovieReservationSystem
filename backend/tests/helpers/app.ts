import {
  TEST_ADMIN_EMAIL,
  TEST_ADMIN_PASSWORD,
  TEST_DATABASE_URL,
  TEST_JWT_SECRET,
  TEST_LOGIN_RATE_LIMIT_MAX,
} from './env.js';

// Must be set before any module reads process.env.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.BCRYPT_ROUNDS = '4';
process.env.SEED_ADMIN_EMAIL = TEST_ADMIN_EMAIL;
process.env.SEED_ADMIN_PASSWORD = TEST_ADMIN_PASSWORD;
process.env.LOGIN_RATE_LIMIT_MAX = String(TEST_LOGIN_RATE_LIMIT_MAX);
process.env.LOGIN_RATE_LIMIT_WINDOW_MINUTES = '15';
process.env.API_RATE_LIMIT_MAX = '100000';
process.env.API_RATE_LIMIT_WINDOW_MINUTES = '15';
process.env.CORS_ORIGIN = 'http://localhost:5173';

const { createApp } = await import('../../src/app.js');

export const app = createApp();
