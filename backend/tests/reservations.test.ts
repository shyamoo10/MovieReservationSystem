import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from './helpers/app.js';
import { closeTestPool, truncateAll } from './helpers/db.js';
import { createAccount, localDateOffset, seededAdminToken } from './helpers/fixtures.js';
import type { TestAccount } from './helpers/fixtures.js';
import { runSeed } from '../src/seed.js';
import { query } from '../src/db.js';

let admin: TestAccount;
let movieId: string;
let hallId: string;
let dayCounter = 0;

async function resetWithSeed(): Promise<void> {
  await truncateAll();
  await runSeed();
  admin = await seededAdminToken();

  const movies = await request(app)
    .get('/api/admin/movies')
    .set('Authorization', `Bearer ${admin.token}`);
  const dune = movies.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two');
  movieId = dune.id;

  const halls = await request(app)
    .get('/api/admin/halls')
    .set('Authorization', `Bearer ${admin.token}`);
  const hall = halls.body.data.find((h: { name: string }) => h.name === 'Hall 2');
  hallId = hall.id;
}

beforeAll(async () => {
  await resetWithSeed();
});

afterAll(async () => {
  await closeTestPool();
});

interface ShowtimeFixture {
  id: string;
  movieId: string;
  hallId: string;
  date: string;
  startTime: string;
  price: number;
}

/** Admin creates a fresh showtime on its own future day, so tests never overlap. */
async function createUpcomingShowtime(price = 12.5): Promise<ShowtimeFixture> {
  dayCounter += 1;
  const date = localDateOffset(20 + dayCounter);
  const response = await request(app)
    .post('/api/admin/showtimes')
    .set('Authorization', `Bearer ${admin.token}`)
    .send({ movieId, hallId, date, startTime: '10:00', price });
  expect(response.status).toBe(201);
  return response.body.data as ShowtimeFixture;
}

/** Admin creates a showtime on its own past day (allowed for admins). */
async function createPastShowtime(): Promise<ShowtimeFixture> {
  dayCounter += 1;
  const date = localDateOffset(-(1 + dayCounter));
  const response = await request(app)
    .post('/api/admin/showtimes')
    .set('Authorization', `Bearer ${admin.token}`)
    .send({ movieId, hallId, date, startTime: '10:00' });
  expect(response.status).toBe(201);
  return response.body.data as ShowtimeFixture;
}

/** Move an existing showtime (with or without bookings) to its own past day. */
async function moveToPast(showtime: ShowtimeFixture): Promise<void> {
  dayCounter += 1;
  const response = await request(app)
    .put(`/api/admin/showtimes/${showtime.id}`)
    .set('Authorization', `Bearer ${admin.token}`)
    .send({
      movieId: showtime.movieId,
      hallId: showtime.hallId,
      date: localDateOffset(-(1 + dayCounter)),
      startTime: showtime.startTime,
      price: showtime.price,
    });
  expect(response.status).toBe(200);
}

function book(user: TestAccount, showtimeId: string, seats: unknown) {
  return request(app)
    .post('/api/reservations')
    .set('Authorization', `Bearer ${user.token}`)
    .send({ showtimeId, seats });
}

function getSeats(showtimeId: string, user: TestAccount | null = null) {
  const req = request(app).get(`/api/showtimes/${showtimeId}/seats`);
  return user ? req.set('Authorization', `Bearer ${user.token}`) : req;
}

