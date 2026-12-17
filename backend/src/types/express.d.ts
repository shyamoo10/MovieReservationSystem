import type { UserRow } from '../auth/userRepo.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by authenticate / optionalAuth when a valid token is present. */
      user?: UserRow;
    }
  }
}

export {};
