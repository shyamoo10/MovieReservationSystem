import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from './helpers/app.js';
import { closeTestPool, truncateAll } from './helpers/db.js';
import { createAccount, localDateOffset, seededAdminToken } from './helpers/fixtures.js';
import type { TestAccount } from './helpers/fixtures.js';
import { runSeed } from '../src/seed.js';

let mainAdmin: TestAccount;
let dayCounter = 0;

async function resetWithSeed(): Promise<void> {
  await truncateAll();
  await runSeed();
  mainAdmin = await seededAdminToken();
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

function getUsers(actor: TestAccount, query = '') {
  return request(app).get(`/api/admin/users${query}`).set(bearer(actor));
}

function setRole(actor: TestAccount, userId: string, role: unknown) {
  return request(app)
    .patch(`/api/admin/users/${userId}/role`)
    .set(bearer(actor))
    .send({ role });
}

function ban(actor: TestAccount, userId: string) {
  return request(app).post(`/api/admin/users/${userId}/ban`).set(bearer(actor));
}

function unban(actor: TestAccount, userId: string) {
  return request(app).delete(`/api/admin/users/${userId}/ban`).set(bearer(actor));
}

function remove(actor: TestAccount, userId: string) {
  return request(app).delete(`/api/admin/users/${userId}`).set(bearer(actor));
}

async function createUpcomingShowtime(): Promise<{ id: string; date: string }> {
  dayCounter += 1;
  const movies = await request(app).get('/api/admin/movies').set(bearer(mainAdmin));
  const movieId = movies.body.data.find((m: { title: string }) => m.title === 'Dune: Part Two').id;
  const halls = await request(app).get('/api/admin/halls').set(bearer(mainAdmin));
  const hallId = halls.body.data.find((h: { name: string }) => h.name === 'Hall 2').id;
  const date = localDateOffset(300 + dayCounter);
  const response = await request(app)
    .post('/api/admin/showtimes')
    .set(bearer(mainAdmin))
    .send({ movieId, hallId, date, startTime: '10:00', price: 10 });
  expect(response.status).toBe(201);
  return { id: response.body.data.id, date };
}

async function book(user: TestAccount, showtimeId: string, seats: string[]) {
  const response = await request(app)
    .post('/api/reservations')
    .set(bearer(user))
    .send({ showtimeId, seats });
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

describe('GET /api/admin/users', () => {
  it('requires an admin', async () => {
    const user = await createAccount('USER');
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
    expect((await request(app).get('/api/admin/users').set(bearer(user))).status).toBe(403);
  });

  it('lists accounts with the main admin first and no password data', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    await createAccount('USER');

    const response = await getUsers(regularAdmin);
    expect(response.status).toBe(200);
    const list = response.body.data;
    expect(list).toHaveLength(3);

    expect(list[0]).toMatchObject({
      id: mainAdmin.id,
      email: mainAdmin.email,
      role: 'ADMIN',
      isMainAdmin: true,
      banned: false,
      removed: false,
      reservationCount: 0,
    });
    expect(typeof list[0].createdAt).toBe('string');
    expect(list[1].role).toBe('ADMIN');
    expect(list[2].role).toBe('USER');
    for (const row of list) {
      expect(row).not.toHaveProperty('passwordHash');
      expect(row).not.toHaveProperty('password_hash');
    }
  });

  it('searches names and emails, case-insensitively, without treating % as a wildcard', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    const ada = await createAccount('USER');
    const response = await getUsers(regularAdmin, '?q=ADMIN@');
    expect(response.status).toBe(200);
    expect(response.body.data.map((u: { id: string }) => u.id)).toContain(mainAdmin.id);
    expect(response.body.data.map((u: { id: string }) => u.id)).not.toContain(ada.id);

    const byEmail = await getUsers(regularAdmin, `?q=${encodeURIComponent(ada.email)}`);
    expect(byEmail.body.data).toHaveLength(1);
    expect(byEmail.body.data[0].id).toBe(ada.id);

    const literalPercent = await getUsers(regularAdmin, `?q=${encodeURIComponent('%')}`);
    expect(literalPercent.status).toBe(200);
    expect(literalPercent.body.data).toHaveLength(0);
  });

  it('counts confirmed reservations per user', async () => {
    await resetWithSeed();
    const ada = await createAccount('USER');
    const showtime = await createUpcomingShowtime();
    await book(ada, showtime.id, ['A1', 'A2']);
    const second = await book(ada, showtime.id, ['A3']);
    await request(app).delete(`/api/reservations/${second.id}`).set(bearer(ada));

    const response = await getUsers(mainAdmin, `?q=${encodeURIComponent(ada.email)}`);
    expect(response.status).toBe(200);
    expect(response.body.data[0].reservationCount).toBe(1);
  });
});

