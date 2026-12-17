export type FieldErrors = Record<string, string>;

/**
 * An error that maps directly to an HTTP response:
 * { "error": code, "message": message, ...extra }
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }

  static validation(
    fields: FieldErrors,
    message = 'Check the highlighted fields.',
  ): ApiError {
    return new ApiError(400, 'VALIDATION', message, { fields });
  }

  static unauthorized(message = 'You need to sign in to continue.'): ApiError {
    return new ApiError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'You do not have permission to do that.'): ApiError {
    return new ApiError(403, 'FORBIDDEN', message);
  }

  static notFound(message = 'The requested resource was not found.'): ApiError {
    return new ApiError(404, 'NOT_FOUND', message);
  }

  static conflict(
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ): ApiError {
    return new ApiError(409, code, message, extra);
  }
}
