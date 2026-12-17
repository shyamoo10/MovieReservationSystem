import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors.js';
import { parseInput } from '../middleware/validate.js';
import { isUuid, isValidCalendarDate } from './domain.js';
import * as repo from './catalogue.repo.js';

const currentYear = new Date().getFullYear();

/* ---------- validation schemas ---------- */

const titleField = z
  .string({ error: 'A title is required.' })
  .trim()
  .min(1, 'A title is required.')
  .max(120, 'Keep the title under 120 characters.');

const descriptionField = z
  .string({ error: 'A short description is required.' })
  .trim()
  .min(1, 'A short description is required.')
  .max(2000, 'Keep the description under 2000 characters.');

const genreField = z
  .string({ error: 'Pick one of the genres.' })
  .trim()
  .min(1, 'Pick one of the genres.');

const posterUrlField = z
  .union([z.string(), z.null()], { error: 'Enter a valid poster URL or leave it empty.' })
  .optional()
  .transform((value) => (value ?? '').trim())
  .refine((value) => value === '' || /^(https?:\/\/|\/)/.test(value), {
    message: 'Use an http(s) URL or a path that starts with /.',
  })
  .refine((value) => value.length <= 500, { message: 'Keep the poster URL under 500 characters.' })
  .transform((value) => (value === '' ? null : value));

const movieSchema = z
  .object({
    title: titleField,
    description: descriptionField,
    genre: genreField,
    posterUrl: posterUrlField,
    durationMinutes: z
      .number({ error: 'Runtime must be a whole number from 30 to 400 minutes.' })
      .int('Runtime must be a whole number from 30 to 400 minutes.')
      .min(30, 'Runtime must be a whole number from 30 to 400 minutes.')
      .max(400, 'Runtime must be a whole number from 30 to 400 minutes.'),
    rating: z
      .number({ error: 'Rating must be between 0 and 10.' })
      .min(0, 'Rating must be between 0 and 10.')
      .max(10, 'Rating must be between 0 and 10.')
      .transform((value) => Math.round(value * 10) / 10),
    releaseYear: z
      .number({ error: `Release year must be between 1888 and ${currentYear + 2}.` })
      .int(`Release year must be between 1888 and ${currentYear + 2}.`)
      .min(1888, `Release year must be between 1888 and ${currentYear + 2}.`)
      .max(currentYear + 2, `Release year must be between 1888 and ${currentYear + 2}.`),
  })
  .strict();

const showtimeSchema = z
  .object({
    movieId: z
      .string({ error: 'Pick a movie.' })
      .trim()
      .refine(isUuid, 'Pick a movie.'),
    hallId: z
      .string({ error: 'Pick a hall.' })
      .trim()
      .refine(isUuid, 'Pick a hall.'),
    date: z
      .string({ error: 'Pick a date.' })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a valid date (YYYY-MM-DD).')
      .refine(isValidCalendarDate, 'Pick a valid date.'),
    startTime: z
      .string({ error: 'Pick a start time.' })
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Start time must be in HH:MM format (24-hour).'),
    // Optional: the frontend form sends only movieId, hallId, date and startTime.
    price: z
      .number({ error: 'Price must be a number from 0 to 1000.' })
      .min(0, 'Price must be a number from 0 to 1000.')
      .max(1000, 'Price must be a number from 0 to 1000.')
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    seatsTotal: z
      .number({ error: 'Seats total must be a whole number.' })
      .int('Seats total must be a whole number.')
      .min(1, 'Seats total must be a whole number.')
      .max(1000, 'Seats total must be a whole number.')
      .nullable()
      .optional()
      .transform((value) => value ?? null),
  })
  .strict();

function requireUuidOr404(value: string, message: string): string {
  if (!isUuid(value)) throw ApiError.notFound(message);
  return value;
}

/** Admin catalogue routes. Mounted at /api/admin behind authenticate + requireAdmin. */
export function createAdminCatalogueRouter(): Router {
  const router = Router();

  router.get('/halls', async (_req, res) => {
    res.json({ data: await repo.listHalls() });
  });

  /* ---------- movies ---------- */

  router.get('/movies', async (_req, res) => {
    res.json({ data: await repo.listAdminMovies() });
  });

  router.post('/movies', async (req, res) => {
    const input = parseInput(movieSchema, req.body);
    res.status(201).json({ data: await repo.createMovie(input) });
  });

  router.put('/movies/:id', async (req, res) => {
    const id = requireUuidOr404(req.params.id, 'That movie was not found.');
    const input = parseInput(movieSchema, req.body);
    res.json({ data: await repo.updateMovie(id, input) });
  });

  router.delete('/movies/:id', async (req, res) => {
    const id = requireUuidOr404(req.params.id, 'That movie was not found.');
    await repo.deleteMovie(id);
    res.status(204).end();
  });

  /* ---------- showtimes ---------- */

  router.get('/showtimes', async (_req, res) => {
    res.json({ data: await repo.listAdminShowtimes() });
  });

  router.post('/showtimes', async (req, res) => {
    const input = parseInput(showtimeSchema, req.body);
    res.status(201).json({ data: await repo.createShowtime(input) });
  });

  router.put('/showtimes/:id', async (req, res) => {
    const id = requireUuidOr404(req.params.id, 'That showtime was not found.');
    const input = parseInput(showtimeSchema, req.body);
    res.json({ data: await repo.updateShowtime(id, input) });
  });

  router.delete('/showtimes/:id', async (req, res) => {
    const id = requireUuidOr404(req.params.id, 'That showtime was not found.');
    await repo.deleteShowtime(id);
    res.status(204).end();
  });

  return router;
}
