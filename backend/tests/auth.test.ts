import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from './helpers/app.js';
import { closeTestPool, truncateAll } from './helpers/db.js';
import { runSeed } from '../src/seed.js';
import { query } from '../src/db.js';
import { signToken } from '../src/auth/tokens.js';
import { TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_LOGIN_RATE_LIMIT_MAX } from './helpers/env.js';

interface SignupResult {
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    banned: boolean;
    removed: boolean;
    isMainAdmin: boolean;
    createdAt: string;
  };
}

let emailCounter = 0;
function uniqueEmail(prefix = 'user'): string {
  emailCounter += 1;
  return `${prefix}.${emailCounter}@example.com`;
}

async function signup(overrides: Record<string, unknown> = {}) {
  const email = uniqueEmail();
  const response = await request(app)
    .post('/api/auth/signup')
    .send({ name: 'Test User', email, password: 'correct-horse-9', ...overrides });
  return { response, email };
}

beforeAll(async () => {
  await truncateAll();
});

afterAll(async () => {
  await closeTestPool();
});

beforeEach(async () => {
  await truncateAll();
});

describe('POST /api/auth/signup', () => {
  it('creates a USER, returns a token, and never returns the password', async () => {
    const { response, email } = await signup({ name: 'Ada Lovelace', email: 'Ada@Example.COM' });

    expect(response.status).toBe(201);
    const data = response.body.data as SignupResult;
    expect(typeof data.token).toBe('string');
    expect(data.user.email).toBe('ada@example.com');
    expect(data.user.role).toBe('USER');
    expect(data.user.isMainAdmin).toBe(false);
    expect(data.user.banned).toBe(false);
    expect(data.user.removed).toBe(false);
    expect(email).toBeTruthy();
    expect(JSON.stringify(response.body)).not.toContain('correct-horse-9');
    expect(JSON.stringify(response.body)).not.toContain('password_hash');
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  it('stores a bcrypt hash of the password, not the password', async () => {
    const { response } = await signup({ password: 'correct-horse-9' });
    const userId = (response.body.data as SignupResult).user.id;

    const row = await query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    const hash = row.rows[0]!.password_hash;
    expect(hash).not.toBe('correct-horse-9');
    expect(hash.startsWith('$2')).toBe(true);
    // Test env sets BCRYPT_ROUNDS=4.
    expect(hash.startsWith('$2b$04$')).toBe(true);
    expect(await bcrypt.compare('correct-horse-9', hash)).toBe(true);
    expect(await bcrypt.compare('wrong-password', hash)).toBe(false);
  });

  it('rejects a duplicate email, ignoring case, with 409 EMAIL_TAKEN', async () => {
    await request(app)
      .post('/api/auth/signup')
      .send({ name: 'First User', email: 'taken@example.com', password: 'correct-horse-9' })
      .expect(201);

    const second = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'Second User', email: 'TAKEN@example.com', password: 'correct-horse-9' });

    expect(second.status).toBe(409);
    expect(second.body.error).toBe('EMAIL_TAKEN');
    expect(typeof second.body.message).toBe('string');
  });

  it('returns 400 VALIDATION with a fields map for bad input', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'A', email: 'not-an-email', password: 'short' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('VALIDATION');
    expect(response.body.fields.name).toBeTruthy();
    expect(response.body.fields.email).toBeTruthy();
    expect(response.body.fields.password).toBeTruthy();

    const missing = await request(app).post('/api/auth/signup').send({});
    expect(missing.status).toBe(400);
    expect(missing.body.fields.name).toBeTruthy();
    expect(missing.body.fields.email).toBeTruthy();
    expect(missing.body.fields.password).toBeTruthy();
  });

  it('returns 400 VALIDATION for malformed JSON', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .set('Content-Type', 'application/json')
      .send('{"name": "Ada", ');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('VALIDATION');
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with the right password and returns a working token', async () => {
    const { email } = await signup({ name: 'Ada Lovelace', password: 'correct-horse-9' });

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password: 'correct-horse-9' });

    expect(response.status).toBe(200);
    const data = response.body.data as SignupResult;
    expect(typeof data.token).toBe('string');
    expect(data.user.email).toBe(email);
    expect(data.user.role).toBe('USER');

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${data.token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(email);
  });

  it('gives the same 401 message for a wrong password and an unknown email', async () => {
    const { email } = await signup({ password: 'correct-horse-9' });

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'wrong-password-1' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password-1' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toBe('UNAUTHORIZED');
    expect(unknownEmail.body.error).toBe('UNAUTHORIZED');
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
    expect(unknownEmail.body.message).toBe('Email or password is incorrect.');
  });

  it('blocks a banned account on login and on its existing token', async () => {
    const { response } = await signup({ password: 'correct-horse-9' });
    const { token, user } = response.body.data as SignupResult;

    await query('UPDATE users SET banned = true WHERE id = $1', [user.id]);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'correct-horse-9' });
    expect(login.status).toBe(403);
    expect(login.body.error).toBe('ACCOUNT_BANNED');

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(403);
    expect(me.body.error).toBe('ACCOUNT_BANNED');
  });

  it('blocks a removed account on login and on its existing token', async () => {
    const { response } = await signup({ password: 'correct-horse-9' });
    const { token, user } = response.body.data as SignupResult;

    await query('UPDATE users SET removed = true, banned = true WHERE id = $1', [user.id]);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'correct-horse-9' });
    expect(login.status).toBe(403);
    expect(login.body.error).toBe('ACCOUNT_DISABLED');

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(403);
    expect(me.body.error).toBe('ACCOUNT_DISABLED');
  });

  it('rate limits login attempts after the configured maximum', async () => {
    const { email } = await signup({ password: 'correct-horse-9' });

    for (let attempt = 1; attempt <= TEST_LOGIN_RATE_LIMIT_MAX; attempt += 1) {
      const failed = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'wrong-password-1' });
      expect(failed.status).toBe(401);
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'correct-horse-9' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe('RATE_LIMITED');

    // A different email from the same IP still gets its own allowance.
    const other = await request(app)
      .post('/api/auth/login')
      .send({ email: 'someone-else@example.com', password: 'correct-horse-9' });
    expect(other.status).toBe(401);
  });
});

