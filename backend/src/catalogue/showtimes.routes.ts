import { Router } from 'express';
import { ApiError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { isUuid } from './domain.js';
import * as repo from './catalogue.repo.js';
import { getSeatMap } from '../reservations/reservation.repo.js';

/** Public showtime reads: mounted at /api/showtimes. */
export function createShowtimesRouter(): Router {
  const router = Router();

  router.get('/:id', async (req, res) => {
    const id = req.params.id;
    const showtime = isUuid(id) ? await repo.findShowtimeDetail(id) : null;
    if (!showtime) throw ApiError.notFound('That showtime was not found.');
    res.json({ data: showtime });
  });

  // Works signed in or anonymous; a valid token turns the user's own seats into MINE.
  router.get('/:id/seats', optionalAuth, async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!isUuid(id)) throw ApiError.notFound('That showtime was not found.');
    res.json({ data: await getSeatMap(id, req.user?.id ?? null) });
  });

  return router;
}
