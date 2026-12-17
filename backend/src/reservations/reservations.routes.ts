import { Router } from 'express';
import { ApiError, type FieldErrors } from '../errors.js';
import { authenticate } from '../middleware/auth.js';
import { isUuid } from '../catalogue/domain.js';
import { MAX_SEATS_PER_BOOKING } from './domain.js';
import * as repo from './reservation.repo.js';

const SEAT_LABEL_PATTERN = /^[A-Z]+\d+$/;

/**
 * Parse POST /api/reservations input. Seat labels are trimmed, upper-cased
 * and de-duplicated so "b4", " B4 " and "B4" mean the same seat.
 */
function parseBookingInput(raw: unknown): { showtimeId: string; seats: string[] } {
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const fields: FieldErrors = {};
  let seatsFieldMessage: string | null = null;

  const showtimeId = typeof body.showtimeId === 'string' ? body.showtimeId.trim() : '';
  if (!isUuid(showtimeId)) fields.showtimeId = 'Pick a showtime.';

  let seats: string[] = [];
  const rawSeats = body.seats;
  if (!Array.isArray(rawSeats) || rawSeats.length === 0) {
    fields.seats = 'Pick at least one seat.';
  } else if (rawSeats.some((seat) => typeof seat !== 'string')) {
    fields.seats = 'Those seats are not in this hall.';
  } else {
    seats = [...new Set((rawSeats as string[]).map((seat) => seat.trim().toUpperCase()))];
    if (seats.some((seat) => !SEAT_LABEL_PATTERN.test(seat))) {
      fields.seats = 'Those seats are not in this hall.';
    } else if (seats.length > MAX_SEATS_PER_BOOKING) {
      fields.seats = `Reserve at most ${MAX_SEATS_PER_BOOKING} seats at once.`;
      seatsFieldMessage = `You can reserve at most ${MAX_SEATS_PER_BOOKING} seats at once.`;
    }
  }

  const fieldNames = Object.keys(fields);
  if (fieldNames.length > 0) {
    let message = 'Check the highlighted fields.';
    if (fieldNames.length === 1) {
      message =
        fieldNames[0] === 'seats' && seatsFieldMessage
          ? seatsFieldMessage
          : fields[fieldNames[0]!]!;
    }
    throw ApiError.validation(fields, message);
  }
  return { showtimeId, seats };
}

/** Reservations of the signed-in user: mounted at /api/reservations. */
export function createReservationsRouter(): Router {
  const router = Router();

  router.post('/', authenticate, async (req, res) => {
    const input = parseBookingInput(req.body);
    const reservation = await repo.createReservation(req.user!.id, input.showtimeId, input.seats);
    res.status(201).json({ data: reservation });
  });

  router.get('/mine', authenticate, async (req, res) => {
    res.json({ data: await repo.listMyReservations(req.user!.id) });
  });

  router.delete('/:id', authenticate, async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!isUuid(id)) throw ApiError.notFound('That reservation was not found.');
    await repo.cancelReservation(req.user!.id, id);
    res.status(204).end();
  });

  return router;
}