describe('GET /api/auth/me and logout', () => {
  it('returns 401 without a token or with a bad token', async () => {
    const none = await request(app).get('/api/auth/me');
    expect(none.status).toBe(401);
    expect(none.body.error).toBe('UNAUTHORIZED');

    const bad = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-token');
    expect(bad.status).toBe(401);
    expect(bad.body.error).toBe('UNAUTHORIZED');

    const wrongScheme = await request(app).get('/api/auth/me').set('Authorization', 'Basic abc');
    expect(wrongScheme.status).toBe(401);
  });

  it('returns 401 for a token of a user that no longer exists', async () => {
    const { response } = await signup();
    const { user } = response.body.data as SignupResult;
    await query('DELETE FROM users WHERE id = $1', [user.id]);

    const ghostToken = signToken(user.id);
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ghostToken}`);
    expect(me.status).toBe(401);
    expect(me.body.error).toBe('UNAUTHORIZED');
  });

  it('logs out with 204', async () => {
    const response = await request(app).post('/api/auth/logout');
    expect(response.status).toBe(204);
  });
});

describe('POST /api/seed (main admin)', () => {
  it('creates the main admin, lets it log in, and is idempotent', async () => {
    const first = await runSeed();
    expect(first.adminEmail).toBe(TEST_ADMIN_EMAIL);
    expect(first.genres).toBe(8);
    expect(first.halls).toBe(3);
    expect(first.movies).toBe(8);
    expect(first.showtimesInserted).toBeGreaterThan(0);

    const second = await runSeed();
    expect(second.showtimesInserted).toBe(0);
    expect(second.showtimesAlreadyPresent).toBe(true);

    const users = await query<{ count: number; admins: number }>(
      `SELECT count(*)::int AS count, count(*) FILTER (WHERE role = 'ADMIN' AND is_main_admin)::int AS admins FROM users`,
    );
    expect(users.rows[0]).toEqual({ count: 1, admins: 1 });

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASSWORD });
    expect(login.status).toBe(200);
    const data = login.body.data as SignupResult;
    expect(data.user.role).toBe('ADMIN');
    expect(data.user.isMainAdmin).toBe(true);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${data.token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.isMainAdmin).toBe(true);
  });

  it('fails with a clear message when the seed admin env vars are missing', async () => {
    process.env.SEED_ADMIN_PASSWORD = '';
    const { resetConfigForTests } = await import('../src/config.js');
    resetConfigForTests();
    try {
      await expect(runSeed()).rejects.toThrow(/SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD/);
    } finally {
      process.env.SEED_ADMIN_PASSWORD = 'Test-Admin-Password-1';
      resetConfigForTests();
    }
  });
});

describe('API basics', () => {
  it('serves the health check with security headers', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { status: 'ok', database: 'up' } });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBeTruthy();
    expect(response.headers['content-security-policy']).toBeTruthy();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('returns a JSON 404 for unknown routes and sends rate limit headers', async () => {
    const response = await request(app).get('/api/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body.error).toBe('NOT_FOUND');
    expect(response.headers['ratelimit']).toBeTruthy();
  });

  it('sends CORS headers for the configured frontend origin', async () => {
    const response = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
});
