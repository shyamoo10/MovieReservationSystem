import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors.js';
import { isUniqueViolation } from '../db.js';
import { parseInput } from '../middleware/validate.js';
import { authenticate, assertAccountCanAct } from '../middleware/auth.js';
import { createLoginLimiter } from '../middleware/rateLimit.js';
import { hashPassword, verifyPassword, verifyAgainstDummyHash } from './password.js';
import { signToken } from './tokens.js';
import {
  createUser,
  findUserByEmail,
  toPublicUser,
} from './userRepo.js';

const emailField = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.'));

const passwordField = z
  .string({ error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be at most 72 characters.');

const signupSchema = z
  .object({
    name: z
      .string({ error: 'Name is required.' })
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(80, 'Name must be at most 80 characters.'),
    email: emailField,
    password: passwordField,
  })
  .strict();

const loginSchema = z
  .object({
    email: emailField,
    password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200),
  })
  .strict();

export function createAuthRouter(): Router {
  const router = Router();
  const loginLimiter = createLoginLimiter();

  router.post('/signup', async (req, res) => {
    const body = parseInput(signupSchema, req.body);

    const existing = await findUserByEmail(body.email);
    if (existing) {
      throw ApiError.conflict('EMAIL_TAKEN', 'An account with this email already exists.');
    }

    const passwordHash = await hashPassword(body.password);

    let user;
    try {
      user = await createUser({
        name: body.name,
        email: body.email,
        passwordHash,
      });
    } catch (error) {
      if (isUniqueViolation(error, 'users_email_key')) {
        throw ApiError.conflict('EMAIL_TAKEN', 'An account with this email already exists.');
      }
      throw error;
    }

    res.status(201).json({
      data: {
        token: signToken(user.id),
        user: toPublicUser(user),
      },
    });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const body = parseInput(loginSchema, req.body);

    const user = await findUserByEmail(body.email);
    const passwordOk = user
      ? await verifyPassword(body.password, user.passwordHash)
      : await verifyAgainstDummyHash(body.password);

    // Same message for unknown email and wrong password.
    if (!user || !passwordOk) {
      throw ApiError.unauthorized('Email or password is incorrect.');
    }

    assertAccountCanAct(user);

    res.json({
      data: {
        token: signToken(user.id),
        user: toPublicUser(user),
      },
    });
  });

  router.post('/logout', (_req, res) => {
    // JWTs are stateless: logout is the client dropping its token.
    res.status(204).end();
  });

  router.get('/me', authenticate, (req, res) => {
    res.json({ data: toPublicUser(req.user!) });
  });

  // Users the app does not know get a clear 404 instead of HTML.
  router.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found.' });
  });

  return router;
}
