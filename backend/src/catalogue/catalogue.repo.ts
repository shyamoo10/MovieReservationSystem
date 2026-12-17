import { isExclusionViolation, query, withTransaction } from '../db.js';
import { ApiError } from '../errors.js';
import {
  CLEANUP_MINUTES,
  addMinutesToLocal,
  defaultPriceForHall,
  hallCapacity,
  isUuid,
  toLocalTimestamp,
} from './domain.js';

/* ---------- view types (the shapes the API returns) ---------- */

export interface MovieView {
  id: string;
  title: string;
  description: string;
  genre: string;
  posterUrl: string | null;
  durationMinutes: number;
  rating: number;
  releaseYear: number;
}

export interface ShowtimeView {
  id: string;
  movieId: string;
  date: string;
  startTime: string;
  endTime: string;
  hallId: string;
  hallName: string;
  price: number;
  seatsTotal: number;
  seatsAvailable: number;
}

export interface MovieWithShowtimes extends MovieView {
  showtimes: ShowtimeView[];
}

export interface ShowtimeDetailView extends ShowtimeView {
  movieTitle: string;
  posterUrl: string | null;
  posterColors: string[];
  durationMinutes: number;
}

export interface AdminMovieView extends MovieView {
  showtimeCount: number;
  futureShowtimeCount: number;
}

export interface AdminShowtimeView extends ShowtimeView {
  movieTitle: string;
  durationMinutes: number;
  isPast: boolean;
  seatsSold: number;
  reservationCount: number;
}

export interface HallView {
  id: string;
  name: string;
  seatsTotal: number;
  rowsCount: number;
  seatsPerRow: number;
}

export interface MovieInput {
  title: string;
  description: string;
  genre: string;
  posterUrl: string | null;
  durationMinutes: number;
  rating: number;
  releaseYear: number;
}

export interface ShowtimeInput {
  movieId: string;
  hallId: string;
  date: string;
  startTime: string;
  price: number | null;
  seatsTotal: number | null;
}

/* ---------- SQL fragments and row mappers ---------- */

const MOVIE_COLUMNS =
  'm.id, m.title, m.description, g.name AS genre, m.poster_url, m.duration_minutes, m.rating, m.release_year';

const SHOWTIME_COLUMNS = `
  s.id,
  s.movie_id,
  to_char(s.starts_at, 'YYYY-MM-DD') AS date,
  to_char(s.starts_at, 'HH24:MI') AS start_time,
  to_char(s.ends_at, 'HH24:MI') AS end_time,
  s.hall_id,
  h.name AS hall_name,
  s.price,
  s.seats_total,
  s.seats_total - COALESCE(b.booked, 0) AS seats_available
`;

// Seats with released_at set belong to cancelled reservations and no longer count.
const BOOKED_SEATS_JOIN = `
  LEFT JOIN (
    SELECT showtime_id, count(*)::int AS booked
    FROM reservation_seats
    WHERE released_at IS NULL
    GROUP BY showtime_id
  ) b ON b.showtime_id = s.id
`;

interface MovieRow {
  id: string;
  title: string;
  description: string;
  genre: string;
  poster_url: string | null;
  duration_minutes: number;
  rating: number;
  release_year: number;
}

interface ShowtimeRow {
  id: string;
  movie_id: string;
  date: string;
  start_time: string;
  end_time: string;
  hall_id: string;
  hall_name: string;
  price: number;
  seats_total: number;
  seats_available: number;
}

function mapMovie(row: MovieRow): MovieView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    genre: row.genre,
    posterUrl: row.poster_url,
    durationMinutes: row.duration_minutes,
    rating: Number(row.rating),
    releaseYear: row.release_year,
  };
}

function mapShowtime(row: ShowtimeRow): ShowtimeView {
  return {
    id: row.id,
    movieId: row.movie_id,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    hallId: row.hall_id,
    hallName: row.hall_name,
    price: Number(row.price),
    seatsTotal: row.seats_total,
    seatsAvailable: row.seats_available,
  };
}

/* ---------- reads ---------- */

/** Today's date according to the database server clock ("cinema local time"). */
export async function currentBusinessDate(): Promise<string> {
  const result = await query<{ today: string }>(
    "SELECT to_char(LOCALTIMESTAMP, 'YYYY-MM-DD') AS today",
  );
  return result.rows[0]!.today;
}

