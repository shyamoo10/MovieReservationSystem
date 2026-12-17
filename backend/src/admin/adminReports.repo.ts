import { query } from '../db.js';
import { compareSeatLabels } from '../reservations/domain.js';

/* ---------- reports ---------- */

export interface ReportFilters {
  from: string;
  to: string;
  movieId: string | null;
  userId: string | null;
}

export interface TopMovieReport {
  movieId: string;
  title: string;
  seatsSold: number;
  revenue: number;
}

export interface DayReport {
  date: string;
  seatsSold: number;
  revenue: number;
}

export interface ReportView {
  from: string;
  to: string;
  reservationCount: number;
  seatsSold: number;
  revenue: number;
  occupancyRate: number;
  topMovies: TopMovieReport[];
  byDay: DayReport[];
}

// Only active (CONFIRMED) reservations count. Cancelled bookings keep their
// record and seat labels, but their seats were released.
const CONFIRMED_SEATS = `(
  SELECT count(*)::int FROM reservation_seats rs
  WHERE rs.reservation_id = r.id AND rs.released_at IS NULL
)`;

/**
 * Report for the showtime date range [from, to], optionally narrowed to one
 * movie or one user. `occupancyRate` is seats sold divided by the seats the
 * scheduled showtimes in the window can hold (0 when there is no capacity).
 */
export async function getReport(filters: ReportFilters): Promise<ReportView> {
  const params = [filters.from, filters.to, filters.movieId, filters.userId];

  const summary = await query<{
    reservation_count: number;
    seats_sold: number;
    revenue: number;
  }>(
    `SELECT
       count(*)::int AS reservation_count,
       COALESCE(sum(${CONFIRMED_SEATS}), 0)::int AS seats_sold,
       COALESCE(round(sum(r.total_price), 2), 0) AS revenue
     FROM reservations r
     JOIN showtimes s ON s.id = r.showtime_id
     WHERE r.status = 'CONFIRMED'
       AND s.starts_at::date BETWEEN $1::date AND $2::date
       AND ($3::uuid IS NULL OR s.movie_id = $3::uuid)
       AND ($4::uuid IS NULL OR r.user_id = $4::uuid)`,
    params,
  );
  const totals = summary.rows[0]!;

  const capacityResult = await query<{ capacity: number }>(
    `SELECT COALESCE(sum(s.seats_total), 0)::int AS capacity
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     WHERE s.deleted_at IS NULL AND m.deleted_at IS NULL
       AND s.starts_at::date BETWEEN $1::date AND $2::date
       AND ($3::uuid IS NULL OR s.movie_id = $3::uuid)`,
    [filters.from, filters.to, filters.movieId],
  );
  const capacity = capacityResult.rows[0]!.capacity;

  const topMovies = await query<{
    movie_id: string;
    title: string;
    seats_sold: number;
    revenue: number;
  }>(
    `SELECT m.id AS movie_id, m.title,
       COALESCE(sum(${CONFIRMED_SEATS}), 0)::int AS seats_sold,
       round(sum(r.total_price), 2) AS revenue
     FROM reservations r
     JOIN showtimes s ON s.id = r.showtime_id
     JOIN movies m ON m.id = s.movie_id
     WHERE r.status = 'CONFIRMED'
       AND s.starts_at::date BETWEEN $1::date AND $2::date
       AND ($3::uuid IS NULL OR s.movie_id = $3::uuid)
       AND ($4::uuid IS NULL OR r.user_id = $4::uuid)
     GROUP BY m.id, m.title
     ORDER BY revenue DESC, seats_sold DESC, m.title ASC
     LIMIT 10`,
    params,
  );

  const byDay = await query<{ date: string; seats_sold: number; revenue: number }>(
    `SELECT to_char(s.starts_at, 'YYYY-MM-DD') AS date,
       COALESCE(sum(${CONFIRMED_SEATS}), 0)::int AS seats_sold,
       round(sum(r.total_price), 2) AS revenue
     FROM reservations r
     JOIN showtimes s ON s.id = r.showtime_id
     WHERE r.status = 'CONFIRMED'
       AND s.starts_at::date BETWEEN $1::date AND $2::date
       AND ($3::uuid IS NULL OR s.movie_id = $3::uuid)
       AND ($4::uuid IS NULL OR r.user_id = $4::uuid)
     GROUP BY to_char(s.starts_at, 'YYYY-MM-DD')
     ORDER BY date ASC`,
    params,
  );

  const reservationCount = totals.reservation_count;
  const seatsSold = totals.seats_sold;
  const revenue = Number(totals.revenue);
  const occupancyRate =
    capacity > 0 ? Math.round((seatsSold / capacity) * 10000) / 10000 : 0;

  return {
    from: filters.from,
    to: filters.to,
    reservationCount,
    seatsSold,
    revenue,
    occupancyRate,
    topMovies: topMovies.rows.map((row) => ({
      movieId: row.movie_id,
      title: row.title,
      seatsSold: row.seats_sold,
      revenue: Number(row.revenue),
    })),
    byDay: byDay.rows.map((row) => ({
      date: row.date,
      seatsSold: row.seats_sold,
      revenue: Number(row.revenue),
    })),
  };
}

