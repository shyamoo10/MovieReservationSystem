import { isUniqueViolation, query, withTransaction } from '../db.js';
import { ApiError } from '../errors.js';
import { compareSeatLabels, seatLabelsFor, seatRows } from './domain.js';

/* ---------- view types (the shapes the API returns) ---------- */

export type SeatStatus = 'AVAILABLE' | 'BOOKED' | 'MINE';

export interface SeatView {
  label: string;
  status: SeatStatus;
}

export interface SeatMapView {
  showtimeId: string;
  movieId: string;
  rows: string[];
  seatsPerRow: number;
  price: number;
  seats: SeatView[];
}

export type ReservationStatus = 'CONFIRMED' | 'CANCELLED' | 'PAST';

export interface ReservationView {
  id: string;
  showtimeId: string;
  movieId: string;
  movieTitle: string;
  posterUrl: string | null;
  posterColors: string[];
  date: string;
  startTime: string;
  hallName: string;
  seats: string[];
  totalPrice: number;
  status: ReservationStatus;
  createdAt: string;
}

/* ---------- rows and mappers ---------- */

interface ShowtimeSeatInfoRow {
  id: string;
  movie_id: string;
  rows_count: number;
  seats_per_row: number;
  price: number;
}

interface ReservationRow {
  id: string;
  showtime_id: string;
  movie_id: string;
  movie_title: string;
  poster_url: string | null;
  date: string;
  start_time: string;
  hall_name: string;
  seats: string[];
  total_price: number;
  stored_status: 'CONFIRMED' | 'CANCELLED';
  is_past: boolean;
  created_at: Date;
}

const RESERVATION_SELECT = `
  SELECT
    r.id,
    r.showtime_id,
    s.movie_id,
    m.title AS movie_title,
    m.poster_url,
    to_char(s.starts_at, 'YYYY-MM-DD') AS date,
    to_char(s.starts_at, 'HH24:MI') AS start_time,
    h.name AS hall_name,
    COALESCE(
      (SELECT array_agg(rs.seat_label) FROM reservation_seats rs WHERE rs.reservation_id = r.id),
      '{}'
    ) AS seats,
    r.total_price,
    r.status AS stored_status,
    (r.status = 'CONFIRMED' AND s.starts_at <= LOCALTIMESTAMP) AS is_past,
    r.created_at
  FROM reservations r
  JOIN showtimes s ON s.id = r.showtime_id
  JOIN movies m ON m.id = s.movie_id
  JOIN halls h ON h.id = s.hall_id
`;

function mapReservation(row: ReservationRow): ReservationView {
  // The database only stores CONFIRMED / CANCELLED. A confirmed booking whose
  // showtime has started is reported as PAST so the UI can group it.
  const status: ReservationStatus =
    row.stored_status === 'CANCELLED' ? 'CANCELLED' : row.is_past ? 'PAST' : 'CONFIRMED';
  return {
    id: row.id,
    showtimeId: row.showtime_id,
    movieId: row.movie_id,
    movieTitle: row.movie_title,
    posterUrl: row.poster_url,
    posterColors: [],
    date: row.date,
    startTime: row.start_time,
    hallName: row.hall_name,
    seats: [...row.seats].sort(compareSeatLabels),
    totalPrice: Number(row.total_price),
    status,
    createdAt: row.created_at.toISOString(),
  };
}

/* ---------- seat map ---------- */

async function findSeatInfo(showtimeId: string): Promise<ShowtimeSeatInfoRow | null> {
  const result = await query<ShowtimeSeatInfoRow>(
    `SELECT s.id, s.movie_id, h.rows_count, h.seats_per_row, s.price
     FROM showtimes s
     JOIN halls h ON h.id = s.hall_id
     JOIN movies m ON m.id = s.movie_id
     WHERE s.id = $1 AND s.deleted_at IS NULL AND m.deleted_at IS NULL`,
    [showtimeId],
  );
  return result.rows[0] ?? null;
}

/** Seat map for one showtime. `userId` marks that user's seats as MINE. */
export async function getSeatMap(
  showtimeId: string,
  userId: string | null,
): Promise<SeatMapView> {
  const info = await findSeatInfo(showtimeId);
  if (!info) throw ApiError.notFound('That showtime was not found.');

  const taken = await query<{ seat_label: string; user_id: string }>(
    `SELECT rs.seat_label, r.user_id
     FROM reservation_seats rs
     JOIN reservations r ON r.id = rs.reservation_id
     WHERE rs.showtime_id = $1 AND rs.released_at IS NULL`,
    [showtimeId],
  );
  const ownerBySeat = new Map(taken.rows.map((row) => [row.seat_label, row.user_id]));

  const rows = seatRows(info.rows_count);
  const seats = seatLabelsFor(rows, info.seats_per_row).map((label): SeatView => {
    const owner = ownerBySeat.get(label);
    let status: SeatStatus = 'AVAILABLE';
    if (owner !== undefined) {
      status = userId !== null && owner === userId ? 'MINE' : 'BOOKED';
    }
    return { label, status };
  });

  return {
    showtimeId: info.id,
    movieId: info.movie_id,
    rows,
    seatsPerRow: info.seats_per_row,
    price: Number(info.price),
    seats,
  };
}

/* ---------- booking ---------- */

function seatsTakenError(taken: string[]): ApiError {
  const sorted = [...taken].sort(compareSeatLabels);
  const message =
    sorted.length === 1
      ? `Seat ${sorted[0]} was just taken. Pick another seat.`
      : `Seats ${sorted.join(', ')} were just taken. Pick other seats.`;
  return ApiError.conflict('SEATS_TAKEN', message, { takenSeats: sorted });
}

