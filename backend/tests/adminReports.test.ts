import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from './helpers/app.js';
import { closeTestPool, truncateAll } from './helpers/db.js';
import { createAccount, localDateOffset, seededAdminToken } from './helpers/fixtures.js';
import type { TestAccount } from './helpers/fixtures.js';
import { runSeed } from '../src/seed.js';

let admin: TestAccount;
let movieA: { id: string; title: string };
let movieB: { id: string; title: string };
let hallId: string;

async function resetWithSeed(): Promise<void> {
  await truncateAll();
  await runSeed();
  admin = await seededAdminToken();

  const movies = await request(app)
    .get('/api/admin/movies')
    .set('Authorization', `Bearer ${admin.token}`);
  movieA = movies.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two');
  movieB = movies.body.data.find((m: { title: string }) => m.title === 'Oppenheimer');

  const halls = await request(app)
    .get('/api/admin/halls')
    .set('Authorization', `Bearer ${admin.token}`);
  hallId = halls.body.data.find((h: { name: string }) => h.name === 'Hall 2').id;
}

beforeAll(async () => {
  await resetWithSeed();
});

afterAll(async () => {
  await closeTestPool();
});

function bearer(user: TestAccount) {
  return { Authorization: `Bearer ${user.token}` };
}

interface ShowtimeFixture {
  id: string;
  movieId: string;
  hallId: string;
  date: string;
  startTime: string;
  price: number;
}

async function createShowtime(options: {
  date: string;
  startTime?: string;
  price?: number;
  movieId?: string;
}): Promise<ShowtimeFixture> {
  const response = await request(app)
    .post('/api/admin/showtimes')
    .set(bearer(admin))
    .send({
      movieId: options.movieId ?? movieA.id,
      hallId,
      date: options.date,
      startTime: options.startTime ?? '10:00',
      price: options.price ?? 12.5,
    });
  expect(response.status).toBe(201);
  return response.body.data as ShowtimeFixture;
}

async function book(user: TestAccount, showtimeId: string, seats: string[]) {
  const response = await request(app)
    .post('/api/reservations')
    .set(bearer(user))
    .send({ showtimeId, seats });
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

async function moveToPast(showtime: ShowtimeFixture, date: string): Promise<void> {
  const response = await request(app)
    .put(`/api/admin/showtimes/${showtime.id}`)
    .set(bearer(admin))
    .send({
      movieId: showtime.movieId,
      hallId: showtime.hallId,
      date,
      startTime: showtime.startTime,
      price: showtime.price,
    });
  expect(response.status).toBe(200);
}

describe('GET /api/admin/reports', () => {
  it('requires an admin', async () => {
    const user = await createAccount('USER');
    const anonymous = await request(app).get('/api/admin/reports');
    expect(anonymous.status).toBe(401);

    const forbidden = await request(app).get('/api/admin/reports').set(bearer(user));
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error).toBe('FORBIDDEN');
  });

  it('defaults to the last 30 days ending today', async () => {
    const response = await request(app).get('/api/admin/reports').set(bearer(admin));
    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.to).toBe(localDateOffset(0));
    expect(data.from).toBe(localDateOffset(-29));
    expect(typeof data.occupancyRate).toBe('number');
    expect(Array.isArray(data.topMovies)).toBe(true);
    expect(Array.isArray(data.byDay)).toBe(true);
  });

  it('counts confirmed bookings only and builds top movies and per-day totals', async () => {
    const dayA = localDateOffset(200);
    const dayB = localDateOffset(201);
    const showtimeA = await createShowtime({ date: dayA, price: 12.5 });
    const showtimeB = await createShowtime({ date: dayB, price: 20 });
    await createShowtime({ date: dayB, startTime: '18:00', price: 10, movieId: movieB.id });

    const ada = await createAccount('USER');
    const grace = await createAccount('USER');
    await book(ada, showtimeA.id, ['B4', 'B5']); // 25.00
    await book(ada, showtimeB.id, ['C1', 'C2', 'C3']); // 60.00
    const cancelled = await book(grace, showtimeA.id, ['B6']); // cancelled below
    const cancel = await request(app)
      .delete(`/api/reservations/${cancelled.id}`)
      .set(bearer(grace));
    expect(cancel.status).toBe(204);

    const response = await request(app)
      .get(`/api/admin/reports?from=${dayA}&to=${dayB}`)
      .set(bearer(admin));
    expect(response.status).toBe(200);
    const data = response.body.data;

    expect(data.from).toBe(dayA);
    expect(data.to).toBe(dayB);
    expect(data.reservationCount).toBe(2);
    expect(data.seatsSold).toBe(5);
    expect(data.revenue).toBe(85);
    // Capacity: three showtimes of 40 seats in the window = 120.
    expect(data.occupancyRate).toBe(Math.round((5 / 120) * 10000) / 10000);
    expect(data.topMovies).toEqual([
      { movieId: movieA.id, title: movieA.title, seatsSold: 5, revenue: 85 },
    ]);
    expect(data.byDay).toEqual([
      { date: dayA, seatsSold: 2, revenue: 25 },
      { date: dayB, seatsSold: 3, revenue: 60 },
    ]);
  });

  it('narrows the report by movie and by user', async () => {
    const day = localDateOffset(202);
    const showtimeA = await createShowtime({ date: day, price: 10 });
    const showtimeB = await createShowtime({ date: day, startTime: '18:00', price: 10, movieId: movieB.id });
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');
    await book(ada, showtimeA.id, ['A1', 'A2']); // 20
    await book(grace, showtimeB.id, ['A1']); // 10
    const cancelled = await book(grace, showtimeA.id, ['A3']);
    await request(app).delete(`/api/reservations/${cancelled.id}`).set(bearer(grace));

    const byMovie = await request(app)
      .get(`/api/admin/reports?from=${day}&to=${day}&movieId=${movieB.id}`)
      .set(bearer(admin));
    expect(byMovie.status).toBe(200);
    expect(byMovie.body.data.reservationCount).toBe(1);
    expect(byMovie.body.data.seatsSold).toBe(1);
    expect(byMovie.body.data.revenue).toBe(10);
    expect(byMovie.body.data.topMovies).toEqual([
      { movieId: movieB.id, title: movieB.title, seatsSold: 1, revenue: 10 },
    ]);
    // Only the Oppenheimer showtime (40 seats) counts as capacity for that movie.
    expect(byMovie.body.data.occupancyRate).toBe(0.025);

    const byUser = await request(app)
      .get(`/api/admin/reports?from=${day}&to=${day}&userId=${ada.id}`)
      .set(bearer(admin));
    expect(byUser.status).toBe(200);
    expect(byUser.body.data.reservationCount).toBe(1);
    expect(byUser.body.data.seatsSold).toBe(2);
    expect(byUser.body.data.revenue).toBe(20);
    expect(byUser.body.data.topMovies).toEqual([
      { movieId: movieA.id, title: movieA.title, seatsSold: 2, revenue: 20 },
    ]);

    // Grace's cancelled booking on showtimeA is ignored; only the movieB seat counts.
    const forGrace = await request(app)
      .get(`/api/admin/reports?from=${day}&to=${day}&userId=${grace.id}`)
      .set(bearer(admin));
    expect(forGrace.status).toBe(200);
    expect(forGrace.body.data).toMatchObject({
      reservationCount: 1,
      seatsSold: 1,
      revenue: 10,
      // Capacity still covers every showtime in the window (two halls of 40 seats).
      occupancyRate: 0.0125,
      topMovies: [{ movieId: movieB.id, title: movieB.title, seatsSold: 1, revenue: 10 }],
      byDay: [{ date: day, seatsSold: 1, revenue: 10 }],
    });
  });

  it('rejects bad filters with clear field messages', async () => {
    const badDate = await request(app)
      .get('/api/admin/reports?from=2026-13-40')
      .set(bearer(admin));
    expect(badDate.status).toBe(400);
    expect(badDate.body.error).toBe('VALIDATION');
    expect(badDate.body.fields.from).toBe('Pick a valid start date (YYYY-MM-DD).');

    const reversed = await request(app)
      .get('/api/admin/reports?from=2026-12-10&to=2026-12-01')
      .set(bearer(admin));
    expect(reversed.status).toBe(400);
    expect(reversed.body.fields.from).toBe('The start date must be on or before the end date.');

    const badIds = await request(app)
      .get('/api/admin/reports?movieId=nope&userId=also-nope')
      .set(bearer(admin));
    expect(badIds.status).toBe(400);
    expect(badIds.body.fields.movieId).toBe('Pick a valid movie.');
    expect(badIds.body.fields.userId).toBe('Pick a valid user.');
  });
});