describe('PATCH /api/admin/users/:id/role', () => {
  it('lets any admin promote a regular user, who can then use admin routes', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    const ada = await createAccount('USER');

    const response = await setRole(regularAdmin, ada.id, 'ADMIN');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ id: ada.id, role: 'ADMIN', isMainAdmin: false });
    expect(response.body.data).not.toHaveProperty('reservationCount');

    expect((await getUsers(ada)).status).toBe(200);
  });

  it('rejects promoting an admin, a banned user, or a removed user', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    const ada = await createAccount('USER');

    const already = await setRole(mainAdmin, regularAdmin.id, 'ADMIN');
    expect(already.status).toBe(409);
    expect(already.body).toMatchObject({
      error: 'CONFLICT',
      message: 'That account is already an admin.',
    });

    const mainAgain = await setRole(regularAdmin, mainAdmin.id, 'ADMIN');
    expect(mainAgain.status).toBe(409);
    expect(mainAgain.body.message).toBe('That account is already an admin.');

    await ban(regularAdmin, ada.id);
    const banned = await setRole(regularAdmin, ada.id, 'ADMIN');
    expect(banned.status).toBe(409);
    expect(banned.body.message).toBe('Unban that account before promoting it.');

    const bob = await createAccount('USER');
    expect((await remove(regularAdmin, bob.id)).status).toBe(204);
    const removed = await setRole(regularAdmin, bob.id, 'ADMIN');
    expect(removed.status).toBe(409);
    expect(removed.body.message).toBe('Unban that account before promoting it.');
  });

  it('only the main admin can demote another admin', async () => {
    await resetWithSeed();
    const adminA = await createAccount('ADMIN');
    const adminB = await createAccount('ADMIN');

    const byRegularAdmin = await setRole(adminA, adminB.id, 'USER');
    expect(byRegularAdmin.status).toBe(403);
    expect(byRegularAdmin.body).toMatchObject({
      error: 'FORBIDDEN',
      message: 'Only the main admin can withdraw admin access.',
    });

    const targetMainAdmin = await setRole(adminA, mainAdmin.id, 'USER');
    expect(targetMainAdmin.status).toBe(403);
    expect(targetMainAdmin.body.message).toBe(
      'The main admin cannot be banned, removed or demoted.',
    );

    const demoted = await setRole(mainAdmin, adminB.id, 'USER');
    expect(demoted.status).toBe(200);
    expect(demoted.body.data).toMatchObject({ id: adminB.id, role: 'USER' });
    expect((await getUsers(adminB)).status).toBe(403);

    const plain = await createAccount('USER');
    const notAdmin = await setRole(mainAdmin, plain.id, 'USER');
    expect(notAdmin.status).toBe(409);
    expect(notAdmin.body.message).toBe('That account is not an admin.');
  });

  it('nobody can change their own role or send a bad role', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    const ada = await createAccount('USER');

    const self = await setRole(regularAdmin, regularAdmin.id, 'USER');
    expect(self.status).toBe(403);
    expect(self.body.message).toBe('You cannot do that to your own account.');

    const badRole = await setRole(regularAdmin, ada.id, 'OWNER');
    expect(badRole.status).toBe(400);
    expect(badRole.body).toMatchObject({
      error: 'VALIDATION',
      fields: { role: 'Role must be ADMIN or USER.' },
    });

    const unknown = await setRole(regularAdmin, 'not-a-uuid', 'ADMIN');
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe('That account was not found.');
  });
});

describe('ban and unban', () => {
  it('bans a user: login and existing tokens stop working; unban restores access', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    const ada = await createAccount('USER');

    const banned = await ban(regularAdmin, ada.id);
    expect(banned.status).toBe(200);
    expect(banned.body.data).toMatchObject({ id: ada.id, banned: true, removed: false });

    const me = await request(app).get('/api/auth/me').set(bearer(ada));
    expect(me.status).toBe(403);
    expect(me.body).toMatchObject({
      error: 'ACCOUNT_BANNED',
      message: 'This account has been banned. Contact an admin.',
    });

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: ada.email, password: ada.password });
    expect(login.status).toBe(403);
    expect(login.body.error).toBe('ACCOUNT_BANNED');

    const again = await ban(regularAdmin, ada.id);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe('That account is already banned.');

    const unbanned = await unban(regularAdmin, ada.id);
    expect(unbanned.status).toBe(200);
    expect(unbanned.body.data).toMatchObject({ id: ada.id, banned: false });

    const loginAgain = await request(app)
      .post('/api/auth/login')
      .send({ email: ada.email, password: ada.password });
    expect(loginAgain.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(ada))).status).toBe(200);

    const notBanned = await unban(regularAdmin, ada.id);
    expect(notBanned.status).toBe(409);
    expect(notBanned.body.message).toBe('That account is not banned.');
  });

  it('only the main admin can ban or unban another admin, and nobody touches their own account', async () => {
    await resetWithSeed();
    const adminA = await createAccount('ADMIN');
    const adminB = await createAccount('ADMIN');

    const byRegular = await ban(adminA, adminB.id);
    expect(byRegular.status).toBe(403);
    expect(byRegular.body.message).toBe('Only the main admin can ban another admin.');

    const self = await ban(adminA, adminA.id);
    expect(self.status).toBe(403);
    expect(self.body.message).toBe('You cannot do that to your own account.');

    const mainTarget = await ban(adminA, mainAdmin.id);
    expect(mainTarget.status).toBe(403);
    expect(mainTarget.body.message).toBe('The main admin cannot be banned, removed or demoted.');

    const byMain = await ban(mainAdmin, adminB.id);
    expect(byMain.status).toBe(200);
    expect(byMain.body.data.banned).toBe(true);

    const unbanByRegular = await unban(adminA, adminB.id);
    expect(unbanByRegular.status).toBe(403);
    expect(unbanByRegular.body.message).toBe('Only the main admin can unban another admin.');

    const unbanByMain = await unban(mainAdmin, adminB.id);
    expect(unbanByMain.status).toBe(200);
    expect(unbanByMain.body.data.banned).toBe(false);

    const missing = await ban(mainAdmin, '00000000-0000-4000-8000-000000000000');
    expect(missing.status).toBe(404);
    expect(missing.body.message).toBe('That account was not found.');
  });
});