export async function listDates(): Promise<string[]> {
  const result = await query<{ date: string }>(
    `SELECT DISTINCT to_char(s.starts_at, 'YYYY-MM-DD') AS date
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     WHERE s.deleted_at IS NULL AND m.deleted_at IS NULL
     ORDER BY date`,
  );
  return result.rows.map((row) => row.date);
}

export async function listGenres(): Promise<string[]> {
  const result = await query<{ name: string }>('SELECT name FROM genres ORDER BY name');
  return result.rows.map((row) => row.name);
}

export async function listHalls(): Promise<HallView[]> {
  const result = await query<{
    id: string;
    name: string;
    rows_count: number;
    seats_per_row: number;
  }>('SELECT id, name, rows_count, seats_per_row FROM halls ORDER BY name');
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    seatsTotal: row.rows_count * row.seats_per_row,
    rowsCount: row.rows_count,
    seatsPerRow: row.seats_per_row,
  }));
}

export async function findHallById(id: string): Promise<HallView | null> {
  const halls = await listHalls();
  return halls.find((hall) => hall.id === id) ?? null;
}

export async function findMovieById(id: string): Promise<MovieView | null> {
  const result = await query<MovieRow>(
    `SELECT ${MOVIE_COLUMNS}
     FROM movies m
     JOIN genres g ON g.id = m.genre_id
     WHERE m.id = $1 AND m.deleted_at IS NULL`,
    [id],
  );
  return result.rows[0] ? mapMovie(result.rows[0]) : null;
}

export async function listMoviesWithShowtimes(
  date: string,
  genre: string | null,
): Promise<MovieWithShowtimes[]> {
  const movies = await query<MovieRow>(
    `SELECT ${MOVIE_COLUMNS}
     FROM movies m
     JOIN genres g ON g.id = m.genre_id
     WHERE m.deleted_at IS NULL
       AND ($2::text IS NULL OR g.name = $2::text)
       AND EXISTS (
         SELECT 1 FROM showtimes s
         WHERE s.movie_id = m.id
           AND s.deleted_at IS NULL
           AND s.starts_at::date = $1::date
       )
     ORDER BY m.title`,
    [date, genre],
  );
  if (movies.rows.length === 0) return [];

  const movieIds = movies.rows.map((row) => row.id);
  const showtimes = await listShowtimesForDate(date, movieIds);

  const byMovie = new Map<string, ShowtimeView[]>();
  for (const showtime of showtimes) {
    const list = byMovie.get(showtime.movieId);
    if (list) list.push(showtime);
    else byMovie.set(showtime.movieId, [showtime]);
  }

  return movies.rows.map((row) => ({
    ...mapMovie(row),
    showtimes: byMovie.get(row.id) ?? [],
  }));
}

export async function listShowtimesForDate(
  date: string,
  movieIds: string[] | null,
): Promise<ShowtimeView[]> {
  const result = await query<ShowtimeRow>(
    `SELECT ${SHOWTIME_COLUMNS}
     FROM showtimes s
     JOIN halls h ON h.id = s.hall_id
     ${BOOKED_SEATS_JOIN}
     WHERE s.deleted_at IS NULL
       AND s.starts_at::date = $1::date
       AND ($2::uuid[] IS NULL OR s.movie_id = ANY($2::uuid[]))
     ORDER BY s.starts_at, h.name`,
    [date, movieIds],
  );
  return result.rows.map(mapShowtime);
}

export async function listShowtimesForMovie(
  movieId: string,
  date: string | null,
): Promise<ShowtimeView[]> {
  const result = await query<ShowtimeRow>(
    `SELECT ${SHOWTIME_COLUMNS}
     FROM showtimes s
     JOIN halls h ON h.id = s.hall_id
     ${BOOKED_SEATS_JOIN}
     WHERE s.deleted_at IS NULL
       AND s.movie_id = $1
       AND ($2::date IS NULL OR s.starts_at::date = $2::date)
     ORDER BY s.starts_at, h.name`,
    [movieId, date],
  );
  return result.rows.map(mapShowtime);
}

