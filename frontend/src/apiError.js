// Shared error type for every API call (real or mock).
// Kept in its own module so src/data/mockStore.js can throw it too.

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
