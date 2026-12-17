import { closePool, query } from '../../src/db.js';

/** Empty every application table. Call before each test that touches the DB. */
export async function truncateAll(): Promise<void> {
  await query(
    `TRUNCATE TABLE reservation_seats, reservations, showtimes, movies, halls, genres, users
     RESTART IDENTITY CASCADE`,
  );
}

export async function closeTestPool(): Promise<void> {
  await closePool();
}
