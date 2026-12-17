import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from './helpers/app.js';
import { closeTestPool, truncateAll } from './helpers/db.js';
import { createAccount, localDateOffset, seededAdminToken } from './helpers/fixtures.js';
import { runSeed } from '../src/seed.js';
import { query } from '../src/db.js';
import type { TestAccount } from './helpers/fixtures.js';

let admin: TestAccount;
let user: TestAccount;

async function resetWithSeed(): Promise<void> {
  await truncateAll();
  await runSeed();
  admin = await seededAdminToken();
  user = await createAccount('USER');
}

function adminGet(path: string) {
  return request(app).get(path).set('Authorization', `Bearer ${admin.token}`);
}
function adminPost(path: string, body: unknown) {
  return request(app).post(path).set('Authorization', `Bearer ${admin.token}`).send(body as object);
}
function adminPut(path: string, body: unknown) {
  return request(app).put(path).set('Authorization', `Bearer ${admin.token}`).send(body as object);
}
function adminDelete(path: string) {
  return request(app).delete(path).set('Authorization', `Bearer ${admin.token}`);
}

const VALID_MOVIE = {
  title: 'Arrival',
  description: 'A linguist talks to visitors whose language bends time.',
  genre: 'Sci-Fi',
  posterUrl: '',
  durationMinutes: 116,
  rating: 7.9,
  releaseYear: 2016,
};

async function getHallId(name: string): Promise<string> {
  const response = await adminGet('/api/admin/halls');
  const hall = response.body.data.find((h: { name: string }) => h.name === name);
  if (!hall) throw new Error(`Hall not found: ${name}`);
  return hall.id as string;
}

async function createShortMovie(title = 'Short Film'): Promise<{ id: string }> {
  const response = await adminPost('/api/admin/movies', {
    ...VALID_MOVIE,
    title,
    durationMinutes: 60,
  });
  expect(response.status).toBe(201);
  return response.body.data;
}

beforeEach(async () => {
  await resetWithSeed();
});

afterAll(async () => {
  await closeTestPool();
});

describe('admin access rules', () => {
  it('refuses anonymous requests with 401 and regular users with 403', async () => {
    const checks: Array<{ method: 'get' | 'post' | 'put' | 'delete'; path: string; body?: object }> = [
      { method: 'get', path: '/api/admin/movies' },
      { method: 'post', path: '/api/admin/movies', body: VALID_MOVIE },
      { method: 'put', path: '/api/admin/movies/00000000-0000-4000-8000-000000000000', body: VALID_MOVIE },
      { method: 'delete', path: '/api/admin/movies/00000000-0000-4000-8000-000000000000' },
      { method: 'get', path: '/api/admin/showtimes' },
      { method: 'post', path: '/api/admin/showtimes', body: {} },
      { method: 'get', path: '/api/admin/halls' },
    ];

    for (const check of checks) {
      const anonymous =
        check.method === 'get' || check.method === 'delete'
          ? await request(app)[check.method](check.path)
          : await request(app)[check.method](check.path).send(check.body);
      expect(anonymous.status, `anonymous ${check.method} ${check.path}`).toBe(401);
      expect(anonymous.body.error).toBe('UNAUTHORIZED');

      const asUser =
        check.method === 'get' || check.method === 'delete'
          ? await request(app)[check.method](check.path).set('Authorization', `Bearer ${user.token}`)
          : await request(app)[check.method](check.path).set('Authorization', `Bearer ${user.token}`).send(check.body);
      expect(asUser.status, `user ${check.method} ${check.path}`).toBe(403);
      expect(asUser.body.error).toBe('FORBIDDEN');
    }
  });
});

describe('GET /api/admin/halls', () => {
  it('returns the seeded halls with their capacity', async () => {
    const response = await adminGet('/api/admin/halls');
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(3);
    const names = response.body.data.map((h: { name: string }) => h.name).sort();
    expect(names).toEqual(['Hall 1 · IMAX', 'Hall 2', 'Hall 3 · Dolby']);
    for (const hall of response.body.data) {
      expect(hall.seatsTotal).toBe(40);
      expect(hall.rowsCount).toBe(4);
      expect(hall.seatsPerRow).toBe(10);
    }
  });
});