export async function findShowtimeDetail(id: string): Promise<ShowtimeDetailView | null> {
  const result = await query<
    ShowtimeRow & {
      movie_title: string;
      poster_url: string | null;
      duration_minutes: number;
    }
  >(
    `SELECT ${SHOWTIME_COLUMNS}, m.title AS movie_title, m.poster_url, m.duration_minutes
     FROM showtimes s
     JOIN halls h ON h.id = s.hall_id
     JOIN movies m ON m.id = s.movie_id
     ${BOOKED_SEATS_JOIN}
     WHERE s.id = $1 AND s.deleted_at IS NULL AND m.deleted_at IS NULL`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...mapShowtime(row),
    movieTitle: row.movie_title,
    posterUrl: row.poster_url,
    posterColors: [],
    durationMinutes: row.duration_minutes,
  };
}

/* ---------- admin movies ---------- */

export async function listAdminMovies(): Promise<AdminMovieView[]> {
  const result = await query<
    MovieRow & { showtime_count: number; future_showtime_count: number }
  >(
    `SELECT ${MOVIE_COLUMNS},
       (SELECT count(*)::int FROM showtimes s
         WHERE s.movie_id = m.id AND s.deleted_at IS NULL) AS showtime_count,
       (SELECT count(*)::int FROM showtimes s
         WHERE s.movie_id = m.id AND s.deleted_at IS NULL AND s.starts_at > LOCALTIMESTAMP) AS future_showtime_count
     FROM movies m
     JOIN genres g ON g.id = m.genre_id
     WHERE m.deleted_at IS NULL
     ORDER BY m.title`,
  );
  return result.rows.map((row) => ({
    ...mapMovie(row),
    showtimeCount: row.showtime_count,
    futureShowtimeCount: row.future_showtime_count,
  }));
}

async function genreIdByName(name: string): Promise<string> {
  const result = await query<{ id: string }>('SELECT id FROM genres WHERE name = $1', [name]);
  const row = result.rows[0];
  if (!row) throw ApiError.validation({ genre: 'Pick one of the genres.' });
  return row.id;
}