describe('GET /api/showtimes/:id/seats', () => {
  it('returns the full seat map for an anonymous visitor', async () => {
    const showtime = await createUpcomingShowtime(14.5);
    const response = await getSeats(showtime.id);

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.showtimeId).toBe(showtime.id);
    expect(data.movieId).toBe(movieId);
    expect(data.rows).toEqual(['A', 'B', 'C', 'D']);
    expect(data.seatsPerRow).toBe(10);
    expect(data.price).toBe(14.5);
    expect(data.seats).toHaveLength(40);

    const labels = data.seats.map((seat: { label: string }) => seat.label);
    expect(labels.slice(0, 3)).toEqual(['A1', 'A2', 'A3']);
    expect(labels.slice(10, 12)).toEqual(['B1', 'B2']);
    expect(labels[39]).toBe('D10');
    expect(new Set(labels).size).toBe(40);
    for (const seat of data.seats) {
      expect(seat.status).toBe('AVAILABLE');
    }
  });

  it('marks the signed-in user seats as MINE and other booked seats as BOOKED', async () => {
    const showtime = await createUpcomingShowtime();
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');

    const booking = await book(ada, showtime.id, ['B4', 'B5']);
    expect(booking.status).toBe(201);

    const forAda = await getSeats(showtime.id, ada);
    expect(forAda.status).toBe(200);
    const statusOf = (body: { data: { seats: Array<{ label: string; status: string }> } }, label: string) =>
      body.data.seats.find((seat) => seat.label === label)?.status;
    expect(statusOf(forAda.body, 'B4')).toBe('MINE');
    expect(statusOf(forAda.body, 'B5')).toBe('MINE');
    expect(statusOf(forAda.body, 'A1')).toBe('AVAILABLE');

    const forGrace = await getSeats(showtime.id, grace);
    expect(statusOf(forGrace.body, 'B4')).toBe('BOOKED');
    expect(statusOf(forGrace.body, 'B5')).toBe('BOOKED');

    const anonymous = await getSeats(showtime.id);
    expect(statusOf(anonymous.body, 'B4')).toBe('BOOKED');

    // A bad token is ignored: the map still loads, as for an anonymous visitor.
    const badToken = await request(app)
      .get(`/api/showtimes/${showtime.id}/seats`)
      .set('Authorization', 'Bearer not-a-token');
    expect(badToken.status).toBe(200);
    expect(statusOf(badToken.body, 'B4')).toBe('BOOKED');

    const detail = await request(app).get(`/api/showtimes/${showtime.id}`);
    expect(detail.body.data.seatsAvailable).toBe(38);
  });

  it('still returns the map for a past showtime', async () => {
    const showtime = await createPastShowtime();
    const response = await getSeats(showtime.id);
    expect(response.status).toBe(200);
    expect(response.body.data.seats).toHaveLength(40);
    for (const seat of response.body.data.seats) {
      expect(seat.status).toBe('AVAILABLE');
    }
  });

  it('returns 404 for unknown, malformed or deleted showtimes', async () => {
    const unknown = await getSeats('00000000-0000-4000-8000-000000000000');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe('NOT_FOUND');

    const malformed = await getSeats('st-1001');
    expect(malformed.status).toBe(404);

    const showtime = await createUpcomingShowtime();
    const removed = await request(app)
      .delete(`/api/admin/showtimes/${showtime.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(removed.status).toBe(204);

    const deleted = await getSeats(showtime.id);
    expect(deleted.status).toBe(404);
    expect(deleted.body.error).toBe('NOT_FOUND');
  });
});

describe('POST /api/reservations', () => {
  it('requires a signed-in user', async () => {
    const showtime = await createUpcomingShowtime();
    const anonymous = await request(app)
      .post('/api/reservations')
      .send({ showtimeId: showtime.id, seats: ['A1'] });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error).toBe('UNAUTHORIZED');
  });

  it('books seats and returns the reservation the seat page expects', async () => {
    const showtime = await createUpcomingShowtime(9.99);
    const user = await createAccount('USER');

    const response = await book(user, showtime.id, ['B4', 'B5']);
    expect(response.status).toBe(201);

    const data = response.body.data;
    expect(Object.keys(data).sort()).toEqual(
      [
        'createdAt',
        'date',
        'hallName',
        'id',
        'movieId',
        'movieTitle',
        'posterColors',
        'posterUrl',
        'seats',
        'showtimeId',
        'startTime',
        'status',
        'totalPrice',
      ].sort(),
    );
    expect(data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(data.showtimeId).toBe(showtime.id);
    expect(data.movieId).toBe(movieId);
    expect(data.movieTitle).toBe('Dune: Part Two');
    expect(data.posterUrl).toBeNull();
    expect(data.posterColors).toEqual([]);
    expect(data.date).toBe(showtime.date);
    expect(data.startTime).toBe('10:00');
    expect(data.hallName).toBe('Hall 2');
    expect(data.seats).toEqual(['B4', 'B5']);
    // 2 x 9.99 = 19.98, not 19.980000000000004
    expect(data.totalPrice).toBe(19.98);
    expect(data.status).toBe('CONFIRMED');
    expect(Number.isNaN(Date.parse(data.createdAt))).toBe(false);

    const detail = await request(app).get(`/api/showtimes/${showtime.id}`);
    expect(detail.body.data.seatsAvailable).toBe(38);

    const adminList = await request(app)
      .get('/api/admin/showtimes')
      .set('Authorization', `Bearer ${admin.token}`);
    const row = adminList.body.data.find((s: { id: string }) => s.id === showtime.id);
    expect(row.seatsSold).toBe(2);
    expect(row.reservationCount).toBe(1);
  });

  it('normalises seat labels: upper-case, trimmed, duplicates removed and sorted', async () => {
    const showtime = await createUpcomingShowtime();
    const user = await createAccount('USER');

    const response = await book(user, showtime.id, [' b5 ', 'B4', 'b5', 'B4']);
    expect(response.status).toBe(201);
    expect(response.body.data.seats).toEqual(['B4', 'B5']);
    expect(response.body.data.totalPrice).toBe(25);
  });

  it('accepts the maximum of 8 seats in one booking', async () => {
    const showtime = await createUpcomingShowtime();
    const user = await createAccount('USER');

    const response = await book(user, showtime.id, ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']);
    expect(response.status).toBe(201);
    expect(response.body.data.seats).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']);
    expect(response.body.data.totalPrice).toBe(100);

    const detail = await request(app).get(`/api/showtimes/${showtime.id}`);
    expect(detail.body.data.seatsAvailable).toBe(32);
  });

  it('rejects seats that were already taken, with SEATS_TAKEN and the taken list', async () => {
    const showtime = await createUpcomingShowtime();
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');

    expect((await book(ada, showtime.id, ['B4', 'B5'])).status).toBe(201);

    const single = await book(grace, showtime.id, ['B5', 'C1']);
    expect(single.status).toBe(409);
    expect(single.body.error).toBe('SEATS_TAKEN');
    expect(single.body.message).toBe('Seat B5 was just taken. Pick another seat.');
    expect(single.body.takenSeats).toEqual(['B5']);

    const multiple = await book(grace, showtime.id, ['B5', 'B4']);
    expect(multiple.status).toBe(409);
    expect(multiple.body.error).toBe('SEATS_TAKEN');
    expect(multiple.body.message).toBe('Seats B4, B5 were just taken. Pick other seats.');
    expect(multiple.body.takenSeats).toEqual(['B4', 'B5']);

    // The same user cannot book a seat twice either.
    const again = await book(ada, showtime.id, ['B4']);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('SEATS_TAKEN');
    expect(again.body.takenSeats).toEqual(['B4']);

    // Nothing was booked by the failed attempts.
    const rows = await query<{ count: number }>(
      'SELECT count(*)::int AS count FROM reservations WHERE showtime_id = $1',
      [showtime.id],
    );
    expect(rows.rows[0]!.count).toBe(1);
    const seats = await query<{ count: number }>(
      'SELECT count(*)::int AS count FROM reservation_seats WHERE showtime_id = $1',
      [showtime.id],
    );
    expect(seats.rows[0]!.count).toBe(2);
  });

  it('books all 40 seats across five users, then refuses more', async () => {
    const showtime = await createUpcomingShowtime();
    const allSeats = ['A', 'B', 'C', 'D'].flatMap((row) =>
      Array.from({ length: 10 }, (_, index) => `${row}${index + 1}`),
    );

    const users = await Promise.all(
      Array.from({ length: 5 }, () => createAccount('USER')),
    );
    for (let index = 0; index < 5; index += 1) {
      const chunk = allSeats.slice(index * 8, index * 8 + 8);
      const response = await book(users[index]!, showtime.id, chunk);
      expect(response.status).toBe(201);
    }

    const detail = await request(app).get(`/api/showtimes/${showtime.id}`);
    expect(detail.body.data.seatsAvailable).toBe(0);

    const extra = await createAccount('USER');
    const full = await book(extra, showtime.id, ['A1']);
    expect(full.status).toBe(409);
    expect(full.body.error).toBe('SEATS_TAKEN');
    expect(full.body.takenSeats).toEqual(['A1']);
  });

  it('refuses a past showtime with 409 SHOWTIME_PAST and books nothing', async () => {
    const showtime = await createPastShowtime();
    const user = await createAccount('USER');

    const response = await book(user, showtime.id, ['A1', 'A2']);
    expect(response.status).toBe(409);
    expect(response.body.error).toBe('SHOWTIME_PAST');
    expect(response.body.message).toBe('This showtime has already started.');

    const rows = await query<{ count: number }>(
      'SELECT count(*)::int AS count FROM reservations WHERE showtime_id = $1',
      [showtime.id],
    );
    expect(rows.rows[0]!.count).toBe(0);
  });

  it('returns 400 VALIDATION with clear field messages for bad input', async () => {
    const showtime = await createUpcomingShowtime();
    const user = await createAccount('USER');

    const empty = await book(user, showtime.id, []);
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('VALIDATION');
    expect(empty.body.fields.seats).toBe('Pick at least one seat.');
    expect(empty.body.message).toBe('Pick at least one seat.');

    const missingSeats = await request(app)
      .post('/api/reservations')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ showtimeId: showtime.id });
    expect(missingSeats.status).toBe(400);
    expect(missingSeats.body.fields.seats).toBe('Pick at least one seat.');

    const tooMany = await book(user, showtime.id, [
      'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9',
    ]);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.fields.seats).toBe('Reserve at most 8 seats at once.');
    expect(tooMany.body.message).toBe('You can reserve at most 8 seats at once.');

    for (const seats of [['Z1'], ['A11'], ['E1'], ['AA1'], ['seat'], [123]]) {
      const bad = await book(user, showtime.id, seats);
      expect(bad.status, JSON.stringify(seats)).toBe(400);
      expect(bad.body.error).toBe('VALIDATION');
      expect(bad.body.fields.seats).toBe('Those seats are not in this hall.');
    }

    const badShowtime = await request(app)
      .post('/api/reservations')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ showtimeId: 'st-1001', seats: ['A1'] });
    expect(badShowtime.status).toBe(400);
    expect(badShowtime.body.fields.showtimeId).toBe('Pick a showtime.');

    const noBody = await request(app)
      .post('/api/reservations')
      .set('Authorization', `Bearer ${user.token}`)
      .send({});
    expect(noBody.status).toBe(400);
    expect(noBody.body.fields.showtimeId).toBe('Pick a showtime.');
    expect(noBody.body.fields.seats).toBe('Pick at least one seat.');
    expect(noBody.body.message).toBe('Check the highlighted fields.');
  });

  it('returns 404 for an unknown or deleted showtime', async () => {
    const user = await createAccount('USER');

    const unknown = await book(user, '00000000-0000-4000-8000-000000000000', ['A1']);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe('NOT_FOUND');
    expect(unknown.body.message).toBe('That showtime was not found.');

    const showtime = await createUpcomingShowtime();
    await request(app)
      .delete(`/api/admin/showtimes/${showtime.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(204);

    const deleted = await book(user, showtime.id, ['A1']);
    expect(deleted.status).toBe(404);
  });
});

describe('double-booking protection under concurrent requests', () => {
  it('lets only one of eight simultaneous requests book the same seat', async () => {
    const showtime = await createUpcomingShowtime();
    const users = await Promise.all(
      Array.from({ length: 8 }, () => createAccount('USER')),
    );

    const responses = await Promise.all(users.map((user) => book(user, showtime.id, ['C3'])));

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(7);
    for (const response of conflicts) {
      expect(response.body.error).toBe('SEATS_TAKEN');
      expect(response.body.takenSeats).toEqual(['C3']);
      expect(response.body.message).toBe('Seat C3 was just taken. Pick another seat.');
    }

    const activeSeats = await query<{ count: number }>(
      `SELECT count(*)::int AS count FROM reservation_seats
       WHERE showtime_id = $1 AND seat_label = 'C3' AND released_at IS NULL`,
      [showtime.id],
    );
    expect(activeSeats.rows[0]!.count).toBe(1);

    const reservations = await query<{ count: number }>(
      'SELECT count(*)::int AS count FROM reservations WHERE showtime_id = $1',
      [showtime.id],
    );
    expect(reservations.rows[0]!.count).toBe(1);

    // The seat belongs to the winner, and everyone else sees it as BOOKED.
    const winner = created[0]!.body.data;
    const winnerUser = users[responses.indexOf(created[0]!)];
    expect(winner.seats).toEqual(['C3']);
    const seatsForWinner = await getSeats(showtime.id, winnerUser);
    expect(
      seatsForWinner.body.data.seats.find((s: { label: string }) => s.label === 'C3').status,
    ).toBe('MINE');

    const detail = await request(app).get(`/api/showtimes/${showtime.id}`);
    expect(detail.body.data.seatsAvailable).toBe(39);
  });

  it('never overbooks when simultaneous requests share one overlapping seat', async () => {
    const showtime = await createUpcomingShowtime();
    const users = await Promise.all(
      Array.from({ length: 8 }, () => createAccount('USER')),
    );

    // Four users want D1+D2, four want D2+D3. Every pair contains D2.
    const requests = users.map((user, index) =>
      book(user, showtime.id, index % 2 === 0 ? ['D1', 'D2'] : ['D2', 'D3']),
    );
    const responses = await Promise.all(requests);

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(7);
    for (const response of conflicts) {
      expect(response.body.error).toBe('SEATS_TAKEN');
      expect(response.body.takenSeats).toContain('D2');
    }

    const activeSeats = await query<{ seat_label: string }>(
      `SELECT seat_label FROM reservation_seats
       WHERE showtime_id = $1 AND released_at IS NULL
       ORDER BY seat_label`,
      [showtime.id],
    );
    expect(activeSeats.rows.map((row) => row.seat_label)).toEqual(
      created[0]!.body.data.seats,
    );
    expect(activeSeats.rows).toHaveLength(2);

    // No seat label is active twice.
    const duplicates = await query<{ count: number }>(
      `SELECT count(*)::int AS count FROM (
         SELECT seat_label FROM reservation_seats
         WHERE showtime_id = $1 AND released_at IS NULL
         GROUP BY seat_label
         HAVING count(*) > 1
       ) d`,
      [showtime.id],
    );
    expect(duplicates.rows[0]!.count).toBe(0);
  });
});

describe('GET /api/reservations/mine', () => {
  it('requires a signed-in user and starts empty', async () => {
    const anonymous = await request(app).get('/api/reservations/mine');
    expect(anonymous.status).toBe(401);

    const user = await createAccount('USER');
    const response = await request(app)
      .get('/api/reservations/mine')
      .set('Authorization', `Bearer ${user.token}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });

  it('returns only the user reservations, upcoming first and past/cancelled last', async () => {
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');

    const first = await createUpcomingShowtime();
    const second = await createUpcomingShowtime();
    const cancelledOne = await createUpcomingShowtime();

    const r1 = await book(ada, first.id, ['A1']);
    const r2 = await book(ada, second.id, ['A2']);
    const r3 = await book(ada, cancelledOne.id, ['A3']);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r3.status).toBe(201);
    await book(grace, first.id, ['B1']);

    // Page past
    await request(app)
      .delete(`/api/reservations/${r3.body.data.id}`)
      .set('Authorization', `Bearer ${ada.token}`)
      .expect(204);

    const list = await request(app)
      .get('/api/reservations/mine')
      .set('Authorization', `Bearer ${ada.token}`);
    expect(list.status).toBe(200);
    const items = list.body.data as Array<Record<string, unknown>>;
    expect(items).toHaveLength(3);
    expect(items.map((r) => r.id)).toEqual([
      r1.body.data.id,
      r2.body.data.id,
      r3.body.data.id,
    ]);
    expect(items[0]!.status).toBe('CONFIRMED');
    expect(items[1]!.status).toBe('CONFIRMED');
    expect(items[2]!.status).toBe('CANCELLED');
    expect(items[0]!.posterColors).toEqual([]);
    expect(items[0]!.posterUrl).toBeNull();
    expect(items[0]!.movieTitle).toBe('Dune: Part Two');
    expect(items[0]!.seats).toEqual(['A1']);

    // Grace sees only her own booking.
    const graceList = await request(app)
      .get('/api/reservations/mine')
      .set('Authorization', `Bearer ${grace.token}`);
    expect(graceList.body.data).toHaveLength(1);
    expect(graceList.body.data[0].id).not.toBe(r1.body.data.id);
  });

  it('reports a confirmed booking whose showtime has started as PAST', async () => {
    const user = await createAccount('USER');
    const upcoming = await createUpcomingShowtime();
    const willBePast = await createUpcomingShowtime();

    const future = await book(user, upcoming.id, ['A1']);
    const old = await book(user, willBePast.id, ['A2']);
    expect(future.status).toBe(201);
    expect(old.status).toBe(201);

    await moveToPast(willBePast);

    const list = await request(app)
      .get('/api/reservations/mine')
      .set('Authorization', `Bearer ${user.token}`);
    expect(list.status).toBe(200);
    const items = list.body.data as Array<{ id: string; status: string }>;
    expect(items.map((r) => r.id)).toEqual([
      future.body.data.id,
      old.body.data.id,
    ]);
    expect(items[0]!.status).toBe('CONFIRMED');
    expect(items[1]!.status).toBe('PAST');
  });
});

describe('DELETE /api/reservations/:id', () => {
  it('requires a signed-in user', async () => {
    const response = await request(app).delete(
      '/api/reservations/00000000-0000-4000-8000-000000000000',
    );
    expect(response.status).toBe(401);
  });

  it('cancels an upcoming reservation, keeps the record and frees the seats', async () => {
    const showtime = await createUpcomingShowtime();
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');

    const booking = await book(ada, showtime.id, ['B4', 'B5']);
    const reservationId = booking.body.data.id as string;

    const cancel = await request(app)
      .delete(`/api/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${ada.token}`);
    expect(cancel.status).toBe(204);

    const stored = await query<{
      status: string;
      cancelled_at: Date | null;
      released: number;
      active: number;
    }>(
      `SELECT r.status, r.cancelled_at,
         (SELECT count(*)::int FROM reservation_seats rs
           WHERE rs.reservation_id = r.id AND rs.released_at IS NOT NULL) AS released,
         (SELECT count(*)::int FROM reservation_seats rs
           WHERE rs.reservation_id = r.id AND rs.released_at IS NULL) AS active
       FROM reservations r WHERE r.id = $1`,
      [reservationId],
    );
    expect(stored.rows[0]!.status).toBe('CANCELLED');
    expect(stored.rows[0]!.cancelled_at).not.toBeNull();
    expect(stored.rows[0]!.released).toBe(2);
    expect(stored.rows[0]!.active).toBe(0);

    // The seat labels stay on the cancelled record.
    const mine = await request(app)
      .get('/api/reservations/mine')
      .set('Authorization', `Bearer ${ada.token}`);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].status).toBe('CANCELLED');
    expect(mine.body.data[0].seats).toEqual(['B4', 'B5']);

    // Seats are free again: the map, the capacity and the admin report agree.
    const seatsForGrace = await getSeats(showtime.id, grace);
    const statusOf = (label: string) =>
      seatsForGrace.body.data.seats.find((s: { label: string }) => s.label === label).status;
    expect(statusOf('B4')).toBe('AVAILABLE');
    expect(statusOf('B5')).toBe('AVAILABLE');

    const detail = await request(app).get(`/api/showtimes/${showtime.id}`);
    expect(detail.body.data.seatsAvailable).toBe(40);

    const adminList = await request(app)
      .get('/api/admin/showtimes')
      .set('Authorization', `Bearer ${admin.token}`);
    const row = adminList.body.data.find((s: { id: string }) => s.id === showtime.id);
    expect(row.seatsSold).toBe(0);
    expect(row.reservationCount).toBe(0);
    expect(row.seatsAvailable).toBe(40);

    // Someone else can now book those seats.
    const rebooked = await book(grace, showtime.id, ['B4', 'B5']);
    expect(rebooked.status).toBe(201);
    expect(rebooked.body.data.id).not.toBe(reservationId);
  });

  it('is safe to repeat: a second cancel returns 204 and changes nothing', async () => {
    const showtime = await createUpcomingShowtime();
    const user = await createAccount('USER');
    const booking = await book(user, showtime.id, ['C1']);
    const reservationId = booking.body.data.id as string;

    await request(app)
      .delete(`/api/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${user.token}`)
      .expect(204);
    const first = await query<{ cancelled_at: Date }>(
      'SELECT cancelled_at FROM reservations WHERE id = $1',
      [reservationId],
    );

    const second = await request(app)
      .delete(`/api/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(second.status).toBe(204);

    const again = await query<{ cancelled_at: Date; status: string }>(
      'SELECT cancelled_at, status FROM reservations WHERE id = $1',
      [reservationId],
    );
    expect(again.rows[0]!.status).toBe('CANCELLED');
    expect(again.rows[0]!.cancelled_at.getTime()).toBe(first.rows[0]!.cancelled_at.getTime());
  });

  it('refuses to cancel someone else reservation with 403 FORBIDDEN', async () => {
    const showtime = await createUpcomingShowtime();
    const ada = await createAccount('USER');
    const grace = await createAccount('USER');
    const booking = await book(ada, showtime.id, ['C1']);

    const response = await request(app)
      .delete(`/api/reservations/${booking.body.data.id}`)
      .set('Authorization', `Bearer ${grace.token}`);
    expect(response.status).toBe(403);
    expect(response.body.error).toBe('FORBIDDEN');
    expect(response.body.message).toBe('You can only cancel your own reservations.');

    const stored = await query<{ status: string; active: number }>(
      `SELECT r.status,
         (SELECT count(*)::int FROM reservation_seats rs
           WHERE rs.reservation_id = r.id AND rs.released_at IS NULL) AS active
       FROM reservations r WHERE r.id = $1`,
      [booking.body.data.id],
    );
    expect(stored.rows[0]).toEqual({ status: 'CONFIRMED', active: 1 });
  });

  it('refuses to cancel a past reservation with 409 SHOWTIME_PAST', async () => {
    const showtime = await createUpcomingShowtime();
    const user = await createAccount('USER');
    const booking = await book(user, showtime.id, ['C1']);
    const reservationId = booking.body.data.id as string;

    await moveToPast(showtime);

    const response = await request(app)
      .delete(`/api/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(response.status).toBe(409);
    expect(response.body.error).toBe('SHOWTIME_PAST');
    expect(response.body.message).toBe('This showtime has already started.');

    const stored = await query<{ status: string; cancelled_at: Date | null }>(
      'SELECT status, cancelled_at FROM reservations WHERE id = $1',
      [reservationId],
    );
    expect(stored.rows[0]).toEqual({ status: 'CONFIRMED', cancelled_at: null });

    // Its seat is still booked on the (past) showtime.
    const seats = await getSeats(showtime.id);
    expect(
      seats.body.data.seats.find((s: { label: string }) => s.label === 'C1').status,
    ).toBe('BOOKED');
  });

  it('returns 404 for unknown or malformed reservation ids', async () => {
    const user = await createAccount('USER');

    for (const id of ['00000000-0000-4000-8000-000000000000', 'rs-1']) {
      const response = await request(app)
        .delete(`/api/reservations/${id}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(response.status, id).toBe(404);
      expect(response.body.error).toBe('NOT_FOUND');
      expect(response.body.message).toBe('That reservation was not found.');
    }
  });
});
