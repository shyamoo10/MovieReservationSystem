import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from './helpers/app.js';
import { closeTestPool, truncateAll } from './helpers/db.js';
import { localDateOffset } from './helpers/fixtures.js';
import { runSeed } from '../src/seed.js';

beforeAll(async () => {
  await truncateAll();
  await runSeed();
});

afterAll(async () => {
  await closeTestPool();
});

describe('GET /api/genres', () => {
  it('returns the seeded genres in alphabetical order', async () => {
    const response = await request(app).get('/api/genres');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([
      'Action',
      'Animation',
      'Comedy',
      'Drama',
      'Horror',
      'Romance',
      'Sci-Fi',
      'Thriller',
    ]);
  });
});

describe('GET /api/dates', () => {
  it('returns the seeded showtime dates, ascending and unique', async () => {
    const response = await request(app).get('/api/dates');
    expect(response.status).toBe(200);
    const dates = response.body.data as string[];

    expect(dates.length).toBeGreaterThanOrEqual(2);
    expect(dates).toContain(localDateOffset(1));
    expect([...dates].sort()).toEqual(dates);
    expect(new Set(dates).size).toBe(dates.length);
    for (const date of dates) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe('GET /api/movies', () => {
  it('lists movies with showtimes for a date, with full showtime details', async () => {
    const date = localDateOffset(1);
    const response = await request(app).get('/api/movies').query({ date });

    expect(response.status).toBe(200);
    const movies = response.body.data as Array<Record<string, any>>;
    expect(movies.length).toBeGreaterThan(0);

    for (const movie of movies) {
      expect(movie.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(typeof movie.title).toBe('string');
      expect(typeof movie.description).toBe('string');
      expect(typeof movie.genre).toBe('string');
      expect(movie.posterUrl).toBeNull();
      expect(typeof movie.durationMinutes).toBe('number');
      expect(typeof movie.rating).toBe('number');
      expect(typeof movie.releaseYear).toBe('number');
      expect(movie.showtimes.length).toBeGreaterThan(0);

      for (const showtime of movie.showtimes) {
        expect(showtime.movieId).toBe(movie.id);
        expect(showtime.date).toBe(date);
        expect(showtime.startTime).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
        // endTime can be after midnight, so it may be smaller than startTime.
        expect(showtime.endTime).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
        expect(typeof showtime.hallId).toBe('string');
        expect(typeof showtime.hallName).toBe('string');
        expect(typeof showtime.price).toBe('number');
        expect(showtime.price).toBeGreaterThan(0);
        expect(showtime.seatsTotal).toBe(40);
        expect(showtime.seatsAvailable).toBe(40);
      }

      const startTimes = movie.showtimes.map((s: { startTime: string }) => s.startTime);
      expect([...startTimes].sort()).toEqual(startTimes);
    }
  });

  it('filters by genre and treats "All" as no filter', async () => {
    const date = localDateOffset(1);
    const all = await request(app).get('/api/movies').query({ date });
    const first = all.body.data[0] as { genre: string; id: string };

    const filtered = await request(app)
      .get('/api/movies')
      .query({ date, genre: first.genre });
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.length).toBeGreaterThan(0);
    for (const movie of filtered.body.data) {
      expect(movie.genre).toBe(first.genre);
    }
    expect(filtered.body.data.map((m: { id: string }) => m.id)).toContain(first.id);

    const everything = await request(app).get('/api/movies').query({ date, genre: 'All' });
    expect(everything.status).toBe(200);
    expect(everything.body.data.length).toBe(all.body.data.length);
  });

  it('returns an empty list for a date with no showtimes', async () => {
    const response = await request(app).get('/api/movies').query({ date: '1999-01-01' });
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });

  it('uses today when the date is missing', async () => {
    const response = await request(app).get('/api/movies');
    expect(response.status).toBe(200);
    const today = localDateOffset(0);
    for (const movie of response.body.data) {
      for (const showtime of movie.showtimes) {
        expect(showtime.date).toBe(today);
      }
    }
  });

  it('rejects an invalid date with 400 VALIDATION', async () => {
    for (const date of ['2026-02-30', '12-12-2026', 'not-a-date']) {
      const response = await request(app).get('/api/movies').query({ date });
      expect(response.status).toBe(400);
      expect(response.body.error).toBe('VALIDATION');
      expect(response.body.fields.date).toBeTruthy();
    }
  });
});

describe('GET /api/movies/:id', () => {
  it('returns one movie, and 404 for unknown or malformed ids', async () => {
    const list = await request(app).get('/api/movies').query({ date: localDateOffset(1) });
    const movie = list.body.data[0] as { id: string };

    const one = await request(app).get(`/api/movies/${movie.id}`);
    expect(one.status).toBe(200);
    expect(one.body.data.id).toBe(movie.id);
    expect(one.body.data.showtimes).toBeUndefined();

    const unknown = await request(app).get('/api/movies/00000000-0000-4000-8000-000000000000');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe('NOT_FOUND');

    const malformed = await request(app).get('/api/movies/mv-1');
    expect(malformed.status).toBe(404);
    expect(malformed.body.error).toBe('NOT_FOUND');
  });
});

describe('GET /api/movies/:id/showtimes', () => {
  it('lists only that movie and date, sorted by start time', async () => {
    const date = localDateOffset(1);
    const list = await request(app).get('/api/movies').query({ date });
    const movie = list.body.data.find(
      (m: { showtimes: unknown[] }) => m.showtimes.length > 0,
    ) as { id: string };

    const response = await request(app)
      .get(`/api/movies/${movie.id}/showtimes`)
      .query({ date });
    expect(response.status).toBe(200);
    expect(response.body.data.length).toBeGreaterThan(0);
    for (const showtime of response.body.data) {
      expect(showtime.movieId).toBe(movie.id);
      expect(showtime.date).toBe(date);
    }
    const times = response.body.data.map((s: { startTime: string }) => s.startTime);
    expect([...times].sort()).toEqual(times);

    const allDates = await request(app).get(`/api/movies/${movie.id}/showtimes`);
    expect(allDates.status).toBe(200);
    expect(allDates.body.data.length).toBeGreaterThanOrEqual(response.body.data.length);
  });

  it('returns 404 for an unknown movie and 400 for a bad date', async () => {
    const unknown = await request(app).get(
      '/api/movies/00000000-0000-4000-8000-000000000000/showtimes',
    );
    expect(unknown.status).toBe(404);

    const list = await request(app).get('/api/movies').query({ date: localDateOffset(1) });
    const movieId = list.body.data[0].id as string;
    const badDate = await request(app)
      .get(`/api/movies/${movieId}/showtimes`)
      .query({ date: '2026-13-40' });
    expect(badDate.status).toBe(400);
    expect(badDate.body.fields.date).toBeTruthy();
  });
});

describe('GET /api/showtimes/:id', () => {
  it('returns the showtime with movie facts the seat page needs', async () => {
    const list = await request(app).get('/api/movies').query({ date: localDateOffset(1) });
    const movie = list.body.data[0] as { id: string; showtimes: Array<{ id: string }> };
    const showtimeId = movie.showtimes[0]!.id;

    const response = await request(app).get(`/api/showtimes/${showtimeId}`);
    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.id).toBe(showtimeId);
    expect(data.movieId).toBe(movie.id);
    expect(typeof data.movieTitle).toBe('string');
    expect(data.posterUrl).toBeNull();
    expect(Array.isArray(data.posterColors)).toBe(true);
    expect(typeof data.durationMinutes).toBe('number');
    expect(data.seatsTotal).toBe(40);
    expect(data.seatsAvailable).toBe(40);
  });

  it('returns 404 for unknown or malformed ids', async () => {
    const unknown = await request(app).get('/api/showtimes/00000000-0000-4000-8000-000000000000');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe('NOT_FOUND');

    const malformed = await request(app).get('/api/showtimes/st-1001');
    expect(malformed.status).toBe(404);
  });
});