export async function createMovie(input: MovieInput): Promise<MovieView> {
  const genreId = await genreIdByName(input.genre);
  const inserted = await query<{ id: string }>(
    `INSERT INTO movies (title, description, genre_id, poster_url, duration_minutes, rating, release_year)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      input.title,
      input.description,
      genreId,
      input.posterUrl,
      input.durationMinutes,
      input.rating,
      input.releaseYear,
    ],
  );
  return (await findMovieById(inserted.rows[0]!.id))!;
}

export async function updateMovie(id: string, input: MovieInput): Promise<MovieView> {
  const existing = isUuid(id) ? await findMovieById(id) : null;
  if (!existing) throw ApiError.notFound('That movie was not found.');

  const genreId = await genreIdByName(input.genre);
  await query(
    `UPDATE movies
     SET title = $2, description = $3, genre_id = $4, poster_url = $5,
         duration_minutes = $6, rating = $7, release_year = $8, updated_at = now()
     WHERE id = $1 AND deleted_at IS NULL`,
    [
      id,
      input.title,
      input.description,
      genreId,
      input.posterUrl,
      input.durationMinutes,
      input.rating,
      input.releaseYear,
    ],
  );
  return (await findMovieById(id))!;
}

export async function deleteMovie(id: string): Promise<void> {
  if (!isUuid(id)) throw ApiError.notFound('That movie was not found.');

  await withTransaction(async (client) => {
    const movie = await client.query<{ id: string }>(
      'SELECT id FROM movies WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    if (!movie.rows[0]) throw ApiError.notFound('That movie was not found.');

    const future = await client.query(
      `SELECT 1 FROM showtimes s
       WHERE s.movie_id = $1 AND s.deleted_at IS NULL AND s.starts_at > LOCALTIMESTAMP
       LIMIT 1`,
      [id],
    );
    if (future.rows.length > 0) {
      throw ApiError.conflict(
        'CONFLICT',
        'This movie still has upcoming showtimes. Delete those showtimes first.',
      );
    }

    await client.query(
      'UPDATE movies SET deleted_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    await client.query(
      'UPDATE showtimes SET deleted_at = now() WHERE movie_id = $1 AND deleted_at IS NULL',
      [id],
    );
  });
}

/* ---------- admin showtimes ---------- */

export async function listAdminShowtimes(): Promise<AdminShowtimeView[]> {
  const result = await query<
    ShowtimeRow & {
      movie_title: string;
      duration_minutes: number;
      is_past: boolean;
      seats_sold: number;
      reservation_count: number;
    }
  >(
    `SELECT ${SHOWTIME_COLUMNS},
       m.title AS movie_title,
       m.duration_minutes,
       (s.starts_at <= LOCALTIMESTAMP) AS is_past,
       COALESCE(b.booked, 0) AS seats_sold,
       COALESCE(r.reservations, 0) AS reservation_count
     FROM showtimes s
     JOIN halls h ON h.id = s.hall_id
     JOIN movies m ON m.id = s.movie_id
     ${BOOKED_SEATS_JOIN}
     LEFT JOIN (
       SELECT showtime_id, count(*)::int AS reservations
       FROM reservations
       WHERE status = 'CONFIRMED'
       GROUP BY showtime_id
     ) r ON r.showtime_id = s.id
     WHERE s.deleted_at IS NULL AND m.deleted_at IS NULL
     ORDER BY s.starts_at, h.name`,
  );
  return result.rows.map((row) => ({
    ...mapShowtime(row),
    movieTitle: row.movie_title,
    durationMinutes: row.duration_minutes,
    isPast: row.is_past,
    seatsSold: row.seats_sold,
    reservationCount: row.reservation_count,
  }));
}

interface OverlapRow {
  id: string;
  start_time: string;
  end_time: string;
}

async function findOverlap(
  hallId: string,
  startsAt: string,
  endsAt: string,
  excludeId: string | null,
): Promise<OverlapRow | null> {
  const result = await query<OverlapRow>(
    `SELECT s.id,
       to_char(s.starts_at, 'HH24:MI') AS start_time,
       to_char(s.starts_at + make_interval(mins => m.duration_minutes), 'HH24:MI') AS end_time
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     WHERE s.hall_id = $1
       AND s.deleted_at IS NULL
       AND tsrange(s.starts_at, s.ends_at) && tsrange($2::timestamp, $3::timestamp)
       AND ($4::uuid IS NULL OR s.id <> $4::uuid)
     ORDER BY s.starts_at
     LIMIT 1`,
    [hallId, startsAt, endsAt, excludeId],
  );
  return result.rows[0] ?? null;
}

function overlapError(hallName: string, conflict: OverlapRow): ApiError {
  return ApiError.conflict(
    'HALL_OVERLAP',
    `${hallName} already has a showtime from ${conflict.start_time} to ${conflict.end_time} on that day. Pick another time or hall.`,
    { conflictShowtimeId: conflict.id },
  );
}

interface ResolvedShowtimeFields {
  movie: MovieView;
  hall: HallView;
  price: number;
  seatsTotal: number;
  startsAt: string;
  endsAt: string;
}

async function resolveShowtimeFields(input: ShowtimeInput): Promise<ResolvedShowtimeFields> {
  const movie = isUuid(input.movieId) ? await findMovieById(input.movieId) : null;
  const hall = isUuid(input.hallId) ? await findHallById(input.hallId) : null;

  const fields: Record<string, string> = {};
  if (!movie) fields.movieId = 'Pick a movie.';
  if (!hall) fields.hallId = 'Pick a hall.';
  if (Object.keys(fields).length > 0 || !movie || !hall) {
    throw ApiError.validation(fields);
  }

  const capacity = hallCapacity(hall);
  if (input.seatsTotal !== null && input.seatsTotal !== capacity) {
    throw ApiError.validation({
      seatsTotal: `Seats total must match the hall capacity (${capacity}).`,
    });
  }

  return {
    movie,
    hall,
    price: input.price ?? defaultPriceForHall(hall.name),
    seatsTotal: capacity,
    startsAt: toLocalTimestamp(input.date, input.startTime),
    endsAt: addMinutesToLocal(input.date, input.startTime, movie.durationMinutes + CLEANUP_MINUTES),
  };
}

async function countConfirmedReservations(showtimeId: string): Promise<number> {
  const result = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM reservations
     WHERE showtime_id = $1 AND status = 'CONFIRMED'`,
    [showtimeId],
  );
  return result.rows[0]?.count ?? 0;
}

