import { query } from '../../src/db.js';
import { signToken } from '../../src/auth/tokens.js';
import { hashPassword } from '../../src/auth/password.js';
import { TEST_ADMIN_EMAIL } from './env.js';

let counter = 0;

function nextEmail(prefix: string): string {
  counter += 1;
  return `${prefix}.${counter}@example.com`;
}

export interface TestAccount {
  id: string;
  email: string;
  password: string;
  token: string;
}

/** Insert an account directly and return a signed token (no login rate limit). */
export async function createAccount(role: 'USER' | 'ADMIN' = 'USER'): Promise<TestAccount> {
  const email = nextEmail(role.toLowerCase());
  const password = 'correct-horse-9';
  const passwordHash = await hashPassword(password);
  const result = await query<{ id: string }>(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [role === 'ADMIN' ? 'Test Admin' : 'Test User', email, passwordHash, role],
  );
  const id = result.rows[0]!.id;
  return { id, email, password, token: signToken(id) };
}

/** Token for the seeded main admin. Call runSeed() first. */
export async function seededAdminToken(): Promise<TestAccount> {
  const result = await query<{ id: string; email: string }>(
    'SELECT id, email FROM users WHERE email = $1',
    [TEST_ADMIN_EMAIL],
  );
  const user = result.rows[0];
  if (!user) throw new Error('Seed the database before asking for the admin token.');
  return { id: user.id, email: user.email, password: '', token: signToken(user.id) };
}

/** Local calendar date `days` from today as YYYY-MM-DD. */
export function localDateOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