/* ---------- all reservations ---------- */

export type AdminReservationStatus = 'CONFIRMED' | 'CANCELLED' | 'PAST';

export interface AdminReservationView {
  id: string;
  user: { id: string; name: string; email: string };
  movieTitle: string;
  date: string;
  startTime: string;
  hallName: string;
  seats: string[];
  totalPrice: number;
  status: AdminReservationStatus;
}

export interface ReservationFilters {
  date: string | null;
  movieId: string | null;
  userId: string | null;
}

interface AdminReservationRow {
  id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  movie_title: string;
  date: string;
  start_time: string;
  hall_name: string;
  seats: string[];
  total_price: number;
  stored_status: 'CONFIRMED' | 'CANCELLED';
  is_past: boolean;
}

/**
 * Every reservation (including cancelled and past ones), newest booking first.
 * Deleted movies and showtimes stay visible here so history is not lost.
 */
export async function listAllReservations(
  filters: ReservationFilters,
): Promise<AdminReservationView[]> {
  const result = await query<AdminReservationRow>(
    `SELECT
       r.id,
       u.id AS user_id,
       u.name AS user_name,
       u.email AS user_email,
       m.title AS movie_title,
       to_char(s.starts_at, 'YYYY-MM-DD') AS date,
       to_char(s.starts_at, 'HH24:MI') AS start_time,
       h.name AS hall_name,
       COALESCE(
         (SELECT array_agg(rs.seat_label) FROM reservation_seats rs WHERE rs.reservation_id = r.id),
         '{}'
       ) AS seats,
       r.total_price,
       r.status AS stored_status,
       (r.status = 'CONFIRMED' AND s.starts_at <= LOCALTIMESTAMP) AS is_past
     FROM reservations r
     JOIN users u ON u.id = r.user_id
     JOIN showtimes s ON s.id = r.showtime_id
     JOIN movies m ON m.id = s.movie_id
     JOIN halls h ON h.id = s.hall_id
     WHERE ($1::date IS NULL OR s.starts_at::date = $1::date)
       AND ($2::uuid IS NULL OR s.movie_id = $2::uuid)
       AND ($3::uuid IS NULL OR r.user_id = $3::uuid)
     ORDER BY r.created_at DESC, r.id`,
    [filters.date, filters.movieId, filters.userId],
  );

  return result.rows.map((row) => {
    const status: AdminReservationStatus =
      row.stored_status === 'CANCELLED' ? 'CANCELLED' : row.is_past ? 'PAST' : 'CONFIRMED';
    return {
      id: row.id,
      user: { id: row.user_id, name: row.user_name, email: row.user_email },
      movieTitle: row.movie_title,
      date: row.date,
      startTime: row.start_time,
      hallName: row.hall_name,
      seats: [...row.seats].sort(compareSeatLabels),
      totalPrice: Number(row.total_price),
      status,
    };
  });
}
