import type pg from 'pg';
import { query, withTransaction } from '../db.js';
import { ApiError } from '../errors.js';
import { isUuid } from '../catalogue/domain.js';
import type { PublicUser, UserRole, UserRow } from '../auth/userRepo.js';

export interface AdminUserView extends PublicUser {
  reservationCount: number;
}

interface UserDbRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  banned: boolean;
  removed: boolean;
  is_main_admin: boolean;
  created_at: Date;
}

const USER_COLUMNS = 'id, name, email, role, banned, removed, is_main_admin, created_at';

function toPublicUser(row: UserDbRow): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    banned: row.banned,
    removed: row.removed,
    isMainAdmin: row.is_main_admin,
    createdAt: row.created_at.toISOString(),
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/**
 * All accounts, main admin first, then admins, then users by name.
 * `search` matches part of the name or email (case-insensitive).
 */
export async function listUsers(search: string | null): Promise<AdminUserView[]> {
  const pattern = search ? `%${escapeLike(search)}%` : null;
  const result = await query<UserDbRow & { reservation_count: number }>(
    `SELECT ${USER_COLUMNS
      .split(', ')
      .map((column) => `u.${column}`)
      .join(', ')},
       (SELECT count(*)::int FROM reservations r
         WHERE r.user_id = u.id AND r.status = 'CONFIRMED') AS reservation_count
     FROM users u
     WHERE $1::text IS NULL
        OR u.name ILIKE $1 ESCAPE '\\'
        OR u.email ILIKE $1 ESCAPE '\\'
     ORDER BY u.is_main_admin DESC, (u.role = 'ADMIN') DESC, lower(u.name) ASC, u.email ASC`,
    [pattern],
  );
  return result.rows.map((row) => ({
    ...toPublicUser(row),
    reservationCount: row.reservation_count,
  }));
}

async function lockUser(client: pg.PoolClient, targetId: string): Promise<UserDbRow> {
  if (!isUuid(targetId)) throw ApiError.notFound('That account was not found.');
  const result = await client.query<UserDbRow>(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
    [targetId],
  );
  const row = result.rows[0];
  if (!row) throw ApiError.notFound('That account was not found.');
  return row;
}

async function updateUser(
  client: pg.PoolClient,
  id: string,
  sql: string,
): Promise<PublicUser> {
  const result = await client.query<UserDbRow>(
    `UPDATE users SET ${sql}, updated_at = now() WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [id],
  );
  return toPublicUser(result.rows[0]!);
}

/**
 * Rules shared by demote, ban, unban and remove:
 * nobody touches their own account, the main admin, or a removed account,
 * and only the main admin manages other admins.
 */
function assertManageable(actor: UserRow, target: UserDbRow, adminOnlyMessage: string): void {
  if (target.id === actor.id) {
    throw ApiError.forbidden('You cannot do that to your own account.');
  }
  if (target.is_main_admin) {
    throw ApiError.forbidden('The main admin cannot be banned, removed or demoted.');
  }
  if (target.removed) {
    throw ApiError.conflict('CONFLICT', 'That account has been removed.');
  }
  if (target.role === 'ADMIN' && !actor.isMainAdmin) {
    throw ApiError.forbidden(adminOnlyMessage);
  }
}

/** Any admin can promote a regular user who is not banned or removed. */
export async function promoteUser(targetId: string): Promise<PublicUser> {
  return withTransaction(async (client) => {
    const target = await lockUser(client, targetId);
    if (target.role === 'ADMIN') {
      throw ApiError.conflict('CONFLICT', 'That account is already an admin.');
    }
    if (target.banned || target.removed) {
      throw ApiError.conflict('CONFLICT', 'Unban that account before promoting it.');
    }
    return updateUser(client, target.id, "role = 'ADMIN'");
  });
}

/** Only the main admin can withdraw admin access. */
export async function demoteUser(actor: UserRow, targetId: string): Promise<PublicUser> {
  return withTransaction(async (client) => {
    const target = await lockUser(client, targetId);
    assertManageable(actor, target, 'Only the main admin can withdraw admin access.');
    if (target.role !== 'ADMIN') {
      throw ApiError.conflict('CONFLICT', 'That account is not an admin.');
    }
    return updateUser(client, target.id, "role = 'USER'");
  });
}

export async function banUser(actor: UserRow, targetId: string): Promise<PublicUser> {
  return withTransaction(async (client) => {
    const target = await lockUser(client, targetId);
    assertManageable(actor, target, 'Only the main admin can ban another admin.');
    if (target.banned) {
      throw ApiError.conflict('CONFLICT', 'That account is already banned.');
    }
    return updateUser(client, target.id, 'banned = true');
  });
}

export async function unbanUser(actor: UserRow, targetId: string): Promise<PublicUser> {
  return withTransaction(async (client) => {
    const target = await lockUser(client, targetId);
    assertManageable(actor, target, 'Only the main admin can unban another admin.');
    if (!target.banned) {
      throw ApiError.conflict('CONFLICT', 'That account is not banned.');
    }
    return updateUser(client, target.id, 'banned = false');
  });
}

/**
 * Remove an account: it is disabled (removed + banned) and its upcoming
 * reservations are cancelled and their seats freed. Past reservations and
 * the account row stay for reports.
 */
export async function removeUser(actor: UserRow, targetId: string): Promise<void> {
  await withTransaction(async (client) => {
    const target = await lockUser(client, targetId);
    assertManageable(actor, target, 'Only the main admin can remove another admin.');

    await client.query(
      'UPDATE users SET removed = true, banned = true, updated_at = now() WHERE id = $1',
      [target.id],
    );

    await client.query(
      `WITH upcoming AS (
         SELECT r.id
         FROM reservations r
         JOIN showtimes s ON s.id = r.showtime_id
         WHERE r.user_id = $1 AND r.status = 'CONFIRMED' AND s.starts_at > LOCALTIMESTAMP
         FOR UPDATE OF r
       ), cancelled AS (
         UPDATE reservations SET status = 'CANCELLED', cancelled_at = now()
         WHERE id IN (SELECT id FROM upcoming)
         RETURNING id
       )
       UPDATE reservation_seats SET released_at = now()
       WHERE reservation_id IN (SELECT id FROM cancelled) AND released_at IS NULL`,
      [target.id],
    );
  });
}
