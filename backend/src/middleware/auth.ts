import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ApiError } from '../errors.js';
import { verifyToken } from '../auth/tokens.js';
import { findUserById, type UserRow } from '../auth/userRepo.js';

function readBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token, ...rest] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token || rest.length > 0) {
    return null;
  }
  return token;
}

/** Load the user for a token and refuse banned or removed accounts. */
async function userFromToken(token: string): Promise<UserRow> {
  const userId = verifyToken(token);
  if (!userId) {
    throw ApiError.unauthorized('Your session is invalid or has expired. Please sign in again.');
  }
  const user = await findUserById(userId);
  if (!user) {
    throw ApiError.unauthorized('Your session is invalid or has expired. Please sign in again.');
  }
  assertAccountCanAct(user);
  return user;
}

/** Throw the right 403 when an account is removed or banned. */
export function assertAccountCanAct(user: UserRow): void {
  if (user.removed) {
    throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Contact an admin.');
  }
  if (user.banned) {
    throw new ApiError(403, 'ACCOUNT_BANNED', 'This account has been banned. Contact an admin.');
  }
}

/**
 * Require a valid JWT. The user is read from the database on every request,
 * so role changes, bans and removals apply immediately.
 */
export const authenticate: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const token = readBearerToken(req);
  if (!token) {
    throw ApiError.unauthorized('You need to sign in to continue.');
  }
  req.user = await userFromToken(token);
  next();
};

/**
 * Attach req.user when a valid, active token is present. Otherwise continue as
 * an anonymous visitor (used by routes like the seat map that work for both).
 */
export const optionalAuth: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const token = readBearerToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    req.user = await userFromToken(token);
  } catch {
    // Ignore bad tokens here; protected routes use `authenticate` instead.
  }
  next();
};

/** Require an admin. Use after `authenticate`. */
export const requireAdmin: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  if (!req.user) {
    throw ApiError.unauthorized('You need to sign in to continue.');
  }
  if (req.user.role !== 'ADMIN') {
    throw ApiError.forbidden('Admin access is required.');
  }
  next();
};
