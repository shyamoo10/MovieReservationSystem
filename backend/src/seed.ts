import { pathToFileURL } from 'node:url';
import { getConfig } from './config.js';
import { closePool, query } from './db.js';
import { hashPassword } from './auth/password.js';
import {
  SEED_GENRES,
  SEED_HALLS,
  SEED_MOVIES,
  SHOWTIME_DAYS,
  TIME_SLOTS,
  hashString,
  mulberry32,
  upcomingDates,
} from './seedData.js';
import { CLEANUP_MINUTES, addMinutesToLocal, defaultPriceForHall } from './catalogue/domain.js';

export interface SeedSummary {
  adminEmail: string;
  genres: number;
  halls: number;
  movies: number;
  showtimesInserted: number;
  showtimesAlreadyPresent: boolean;
}

async function seedAdmin(): Promise<string> {
  const config = getConfig();
  const email = config.seedAdminEmail;
  const password = config.seedAdminPassword;

  if (!email || !password) {
    throw new Error(
      'SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set in backend/.env before running the seed.',
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('SEED_ADMIN_EMAIL must be a valid email address.');
  }
  if (password.length < 8) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 8 characters.');
  }

  const passwordHash = await hashPassword(password);
  await query(
    `INSERT INTO users (name, email, password_hash, role, banned, removed, is_main_admin)
     VALUES ('Main Admin', $1, $2, 'ADMIN', false, false, true)
     ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           role = 'ADMIN',
           banned = false,
           removed = false,
           is_main_admin = true,
           updated_at = now()`,
    [email, passwordHash],
  );
  return email;
}

async function seedGenres(): Promise<Map<string, string>> {
  for (const name of SEED_GENRES) {
    await query('INSERT INTO genres (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name]);
  }
  const result = await query<{ id: string; name: string }>('SELECT id, name FROM genres');
  return new Map(result.rows.map((row) => [row.name, row.id]));
}

async function seedHalls(): Promise<Map<string, string>> {
  for (const hall of SEED_HALLS) {
    await query(
      `INSERT INTO halls (name, rows_count, seats_per_row)
       VALUES ($1, $2, $3)
       ON CONFLICT (name) DO NOTHING`,
      [hall.name, hall.rows, hall.seatsPerRow],
    );
  }
  const result = await query<{ id: string; name: string }>('SELECT id, name FROM halls');
  return new Map(result.rows.map((row) => [row.name, row.id]));
}

async function seedMovies(genreIds: Map<string, string>): Promise<Map<string, string>> {
  for (const movie of SEED_MOVIES) {
    const genreId = genreIds.get(movie.genre);
    if (!genreId) {
      throw new Error(`Seed movie "${movie.title}" has unknown genre "${movie.genre}".`);
    }
    await query(
      `INSERT INTO movies (title, description, genre_id, poster_url, duration_minutes, rating, release_year)
       SELECT $1, $2, $3, NULL, $4, $5, $6
       WHERE NOT EXISTS (SELECT 1 FROM movies WHERE title = $1)`,
      [
        movie.title,
        movie.description,
        genreId,
        movie.durationMinutes,
        movie.rating,
        movie.releaseYear,
      ],
    );
  }
  const result = await query<{ id: string; title: string }>('SELECT id, title FROM movies');
  return new Map(result.rows.map((row) => [row.title, row.id]));
}

async function seedShowtimes(
  movieIds: Map<string, string>,
  hallIds: Map<string, string>,
): Promise<{ inserted: number; alreadyPresent: boolean }> {
  const existing = await query<{ count: number }>(
    'SELECT count(*)::int AS count FROM showtimes WHERE ends_at > LOCALTIMESTAMP',
  );
  if ((existing.rows[0]?.count ?? 0) > 0) {
    return { inserted: 0, alreadyPresent: true };
  }

  const dates = upcomingDates(SHOWTIME_DAYS);
  let inserted = 0;

  for (const [movieIndex, movie] of SEED_MOVIES.entries()) {
    const movieId = movieIds.get(movie.title);
    if (!movieId) continue;

    for (const date of dates) {
      const random = mulberry32(hashString(`movie-${movieIndex + 1}|${date}`));
      const wanted = 1 + Math.floor(random() * 3);
      const usedSlots = new Set<string>();

      for (let i = 0; i < wanted; i += 1) {
        const startTime = TIME_SLOTS[Math.floor(random() * TIME_SLOTS.length)]!;
        const hall = SEED_HALLS[Math.floor(random() * SEED_HALLS.length)]!;
        const slotKey = `${hall.name}|${startTime}`;
        if (usedSlots.has(slotKey)) continue;
        usedSlots.add(slotKey);

        const hallId = hallIds.get(hall.name);
        if (!hallId) continue;

        const startsAt = `${date} ${startTime}:00`;
        const endsAt = addMinutesToLocal(date, startTime, movie.durationMinutes + CLEANUP_MINUTES);
        const seatsTotal = hall.rows * hall.seatsPerRow;

        // ON CONFLICT DO NOTHING covers both the duplicate check and the
        // hall-overlap exclusion constraint, so the seed can never create
        // overlapping showtimes.
        const result = await query(
          `INSERT INTO showtimes (movie_id, hall_id, starts_at, ends_at, price, seats_total)
           SELECT $1, $2, $3::timestamp, $4::timestamp, $5, $6
           WHERE NOT EXISTS (
             SELECT 1 FROM showtimes s
             WHERE s.movie_id = $1 AND s.hall_id = $2 AND s.starts_at = $3::timestamp
           )
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [movieId, hallId, startsAt, endsAt, defaultPriceForHall(hall.name), seatsTotal],
        );
        if (result.rowCount) inserted += 1;
      }
    }
  }

  return { inserted, alreadyPresent: false };
}

export async function runSeed(): Promise<SeedSummary> {
  const adminEmail = await seedAdmin();
  const genreIds = await seedGenres();
  const hallIds = await seedHalls();
  const movieIds = await seedMovies(genreIds);
  const showtimes = await seedShowtimes(movieIds, hallIds);

  const counts = await query<{ genres: number; halls: number; movies: number; showtimes: number }>(
    `SELECT
       (SELECT count(*)::int FROM genres) AS genres,
       (SELECT count(*)::int FROM halls) AS halls,
       (SELECT count(*)::int FROM movies) AS movies,
       (SELECT count(*)::int FROM showtimes) AS showtimes`,
  );
  const row = counts.rows[0]!;

  return {
    adminEmail,
    genres: row.genres,
    halls: row.halls,
    movies: row.movies,
    showtimesInserted: showtimes.inserted,
    showtimesAlreadyPresent: showtimes.alreadyPresent,
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runSeed()
    .then(async (summary) => {
      console.log(`[seed] Main admin ready: ${summary.adminEmail}`);
      console.log(
        `[seed] Totals: ${summary.genres} genres, ${summary.halls} halls, ${summary.movies} movies, ${summary.showtimesInserted} showtimes inserted now.`,
      );
      if (summary.showtimesAlreadyPresent) {
        console.log('[seed] Upcoming showtimes already exist; showtime seed skipped.');
      }
      await closePool();
    })
    .catch(async (error) => {
      console.error('[seed] Failed:', error instanceof Error ? error.message : error);
      await closePool().catch(() => undefined);
      process.exitCode = 1;
    });
}
