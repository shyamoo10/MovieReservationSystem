import { rateLimit, ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { getConfig } from '../config.js';

/**
 * Login limiter: counts attempts per IP address and email together, so one
 * attacker cannot lock every account from one IP and one account cannot be
 * hammered from one IP without hitting the limit.
 */
export function createLoginLimiter(): RateLimitRequestHandler {
  const config = getConfig();
  return rateLimit({
    windowMs: config.loginRateLimitWindowMs,
    limit: config.loginRateLimitMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip ?? 'unknown');
      const body = req.body as { email?: unknown } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      return `${ip}:${email}`;
    },
    handler: (_req, res) => {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Too many login attempts. Wait a few minutes and try again.',
      });
    },
  });
}

/** General limiter for all /api routes (except the health check). */
export function createApiLimiter(): RateLimitRequestHandler {
  const config = getConfig();
  return rateLimit({
    windowMs: config.apiRateLimitWindowMs,
    limit: config.apiRateLimitMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Too many requests. Please slow down and try again shortly.',
      });
    },
  });
}
