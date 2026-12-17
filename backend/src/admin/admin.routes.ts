import { Router } from 'express';
import { z } from 'zod';
import { ApiError, type FieldErrors } from '../errors.js';
import { parseInput } from '../middleware/validate.js';
import { currentBusinessDate } from '../catalogue/catalogue.repo.js';
import { isUuid, isValidCalendarDate } from '../catalogue/domain.js';
import * as reportsRepo from './adminReports.repo.js';
import * as usersRepo from './adminUsers.repo.js';

/** Reports cover the last 30 days (today included) when no dates are given. */
const DEFAULT_REPORT_DAYS = 30;

function queryText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0].trim();
  return '';
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const value = new Date(Date.UTC(year!, month! - 1, day! + days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
}

function throwIfInvalid(fields: FieldErrors): void {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const message = keys.length === 1 ? fields[keys[0]!]! : 'Check the highlighted fields.';
  throw ApiError.validation(fields, message);
}

function requireUuidOr404(value: string): string {
  if (!isUuid(value)) throw ApiError.notFound('That account was not found.');
  return value;
}

const roleSchema = z
  .object({
    role: z.enum(['ADMIN', 'USER'], { error: 'Role must be ADMIN or USER.' }),
  })
  .strict();

/** Admin reports, reservations and user management. Mounted at /api/admin. */
export function createAdminRouter(): Router {
  const router = Router();

  /* ---------- reports ---------- */

  router.get('/reports', async (req, res) => {
    const today = await currentBusinessDate();
    const rawFrom = queryText(req.query.from);
    const rawTo = queryText(req.query.to);
    const movieId = queryText(req.query.movieId);
    const userId = queryText(req.query.userId);

    const fields: FieldErrors = {};
    const toIsValid = rawTo === '' || isValidCalendarDate(rawTo);
    const to = rawTo === '' || !toIsValid ? today : rawTo;
    const from = rawFrom === '' ? addDays(to, -(DEFAULT_REPORT_DAYS - 1)) : rawFrom;

    if (rawFrom !== '' && !isValidCalendarDate(rawFrom)) {
      fields.from = 'Pick a valid start date (YYYY-MM-DD).';
    }
    if (!toIsValid) {
      fields.to = 'Pick a valid end date (YYYY-MM-DD).';
    }
    if (!fields.from && !fields.to && from > to) {
      fields.from = 'The start date must be on or before the end date.';
    }
    if (movieId !== '' && !isUuid(movieId)) {
      fields.movieId = 'Pick a valid movie.';
    }
    if (userId !== '' && !isUuid(userId)) {
      fields.userId = 'Pick a valid user.';
    }
    throwIfInvalid(fields);

    const report = await reportsRepo.getReport({
      from,
      to,
      movieId: movieId === '' ? null : movieId,
      userId: userId === '' ? null : userId,
    });
    res.json({ data: report });
  });

  /* ---------- all reservations ---------- */

  router.get('/reservations', async (req, res) => {
    const date = queryText(req.query.date);
    const movieId = queryText(req.query.movieId);
    const userId = queryText(req.query.userId);

    const fields: FieldErrors = {};
    if (date !== '' && !isValidCalendarDate(date)) {
      fields.date = 'Pick a valid date (YYYY-MM-DD).';
    }
    if (movieId !== '' && !isUuid(movieId)) {
      fields.movieId = 'Pick a valid movie.';
    }
    if (userId !== '' && !isUuid(userId)) {
      fields.userId = 'Pick a valid user.';
    }
    throwIfInvalid(fields);

    const rows = await reportsRepo.listAllReservations({
      date: date === '' ? null : date,
      movieId: movieId === '' ? null : movieId,
      userId: userId === '' ? null : userId,
    });
    res.json({ data: rows });
  });

  /* ---------- users ---------- */

  router.get('/users', async (req, res) => {
    const search = queryText(req.query.q);
    res.json({ data: await usersRepo.listUsers(search === '' ? null : search) });
  });

  router.patch('/users/:id/role', async (req, res) => {
    const id = requireUuidOr404(typeof req.params.id === 'string' ? req.params.id : '');
    const input = parseInput(roleSchema, req.body);
    const user = req.user!;
    const updated =
      input.role === 'ADMIN'
        ? await usersRepo.promoteUser(id)
        : await usersRepo.demoteUser(user, id);
    res.json({ data: updated });
  });

  router.post('/users/:id/ban', async (req, res) => {
    const id = requireUuidOr404(typeof req.params.id === 'string' ? req.params.id : '');
    res.json({ data: await usersRepo.banUser(req.user!, id) });
  });

  router.delete('/users/:id/ban', async (req, res) => {
    const id = requireUuidOr404(typeof req.params.id === 'string' ? req.params.id : '');
    res.json({ data: await usersRepo.unbanUser(req.user!, id) });
  });

  router.delete('/users/:id', async (req, res) => {
    const id = requireUuidOr404(typeof req.params.id === 'string' ? req.params.id : '');
    await usersRepo.removeUser(req.user!, id);
    res.status(204).end();
  });

  return router;
}