/** Map the database's overlap-constraint error (if it fires in a race) to a 409. */
async function toOverlapError(
  error: unknown,
  hall: HallView,
  startsAt: string,
  endsAt: string,
  excludeId: string | null,
): Promise<never> {
  if (isExclusionViolation(error, 'showtimes_hall_no_overlap')) {
    const conflict = await findOverlap(hall.id, startsAt, endsAt, excludeId);
    if (conflict) throw overlapError(hall.name, conflict);
    throw ApiError.conflict(
      'HALL_OVERLAP',
      `${hall.name} already has a showtime at that time. Pick another time or hall.`,
    );
  }
  throw error;
}

export async function createShowtime(input: ShowtimeInput): Promise<ShowtimeDetailView> {
  const fields = await resolveShowtimeFields(input);

  const conflict = await findOverlap(fields.hall.id, fields.startsAt, fields.endsAt, null);
  if (conflict) throw overlapError(fields.hall.name, conflict);

  try {
    const inserted = await query<{ id: string }>(
      `INSERT INTO showtimes (movie_id, hall_id, starts_at, ends_at, price, seats_total)
       VALUES ($1, $2, $3::timestamp, $4::timestamp, $5, $6)
       RETURNING id`,
      [
        fields.movie.id,
        fields.hall.id,
        fields.startsAt,
        fields.endsAt,
        fields.price,
        fields.seatsTotal,
      ],
    );
    return (await findShowtimeDetail(inserted.rows[0]!.id))!;
  } catch (error) {
    return toOverlapError(error, fields.hall, fields.startsAt, fields.endsAt, null);
  }
}

export async function updateShowtime(
  id: string,
  input: ShowtimeInput,
): Promise<ShowtimeDetailView> {
  if (!isUuid(id)) throw ApiError.notFound('That showtime was not found.');

  const existing = await query<{ id: string; movie_id: string; hall_id: string }>(
    `SELECT s.id, s.movie_id, s.hall_id
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     WHERE s.id = $1 AND s.deleted_at IS NULL AND m.deleted_at IS NULL`,
    [id],
  );
  const current = existing.rows[0];
  if (!current) throw ApiError.notFound('That showtime was not found.');

  const fields = await resolveShowtimeFields(input);

  if (current.movie_id !== fields.movie.id || current.hall_id !== fields.hall.id) {
    const reservations = await countConfirmedReservations(id);
    if (reservations > 0) {
      throw ApiError.conflict(
        'CONFLICT',
        'This showtime has reservations. You can only change its date, start time or price.',
      );
    }
  }

  const conflict = await findOverlap(fields.hall.id, fields.startsAt, fields.endsAt, id);
  if (conflict) throw overlapError(fields.hall.name, conflict);

  try {
    await query(
      `UPDATE showtimes
       SET movie_id = $2, hall_id = $3, starts_at = $4::timestamp, ends_at = $5::timestamp,
           price = $6, seats_total = $7
       WHERE id = $1 AND deleted_at IS NULL`,
      [
        id,
        fields.movie.id,
        fields.hall.id,
        fields.startsAt,
        fields.endsAt,
        fields.price,
        fields.seatsTotal,
      ],
    );
  } catch (error) {
    return toOverlapError(error, fields.hall, fields.startsAt, fields.endsAt, id);
  }
  return (await findShowtimeDetail(id))!;
}

export async function deleteShowtime(id: string): Promise<void> {
  if (!isUuid(id)) throw ApiError.notFound('That showtime was not found.');

  const existing = await query<{ id: string; is_past: boolean }>(
    `SELECT s.id, (s.starts_at <= LOCALTIMESTAMP) AS is_past
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     WHERE s.id = $1 AND s.deleted_at IS NULL AND m.deleted_at IS NULL`,
    [id],
  );
  const showtime = existing.rows[0];
  if (!showtime) throw ApiError.notFound('That showtime was not found.');

  const reservations = await countConfirmedReservations(id);
  if (reservations > 0) {
    throw ApiError.conflict(
      'CONFLICT',
      'This showtime has reservations. Cancel them with the customer before deleting it.',
    );
  }
  if (showtime.is_past) {
    throw new ApiError(409, 'SHOWTIME_PAST', 'This showtime is already in the past.');
  }

  await query('UPDATE showtimes SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL', [
    id,
  ]);
}
