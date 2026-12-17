import type { ErrorRequestHandler, Request, Response } from 'express';
import { ApiError } from '../errors.js';
import { isUniqueViolation } from '../db.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `No route matches ${req.method} ${req.path}.`,
  });
}

interface BodyParserError {
  type?: string;
  status?: number;
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    res.status(error.status).json({ error: error.code, message: error.message, ...error.extra });
    return;
  }

  const parserError = error as BodyParserError | null;
  if (parserError?.type === 'entity.parse.failed') {
    res.status(400).json({
      error: 'VALIDATION',
      message: 'The request body must be valid JSON.',
    });
    return;
  }
  if (parserError?.type === 'entity.too.large') {
    res.status(413).json({
      error: 'PAYLOAD_TOO_LARGE',
      message: 'The request body is too large.',
    });
    return;
  }

  // Last line of defence: a unique violation that a handler did not catch.
  if (isUniqueViolation(error)) {
    res.status(409).json({
      error: 'CONFLICT',
      message: 'That record already exists.',
    });
    return;
  }

  console.error('[error]', error);
  res.status(500).json({
    error: 'INTERNAL',
    message: 'Something went wrong on the server.',
  });
};