describe('GET /api/admin/reservations', () => {
  it('requires an admin', async () => {
    const user = await createAccount('USER');
    expect((await request(app).get('/api/admin/reservations')).status).toBe(401);
    expect(
      (await request(app).get('/api/admin/reservations').set(bearer(user))).status,
    ).toBe(403);
  });

  it('lists every reservation with user, movie, seats and derived status', async () => {
    const day = localDateOffset(205);
    const showtime = await createShowtime({ date: day, price: 12.5 });
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');
    const kept = await book(ada, showtime.id, ['D1', 'D2']);
    const cancelled = await book(grace, showtime.id, ['D3']);
    await request(app).delete(`/api/reservations/${cancelled.id}`).set(bearer(grace));

    const response = await request(app)
      .get(`/api/admin/reservations?date=${day}&movieId=${movieA.id}&userId=${ada.id}`)
      .set(bearer(admin));
    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.data).toHaveLength(1);

    const row = response.body.data[0];
    expect(row).toEqual({
      id: kept.id,
      user: { id: ada.id, name: 'Test User', email: ada.email },
      movieTitle: movieA.title,
      date: day,
      startTime: '10:00',
      hallName: 'Hall 2',
      seats: ['D1', 'D2'],
      totalPrice: 25,
      status: 'CONFIRMED',
    });

    const forGrace = await request(app)
      .get(`/api/admin/reservations?date=${day}&userId=${grace.id}`)
      .set(bearer(admin));
    expect(forGrace.status).toBe(200);
    expect(forGrace.body.data).toHaveLength(1);
    expect(forGrace.body.data[0]).toMatchObject({
      id: cancelled.id,
      seats: ['D3'],
      status: 'CANCELLED',
    });
  });

  it('marks a confirmed booking whose showtime has started as PAST', async () => {
    const showtime = await createShowtime({ date: localDateOffset(206) });
    const ada = await createAccount('USER');
    const booking = await book(ada, showtime.id, ['A1']);
    const pastDay = localDateOffset(-206);
    await moveToPast(showtime, pastDay);

    const response = await request(app)
      .get(`/api/admin/reservations?date=${pastDay}&userId=${ada.id}`)
      .set(bearer(admin));
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({ id: booking.id, status: 'PAST' });
  });

  it('rejects bad filters with clear field messages', async () => {
    const response = await request(app)
      .get('/api/admin/reservations?date=tomorrow&movieId=x&userId=y')
      .set(bearer(admin));
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('VALIDATION');
    expect(response.body.fields).toEqual({
      date: 'Pick a valid date (YYYY-MM-DD).',
      movieId: 'Pick a valid movie.',
      userId: 'Pick a valid user.',
    });
  });
});