describe('admin movies', () => {
  it('lists every movie with showtime counts', async () => {
    const response = await adminGet('/api/admin/movies');
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(8);
    for (const movie of response.body.data) {
      expect(movie.showtimeCount).toBeGreaterThan(0);
      expect(movie.futureShowtimeCount).toBeGreaterThan(0);
      expect(typeof movie.genre).toBe('string');
    }
    const dune = response.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two');
    expect(dune.durationMinutes).toBe(166);
    expect(dune.posterUrl).toBeNull();
  });

  it('creates a movie and stores an empty posterUrl as null', async () => {
    const response = await adminPost('/api/admin/movies', VALID_MOVIE);
    expect(response.status).toBe(201);
    const movie = response.body.data;
    expect(movie.title).toBe('Arrival');
    expect(movie.genre).toBe('Sci-Fi');
    expect(movie.posterUrl).toBeNull();
    expect(movie.rating).toBe(7.9);
    expect(movie.durationMinutes).toBe(116);
    expect(movie.releaseYear).toBe(2016);

    const list = await adminGet('/api/admin/movies');
    expect(list.body.data).toHaveLength(9);
    const created = list.body.data.find((m: { id: string }) => m.id === movie.id);
    expect(created.showtimeCount).toBe(0);
    expect(created.futureShowtimeCount).toBe(0);
  });

  it('returns 400 VALIDATION with field messages for bad movie input', async () => {
    const empty = await adminPost('/api/admin/movies', {});
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('VALIDATION');
    for (const field of ['title', 'description', 'genre', 'durationMinutes', 'rating', 'releaseYear']) {
      expect(empty.body.fields[field], field).toBeTruthy();
    }

    const bad = await adminPost('/api/admin/movies', {
      title: '',
      description: '',
      genre: 'Sci-Fi',
      posterUrl: 'ftp://example.com/poster.jpg',
      durationMinutes: 10,
      rating: 11,
      releaseYear: 1800,
    });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.title).toBe('A title is required.');
    expect(bad.body.fields.posterUrl).toBeTruthy();
    expect(bad.body.fields.durationMinutes).toBeTruthy();
    expect(bad.body.fields.rating).toBeTruthy();
    expect(bad.body.fields.releaseYear).toBeTruthy();

    const unknownGenre = await adminPost('/api/admin/movies', {
      ...VALID_MOVIE,
      genre: 'Musical',
    });
    expect(unknownGenre.status).toBe(400);
    expect(unknownGenre.body.fields.genre).toBe('Pick one of the genres.');
  });

  it('updates a movie and returns 404 for an unknown movie', async () => {
    const created = await adminPost('/api/admin/movies', VALID_MOVIE);
    const id = created.body.data.id as string;

    const updated = await adminPut(`/api/admin/movies/${id}`, {
      ...VALID_MOVIE,
      title: 'Arrival (Director\'s Cut)',
      genre: 'Drama',
      rating: 8.3,
      posterUrl: 'https://example.com/arrival.jpg',
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.title).toBe("Arrival (Director's Cut)");
    expect(updated.body.data.genre).toBe('Drama');
    expect(updated.body.data.rating).toBe(8.3);
    expect(updated.body.data.posterUrl).toBe('https://example.com/arrival.jpg');

    const publicView = await request(app).get(`/api/movies/${id}`);
    expect(publicView.status).toBe(200);
    expect(publicView.body.data.title).toBe("Arrival (Director's Cut)");

    const missing = await adminPut('/api/admin/movies/00000000-0000-4000-8000-000000000000', VALID_MOVIE);
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('NOT_FOUND');
  });

  it('deletes a movie with no upcoming showtimes, but blocks one that has them', async () => {
    const list = await adminGet('/api/admin/movies');
    const dune = list.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two');
    const blocked = await adminDelete(`/api/admin/movies/${dune.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe('CONFLICT');
    expect(blocked.body.message).toBe(
      'This movie still has upcoming showtimes. Delete those showtimes first.',
    );

    const created = await adminPost('/api/admin/movies', VALID_MOVIE);
    const id = created.body.data.id as string;

    const removed = await adminDelete(`/api/admin/movies/${id}`);
    expect(removed.status).toBe(204);

    const publicView = await request(app).get(`/api/movies/${id}`);
    expect(publicView.status).toBe(404);

    const adminList = await adminGet('/api/admin/movies');
    expect(adminList.body.data).toHaveLength(8);
    expect(adminList.body.data.some((m: { id: string }) => m.id === id)).toBe(false);

    const again = await adminDelete(`/api/admin/movies/${id}`);
    expect(again.status).toBe(404);
  });
});

describe('POST /api/admin/showtimes', () => {
  it('creates a showtime from the four fields the admin form sends', async () => {
    const hallId = await getHallId('Hall 1 · IMAX');
    const movies = await adminGet('/api/admin/movies');
    const dune = movies.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two');
    const date = localDateOffset(20);

    const response = await adminPost('/api/admin/showtimes', {
      movieId: dune.id,
      hallId,
      date,
      startTime: '10:00',
    });

    expect(response.status).toBe(201);
    const showtime = response.body.data;
    expect(showtime.movieId).toBe(dune.id);
    expect(showtime.movieTitle).toBe('Dune: Part Two');
    expect(showtime.hallId).toBe(hallId);
    expect(showtime.hallName).toBe('Hall 1 · IMAX');
    expect(showtime.date).toBe(date);
    expect(showtime.startTime).toBe('10:00');
    // 10:00 + 166 min runtime + 15 min cleanup = 13:01
    expect(showtime.endTime).toBe('13:01');
    expect(showtime.price).toBe(15);
    expect(showtime.seatsTotal).toBe(40);
    expect(showtime.seatsAvailable).toBe(40);
    expect(showtime.durationMinutes).toBe(166);
  });

  it('uses the standard price for other halls and accepts an explicit price', async () => {
    const hallTwo = await getHallId('Hall 2');
    const duneList = await adminGet('/api/admin/movies');
    const dune = duneList.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two');
    const date = localDateOffset(20);

    const standard = await adminPost('/api/admin/showtimes', {
      movieId: dune.id,
      hallId: hallTwo,
      date,
      startTime: '10:00',
    });
    expect(standard.status).toBe(201);
    expect(standard.body.data.price).toBe(12.5);

    const explicit = await adminPost('/api/admin/showtimes', {
      movieId: dune.id,
      hallId: hallTwo,
      date,
      startTime: '14:00',
      price: 9.5,
      seatsTotal: 40,
    });
    expect(explicit.status).toBe(201);
    expect(explicit.body.data.price).toBe(9.5);

    const wrongSeats = await adminPost('/api/admin/showtimes', {
      movieId: dune.id,
      hallId: hallTwo,
      date,
      startTime: '18:00',
      seatsTotal: 30,
    });
    expect(wrongSeats.status).toBe(400);
    expect(wrongSeats.body.fields.seatsTotal).toBe(
      'Seats total must match the hall capacity (40).',
    );
  });

  it('returns HALL_OVERLAP for an overlapping showtime in the same hall', async () => {
    const hallId = await getHallId('Hall 2');
    const movie = await createShortMovie(); // 60 minutes + 15 cleanup = 75 minutes
    const date = localDateOffset(20);

    const first = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:00',
    });
    expect(first.status).toBe(201);
    expect(first.body.data.endTime).toBe('11:15');

    // Starts 30 minutes into the first showtime: overlap.
    const overlap = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:30',
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error).toBe('HALL_OVERLAP');
    expect(overlap.body.conflictShowtimeId).toBe(first.body.data.id);
    expect(overlap.body.message).toBe(
      'Hall 2 already has a showtime from 10:00 to 11:00 on that day. Pick another time or hall.',
    );

    // Starts during the 15 minute cleanup window: still overlap.
    const cleanupOverlap = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '11:00',
    });
    expect(cleanupOverlap.status).toBe(409);
    expect(cleanupOverlap.body.error).toBe('HALL_OVERLAP');

    // Ends before the first one starts: allowed.
    const before = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '08:45',
    });
    expect(before.status).toBe(201);
    expect(before.body.data.endTime).toBe('10:00');
  });

  it('allows back-to-back showtimes, another hall and another day', async () => {
    const hallTwo = await getHallId('Hall 2');
    const hallThree = await getHallId('Hall 3 · Dolby');
    const movie = await createShortMovie();
    const date = localDateOffset(20);

    const first = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId: hallTwo,
      date,
      startTime: '10:00',
    });
    expect(first.status).toBe(201);

    // Exactly at the end (11:15) in the same hall: ranges touch but do not overlap.
    const backToBack = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId: hallTwo,
      date,
      startTime: '11:15',
    });
    expect(backToBack.status).toBe(201);

    // Same time, different hall.
    const otherHall = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId: hallThree,
      date,
      startTime: '10:00',
    });
    expect(otherHall.status).toBe(201);

    // Same hall, different day.
    const otherDay = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId: hallTwo,
      date: localDateOffset(21),
      startTime: '10:00',
    });
    expect(otherDay.status).toBe(201);
  });

  it('lets only one of several simultaneous requests win the same slot', async () => {
    const hallId = await getHallId('Hall 3 · Dolby');
    const movie = await createShortMovie();
    const body = {
      movieId: movie.id,
      hallId,
      date: localDateOffset(22),
      startTime: '10:00',
    };

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => adminPost('/api/admin/showtimes', body)),
    );

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    for (const response of responses.filter((r) => r.status === 409)) {
      expect(response.body.error).toBe('HALL_OVERLAP');
    }

    const stored = await query<{ count: number }>(
      `SELECT count(*)::int AS count FROM showtimes
       WHERE hall_id = $1 AND deleted_at IS NULL AND starts_at = $2::timestamp`,
      [hallId, `${localDateOffset(22)} 10:00:00`],
    );
    expect(stored.rows[0]!.count).toBe(1);
  });

  it('returns 400 VALIDATION with field messages for bad showtime input', async () => {
    const hallId = await getHallId('Hall 2');
    const response = await adminPost('/api/admin/showtimes', {
      movieId: 'mv-1',
      hallId: 'hall-2',
      date: '2026-02-30',
      startTime: '25:61',
    });
    expect(response.status).toBe(400);
    expect(response.body.fields.movieId).toBe('Pick a movie.');
    expect(response.body.fields.hallId).toBe('Pick a hall.');
    expect(response.body.fields.date).toBeTruthy();
    expect(response.body.fields.startTime).toBeTruthy();

    const unknownIds = await adminPost('/api/admin/showtimes', {
      movieId: '00000000-0000-4000-8000-000000000000',
      hallId: '00000000-0000-4000-8000-000000000000',
      date: localDateOffset(20),
      startTime: '10:00',
    });
    expect(unknownIds.status).toBe(400);
    expect(unknownIds.body.fields.movieId).toBe('Pick a movie.');
    expect(unknownIds.body.fields.hallId).toBe('Pick a hall.');

    const empty = await adminPost('/api/admin/showtimes', {});
    expect(empty.status).toBe(400);
    expect(empty.body.fields.movieId).toBeTruthy();
    expect(empty.body.fields.hallId).toBeTruthy();
    expect(empty.body.fields.date).toBeTruthy();
    expect(empty.body.fields.startTime).toBeTruthy();

    const valid = await adminPost('/api/admin/showtimes', {
      movieId: '00000000-0000-4000-8000-000000000000',
      hallId,
      date: localDateOffset(20),
      startTime: '10:00',
    });
    expect(valid.status).toBe(400);
    expect(valid.body.fields.movieId).toBe('Pick a movie.');
  });
});

describe('PUT /api/admin/showtimes/:id', () => {
  it('moves a showtime to a free time and blocks overlapping updates', async () => {
    const hallId = await getHallId('Hall 2');
    const movie = await createShortMovie();
    const date = localDateOffset(23);

    const first = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:00',
    });
    const second = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '13:00',
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const secondId = second.body.data.id as string;

    const overlap = await adminPut(`/api/admin/showtimes/${secondId}`, {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:30',
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error).toBe('HALL_OVERLAP');
    expect(overlap.body.conflictShowtimeId).toBe(first.body.data.id);

    const moved = await adminPut(`/api/admin/showtimes/${secondId}`, {
      movieId: movie.id,
      hallId,
      date,
      startTime: '11:30',
      price: 11,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.data.startTime).toBe('11:30');
    expect(moved.body.data.endTime).toBe('12:45');
    expect(moved.body.data.price).toBe(11);

    const missing = await adminPut('/api/admin/showtimes/00000000-0000-4000-8000-000000000000', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '11:30',
    });
    expect(missing.status).toBe(404);
  });
});

describe('DELETE /api/admin/showtimes/:id', () => {
  it('deletes an upcoming showtime without bookings and frees the time slot', async () => {
    const hallId = await getHallId('Hall 1 · IMAX');
    const movie = await createShortMovie();
    const date = localDateOffset(24);

    const created = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:00',
    });
    const id = created.body.data.id as string;

    const removed = await adminDelete(`/api/admin/showtimes/${id}`);
    expect(removed.status).toBe(204);

    const detail = await request(app).get(`/api/showtimes/${id}`);
    expect(detail.status).toBe(404);

    const list = await adminGet('/api/admin/showtimes');
    expect(list.body.data.some((s: { id: string }) => s.id === id)).toBe(false);

    const again = await adminDelete(`/api/admin/showtimes/${id}`);
    expect(again.status).toBe(404);

    // The same slot can be booked again after the delete.
    const recreated = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:00',
    });
    expect(recreated.status).toBe(201);
  });

  it('refuses to delete a past showtime with 409 SHOWTIME_PAST', async () => {
    const hallId = await getHallId('Hall 3 · Dolby');
    const movie = await createShortMovie();
    const date = localDateOffset(-1);

    const created = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:00',
    });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;

    const list = await adminGet('/api/admin/showtimes');
    const row = list.body.data.find((s: { id: string }) => s.id === id);
    expect(row.isPast).toBe(true);

    const removed = await adminDelete(`/api/admin/showtimes/${id}`);
    expect(removed.status).toBe(409);
    expect(removed.body.error).toBe('SHOWTIME_PAST');
    expect(removed.body.message).toBe('This showtime is already in the past.');
  });

  it('refuses to delete a showtime with confirmed reservations and reports capacity', async () => {
    const hallId = await getHallId('Hall 2');
    const movie = await createShortMovie();
    const date = localDateOffset(25);

    const created = await adminPost('/api/admin/showtimes', {
      movieId: movie.id,
      hallId,
      date,
      startTime: '10:00',
    });
    const showtimeId = created.body.data.id as string;

    const reservation = await query<{ id: string }>(
      `INSERT INTO reservations (user_id, showtime_id, total_price)
       VALUES ($1, $2, 24.0) RETURNING id`,
      [user.id, showtimeId],
    );
    const reservationId = reservation.rows[0]!.id;
    await query(
      `INSERT INTO reservation_seats (reservation_id, showtime_id, seat_label)
       VALUES ($1, $2, 'A1'), ($1, $2, 'A2')`,
      [reservationId, showtimeId],
    );

    const list = await adminGet('/api/admin/showtimes');
    const row = list.body.data.find((s: { id: string }) => s.id === showtimeId);
    expect(row.reservationCount).toBe(1);
    expect(row.seatsSold).toBe(2);
    expect(row.seatsTotal).toBe(40);
    expect(row.seatsAvailable).toBe(38);

    const removed = await adminDelete(`/api/admin/showtimes/${showtimeId}`);
    expect(removed.status).toBe(409);
    expect(removed.body.error).toBe('CONFLICT');
    expect(removed.body.message).toBe(
      'This showtime has reservations. Cancel them with the customer before deleting it.',
    );

    // With bookings, the hall and movie cannot change, but the time and price can.
    const changeHall = await adminPut(`/api/admin/showtimes/${showtimeId}`, {
      movieId: movie.id,
      hallId: await getHallId('Hall 3 · Dolby'),
      date,
      startTime: '10:00',
    });
    expect(changeHall.status).toBe(409);

    const changeTime = await adminPut(`/api/admin/showtimes/${showtimeId}`, {
      movieId: movie.id,
      hallId,
      date,
      startTime: '14:00',
      price: 13,
    });
    expect(changeTime.status).toBe(200);
    expect(changeTime.body.data.startTime).toBe('14:00');
    expect(changeTime.body.data.price).toBe(13);
  });
});
