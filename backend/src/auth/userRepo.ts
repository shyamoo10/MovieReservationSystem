import { query } from '../db.js';

export type UserRole = 'USER' | 'ADMIN';

/** A user as stored in the database (camelCase). */
export interface UserRow {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  banned: boolean;
  removed: boolean;
  isMainAdmin: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** The user shape that leaves the API. Never includes the password hash. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  banned: boolean;
  removed: boolean;
  isMainAdmin: boolean;
  createdAt: string;
}

interface DbUserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  banned: boolean;
  removed: boolean;
  is_main_admin: boolean;
  created_at: Date;
  updated_at: Date;
}

const USER_COLUMNS =
  'id, name, email, password_hash, role, banned, removed, is_main_admin, created_at, updated_at';

function mapUser(row: DbUserRow): UserRow {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    banned: row.banned,
    removed: row.removed,
    isMainAdmin: row.is_main_admin,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicUser(user: UserRow): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    banned: user.banned,
    removed: user.removed,
    isMainAdmin: user.isMainAdmin,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const result = await query<DbUserRow>(
    `SELECT ${USER_COLUMNS} FROM users WHERE email = $1`,
    [email],
  );
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function findUserById(id: string): Promise<UserRow | null> {
  const result = await query<DbUserRow>(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
    [id],
  );
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export interface NewUser {
  name: string;
  email: string;
  passwordHash: string;
}

export async function createUser(input: NewUser): Promise<UserRow> {
  const result = await query<DbUserRow>(
    `INSERT INTO users (name, email, password_hash)
     VALUES ($1, $2, $3)
     RETURNING ${USER_COLUMNS}`,
    [input.name, input.email, input.passwordHash],
  );
  return mapUser(result.rows[0]!);
}
