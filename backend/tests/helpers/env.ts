export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://postgres:postgres@localhost:5432/movie_reservation_test';

export const TEST_JWT_SECRET = 'test-only-jwt-secret-0123456789-abcdefghijklmnopqrstuvwxyz';

// Test fixtures only. The real admin password comes from the local .env file.
export const TEST_ADMIN_EMAIL = 'admin@reelhouse.test';
export const TEST_ADMIN_PASSWORD = 'Test-Admin-Password-1';
export const TEST_LOGIN_RATE_LIMIT_MAX = 5;