describe('DELETE /api/admin/users/:id', () => {
  it('removes an account, disables it and cancels only upcoming reservations', async () => {
    await resetWithSeed();
    const regularAdmin = await createAccount('ADMIN');
    const ada = await createAccount('USER');

    const upcomingShowtime = await createUpcomingShowtime();
    const upcoming = await book(ada, upcomingShowtime.id, ['B1', 'B2']);

    const pastShowtime = await createUpcomingShowtime();
    const pastBooking = await book(ada, pastShowtime.id, ['C1']);
    const pastDay = localDateOffset(-300 - dayCounter - 10);
    const moved = await request(app)
      .put(`/api/admin/showtimes/${pastShowtime.id}`)
      .set(bearer(mainAdmin))
      .send({
        movieId: (await request(app).get('/api/admin/showtimes').set(bearer(mainAdmin))).body.data.find(
          (s: { id: string }) => s.id === pastShowtime.id,
        ).movieId,
        hallId: (await request(app).get('/api/admin/showtimes').set(bearer(mainAdmin))).body.data.find(
          (s: { id: string }) => s.id === pastShowtime.id,
        ).hallId,
        date: pastDay,
        startTime: '10:00',
        price: 10,
      });
    expect(moved.status).toBe(200);

    const response = await remove(regularAdmin, ada.id);
    expect(response.status).toBe(204);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: ada.email, password: ada.password });
    expect(login.status).toBe(403);
    expect(login.body).toMatchObject({
      error: 'ACCOUNT_DISABLED',
      message: 'This account has been disabled. Contact an admin.',
    });
    expect((await request(app).get('/api/auth/me').set(bearer(ada))).status).toBe(403);

    // The row stays in the list so history is not lost.
    const list = await getUsers(regularAdmin, `?q=${encodeURIComponent(ada.email)}`);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: ada.id, removed: true, banned: true });

    // Upcoming booking is cancelled and its seats are free again.
    const futureRows = await request(app)
      .get(`/api/admin/reservations?date=${upcomingShowtime.date}&userId=${ada.id}`)
      .set(bearer(mainAdmin));
    expect(futureRows.body.data).toHaveLength(1);
    expect(futureRows.body.data[0]).toMatchObject({ id: upcoming.id, status: 'CANCELLED' });

    const seats = await request(app).get(`/api/showtimes/${upcomingShowtime.id}/seats`);
    const b1 = seats.body.data.seats.find((seat: { label: string }) => seat.label === 'B1');
    expect(b1.status).toBe('AVAILABLE');

    // Past booking is kept for reports.
    const pastRows = await request(app)
      .get(`/api/admin/reservations?date=${pastDay}&userId=${ada.id}`)
      .set(bearer(mainAdmin));
    expect(pastRows.body.data).toHaveLength(1);
    expect(pastRows.body.data[0]).toMatchObject({ id: pastBooking.id, status: 'PAST' });

    // A removed account cannot be managed again.
    const again = await remove(regularAdmin, ada.id);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe('That account has been removed.');

    const banRemoved = await ban(regularAdmin, ada.id);
    expect(banRemoved.status).toBe(409);
    expect(banRemoved.body.message).toBe('That account has been removed.');
  });

  it('enforces the same admin rules for remove', async () => {
    await resetWithSeed();
    const adminA = await createAccount('ADMIN');
    const adminB = await createAccount('ADMIN');
    const user = await createAccount('USER');

    const removeAdminByRegular = await remove(adminA, adminB.id);
    expect(removeAdminByRegular.status).toBe(403);
    expect(removeAdminByRegular.body.message).toBe('Only the main admin can remove another admin.');

    const removeSelf = await remove(adminA, adminA.id);
    expect(removeSelf.status).toBe(403);
    expect(removeSelf.body.message).toBe('You cannot do that to your own account.');

    const removeMain = await remove(adminA, mainAdmin.id);
    expect(removeMain.status).toBe(403);
    expect(removeMain.body.message).toBe('The main admin cannot be banned, removed or demoted.');

    expect((await remove(mainAdmin, adminB.id)).status).toBe(204);

    const removedUser = await remove(adminA, user.id);
    expect(removedUser.status).toBe(204);

    const unknown = await remove(adminA, 'not-a-uuid');
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe('That account was not found.');
  });
});
