import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors.js';
import { parseInput } from '../middleware/validate.js';
import { isUuid, isValidCalendarDate } from './domain.js';
import * as repo from './catalogue.repo.js';

const dateField = z
  .string({ error: 'Date must be in YYYY-MM-DD format.' })
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')
  .refine(isValidCalendarDate, 'Date must be a real calendar date.');

const moviesQuerySchema = z.object({
  date: dateField.optional(),
  genre: z.string().trim().max(40, 'Genre name is too long.').optional(),
});

const movieShowtimesQuerySchema = z.object({
  date: dateField.optional(),
});

/** Public reads: /api/dates, /api/genres, /api/movies, /api/movies/:id, /api/movies/:id/showtimes */
export function createCatalogueRouter(): Router {
  const router = Router();

  router.get('/dates', async (_req, res) => {
    res.json({ data: await repo.listDates() });
  });

  router.get('/genres', async (_req, res) => {
    res.json({ data: await repo.listGenres() });
  });

  router.get('/movies', async (req, res) => {
    const params = parseInput(moviesQuerySchema, req.query);
    const date = params.date ?? (await repo.currentBusinessDate());
    const genre = !params.genre || params.genre === 'All' ? null : params.genre;
    res.json({ data: await repo.listMoviesWithShowtimes(date, genre) });
  });

  router.get('/movies/:id', async (req, res) => {
    const id = req.params.id;
    const movie = isUuid(id) ? await repo.findMovieById(id) : null;
    if (!movie) throw ApiError.notFound('That movie was not found.');
    res.json({ data: movie });
  });

  router.get('/movies/:id/showtimes', async (req, res) => {
    const id = req.params.id;
    const movie = isUuid(id) ? await repo.findMovieById(id) : null;
    if (!movie) throw ApiError.notFound('That movie was not found.');

    const params = parseInput(movieShowtimesQuerySchema, req.query);
    res.json({ data: await repo.listShowtimesForMovie(id, params.date ?? null) });
  });

  return router;
}