async function activeSeatsAmong(showtimeId: string, seats: string[]): Promise<string[]> {
  const result = await query<{ seat_label: string }>(
    `SELECT seat_label FROM reservation_seats
     WHERE showtime_id = $1 AND released_at IS NULL AND seat_label = ANY($2::text[])`,
    [showtimeId, seats],
  );
  return result.rows.map((row) => row.seat_label);
}

/**
 * Book seats for one showtime.
 *
 * No double booking: the booking runs in a transaction that locks the
 * showtime row (FOR UPDATE), so bookings for one showtime run one at a time.
 * Inside the lock we check which seats are still active, then insert the
 * reservation and its seats. The partial unique index
 * reservation_seats_active_seat_uidx (showtime_id, seat_label)
 * WHERE released_at IS NULL is the hard backstop if two writers ever race.
 */
export async function createReservation(
  userId: string,
  showtimeId: string,
  requestedSeats: string[],
): Promise<ReservationView> {
  const info = await findSeatInfo(showtimeId);
  if (!info) throw ApiError.notFound('That showtime was not found.');

  const allowed = new Set(seatLabelsFor(seatRows(info.rows_count), info.seats_per_row));
  if (requestedSeats.some((label) => !allowed.has(label))) {
    throw ApiError.validation(
      { seats: 'Those seats are not in this hall.' },
      'Those seats are not in this hall.',
    );
  }
  const seats = [...requestedSeats].sort(compareSeatLabels);

  let reservationId: string;
  try {
    reservationId = await withTransaction(async (client) => {
      const showtime = await client.query<{ is_past: boolean }>(
        `SELECT (s.starts_at <= LOCALTIMESTAMP) AS is_past
         FROM showtimes s
         JOIN movies m ON m.id = s.movie_id
         WHERE s.id = $1 AND s.deleted_at IS NULL AND m.deleted_at IS NULL
         FOR UPDATE OF s`,
        [showtimeId],
      );
      const locked = showtime.rows[0];
      if (!locked) throw ApiError.notFound('That showtime was not found.');
      if (locked.is_past) {
        throw new ApiError(409, 'SHOWTIME_PAST', 'This showtime has already started.');
      }

      const taken = await client.query<{ seat_label: string }>(
        `SELECT seat_label FROM reservation_seats
         WHERE showtime_id = $1 AND released_at IS NULL AND seat_label = ANY($2::text[])`,
        [showtimeId, seats],
      );
      if (taken.rows.length > 0) {
        throw seatsTakenError(taken.rows.map((row) => row.seat_label));
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO reservations (user_id, showtime_id, total_price)
         SELECT $1, s.id, round(s.price * $3::int, 2)
         FROM showtimes s
         WHERE s.id = $2
         RETURNING id`,
        [userId, showtimeId, seats.length],
      );
      const id = inserted.rows[0]!.id;

      await client.query(
        `INSERT INTO reservation_seats (reservation_id, showtime_id, seat_label)
         SELECT $1, $2, label FROM unnest($3::text[]) AS label`,
        [id, showtimeId, seats],
      );
      return id;
    });
  } catch (error) {
    if (isUniqueViolation(error, 'reservation_seats_active_seat_uidx')) {
      // A racing booking committed first. Report which wanted seats are taken now.
      const taken = await activeSeatsAmong(showtimeId, seats);
      throw seatsTakenError(taken);
    }
    throw error;
  }

  return (await findReservationById(reservationId))!;
}

/* ---------- reads ---------- */

async function findReservationById(id: string): Promise<ReservationView | null> {
  const result = await query<ReservationRow>(`${RESERVATION_SELECT} WHERE r.id = $1`, [id]);
  return result.rows[0] ? mapReservation(result.rows[0]) : null;
}

/**
 * The signed-in user's reservations: upcoming first (soonest showtime first),
 * then past and cancelled ones (most recent first). Same order as the UI mock.
 */
export async function listMyReservations(userId: string): Promise<ReservationView[]> {
  const result = await query<ReservationRow>(
    `${RESERVATION_SELECT}
     WHERE r.user_id = $1
     ORDER BY
       (r.status = 'CONFIRMED' AND s.starts_at > LOCALTIMESTAMP) DESC,
       CASE WHEN r.status = 'CONFIRMED' AND s.starts_at > LOCALTIMESTAMP THEN s.starts_at END ASC,
       s.starts_at DESC,
       r.created_at DESC`,
    [userId],
  );
  return result.rows.map(mapReservation);
}

/* ---------- cancel ---------- */

/**
 * Cancel an upcoming reservation of this user. Keeps the record, frees the
 * seats (released_at), and is safe to repeat: an already cancelled booking
 * stays cancelled and returns normally.
 */
export async function cancelReservation(userId: string, reservationId: string): Promise<void> {
  await withTransaction(async (client) => {
    const result = await client.query<{
      user_id: string;
      status: 'CONFIRMED' | 'CANCELLED';
      is_past: boolean;
    }>(
      `SELECT r.user_id, r.status,
         (r.status = 'CONFIRMED' AND s.starts_at <= LOCALTIMESTAMP) AS is_past
       FROM reservations r
       JOIN showtimes s ON s.id = r.showtime_id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [reservationId],
    );
    const row = result.rows[0];
    if (!row) throw ApiError.notFound('That reservation was not found.');
    if (row.user_id !== userId) {
      throw ApiError.forbidden('You can only cancel your own reservations.');
    }
    if (row.status === 'CANCELLED') return;
    if (row.is_past) {
      throw new ApiError(409, 'SHOWTIME_PAST', 'This showtime has already started.');
    }

    await client.query(
      `UPDATE reservations SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1`,
      [reservationId],
    );
    await client.query(
      `UPDATE reservation_seats SET released_at = now()
       WHERE reservation_id = $1 AND released_at IS NULL`,
      [reservationId],
    );
  });
}
